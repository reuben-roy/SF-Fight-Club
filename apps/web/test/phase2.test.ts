import { afterEach, describe, expect, it, vi } from "vitest";
import { DEMO_AT_DEFAULT, INVESTOR_ROSTER, runDemoTournament } from "@sf-fight-club/orchestrator";
import { sampleCardTrack, videoManifestSchema } from "@sf-fight-club/video";

import { build, rubric } from "../../../packages/orchestrator/test/helpers.js";
import { castIdentityTerms, scoringDossier } from "@sf-fight-club/orchestrator";
import manifestJson from "../public/media/h3/manifest.json";
import type { OutcomeCue } from "../src/arena/timeline.js";
import { placardOpacity, selectH3Scene } from "../src/arena/H3MediaOverlay.js";
import { DEMO_BUNDLE } from "../src/data/generated/demo.js";
import { adaptRun, HN_CAST, parseImportedRuns } from "../src/data/hn-bouts.js";
import { importRuns } from "../src/data/import-runs.js";
import { HN_TOURNAMENT } from "../src/data/hn-tournament.js";
import {
  initialAppState, loadPersistedState, reduceAppState, savePersistedState, selectFilm, selectSharkRecord,
  STORAGE_KEY, type AppAction, type AppState,
} from "../src/data/store.js";
import type { InvestorPanel } from "../src/investors/contracts.js";
import { DEMO_RESULTS, TOURNAMENT } from "./tournament-fixture.js";

const demo = DEMO_BUNDLE.matches[0]!;
const initial = () => initialAppState(TOURNAMENT);
const apply = (state: AppState, ...actions: AppAction[]) =>
  actions.reduce((next, action) => reduceAppState(next, action, TOURNAMENT), state);

afterEach(() => vi.unstubAllGlobals());

describe("H3 media", () => {
  const manifest = videoManifestSchema.parse(manifestJson);
  const beat = demo.script.cues.find(({ kind }) => kind === "winner")!;
  const outcome = demo.script.cues.find((cue): cue is OutcomeCue => cue.kind === "outcome") ?? null;
  const selection = { manifest, beat, outcome, matchId: demo.matchId, resultHash: "test-result", revealHeld: false };

  it("resolves no outcome media while sealed, locked, or held and uses a bespoke clip only on completed replay", () => {
    const decision = manifest.finishers.defaults.decision!;
    const bespoke = { ...decision, outcome: "ko" as const };
    manifest.finishers.byMatchResult[`${demo.matchId}:test-result`] = {
      matchId: demo.matchId, resultHash: "test-result", outcome: "ko", clip: bespoke,
    };
    const guarded = {
      ...selection,
      manifest: { ...manifest, get finishers(): typeof manifest.finishers { throw new Error("Finisher read before reveal"); } },
    };
    for (const status of ["scheduled", "betting_open", "locked", "sealed"] as const) {
      expect(selectH3Scene({ ...guarded, status })).toBeNull();
    }
    expect(selectH3Scene({ ...guarded, status: "live", revealHeld: true })).toBeNull();
    expect(selectH3Scene({ ...guarded, status: "complete", revealHeld: true })).toBeNull();
    expect(selectH3Scene({ ...selection, beat: outcome, status: "live" })).toBeNull();
    expect(selectH3Scene({ ...selection, status: "live" })?.clip.src).toBe("/media/h3/finisher-ko.mp4");
    expect(selectH3Scene({ ...selection, status: "complete" })?.clip).toBe(bespoke);
  });

  it("fades in only a measured placard, with DOM and sprite fallback when media is missing", () => {
    for (const id of ["round-1", "sudden-death"]) {
      const card = manifest.roundCards.find((card) => card.id === id)!;
      expect(placardOpacity(sampleCardTrack(card.cardTrack, 0))).toBe(0);
      expect(placardOpacity(sampleCardTrack(card.cardTrack, 2400))).toBeGreaterThan(0);
    }
    const title = demo.script.cues.find(({ kind }) => kind === "round_title")!;
    expect(selectH3Scene({ ...selection, manifest: null, beat: title, status: "live" })).toBeNull();
    expect(selectH3Scene({ ...selection, manifest: null, status: "complete" })).toBeNull();
  });
});

