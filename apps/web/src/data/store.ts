/**
 * Web-app tournament store: a pure reducer plus selectors over this week's
 * Hacker News tournament. React state lives in the provider (data/index.tsx);
 * this module never touches the DOM, the network, or the clock.
 *
 * Match lifecycle: scheduled -> betting_open -> locked -> live -> complete.
 * The bell rings twice: betting_open -> locked closes betting (bets lock
 * before compute), locked -> live starts the fight. finish settles bets and
 * reveals the result through selectors only.
 *
 * Results are not shipped with the app. A bracket slot holds a result only
 * after a live compute installs one or a recorded run is imported, and the
 * result stays sealed until the match is complete.
 */

import { buildOrgChart, resolveBracket, type BracketSide } from "@sf-fight-club/engine";
import {
  investorFloorSummarySchema,
  type BroadcastScript, type EntrantProfile, type FightReport, type MatchResolution,
  type OrgChart, type OrgNode, type OrgTitle,
} from "@sf-fight-club/schemas";
import { z } from "zod";

import type { ArenaScreenProps, CrewMember } from "../arena/types.js";
import { computeFixedOdds, computePool, isValidStake, settleHostBets, STARTING_WALLET } from "../bets/odds.js";
import type { FighterCardProps } from "../cards/types.js";
import type { TowerEntrant, TowerMatch, TowerScreenProps } from "../tower/types.js";
import { bundleMatchSchema, type BundleMatch } from "./demo-bundle.js";
import { slotOf, type Tournament, type TournamentSlot } from "./hn-tournament.js";
import { debateTurnSchema, panelResponseSchema, type DebateTurn, type InvestorPanel } from "../investors/contracts.js";

const floorStateSchema = panelResponseSchema.extend({
  openingPick: z.enum(["A", "B"]).optional(),
});
const matchDebateSchema = z.strictObject({
  floor: floorStateSchema.optional(),
  importedFloor: investorFloorSummarySchema.optional(),
  turns: z.array(debateTurnSchema),
  foldedToSharks: z.boolean(),
});
type MatchDebate = z.infer<typeof matchDebateSchema>;
const freshDebate = (): MatchDebate => ({ turns: [], foldedToSharks: false });

export type AppMatchStatus = "scheduled" | "betting_open" | "locked" | "live" | "complete";

export const APP_MATCH_STATUSES = [
  "scheduled",
  "betting_open",
  "locked",
  "live",
  "complete",
] as const satisfies readonly AppMatchStatus[];

export interface BetRecord {
  id: string;
  matchId: string;
  entrantId: string;
  stake: number;
}

export interface HostPick {
  entrantId: string;
  reason: string;
}

export const HOST_REASON_LIMIT = 180;

export interface AppState {
  version: 2;
  statuses: Record<string, AppMatchStatus>;
  /** Installed results, keyed by bracket slot match id. Empty until a bout is computed or imported. */
  results: Record<string, BundleMatch>;
  bets: BetRecord[];
  hostPicks: Record<string, HostPick>;
  payouts: Record<string, number>;
  wallet: number;
  completedOrder: string[];
  turnsSeen: Record<string, number>;
  nextBetId: number;
  debates: Record<string, MatchDebate>;
}

export interface ImportedEntry {
  matchId: string;
  result: unknown;
  floor?: MatchDebate["importedFloor"];
}

export type AppAction =
  | { type: "open_betting"; matchId: string }
  | ({ type: "set_host_pick"; matchId: string } & HostPick)
  | { type: "place_bet"; matchId: string; entrantId: string; stake: number }
  | { type: "ring_bell"; matchId: string }
  | { type: "finish"; matchId: string }
  | { type: "mark_turn"; matchId: string; turn: number }
  | { type: "install_result"; matchId: string; result: unknown }
  | { type: "import_results"; entries: readonly ImportedEntry[] }
  | { type: "reveal_floor"; matchId: string; panel: InvestorPanel; openingPick?: "A" | "B" }
  | { type: "record_rebuttal"; matchId: string; turn: DebateTurn; summary: InvestorPanel["summary"] }
  | { type: "flip_host_call"; matchId: string }
  | { type: "reset" };

/** Bracket slot key, for resolving winner_of sides. */
function slotKey(roundIndex: number, slotIndex: number): string {
  return `r${roundIndex}s${slotIndex}`;
}

