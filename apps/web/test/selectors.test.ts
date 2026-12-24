import { describe, expect, it } from "vitest";

import {
  initialAppState,
  reduceAppState,
  selectArena,
  selectFighterCard,
  selectFilm,
  selectMatchView,
  selectTowerProps,
  type AppState,
} from "../src/data/store.js";
import { playMatch } from "./bracket-play.js";
import { DEMO_RESULTS, TOURNAMENT } from "./tournament-fixture.js";

const noop = (): void => undefined;

function liveState(matchId: string): AppState {
  let state = initialAppState(TOURNAMENT);
  state = reduceAppState(state, { type: "ring_bell", matchId }, TOURNAMENT);
  return reduceAppState(
    state,
    { type: "install_result", matchId, result: DEMO_RESULTS[matchId] },
    TOURNAMENT,
  );
}

function openerId(slot: number): string {
  const match = TOURNAMENT.slots.find((s) => s.roundIndex === 0 && s.slotIndex === slot);
  if (!match) throw new Error(`no quarterfinal slot ${slot}`);
  return match.matchId;
}

describe("sealing", () => {
  it("hides the arena script until the match is live", () => {
    const matchId = openerId(0);
    const initial = initialAppState(TOURNAMENT);
    const scheduledView = selectMatchView(initial, TOURNAMENT, matchId);
    expect(scheduledView?.script).toBeNull();
    expect(scheduledView?.hasResult).toBe(false);
    expect(selectArena(initial, TOURNAMENT, matchId)).toEqual({ sealed: true, props: null });

    let locked = reduceAppState(initial, { type: "ring_bell", matchId }, TOURNAMENT);
    expect(selectArena(locked, TOURNAMENT, matchId)).toEqual({ sealed: true, props: null });
    expect(selectMatchView(locked, TOURNAMENT, matchId)?.script).toBeNull();

    locked = reduceAppState(
      locked,
      { type: "install_result", matchId, result: DEMO_RESULTS[matchId] },
      TOURNAMENT,
    );
    const liveArena = selectArena(locked, TOURNAMENT, matchId);
    expect(liveArena.sealed).toBe(false);
    expect(liveArena.props?.script.cues.length).toBeGreaterThan(0);
    expect(selectMatchView(locked, TOURNAMENT, matchId)?.hasResult).toBe(true);
    expect(selectMatchView(locked, TOURNAMENT, matchId)?.script).not.toBeNull();
    expect(selectMatchView(locked, TOURNAMENT, matchId)?.resolution).toBeNull();
  });

  it("reveals resolution and report only on completion", () => {
    const matchId = openerId(0);
    let state = liveState(matchId);
    expect(selectMatchView(state, TOURNAMENT, matchId)?.resolution).toBeNull();
    expect(selectMatchView(state, TOURNAMENT, matchId)?.report).toBeNull();
    expect(selectMatchView(state, TOURNAMENT, matchId)?.winnerId).toBeNull();
    expect(selectFilm(state, TOURNAMENT, matchId)?.sealed).toBe(true);
    expect(selectFilm(state, TOURNAMENT, matchId)?.script).toBeNull();
    state = reduceAppState(state, { type: "finish", matchId }, TOURNAMENT);
    const view = selectMatchView(state, TOURNAMENT, matchId);
    expect(view?.resolution).not.toBeNull();
    expect(view?.report).not.toBeNull();
    expect(view?.winnerId).toBe(DEMO_RESULTS[matchId]?.winnerId);
    const film = selectFilm(state, TOURNAMENT, matchId);
    expect(film?.sealed).toBe(false);
    expect(film?.script?.cues.length).toBeGreaterThan(0);
  });

  it("keeps every film-room field sealed until the match is complete", () => {
    const matchId = openerId(0);
    const scheduled = selectFilm(initialAppState(TOURNAMENT), TOURNAMENT, matchId);
    expect(scheduled?.film).toBeNull();
    expect(scheduled?.resolution).toBeNull();
    expect(scheduled?.report).toBeNull();

    let state = reduceAppState(initialAppState(TOURNAMENT), { type: "ring_bell", matchId }, TOURNAMENT);
    expect(selectFilm(state, TOURNAMENT, matchId)?.film).toBeNull();

    state = reduceAppState(
      state,
      { type: "install_result", matchId, result: DEMO_RESULTS[matchId] },
      TOURNAMENT,
    );
    const live = selectFilm(state, TOURNAMENT, matchId);
    expect(live?.sealed).toBe(true);
    expect(live?.film).toBeNull();
    expect(live?.script).toBeNull();
    expect(live?.corners).toBeNull();

    state = reduceAppState(state, { type: "finish", matchId }, TOURNAMENT);
    const open = selectFilm(state, TOURNAMENT, matchId);
    expect(open?.film?.rounds).toHaveLength(3);
    expect(open?.film?.shots.length).toBeGreaterThan(0);
    expect(open?.film?.evidence.length).toBeGreaterThan(0);
  });

  it("never leaks an unplayed winner through the tower or sealed film selector", () => {
    const initial = initialAppState(TOURNAMENT);
    const props = selectTowerProps(initial, TOURNAMENT, { onOpenMatch: noop, onOpenCard: noop });
    expect(props.chart.championId).toBeNull();
    const final = props.matches.find((m) => m.roundIndex === 2);
    expect(final?.a).toBeNull();
    expect(final?.b).toBeNull();

    const finalMatch = TOURNAMENT.slots.find((s) => s.roundIndex === 2);
    if (!finalMatch) throw new Error("no final");
    const sealedFilm = selectFilm(initial, TOURNAMENT, finalMatch.matchId);
    expect(sealedFilm?.sealed).toBe(true);
    expect(sealedFilm?.aName).toBeNull();
    expect(sealedFilm?.bName).toBeNull();
    expect(sealedFilm?.corners).toBeNull();
  });

  it("returns null for unknown matches", () => {
    const state = initialAppState(TOURNAMENT);
    expect(selectMatchView(state, TOURNAMENT, "demo-r9s9")).toBeNull();
    expect(selectFilm(state, TOURNAMENT, "demo-r9s9")).toBeNull();
    expect(selectArena(state, TOURNAMENT, "demo-r9s9")).toEqual({ sealed: true, props: null });
  });
});

