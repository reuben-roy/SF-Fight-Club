/**
 * Match page composition: the pre-fight tale of the tape and the result
 * screen. The fight itself stays in the arena screen registry.
 */

import type { ReactElement } from "react";
import { Link } from "react-router-dom";

import type { MatchResolution } from "@sf-fight-club/schemas";

import type { Corner } from "../art/palette.js";
import { BetSlip, BetSettlement, type BetSettlementProps } from "../bets/index.js";
import type { MatchView, selectSeasonRecord, selectSharkRecord } from "../data/store.js";
import {
  Button,
  CloutMeter,
  Stamp,
  TitleBadge,
  classNames,
  type CloutTier,
  type OrgTitle,
  type StampTone,
} from "../styles/components.js";
import { BOUT_ROUNDS, boutRoundStakes } from "./bout-anatomy.js";
import { InvestorFloor } from "../investors/InvestorFloor.js";
import { Confetti, MascotFigure } from "./visuals.js";

export interface MatchSide {
  entrantId: string;
  name: string;
  seed: number;
  tier: string;
  spriteSeed: string;
  category: string;
  clout: number;
  cloutTier: CloutTier;
  oneLiner: string;
  customer: string;
  useCase: string;
  title: OrgTitle;
  headcount: number;
  founders: readonly string[];
  corner: Corner;
}

const pitches: Record<string, string> = {
  kanly: "Japanese learners practise kanji by breaking characters into familiar parts. Free, with no account.",
  pryzmera: "Engineers pan and zoom huge blueprints in a Windows PDF viewer. A trial leads to a paid license.",
  gomodel: "Engineering teams connect many AI services through one gateway and can pay for company controls.",
  hyscribe: "WordPress operators can run existing sites on a new server without moving their content.",
  archlang: "Designers type out rooms and dimensions to generate precise floor plans.",
  misa77: "Engineers compress files once so games and databases can unpack them faster.",
  draftmux: "Developers edit AI-written updates and preview them before sharing with their team.",
  device: "Musicians record and mix a song in a free desktop studio with built-in instruments.",
};

function matchupQuestion(a: MatchSide, b: MatchSide) {
  const questions: Record<string,string> = {
    "kanly/pryzmera": "Would you back a free daily lesson or a $60 PDF reader?",
    "draftmux/device": "Which free tool would you miss more tomorrow — your writing editor or your recording studio?",
    "archlang/misa77": "Which is worth switching tools for — faster file loading or floor plans you can edit as text?",
    "gomodel/hyscribe": "What would you trust a new company to run first — your AI traffic or your website?",
  };
  return questions[[a.entrantId,b.entrantId].sort().join("/")] ?? `Who could win a paying customer sooner — ${a.name} or ${b.name}?`;
}

function FighterSide({ side, onOpenCard }: { side: MatchSide; onOpenCard?: (entrantId: string) => void }): ReactElement {
  const right = side.corner === "right";
  return (
    <div className={classNames("sfc-fighter", right && "sfc-fighter--right", `sfc-corner--${side.corner}`)}>
      <div className="sfc-fighter__stage">
        <MascotFigure
          spriteSeed={side.spriteSeed}
          category={side.category}
          corner={side.corner}
          facing={right ? -1 : 1}
          size={132}
          alt={`${side.name} mascot`}
        />
      </div>
      <h2 className="sfc-fighter__name">{side.name}</h2>
      <p className="sfc-fighter__line">{pitches[side.entrantId] ?? side.oneLiner}</p>
      <details className="sfc-brief"><summary>Full brief</summary>
      <div className="sfc-fighter__meta">
        <span className="sfc-fighter__seed">Seed {side.seed}</span>
        <span className="sfc-fighter__seed">Tier {side.tier}</span>
        <TitleBadge title={side.title} headcount={side.headcount} />
      </div>
      <CloutMeter score={side.clout} tier={side.cloutTier} />
      <p className="sfc-fighter__line">{side.oneLiner}</p>
      <p className="sfc-fighter__line"><strong>Customer</strong> · {side.customer}</p>
      <p className="sfc-fighter__line"><strong>Use case</strong> · {side.useCase}</p>
      <p className="sfc-fighter__founders">
        Founders: {side.founders.length > 0 ? side.founders.join(", ") : "undisclosed"}
      </p>
      </details>
      {onOpenCard ? <Button size="sm" onClick={() => onOpenCard(side.entrantId)}>Fighter card</Button> : null}
    </div>
  );
}