export function resultOf(state: AppState, matchId: string): BundleMatch | null {
  return Object.hasOwn(state.results, matchId) ? state.results[matchId] ?? null : null;
}

/** Winners of store-complete matches, keyed by bracket slot. */
export function winnerMapOf(state: AppState): Map<string, string> {
  const winners = new Map<string, string>();
  for (const result of Object.values(state.results)) {
    if (state.statuses[result.matchId] === "complete") {
      winners.set(slotKey(result.roundIndex, result.slotIndex), result.winnerId);
    }
  }
  return winners;
}

function sideResolvesTo(side: BracketSide, winners: Map<string, string>): string | null {
  switch (side.kind) {
    case "fighter":
      return side.id;
    case "bye":
      return null;
    case "winner_of":
      return winners.get(slotKey(side.roundIndex, side.slotIndex)) ?? null;
  }
}

/** Entrant ids for each side, or null while a feeder is unplayed. */
export function sidesOf(
  state: AppState,
  tournament: Tournament,
  matchId: string,
): { a: string | null; b: string | null } {
  const slot = slotOf(tournament, matchId);
  if (!slot) return { a: null, b: null };
  const winners = winnerMapOf(state);
  return { a: sideResolvesTo(slot.a, winners), b: sideResolvesTo(slot.b, winners) };
}

/** A match is available once both feeders are complete (openers always are). */
export function isAvailable(state: AppState, tournament: Tournament, matchId: string): boolean {
  const slot = slotOf(tournament, matchId);
  if (!slot) return false;
  if (slot.roundIndex === 0) return true;
  const { a, b } = sidesOf(state, tournament, matchId);
  return a !== null && b !== null;
}

/**
 * A result is only accepted for its own bracket slot, with the two sides the
 * bracket resolves to and a winner that agrees with the resolution.
 */
function parseResult(
  slot: TournamentSlot,
  raw: unknown,
  sides: { a: string | null; b: string | null },
): BundleMatch | null {
  const parsed = bundleMatchSchema.safeParse(raw);
  if (!parsed.success) return null;
  const result = parsed.data;
  if (result.matchId !== slot.matchId || result.script.matchId !== slot.matchId) return null;
  if (result.roundIndex !== slot.roundIndex || result.slotIndex !== slot.slotIndex) return null;
  if (!sides.a || !sides.b) return null;
  if (result.entrantA !== sides.a || result.entrantB !== sides.b) return null;
  if (result.winnerId !== (result.resolution.winner === "A" ? sides.a : sides.b)) return null;
  return result;
}

export function initialAppState(tournament: Tournament): AppState {
  const statuses: Record<string, AppMatchStatus> = {};
  for (const slot of tournament.slots) {
    statuses[slot.matchId] = slot.roundIndex === 0 ? "betting_open" : "scheduled";
  }
  return {
    version: 2,
    statuses,
    results: {},
    bets: [],
    hostPicks: {},
    payouts: {},
    wallet: STARTING_WALLET,
    completedOrder: [],
    turnsSeen: {},
    nextBetId: 1,
    debates: {},
  };
}

/**
 * Pure reducer. The tournament is read-only context: validation (known slot,
 * known side, affordable stake) and settlement both read from it.
 */