describe("Investor Floor", () => {
  it("retains original wagers, freezes debate on the bell, and scores only complete bouts", () => {
    const persona = INVESTOR_ROSTER[0]!;
    const panel: InvestorPanel = {
      roster: [persona], mode: "demo", summary: {
        matchId: demo.matchId, totalInvestors: 1, votesA: 1, votesB: 0, avgConvictionPctA: 72,
        avgConvictionPctB: 0, capitalDeployedA: 72_000, capitalDeployedB: 0, capitalShareA: 1,
        spotlightIds: [persona.id], evaluations: [{
          investorId: persona.id, pick: "A", scoreA: 78, scoreB: 68, convictionPct: 72,
          checkSizeUsd: 72_000, oneLineThesis: "Repeat buyers.", redFlag: "Sales cycle.",
          pushbackToA: "Who signs?", pushbackToB: "Who renews?", sourcesUsed: [],
        }],
      },
    };
    const matchId = demo.matchId;
    const rebuttal: AppAction = { type: "record_rebuttal", matchId, summary: panel.summary, turn: {
      argument: "Trial buyers renewed.",
      response: { investorId: persona.id, stance: "held_firm", reply: "Show the invoices.", updatedConvictionPct: 72 },
    } };
    const state = apply(initial(),
      { type: "place_bet", matchId, entrantId: demo.entrantB, stake: 100 },
      { type: "reveal_floor", matchId, panel, openingPick: "B" },
      rebuttal,
      { type: "flip_host_call", matchId },
      { type: "ring_bell", matchId },
    );
    expect(state.debates[matchId]?.foldedToSharks).toBe(true);
    expect(state.debates[matchId]?.turns).toHaveLength(1);
    expect(state.hostPicks[matchId]?.entrantId).toBe(demo.entrantA);
    expect(state.bets[0]?.entrantId).toBe(demo.entrantB);
    expect(apply(state, rebuttal, { type: "flip_host_call", matchId })).toBe(state);
    expect(selectSharkRecord(state).host.calls).toBe(0);

    // The result only lands once the wagers are locked: bell, install, settle.
    const completed = apply(state,
      { type: "install_result", matchId, result: DEMO_RESULTS[matchId] },
      { type: "finish", matchId },
    );
    expect(completed.statuses[matchId]).toBe("complete");
    expect(selectSharkRecord(completed)).toEqual({
      host: { wins: 1, calls: 1, simulated: 0 },
      floor: { wins: 1, calls: 1, simulated: 1 },
      spotlight: { wins: 1, calls: 1, simulated: 1 },
    });

    const storage = new Map<string, string>();
    vi.stubGlobal("window", { localStorage: { getItem: storage.get.bind(storage), setItem: storage.set.bind(storage) } });
    savePersistedState(completed);
    expect(loadPersistedState(TOURNAMENT)).toEqual(completed);
    const { debates, results, ...legacy } = initial();
    storage.set(STORAGE_KEY, JSON.stringify(legacy));
    expect(loadPersistedState(TOURNAMENT)).toEqual({ ...legacy, results: {}, debates: {} });
  });
});