describe("selectTowerProps", () => {
  it("builds committed props for every match and entrant", () => {
    const props = selectTowerProps(initialAppState(TOURNAMENT), TOURNAMENT, { onOpenMatch: noop, onOpenCard: noop });
    expect(props.matches).toHaveLength(7);
    expect(Object.keys(props.entrants)).toHaveLength(8);
    expect(props.previousChart).toBeUndefined();
    const openers = props.matches.filter((m) => m.roundIndex === 0);
    for (const match of openers) {
      expect(match.a).not.toBeNull();
      expect(match.b).not.toBeNull();
      expect(match.status).toBe("betting_open");
    }
  });

  it("fills semifinal sides once feeders complete", () => {
    let state = initialAppState(TOURNAMENT);
    state = playMatch(state, openerId(0));
    state = playMatch(state, openerId(1));
    const props = selectTowerProps(state, TOURNAMENT, { onOpenMatch: noop, onOpenCard: noop });
    const semi = props.matches.find((m) => m.roundIndex === 1 && m.slotIndex === 0);
    expect(semi?.a).toBe("permitpilot");
    expect(semi?.b).toBe("tabclear");
    expect(props.previousChart).toBeDefined();
  });
});

describe("film-room data", () => {
  it("gives every demo match nine criterion rows and one row per logged shot", () => {
    for (const match of Object.values(DEMO_RESULTS)) {
      const criteria = match.film.rounds.flatMap((round) => round.criteria);
      expect(criteria).toHaveLength(9);
      expect(new Set(criteria.map((row) => row.criterion)).size).toBe(9);
      expect(match.film.rounds.map((round) => round.round)).toEqual([1, 2, 3]);
      expect(match.film.shots.length).toBeGreaterThan(0);
      expect(new Set(match.film.shots.map((shot) => shot.id)).size).toBe(match.film.shots.length);
      const locker = new Set(match.film.evidence.map((item) => item.id));
      for (const shot of match.film.shots) {
        for (const cited of shot.evidence) {
          const missing = shot.factCheck?.missingIds.includes(cited) ?? false;
          if (!missing) expect(locker.has(cited)).toBe(true);
        }
      }
    }
  });

  it("records the sudden-death tiebreak for the final", () => {
    const final = Object.values(DEMO_RESULTS).find((match) => match.roundIndex === 2);
    if (!final) throw new Error("no final");
    expect(final.film.tiebreak).toHaveLength(1);
    const [record] = final.film.tiebreak;
    expect(record?.strategy).toBe("sudden_death_judge");
    if (record?.strategy !== "sudden_death_judge") throw new Error("no sudden-death record");
    expect(record.votes).toHaveLength(4);
    expect(record.result).toBe("A");
  });
});

describe("selectFighterCard", () => {
  it("builds committed card props with the live title", () => {
    const card = selectFighterCard(initialAppState(TOURNAMENT), TOURNAMENT, "permitpilot");
    expect(card?.title).toBe("Director");
    expect(card?.seed).toBe(1);
    expect(card?.tier).toBe("A");
    expect(card?.buildHash).toBe(TOURNAMENT.buildHash);
    expect(card?.profile.entrantId).toBe("permitpilot");
  });

  it("returns null for unknown entrants", () => {
    expect(selectFighterCard(initialAppState(TOURNAMENT), TOURNAMENT, "nope")).toBeNull();
  });
});