export function reduceAppState(state: AppState, action: AppAction, tournament: Tournament): AppState {
  switch (action.type) {
    case "reset": {
      return initialAppState(tournament);
    }
    case "install_result": {
      // Bets are locked before compute: a result can only land on a locked slot.
      if (state.statuses[action.matchId] !== "locked") return state;
      const slot = slotOf(tournament, action.matchId);
      if (!slot || state.results[action.matchId]) return state;
      const result = parseResult(slot, action.result, sidesOf(state, tournament, action.matchId));
      if (!result) return state;
      return {
        ...state,
        results: { ...state.results, [action.matchId]: result },
        statuses: { ...state.statuses, [action.matchId]: "live" },
      };
    }
    case "import_results": {
      // Recorded runs arrive in round order: a later slot validates against the
      // winners the import itself declares, not against what has aired so far.
      const winners = winnerMapOf(state);
      const results = { ...state.results };
      const statuses = { ...state.statuses };
      const debates = { ...state.debates };
      let changed = false;
      const ordered = [...action.entries].sort((x, y) => {
        const sx = slotOf(tournament, x.matchId);
        const sy = slotOf(tournament, y.matchId);
        return (sx?.roundIndex ?? 0) - (sy?.roundIndex ?? 0) || (sx?.slotIndex ?? 0) - (sy?.slotIndex ?? 0);
      });
      for (const entry of ordered) {
        const slot = slotOf(tournament, entry.matchId);
        if (!slot || results[entry.matchId]) continue;
        const status = statuses[entry.matchId];
        if (status !== "scheduled" && status !== "betting_open") continue;
        const result = parseResult(slot, entry.result, {
          a: sideResolvesTo(slot.a, winners),
          b: sideResolvesTo(slot.b, winners),
        });
        if (!result) continue;
        results[entry.matchId] = result;
        winners.set(slotKey(slot.roundIndex, slot.slotIndex), result.winnerId);
        // The bout is already computed, so the card is locked: nobody bets on a
        // result that exists, and a later round still waits for its feeders to air.
        statuses[entry.matchId] = "locked";
        if (entry.floor) {
          debates[entry.matchId] = { ...(debates[entry.matchId] ?? freshDebate()), importedFloor: entry.floor };
        }
        changed = true;
      }
      return changed ? { ...state, results, statuses, debates } : state;
    }
    case "reveal_floor": {
      if (state.statuses[action.matchId] !== "betting_open" || action.panel.summary.matchId !== action.matchId) return state;
      const previous = state.debates[action.matchId] ?? freshDebate();
      return {
        ...state,
        debates: { ...state.debates, [action.matchId]: {
          ...previous, floor: { ...action.panel, openingPick: previous.floor?.openingPick ?? action.openingPick },
        } },
      };
    }
    case "record_rebuttal": {
      if (state.statuses[action.matchId] !== "betting_open") return state;
      const debate = state.debates[action.matchId];
      if (debate?.floor?.summary !== action.summary || !debate.floor.summary.spotlightIds.includes(action.turn.response.investorId)) return state;
      return {
        ...state,
        debates: { ...state.debates, [action.matchId]: { ...debate, turns: [...debate.turns, action.turn] } },
      };
    }
    case "flip_host_call": {
      if (state.statuses[action.matchId] !== "betting_open") return state;
      const debate = state.debates[action.matchId];
      const pick = state.hostPicks[action.matchId];
      const { a, b } = sidesOf(state, tournament, action.matchId);
      if (!debate?.floor || !pick || !a || !b) return state;
      const entrantId = pick.entrantId === a ? b : a;
      return {
        ...state,
        hostPicks: { ...state.hostPicks, [action.matchId]: { entrantId, reason: "" } },
        debates: { ...state.debates, [action.matchId]: { ...debate, foldedToSharks: true } },
      };
    }
    case "open_betting": {
      if (state.statuses[action.matchId] !== "scheduled") return state;
      if (!isAvailable(state, tournament, action.matchId)) return state;
      return {
        ...state,
        statuses: { ...state.statuses, [action.matchId]: "betting_open" },
      };
    }
    case "set_host_pick": {
      if (state.statuses[action.matchId] !== "betting_open") return state;
      const sides = sidesOf(state, tournament, action.matchId);
      if (action.entrantId !== sides.a && action.entrantId !== sides.b) return state;
      const pick = { entrantId: action.entrantId, reason: action.reason.trim().slice(0, HOST_REASON_LIMIT) };
      return { ...state, hostPicks: { ...state.hostPicks, [action.matchId]: pick } };
    }
    case "place_bet": {
      if (state.statuses[action.matchId] !== "betting_open") return state;
      const sides = sidesOf(state, tournament, action.matchId);
      if (action.entrantId !== sides.a && action.entrantId !== sides.b) return state;
      if (!isValidStake(action.stake, state.wallet)) return state;
      const bet: BetRecord = {
        id: `bet-${state.nextBetId}`,
        matchId: action.matchId,
        entrantId: action.entrantId,
        stake: action.stake,
      };
      const pick = state.hostPicks[action.matchId];
      return {
        ...state,
        hostPicks: pick?.entrantId === action.entrantId
          ? state.hostPicks
          : { ...state.hostPicks, [action.matchId]: { entrantId: action.entrantId, reason: "" } },
        wallet: state.wallet - action.stake,
        bets: [...state.bets, bet],
        nextBetId: state.nextBetId + 1,
      };
    }
    case "ring_bell": {
      const status = state.statuses[action.matchId];
      if (status === "betting_open") {
        return {
          ...state,
          statuses: { ...state.statuses, [action.matchId]: "locked" },
        };
      }
      if (status === "locked" && resultOf(state, action.matchId) && isAvailable(state, tournament, action.matchId)) {
        return {
          ...state,
          statuses: { ...state.statuses, [action.matchId]: "live" },
        };
      }
      return state;
    }
    case "mark_turn": {
      if (state.statuses[action.matchId] !== "live") return state;
      const seen = state.turnsSeen[action.matchId] ?? 0;
      if (action.turn <= seen) return state;
      return { ...state, turnsSeen: { ...state.turnsSeen, [action.matchId]: action.turn } };
    }
    case "finish": {
      if (state.statuses[action.matchId] !== "live") return state;
      const match = resultOf(state, action.matchId);
      if (!match) return state;
      const totalPaid = payoutOf(state.bets, tournament, match);
      return {
        ...state,
        wallet: state.wallet + totalPaid,
        payouts: { ...state.payouts, [action.matchId]: totalPaid },
        statuses: { ...state.statuses, [action.matchId]: "complete" },
        completedOrder: [...state.completedOrder, action.matchId],
      };
    }
    default: {
      const _exhaustive: never = action;
      return _exhaustive;
    }
  }
}