describe("recorded runs", () => {
  it("keeps the cast evidence addressable and leaves HN votes and handles out of the scoring dossier", () => {
    for (const entrant of HN_CAST.entrants) {
      const { ideaId, brief, dossierSummary, evidence } = scoringDossier(entrant);
      expect(evidence.map((item) => item.id)).toEqual(entrant.evidence.map((item) => item.id));
      expect(evidence.every((item) => item.foundBy.ideaId === ideaId)).toBe(true);
      const text = [brief.whyNow, dossierSummary, ...evidence.map(({ snippet }) => snippet)].join(" ");
      for (const identity of castIdentityTerms(entrant)) {
        expect(text.toLowerCase()).not.toContain(identity.toLowerCase());
      }
      expect(text).not.toMatch(/\b\d+\s+(?:HN\s+)?(?:points|comments)\b/i);
    }
  });

  it("opens a bracket matchup only when its feeders are done, and never starts an uncomputed fight", () => {
    expect(HN_CAST.entrants.map(({ name }) => name)).toEqual([
      "misa77", "Draftmux", "ArchLang", "Device", "Kanly", "Pryzmera", "HyScribe", "GoModel",
    ]);
    const state = initialAppState(HN_TOURNAMENT);
    const opener = HN_TOURNAMENT.slots.find((slot) => slot.roundIndex === 0);
    const later = HN_TOURNAMENT.slots.find((slot) => slot.roundIndex === 1);
    if (!opener || !later) throw new Error("no bracket slots");
    expect(state.statuses[opener.matchId]).toBe("betting_open");
    expect(state.statuses[later.matchId]).toBe("scheduled");
    // A later matchup cannot open before its feeders complete.
    expect(reduceAppState(state, { type: "open_betting", matchId: later.matchId }, HN_TOURNAMENT)).toBe(state);
    // Bets lock first; without a computed result the fight cannot start.
    const locked = reduceAppState(state, { type: "ring_bell", matchId: opener.matchId }, HN_TOURNAMENT);
    expect(locked.statuses[opener.matchId]).toBe("locked");
    expect(reduceAppState(locked, { type: "ring_bell", matchId: opener.matchId }, HN_TOURNAMENT)).toBe(locked);
    expect(selectFilm(locked, HN_TOURNAMENT, opener.matchId)?.sealed).toBe(true);
  });

  it("adapts the real orchestrator's sealed run and season formats into playable matches and film", () => {
    const tournament = runDemoTournament({ at: DEMO_AT_DEFAULT, build: build(), rubric: rubric(), publish: false });
    const match = tournament.matches[0]!;
    const [single] = parseImportedRuns({ ...match.run, showCut: null });
    expect(single?.roundIndex).toBeNull();
    expect(single?.slotIndex).toBeNull();
    if (!single) throw new Error("Missing import");
    const adapted = adaptRun(single.run, { a: single.a, b: single.b });
    expect(adapted.film.shots.length).toBeGreaterThan(0);
    expect(adapted.report).toEqual(demo.report);

    const seasonExport = {
      schemaVersion: 1,
      entrants: tournament.entrants.map((entrant) => ({ id: entrant.id, oneLiner: entrant.oneLiner })),
      matches: tournament.matches.map((item) => ({
        ...item, entrantA: { id: item.entrantA }, entrantB: { id: item.entrantB },
      })),
    };
    const runs = parseImportedRuns(seasonExport);
    expect(runs).toHaveLength(7);
    expect(runs.map((run) => `${run.roundIndex}s${run.slotIndex}`)).toEqual([
      "0s0", "0s1", "0s2", "0s3", "1s0", "1s1", "2s0",
    ]);
    expect(runs[0]?.a.id).toBe(demo.entrantA);
    expect(runs[0]?.b.id).toBe(demo.entrantB);
    expect(() => parseImportedRuns({ ...match.run, status: "failed" })).toThrow(/sealed/);

    // The season lands on the bracket: one result per slot, sealed until the bell.
    const entries = importRuns(seasonExport, TOURNAMENT);
    expect(entries.map((entry) => entry.matchId)).toEqual(TOURNAMENT.slots.map((slot) => slot.matchId));
    expect(entries[0]?.result).toMatchObject({ entrantA: demo.entrantA, entrantB: demo.entrantB, winnerId: demo.winnerId });
    const imported = reduceAppState(initial(), { type: "import_results", entries }, TOURNAMENT);
    expect(Object.keys(imported.results)).toHaveLength(7);
    // An imported bout is already computed, so it is locked: nobody bets on a
    // result that exists, and a later round stays off the card until its feeders air.
    expect(imported.statuses["demo-r0s0"]).toBe("locked");
    expect(imported.statuses["demo-r1s0"]).toBe("locked");
    expect(reduceAppState(imported, { type: "place_bet", matchId: "demo-r0s0", entrantId: demo.entrantA, stake: 100 }, TOURNAMENT).bets).toHaveLength(0);
    expect(selectFilm(imported, TOURNAMENT, "demo-r0s0")?.sealed).toBe(true);
    // A later round cannot air before its feeders are complete.
    expect(reduceAppState(imported, { type: "ring_bell", matchId: "demo-r1s0" }, TOURNAMENT).statuses["demo-r1s0"]).toBe("locked");
    const live = reduceAppState(imported, { type: "ring_bell", matchId: "demo-r0s0" }, TOURNAMENT);
    expect(live.statuses["demo-r0s0"]).toBe("live");
    const complete = reduceAppState(live, { type: "finish", matchId: "demo-r0s0" }, TOURNAMENT);
    expect(selectFilm(complete, TOURNAMENT, "demo-r0s0")?.film?.rounds).toHaveLength(3);
  });

  it("keeps imported later-round results across a reload, still sealed", () => {
    const tournament = runDemoTournament({ at: DEMO_AT_DEFAULT, build: build(), rubric: rubric(), publish: false });
    const seasonExport = {
      schemaVersion: 1,
      entrants: tournament.entrants.map((entrant) => ({ id: entrant.id, oneLiner: entrant.oneLiner })),
      matches: tournament.matches.map((item) => ({
        ...item, entrantA: { id: item.entrantA }, entrantB: { id: item.entrantB },
      })),
    };
    const imported = reduceAppState(initial(), { type: "import_results", entries: importRuns(seasonExport, TOURNAMENT) }, TOURNAMENT);

    const store = new Map<string, string>();
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (key: string): string | null => store.get(key) ?? null,
        setItem: (key: string, value: string): void => void store.set(key, value),
        removeItem: (key: string): void => void store.delete(key),
      },
    });
    savePersistedState(imported);
    const reloaded = loadPersistedState(TOURNAMENT);
    expect(reloaded).not.toBeNull();
    expect(Object.keys(reloaded?.results ?? {})).toHaveLength(7);
    // Still sealed: the public selectors only ever read complete matches.
    expect(selectFilm(reloaded!, TOURNAMENT, "demo-r1s0")?.sealed).toBe(true);
    expect(reloaded?.statuses["demo-r1s0"]).toBe("locked");
  });

  it("rejects a run that is not a matchup in this week's bracket", () => {
    const tournament = runDemoTournament({ at: DEMO_AT_DEFAULT, build: build(), rubric: rubric(), publish: false });
    const seasonExport = {
      schemaVersion: 1,
      entrants: tournament.entrants.map((entrant) => ({ id: entrant.id, oneLiner: entrant.oneLiner })),
      matches: tournament.matches.map((item) => ({
        ...item, entrantA: { id: item.entrantA }, entrantB: { id: item.entrantB },
      })),
    };
    // A slot this week's bracket does not have.
    const foreign = {
      ...seasonExport,
      matches: [{ ...seasonExport.matches[0], roundIndex: 5, slotIndex: 0 }],
    };
    expect(() => importRuns(foreign, TOURNAMENT)).toThrow(/is not a matchup in this week's bracket/);
    // A slot it does have, but with a matchup the bracket never resolves to.
    const swapped = {
      ...seasonExport,
      matches: seasonExport.matches.map((item, index) =>
        index === 0 ? { ...item, entrantB: { id: "tabclear" } } : item),
    };
    expect(() => importRuns(swapped, TOURNAMENT)).toThrow(/does not match the bracket slot it claims/);
  });
});