export interface MatchPreFightProps {
  view: MatchView;
  a: MatchSide;
  b: MatchSide;
  roundLabel: string;
  onOpenCard?: (entrantId: string) => void;
  compute?: { available: boolean; pending: boolean; error: string; progress?: string };
  onOpenBetting: () => void;
  onRingBell: () => void;
  onPick: (entrantId: string, reason: string) => void;
  onPlaceBet: (entrantId: string, stake: number) => void;
}

function TaleCompare({ a, b }: { a: MatchSide; b: MatchSide }): ReactElement {
  const rows: readonly { label: string; a: string; b: string }[] = [
    { label: "Seed", a: `#${a.seed}`, b: `#${b.seed}` },
    { label: "Tier", a: a.tier, b: b.tier },
    { label: "Clout", a: `${a.clout} · ${a.cloutTier}`, b: `${b.clout} · ${b.cloutTier}` },
    {
      label: "Org today",
      a: `${a.title} · runs ${a.headcount}`,
      b: `${b.title} · runs ${b.headcount}`,
    },
    { label: "Founders", a: `${a.founders.length}`, b: `${b.founders.length}` },
  ];
  return (
    <section className="sfc-tale-compare" aria-label="Head to head">
      <h2 className="sfc-tale-compare__title">Head to head</h2>
      <table className="sfc-tale-compare__table">
        <tbody>
          {rows.map((row) => (
            <tr key={row.label}>
              <td data-corner="a">{row.a}</td>
              <th scope="row">{row.label}</th>
              <td data-corner="b">{row.b}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="sfc-tale-compare__note">
        Clout, seed and tier are for show. They never touch a score — only the idea fights.
      </p>
    </section>
  );
}

function BoutAnatomy(): ReactElement {
  return (
    <section className="sfc-bout-anatomy" aria-label="Anatomy of this bout">
      <div className="sfc-section-head">
        <h2>Anatomy of this bout</h2>
        <span className="sfc-kicker">100 rubric points · 3 rounds · 9 criteria</span>
      </div>
      <div className="sfc-bout-anatomy__rounds">
        {BOUT_ROUNDS.map((round) => (
          <article className="sfc-bout-round" key={round.round} data-element={round.element}>
            <header>
              <span className="sfc-bout-round__tag">ROUND {round.round}</span>
              <h3>{round.name}</h3>
              <span className="sfc-bout-round__stakes">{boutRoundStakes(round)} PTS</span>
            </header>
            <p className="sfc-bout-round__tagline">{round.tagline}</p>
            <ul>
              {round.criteria.map((criterion) => (
                <li key={criterion.id}>
                  <span>
                    {criterion.label}
                    <em>{criterion.weapon}</em>
                  </span>
                  <strong>{criterion.weight}</strong>
                </li>
              ))}
            </ul>
          </article>
        ))}
      </div>
      <p className="sfc-bout-anatomy__identity">
        Decided by the weighted rubric gap. The final HP gap equals that gap, scaled for drama —
        every blow in the arena links back to one of these nine numbers.
      </p>
    </section>
  );
}

export function statusLabel(status: MatchView["status"]): string {
  switch (status) {
    case "scheduled":
      return "Scheduled";
    case "betting_open":
      return "Betting open";
    case "locked":
      return "Bets locked";
    case "live":
      return "Live";
    case "complete":
      return "Final";
    default: {
      const _exhaustive: never = status;
      return _exhaustive;
    }
  }
}

export function MatchPreFight({
  view,
  a,
  b,
  roundLabel,
  onOpenCard,
  onOpenBetting,
  onRingBell,
  onPick,
  onPlaceBet,
  compute,
}: MatchPreFightProps): ReactElement {
  const bettingOpen = view.status === "betting_open";
  const locked = view.status === "locked";
  const scheduled = view.status === "scheduled";

  return (
    <section className="sfc-match" data-theme="night" aria-label="Match">
      <div className="sfc-page sfc-match__inner">
        <div className="sfc-match__head">
          <p className="sfc-kicker">{roundLabel} · Tale of the tape</p>
          <p className="sfc-status">Status: {statusLabel(view.status)}</p>
        </div>

        <section className="sfc-episode" aria-label="Matchup thesis question">
          <h2>{matchupQuestion(a, b)}</h2>
        </section>

        <div className="sfc-tale">
          <FighterSide side={a} onOpenCard={onOpenCard} />
          <div className="sfc-vs" aria-hidden="true">
            <span className="sfc-vs__rule" />
            <span className="sfc-vs__mark">VS</span>
            <span className="sfc-vs__rule" />
          </div>
          <FighterSide side={b} onOpenCard={onOpenCard} />
        </div>

        <div className="sfc-match__grid">
          <BetSlip
            aId={a.entrantId}
            bId={b.entrantId}
            aName={a.name}
            bName={b.name}
            odds={view.odds}
            wallet={view.wallet}
            canBet={view.canBet}
            bets={view.myBets}
            hostPick={view.hostPick}
            onPick={onPick}
            onPlace={onPlaceBet}
          />

          <aside className="sfc-bell" aria-label="Ring the bell">
            <h2>Ring the bell</h2>
            {bettingOpen ? (
              <>
                <p className="sfc-bell__sub">The first bell locks the host pick and every wager.</p>
                <button type="button" className="sfc-bell__button" onClick={onRingBell}>
                  Ring the bell
                  <span className="sfc-sr">(lock bets)</span>
                </button>
              </>
            ) : null}
            {locked ? (
              <>
                <span className="sfc-bell__stamp">
                  <Stamp tone="red" size="lg">
                    BETS LOCKED
                  </Stamp>
                </span>
                <p className="sfc-bell__sub">{compute ? "Bets are locked. Compute the bout to open the arena." : "No more bets. The second bell starts the fight."}</p>
                {compute ? <>
                  <Button variant="hot" onClick={onRingBell} disabled={!compute.available || compute.pending}>
                    {compute.pending ? "Computing live bout…" : "Compute Live OpenCode Go Bout"}
                  </Button>
                  {compute.pending ? (
                    <p className="sfc-bell__sub" role="status">
                      {compute.progress ?? "Starting the agents…"} A full bout runs ~33–40 provider calls in parallel stages and typically takes 2 to 4 minutes.
                    </p>
                  ) : null}
                  {!compute.available ? <p>Live OpenCode Go is unavailable.</p> : null}
                  {compute.error ? <p role="alert">{compute.error}</p> : null}
                </> : <button type="button" className="sfc-bell__button" onClick={onRingBell}>
                  Ring the bell
                  <span className="sfc-sr">(start the fight)</span>
                </button>}
              </>
            ) : null}
            {scheduled ? (
              <>
                <p className="sfc-bell__sub">Betting has not opened for this fight yet.</p>
                <Button variant="hot" onClick={onOpenBetting}>
                  Open betting
                </Button>
              </>
            ) : null}
            <p className="sfc-bell__sub">Play money only. No cash value.</p>
          </aside>
        </div>
        <InvestorFloor view={view} a={a} b={b} onPlaceBet={onPlaceBet} />
        <details className="sfc-brief">
          <summary>Compare stats and scoring rules</summary>
          <TaleCompare a={a} b={b} />
          <BoutAnatomy />
        </details>
      </div>
    </section>
  );
}

export function outcomeStamp(resolution: MatchResolution): { tone: StampTone; label: string } {
  switch (resolution.outcome) {
    case "KO":
      return { tone: "red", label: "K.O." };
    case "DECISION":
      return resolution.decisionType === "majority"
        ? { tone: "blue", label: "DECISION · MAJORITY" }
        : { tone: "blue", label: "DECISION · UNANIMOUS" };
    case "SUDDEN_DEATH":
      return { tone: "sun", label: "SUDDEN DEATH" };
    case "BYE":
      return { tone: "good", label: "BYE" };
    case "WALKOVER":
      return { tone: "good", label: "WALKOVER" };
    default: {
      const _exhaustive: never = resolution.outcome;
      return _exhaustive;
    }
  }
}

export interface MatchResultProps {
  view: MatchView;
  winner: MatchSide;
  loser: MatchSide;
  oldTitle: OrgTitle;
  newTitle: OrgTitle;
  settlement: BetSettlementProps;
  season: ReturnType<typeof selectSeasonRecord>;
  sharkRecord: ReturnType<typeof selectSharkRecord>;
  foldedToSharks: boolean;
  onReplay?: () => void;
  nextMatch: { matchId: string; label: string } | null;
  roundLabel: string;
}

export function MatchResult({
  view,
  winner,
  loser,
  oldTitle,
  newTitle,
  settlement,
  season,
  sharkRecord,
  foldedToSharks,
  onReplay,
  nextMatch,
  roundLabel,
}: MatchResultProps): ReactElement {
  const resolution = view.resolution;
  const stamp = resolution ? outcomeStamp(resolution) : { tone: "red" as const, label: "RESULT" };
  return (
    <section className="sfc-result" data-theme="night" aria-label="Result">
      <div className="sfc-page sfc-result__inner">
        <div className="sfc-match__head">
          <p className="sfc-kicker">{roundLabel} · Result</p>
          <p className="sfc-status">Status: {statusLabel(view.status)}</p>
        </div>
        <div className="sfc-result__banner">
          <Stamp tone={stamp.tone} size="lg">
            {stamp.label}
          </Stamp>
          {resolution?.perfect ? (
            <Stamp tone="good" size="lg">
              PERFECT
            </Stamp>
          ) : null}
        </div>
        <h1 className="sfc-result__win">{winner.name} wins</h1>
        <p className="sfc-result__acquires">
          {winner.name} acquires {loser.name}
        </p>
        <div className="sfc-result__titles">
          <span>{winner.name}</span>
          <TitleBadge title={oldTitle} />
          <span aria-hidden="true">→</span>
          <span className="sfc-sr">becomes</span>
          <TitleBadge title={newTitle} headcount={winner.headcount} />
        </div>

        {foldedToSharks ? <Stamp tone="red">FOLDED TO SHARKS</Stamp> : null}
        <section className="phase2-panel" aria-label="Host vs. Sharks">
          <h2>Host vs. Sharks</h2>
          <dl className="phase2-market">
            {([["Host calls", sharkRecord.host], ["Investor Floor majority", sharkRecord.floor], ["Spotlight Sharks", sharkRecord.spotlight]] as const).map(([label, row]) => (
              <div key={label}><dt>{label}</dt><dd>{row.wins} / {row.calls} correct{row.simulated ? ` · ${row.simulated} simulated` : ""}</dd></div>
            ))}
          </dl>
          {onReplay ? <Button size="sm" onClick={onReplay}>Watch replay</Button> : null}
        </section>
        <div className="sfc-result__stage">
          <Confetti />
          <MascotFigure
            spriteSeed={winner.spriteSeed}
            category={winner.category}
            corner={winner.corner}
            state="victory"
            size={176}
            alt={`${winner.name} celebrates`}
          />
        </div>

        {view.report ? (
          <section className="sfc-episode">
            <h2>Why they won</h2>
            <ul>{view.report.whyTheyWon.map((reason) => <li key={reason}>{reason}</li>)}</ul>
            <h3>Turning point</h3>
            <p>{view.report.turningPoint.text}</p>
          </section>
        ) : null}

        <section className="sfc-episode" aria-label="Host season record">
          <h2>Host record</h2>
          {view.hostPick ? (
            <>
              <p>
                {view.hostPick.entrantId === winner.entrantId ? "You called it" : "Missed the call"} · {view.hostPick.entrantId === winner.entrantId ? winner.name : loser.name}
              </p>
              {view.hostPick.reason ? <p>{view.hostPick.reason}</p> : null}
            </>
          ) : <p>No host pick recorded.</p>}
          <p>
            {season.wins} {season.wins === 1 ? "win" : "wins"} · {season.losses} {season.losses === 1 ? "loss" : "losses"} · Season net {season.netProfit < 0 ? "−" : "+"}S${Math.abs(season.netProfit)} · Bankroll S${view.wallet}
          </p>
        </section>

        <div className="sfc-result__settle">
          <BetSettlement totalStake={settlement.totalStake} totalPayout={settlement.totalPayout} bets={settlement.bets} />
        </div>

        <section className="sfc-episode" aria-label={nextMatch ? "Next Match" : "Back to Tower"}>
          <h2>{nextMatch ? "Next Match" : newTitle === "CEO" ? "Champion crowned" : "Back to Tower"}</h2>
          <p>{nextMatch?.label ?? (newTitle === "CEO" ? `${winner.name} takes the top floor of the Tower.` : "Return to the bracket for the remaining fights.")}</p>
        </section>

        <div className="sfc-result__actions">
          {nextMatch ? <Link className="sfc-btn sfc-btn--hot" to={`/match/${nextMatch.matchId}`}>Next Match</Link> : null}
          <Link className="sfc-btn" to={`/film/${encodeURIComponent(view.matchId)}`}>
            Why did they win?
          </Link>
          <Link className="sfc-btn sfc-btn--hot" to="/tower">
            Back to the Tower
          </Link>
        </div>
      </div>
    </section>
  );
}