// ---------------------------------------------------------------------------
// Org chart: resolveBracket + buildOrgChart over complete matches only.
// ---------------------------------------------------------------------------

export interface OrgCharts {
  chart: OrgChart;
  /** Chart before the latest completion. Undefined until a match completes. */
  previousChart?: OrgChart;
}

function completedSlots(state: AppState, ids: readonly string[]) {
  return ids.flatMap((id) => {
    const result = resultOf(state, id);
    return result
      ? [{ roundIndex: result.roundIndex, slotIndex: result.slotIndex, winnerId: result.winnerId, status: "complete" as const }]
      : [];
  });
}

/** Org chart over complete matches only; sealed/live matches never count. */
export function selectOrgCharts(state: AppState, tournament: Tournament): OrgCharts {
  const chart = buildOrgChart({
    bracket: tournament.bracket,
    resolutions: resolveBracket({ bracket: tournament.bracket, results: completedSlots(state, state.completedOrder) }),
  });
  if (state.completedOrder.length === 0) return { chart };
  const previousChart = buildOrgChart({
    bracket: tournament.bracket,
    resolutions: resolveBracket({
      bracket: tournament.bracket,
      results: completedSlots(state, state.completedOrder.slice(0, -1)),
    }),
  });
  return { chart, previousChart };
}

/** Org chart with one match left out, for a result page's "before" title. */
export function selectOrgChartBefore(
  state: AppState,
  tournament: Tournament,
  matchId: string,
): OrgChart {
  const completed = state.completedOrder.filter((id) => id !== matchId);
  return buildOrgChart({
    bracket: tournament.bracket,
    resolutions: resolveBracket({ bracket: tournament.bracket, results: completedSlots(state, completed) }),
  });
}

function findNode(roots: readonly OrgNode[], entrantId: string): OrgNode | null {
  for (const root of roots) {
    if (root.entrantId === entrantId) return root;
    const found = findNode(root.reports, entrantId);
    if (found) return found;
  }
  return null;
}

export function titleOf(chart: OrgChart, entrantId: string): OrgTitle {
  return findNode(chart.roots, entrantId)?.title ?? "Director";
}

export function headcountOf(chart: OrgChart, entrantId: string): number {
  return findNode(chart.roots, entrantId)?.headcount ?? 1;
}

// ---------------------------------------------------------------------------
// Crew: founders plus every absorbed crew (spec 09 section 4.5).
// ---------------------------------------------------------------------------

function foundersOf(profile: EntrantProfile, entrantId: string): CrewMember[] {
  return profile.founders.map((founder) => ({
    handle: founder.xHandle ?? founder.hnUser ?? founder.name,
    name: founder.name,
    from: entrantId,
  }));
}

/**
 * A fighter's own founders plus the founders of every entrant in its org
 * subtree. It reads the chart, which only knows complete matches, so a crew
 * never reveals a result that has not aired.
 */
export function crewOf(input: { tournament: Tournament; chart: OrgChart; entrantId: string }): CrewMember[] {
  const { tournament, chart, entrantId } = input;
  const ids: string[] = [];
  const collect = (node: OrgNode): void => {
    ids.push(node.entrantId);
    for (const report of node.reports) collect(report);
  };
  const node = findNode(chart.roots, entrantId);
  if (node) collect(node);
  else ids.push(entrantId);
  const crew: CrewMember[] = [];
  for (const id of ids) {
    const profile = tournament.profiles[id];
    if (profile) crew.push(...foundersOf(profile, id));
  }
  return crew;
}

// ---------------------------------------------------------------------------
// Prop selectors: build the committed screen props from state + tournament.
// ---------------------------------------------------------------------------

function towerEntrants(tournament: Tournament): Record<string, TowerEntrant> {
  const out: Record<string, TowerEntrant> = {};
  for (const entrant of tournament.entrants) {
    out[entrant.id] = {
      entrantId: entrant.id,
      name: entrant.name,
      spriteSeed: entrant.spriteSeed,
      category: entrant.category,
      oneLiner: entrant.oneLiner,
      clout: entrant.cloutScore,
      cloutTier: entrant.cloutTier,
    };
  }
  return out;
}

function towerMatches(state: AppState, tournament: Tournament): TowerMatch[] {
  return tournament.slots.map((slot) => {
    const sides = sidesOf(state, tournament, slot.matchId);
    return {
      matchId: slot.matchId,
      roundIndex: slot.roundIndex,
      slotIndex: slot.slotIndex,
      a: sides.a,
      b: sides.b,
      status: state.statuses[slot.matchId] ?? "scheduled",
    };
  });
}

export function selectTowerProps(
  state: AppState,
  tournament: Tournament,
  handlers: Pick<TowerScreenProps, "onOpenMatch" | "onOpenCard">,
): TowerScreenProps {
  const { chart, previousChart } = selectOrgCharts(state, tournament);
  return {
    chart,
    previousChart,
    entrants: towerEntrants(tournament),
    matches: towerMatches(state, tournament),
    onOpenMatch: handlers.onOpenMatch,
    onOpenCard: handlers.onOpenCard,
  };
}

export interface ArenaView {
  sealed: boolean;
  props: ArenaScreenProps | null;
}

/**
 * Arena props. The script is sealed until the match is live: before the
 * second bell this returns sealed with no props, so no winner text exists.
 */
export function selectArena(state: AppState, tournament: Tournament, matchId: string): ArenaView {
  const status = state.statuses[matchId];
  const match = resultOf(state, matchId);
  if (!match || (status !== "live" && status !== "complete")) {
    return { sealed: true, props: null };
  }
  const { chart } = selectOrgCharts(state, tournament);
  const toFighter = (entrantId: string, slot: "A" | "B"): ArenaScreenProps["fighters"][typeof slot] => {
    const publicFighter = match.fighters[slot];
    const entrant = tournament.entrants.find((e) => e.id === entrantId);
    return {
      entrantId,
      name: publicFighter.name,
      seed: publicFighter.seed,
      tier: publicFighter.tier,
      spriteSeed: publicFighter.spriteSeed,
      category: publicFighter.category,
      title: titleOf(chart, entrantId),
      clout: entrant?.cloutScore ?? 0,
      crew: crewOf({ tournament, chart, entrantId }),
    };
  };
  return {
    sealed: false,
    props: {
      script: match.script,
      fighters: { A: toFighter(match.entrantA, "A"), B: toFighter(match.entrantB, "B") },
      autoplay: status === "live",
      initialSpeed: 1,
      mediaStatus: status,
      resultHash: status === "complete" ? match.resultHash : undefined,
    },
  };
}

export function selectFighterCard(
  state: AppState,
  tournament: Tournament,
  entrantId: string,
): FighterCardProps | null {
  const towerEntrant = towerEntrants(tournament)[entrantId];
  const profile = tournament.profiles[entrantId];
  const seedEntry = tournament.bracket.entrants.find((e) => e.id === entrantId);
  const tierEntry = tournament.entrants.find((e) => e.id === entrantId);
  if (!towerEntrant || !profile || !seedEntry || !tierEntry) return null;
  const { chart } = selectOrgCharts(state, tournament);
  return {
    entrant: towerEntrant,
    profile,
    title: titleOf(chart, entrantId),
    headcount: headcountOf(chart, entrantId),
    seed: seedEntry.seed,
    tier: tierEntry.tier,
    buildHash: tournament.buildHash,
  };
}

function payoutOf(bets: readonly BetRecord[], tournament: Tournament, match: BundleMatch): number {
  const a = tournament.entrants.find((entrant) => entrant.id === match.entrantA);
  const b = tournament.entrants.find((entrant) => entrant.id === match.entrantB);
  if (!a || !b) return 0;
  // Solo host anchor mode: the host bets the house line, so the quoted odds are the paid odds.
  return settleHostBets(
    bets.filter((bet) => bet.matchId === match.matchId),
    match.winnerId,
    match.entrantA,
    match.entrantB,
    a.weighinTotal,
    b.weighinTotal,
  ).reduce((sum, payout) => sum + payout, 0);
}

function completedMatches(state: AppState): BundleMatch[] {
  return Object.values(state.results).filter(({ matchId }) => state.statuses[matchId] === "complete");
}

export function selectSharkRecord(state: AppState) {
  const record = {
    host: { wins: 0, calls: 0, simulated: 0 },
    floor: { wins: 0, calls: 0, simulated: 0 },
    spotlight: { wins: 0, calls: 0, simulated: 0 },
  };
  const score = (entry: typeof record.host, correct: boolean, simulated: boolean) => {
    entry.calls += 1;
    if (correct) entry.wins += 1;
    if (simulated) entry.simulated += 1;
  };
  for (const match of completedMatches(state)) {
    const debate = state.debates[match.matchId];
    const floor = debate?.floor?.summary ?? debate?.importedFloor;
    const winner = match.winnerId === match.entrantA ? "A" : "B";
    const host = state.hostPicks[match.matchId];
    if (host) score(record.host, host.entrantId === match.winnerId, false);
    if (!floor) continue;
    // A floor revealed without a live provider is a simulated panel, and the
    // season record says so rather than passing it off as agent calls.
    const simulated = Boolean(debate?.floor) && debate?.floor?.mode !== "live";
    if (floor.votesA !== floor.votesB) score(record.floor, (floor.votesA > floor.votesB ? "A" : "B") === winner, simulated);
    for (const evaluation of floor.evaluations) {
      if (floor.spotlightIds.includes(evaluation.investorId)) score(record.spotlight, evaluation.pick === winner, simulated);
    }
  }
  return record;
}

export function selectSeasonRecord(state: AppState) {
  const record = { wins: 0, losses: 0, netProfit: 0 };
  for (const match of completedMatches(state)) {
    const bets = state.bets.filter((bet) => bet.matchId === match.matchId);
    const called = state.hostPicks[match.matchId]?.entrantId ?? bets.at(-1)?.entrantId;
    if (called === match.winnerId) record.wins += 1;
    else if (called) record.losses += 1;
    record.netProfit += (state.payouts[match.matchId] ?? 0) - bets.reduce((sum, bet) => sum + bet.stake, 0);
  }
  return record;
}

export interface MatchOdds {
  poolA: number;
  poolB: number;
  poolTotal: number;
  oddsA: number;
  oddsB: number;
  stakesA: number;
  stakesB: number;
}

export interface MatchView {
  matchId: string;
  status: AppMatchStatus;
  available: boolean;
  roundIndex: number;
  aId: string | null;
  bId: string | null;
  aName: string | null;
  bName: string | null;
  /** True once a result is installed, sealed until live. */
  hasResult: boolean;
  /** Sealed until live. */
  script: BroadcastScript | null;
  /** Sealed until complete. */
  resolution: MatchResolution | null;
  /** Sealed until complete. */
  report: FightReport | null;
  winnerId: string | null;
  odds: MatchOdds | null;
  myBets: BetRecord[];
  hostPick: HostPick | null;
  payout: number | null;
  wallet: number;
  canBet: boolean;
}

function nameOf(tournament: Tournament, id: string | null): string | null {
  return id ? tournament.entrants.find((entrant) => entrant.id === id)?.name ?? null : null;
}

/** Everything the match page needs. Results pass through sealing. */
export function selectMatchView(state: AppState, tournament: Tournament, matchId: string): MatchView | null {
  const status = state.statuses[matchId];
  const slot = slotOf(tournament, matchId);
  if (!status || !slot) return null;
  const match = resultOf(state, matchId);
  const sides = sidesOf(state, tournament, matchId);
  let odds: MatchOdds | null = null;
  if (sides.a && sides.b) {
    const entrantA = tournament.entrants.find((e) => e.id === sides.a);
    const entrantB = tournament.entrants.find((e) => e.id === sides.b);
    if (entrantA && entrantB) {
      let stakesA = 0;
      let stakesB = 0;
      for (const bet of state.bets) {
        if (bet.matchId !== matchId) continue;
        if (bet.entrantId === sides.a) stakesA += bet.stake;
        else if (bet.entrantId === sides.b) stakesB += bet.stake;
      }
      const pool = computePool(stakesA, stakesB, entrantA.weighinTotal, entrantB.weighinTotal);
      odds = { ...pool, ...computeFixedOdds(entrantA.weighinTotal, entrantB.weighinTotal), stakesA, stakesB };
    }
  }
  return {
    matchId,
    status,
    available: isAvailable(state, tournament, matchId),
    roundIndex: slot.roundIndex,
    aId: sides.a,
    bId: sides.b,
    aName: nameOf(tournament, sides.a),
    bName: nameOf(tournament, sides.b),
    hasResult: match !== null,
    script: status === "live" || status === "complete" ? match?.script ?? null : null,
    resolution: status === "complete" ? match?.resolution ?? null : null,
    report: status === "complete" ? match?.report ?? null : null,
    winnerId: status === "complete" ? match?.winnerId ?? null : null,
    odds,
    myBets: state.bets.filter((b) => b.matchId === matchId),
    hostPick: state.hostPicks[matchId] ?? null,
    payout: status === "complete" ? (state.payouts[matchId] ?? 0) : null,
    wallet: state.wallet,
    canBet: status === "betting_open",
  };
}

export interface FilmView {
  matchId: string;
  status: AppMatchStatus;
  sealed: boolean;
  aName: string | null;
  bName: string | null;
  corners: { left: "A" | "B"; right: "A" | "B" } | null;
  script: BroadcastScript | null;
  resolution: MatchResolution | null;
  report: FightReport | null;
  /** Scorecard, shots, evidence locker and tiebreak. Sealed until complete. */
  film: BundleMatch["film"] | null;
}

/** Film room: sealed until the match is complete. */
export function selectFilm(state: AppState, tournament: Tournament, matchId: string): FilmView | null {
  const status = state.statuses[matchId];
  if (!status || !slotOf(tournament, matchId)) return null;
  const match = resultOf(state, matchId);
  const sealed = status !== "complete" || !match;
  const sides = sidesOf(state, tournament, matchId);
  return {
    matchId,
    status,
    sealed,
    aName: sealed ? nameOf(tournament, sides.a) : match.fighters.A.name,
    bName: sealed ? nameOf(tournament, sides.b) : match.fighters.B.name,
    corners: sealed ? null : match.corners,
    script: sealed ? null : match.script,
    resolution: sealed ? null : match.resolution,
    report: sealed ? null : match.report,
    film: sealed ? null : match.film,
  };
}

// ---------------------------------------------------------------------------
// Persistence: versioned localStorage key, validated on load.
// ---------------------------------------------------------------------------

export const STORAGE_KEY = "sf-fight-club/web:v2";

const appStateSchema = z.strictObject({
  version: z.literal(2),
  statuses: z.record(z.string().min(1), z.enum(APP_MATCH_STATUSES)),
  results: z.record(z.string().min(1), bundleMatchSchema).default({}),
  bets: z.array(
    z.strictObject({
      id: z.string().min(1),
      matchId: z.string().min(1),
      entrantId: z.string().min(1),
      stake: z.number().int().positive(),
    }),
  ),
  hostPicks: z.record(
    z.string().min(1),
    z.strictObject({ entrantId: z.string().min(1), reason: z.string().max(HOST_REASON_LIMIT) }),
  ).default({}),
  payouts: z.record(z.string().min(1), z.number().int().min(0)).optional(),
  wallet: z.number().int().min(0),
  completedOrder: z.array(z.string().min(1)),
  turnsSeen: z.record(z.string().min(1), z.number().int().min(0)),
  nextBetId: z.number().int().positive(),
  debates: z.record(z.string().min(1), matchDebateSchema).default({}),
});

export type PersistedState = z.infer<typeof appStateSchema>;

function storage(): Storage | null {
  if (typeof window === "undefined" || !("localStorage" in window)) return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** Load persisted state. Corrupt or foreign data returns null (fresh start). */
export function loadPersistedState(tournament: Tournament): AppState | null {
  const store = storage();
  if (!store) return null;
  let raw: string | null;
  try {
    raw = store.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
  const parsedState = appStateSchema.safeParse(parsed);
  if (!parsedState.success) return null;
  const data = parsedState.data;
  const fresh = initialAppState(tournament);
  const slotIds = new Set(tournament.slots.map((slot) => slot.matchId));

  const statuses = { ...fresh.statuses };
  for (const [matchId, status] of Object.entries(data.statuses)) {
    if (slotIds.has(matchId)) statuses[matchId] = status;
  }

  // Results are re-validated against the bracket, in round order, so a stale or
  // tampered store can never show a winner the bracket does not resolve to.
  // A result that has not aired yet (an imported bout waiting for its feeders)
  // still validates against the winners the stored chain declares; it stays
  // sealed because every public selector reads complete matches only.
  const results: Record<string, BundleMatch> = {};
  const winners = new Map<string, string>();
  const ordered = Object.values(data.results).sort((x, y) => x.roundIndex - y.roundIndex || x.slotIndex - y.slotIndex);
  for (const candidate of ordered) {
    const slot = slotOf(tournament, candidate.matchId);
    if (!slot || results[candidate.matchId]) continue;
    const result = parseResult(slot, candidate, {
      a: sideResolvesTo(slot.a, winners),
      b: sideResolvesTo(slot.b, winners),
    });
    if (!result) continue;
    results[candidate.matchId] = result;
    winners.set(slotKey(slot.roundIndex, slot.slotIndex), result.winnerId);
  }
  // A slot without a result can never be live or final.
  for (const [matchId, status] of Object.entries(statuses)) {
    if (!results[matchId] && (status === "live" || status === "complete")) statuses[matchId] = "locked";
  }

  const bets = data.bets.filter((bet) => slotIds.has(bet.matchId));
  const hostPicks: Record<string, HostPick> = {};
  for (const slot of tournament.slots) {
    const pick = Object.hasOwn(data.hostPicks, slot.matchId) ? data.hostPicks[slot.matchId] : undefined;
    if (!pick) continue;
    const sides = sidesOf({ ...fresh, statuses, results }, tournament, slot.matchId);
    if (pick.entrantId === sides.a || pick.entrantId === sides.b) hostPicks[slot.matchId] = pick;
  }
  const payouts = Object.fromEntries(
    Object.values(results)
      .filter((match) => statuses[match.matchId] === "complete")
      .map((match) => [
        match.matchId,
        data.payouts?.[match.matchId] ?? payoutOf(bets, tournament, match),
      ]),
  );

  return {
    version: 2,
    statuses,
    results,
    bets,
    hostPicks,
    payouts,
    wallet: data.wallet,
    completedOrder: data.completedOrder.filter((id) => statuses[id] === "complete" && Boolean(results[id])),
    turnsSeen: Object.fromEntries(Object.entries(data.turnsSeen).filter(([id]) => slotIds.has(id))),
    nextBetId: data.nextBetId,
    debates: Object.fromEntries(Object.entries(data.debates).filter(([id]) => slotIds.has(id))),
  };
}

export function savePersistedState(state: AppState): void {
  const store = storage();
  if (!store) return;
  try {
    const payload: PersistedState = {
      version: 2,
      statuses: state.statuses,
      results: state.results,
      bets: state.bets,
      hostPicks: state.hostPicks,
      payouts: state.payouts,
      wallet: state.wallet,
      completedOrder: state.completedOrder,
      turnsSeen: state.turnsSeen,
      nextBetId: state.nextBetId,
      debates: state.debates,
    };
    store.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Private mode, or a full quota on a long season, can refuse storage. The
    // session still works in memory.
  }
}

export function clearPersistedState(): void {
  const store = storage();
  if (!store) return;
  try {
    store.removeItem(STORAGE_KEY);
  } catch {
    // Ignore: in-memory state is already fresh.
  }
}

/** ?reset=1 anywhere in the query string requests a fresh tournament. */
export function resetRequested(search: string): boolean {
  try {
    return new URLSearchParams(search).get("reset") === "1";
  } catch {
    return false;
  }
}
