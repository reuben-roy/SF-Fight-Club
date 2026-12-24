import { describe, expect, it } from "vitest";

import {
  crewOf,
  initialAppState,
  isAvailable,
  reduceAppState,
  selectArena,
  selectMatchView,
  selectOrgCharts,
  selectSeasonRecord,
  sidesOf,
  titleOf,
  type AppState,
} from "../src/data/store.js";
import { playMatch, playTournament } from "./bracket-play.js";
import { DEMO_RESULTS, freshState, TOURNAMENT } from "./tournament-fixture.js";

function quarterId(slot: number): string {
  const match = TOURNAMENT.slots.find((s) => s.roundIndex === 0 && s.slotIndex === slot);
  if (!match) throw new Error(`no quarterfinal slot ${slot}`);
  return match.matchId;
}

function semiId(slot: number): string {
  const match = TOURNAMENT.slots.find((s) => s.roundIndex === 1 && s.slotIndex === slot);
  if (!match) throw new Error(`no semifinal slot ${slot}`);
  return match.matchId;
}

describe("initialAppState", () => {
  it("opens betting on openers and schedules the rest", () => {
    const state = freshState();
    for (const slot of TOURNAMENT.slots) {
      expect(state.statuses[slot.matchId]).toBe(slot.roundIndex === 0 ? "betting_open" : "scheduled");
    }
    expect(state.wallet).toBe(1000);
    expect(state.bets).toEqual([]);
    expect(state.results).toEqual({});
  });
});

describe("open_betting", () => {
  it("opens an available scheduled match", () => {
    let state = freshState();
    state = playMatch(state, quarterId(0));
    state = playMatch(state, quarterId(1));
    const semi = semiId(0);
    expect(isAvailable(state, TOURNAMENT, semi)).toBe(true);
    const next = reduceAppState(state, { type: "open_betting", matchId: semi }, TOURNAMENT);
    expect(next.statuses[semi]).toBe("betting_open");
  });

  it("refuses a match whose feeders are unplayed", () => {
    const state = freshState();
    const semi = semiId(0);
    expect(isAvailable(state, TOURNAMENT, semi)).toBe(false);
    const next = reduceAppState(state, { type: "open_betting", matchId: semi }, TOURNAMENT);
    expect(next).toBe(state);
  });

  it("refuses a match that is already open", () => {
    const state = freshState();
    const next = reduceAppState(state, { type: "open_betting", matchId: quarterId(0) }, TOURNAMENT);
    expect(next).toBe(state);
  });
});

describe("place_bet", () => {
  it("takes the stake out of the wallet", () => {
    const state = freshState();
    const matchId = quarterId(0);
    const sides = sidesOf(state, TOURNAMENT, matchId);
    if (!sides.a) throw new Error("no side A");
    const next = reduceAppState(state, { type: "place_bet", matchId, entrantId: sides.a, stake: 100 }, TOURNAMENT);
    expect(next.wallet).toBe(900);
    expect(next.bets).toHaveLength(1);
  });

  it("rejects bets after the bell locks them", () => {
    let state = freshState();
    const matchId = quarterId(0);
    state = reduceAppState(state, { type: "ring_bell", matchId }, TOURNAMENT);
    expect(state.statuses[matchId]).toBe("locked");
    const sides = sidesOf(state, TOURNAMENT, matchId);
    if (!sides.a) throw new Error("no side A");
    const next = reduceAppState(state, { type: "place_bet", matchId, entrantId: sides.a, stake: 100 }, TOURNAMENT);
    expect(next).toBe(state);
  });

  it("rejects unknown sides and unaffordable stakes", () => {
    const state = freshState();
    const matchId = quarterId(0);
    expect(reduceAppState(state, { type: "place_bet", matchId, entrantId: "nope", stake: 10 }, TOURNAMENT)).toBe(state);
    const sides = sidesOf(state, TOURNAMENT, matchId);
    if (!sides.a) throw new Error("no side A");
    expect(reduceAppState(state, { type: "place_bet", matchId, entrantId: sides.a, stake: 1001 }, TOURNAMENT)).toBe(state);
    expect(reduceAppState(state, { type: "place_bet", matchId, entrantId: sides.a, stake: 0 }, TOURNAMENT)).toBe(state);
  });
});

describe("host predictions", () => {
  it("accepts a pick without a wager and locks it at the first bell", () => {
    const matchId = quarterId(0);
    const match = DEMO_RESULTS[matchId];
    if (!match) throw new Error("no match");
    const pick = { type: "set_host_pick", matchId, entrantId: match.winnerId, reason: "  They have paying customers.  " } as const;
    const initial = freshState();
    expect(reduceAppState(initial, { ...pick, entrantId: "unknown" }, TOURNAMENT)).toBe(initial);
    const picked = reduceAppState(initial, pick, TOURNAMENT);
    expect(picked.hostPicks[matchId]).toEqual({ entrantId: match.winnerId, reason: "They have paying customers." });
    const locked = reduceAppState(picked, { type: "ring_bell", matchId }, TOURNAMENT);
    expect(reduceAppState(locked, { ...pick, reason: "Changed my mind." }, TOURNAMENT)).toBe(locked);
    const complete = playMatch(picked, matchId);
    expect(complete.wallet).toBe(1000);
    expect(selectSeasonRecord(complete)).toEqual({ wins: 1, losses: 0, netProfit: 0 });
  });
});

describe("ring_bell", () => {
  it("locks bets on the first bell", () => {
    const matchId = quarterId(0);
    const state = freshState();
    const locked = reduceAppState(state, { type: "ring_bell", matchId }, TOURNAMENT);
    expect(locked.statuses[matchId]).toBe("locked");
  });

  it("does not start the fight on the second bell while no result is installed", () => {
    const matchId = quarterId(0);
    const locked = reduceAppState(freshState(), { type: "ring_bell", matchId }, TOURNAMENT);
    const second = reduceAppState(locked, { type: "ring_bell", matchId }, TOURNAMENT);
    expect(second).toBe(locked);
    expect(second.statuses[matchId]).toBe("locked");
  });

  it("starts the fight once a result is installed", () => {
    const matchId = quarterId(0);
    let state = reduceAppState(freshState(), { type: "ring_bell", matchId }, TOURNAMENT);
    state = reduceAppState(
      state,
      { type: "install_result", matchId, result: DEMO_RESULTS[matchId] },
      TOURNAMENT,
    );
    expect(state.statuses[matchId]).toBe("live");
  });

  it("does nothing to scheduled or complete matches", () => {
    const state = freshState();
    expect(reduceAppState(state, { type: "ring_bell", matchId: semiId(0) }, TOURNAMENT)).toBe(state);
  });
});

describe("install_result", () => {
  it("refuses a result before the bets lock", () => {
    const matchId = quarterId(0);
    const state = freshState();
    const next = reduceAppState(
      state,
      { type: "install_result", matchId, result: DEMO_RESULTS[matchId] },
      TOURNAMENT,
    );
    expect(next).toBe(state);
    expect(next.statuses[matchId]).toBe("betting_open");
    expect(next.results).toEqual({});
  });

  it("refuses a result whose winner disagrees with the bracket", () => {
    const matchId = quarterId(0);
    const match = DEMO_RESULTS[matchId];
    if (!match) throw new Error("no match");
    const loser = match.winnerId === match.entrantA ? match.entrantB : match.entrantA;
    const locked = reduceAppState(freshState(), { type: "ring_bell", matchId }, TOURNAMENT);
    const next = reduceAppState(
      locked,
      { type: "install_result", matchId, result: { ...match, winnerId: loser } },
      TOURNAMENT,
    );
    expect(next).toBe(locked);
    expect(next.results).toEqual({});
  });
});

describe("finish", () => {
  it("pays the quoted fixed odds without shrinking them", () => {
    const matchId = quarterId(0);
    const match = DEMO_RESULTS[matchId];
    if (!match) throw new Error("no match");
    const before = freshState();
    const quote = selectMatchView(before, TOURNAMENT, matchId)?.odds;
    if (!quote) throw new Error("no quote");
    const state = reduceAppState(before, { type: "place_bet", matchId, entrantId: match.winnerId, stake: 100 }, TOURNAMENT);
    expect(selectMatchView(state, TOURNAMENT, matchId)?.odds).toMatchObject({
      oddsA: quote.oddsA,
      oddsB: quote.oddsB,
      poolTotal: quote.poolTotal + 100,
    });
    const expectedPayout = Math.floor(100 * (match.winnerId === match.entrantA ? quote.oddsA : quote.oddsB));
    const complete = playMatch(state, matchId);
    expect(complete.statuses[matchId]).toBe("complete");
    expect(complete.wallet).toBe(900 + expectedPayout);
    expect(selectMatchView(complete, TOURNAMENT, matchId)?.payout).toBe(expectedPayout);
    expect(selectSeasonRecord(complete)).toEqual({ wins: 1, losses: 0, netProfit: expectedPayout - 100 });
    expect(reduceAppState(complete, { type: "finish", matchId }, TOURNAMENT)).toBe(complete);
  });

  it("forfeits a single wrong solo bet and seals the settlement until complete", () => {
    const matchId = quarterId(0);
    const match = DEMO_RESULTS[matchId];
    if (!match) throw new Error("no match");
    const loser = match.winnerId === match.entrantA ? match.entrantB : match.entrantA;
    const state = reduceAppState(freshState(), { type: "place_bet", matchId, entrantId: loser, stake: 100 }, TOURNAMENT);
    expect(selectMatchView(state, TOURNAMENT, matchId)?.payout).toBeNull();
    expect(selectSeasonRecord(state)).toEqual({ wins: 0, losses: 0, netProfit: 0 });
    const complete = playMatch(state, matchId);
    expect(complete.wallet).toBe(900);
    expect(selectMatchView(complete, TOURNAMENT, matchId)?.payout).toBe(0);
    expect(selectSeasonRecord(complete)).toEqual({ wins: 0, losses: 1, netProfit: -100 });
  });

  it("refuses to finish a match that never went live", () => {
    const state = freshState();
    expect(reduceAppState(state, { type: "finish", matchId: quarterId(0) }, TOURNAMENT)).toBe(state);
  });
});

describe("mark_turn", () => {
  it("tracks progress only while live", () => {
    let state = freshState();
    const matchId = quarterId(0);
    expect(reduceAppState(state, { type: "mark_turn", matchId, turn: 3 }, TOURNAMENT)).toBe(state);
    state = reduceAppState(state, { type: "ring_bell", matchId }, TOURNAMENT);
    expect(reduceAppState(state, { type: "mark_turn", matchId, turn: 3 }, TOURNAMENT)).toBe(state);
    state = reduceAppState(
      state,
      { type: "install_result", matchId, result: DEMO_RESULTS[matchId] },
      TOURNAMENT,
    );
    state = reduceAppState(state, { type: "mark_turn", matchId, turn: 3 }, TOURNAMENT);
    expect(state.turnsSeen[matchId]).toBe(3);
    expect(reduceAppState(state, { type: "mark_turn", matchId, turn: 2 }, TOURNAMENT)).toBe(state);
  });
});

describe("reset", () => {
  it("restores the opening bell", () => {
    let state = playMatch(freshState(), quarterId(0));
    state = reduceAppState(state, { type: "reset" }, TOURNAMENT);
    expect(state).toEqual(initialAppState(TOURNAMENT));
  });
});

describe("org chart over complete matches", () => {
  it("crowns PermitPilot CEO after the full tournament", () => {
    const state = playTournament(freshState());
    const { chart, previousChart } = selectOrgCharts(state, TOURNAMENT);
    expect(chart.championId).toBe("permitpilot");
    expect(titleOf(chart, "permitpilot")).toBe("CEO");
    expect(previousChart?.championId).toBeNull();
  });

  it("only counts complete matches, one rung per win", () => {
    const state = playMatch(freshState(), quarterId(0));
    const { chart } = selectOrgCharts(state, TOURNAMENT);
    expect(titleOf(chart, "permitpilot")).toBe("VP");
    expect(titleOf(chart, "dermalens")).toBe("Director");
    expect(chart.championId).toBeNull();
  });
});

describe("crewOf", () => {
  it("gathers every founder the champion absorbed once the final is complete", () => {
    const { chart } = selectOrgCharts(playTournament(freshState()), TOURNAMENT);
    const crew = crewOf({ tournament: TOURNAMENT, chart, entrantId: "permitpilot" });
    const handles = new Set(crew.map((member) => member.handle));
    for (const profile of Object.values(TOURNAMENT.profiles)) {
      for (const founder of profile.founders) {
        expect(handles.has(founder.xHandle ?? founder.hnUser ?? founder.name)).toBe(true);
      }
    }
    expect(crew.length).toBe(14);
  });

  it("starts with just the entrant's own founders, whatever the bracket knows", () => {
    const { chart } = selectOrgCharts(freshState(), TOURNAMENT);
    for (const entrant of TOURNAMENT.entrants) {
      const crew = crewOf({ tournament: TOURNAMENT, chart, entrantId: entrant.id });
      expect(new Set(crew.map((member) => member.from)), entrant.id).toEqual(new Set([entrant.id]));
    }
  });

  it("gives the live opener's fighters only their own founders in the arena", () => {
    const matchId = quarterId(0);
    let state = reduceAppState(freshState(), { type: "ring_bell", matchId }, TOURNAMENT);
    state = reduceAppState(
      state,
      { type: "install_result", matchId, result: DEMO_RESULTS[matchId] },
      TOURNAMENT,
    );
    const view = selectArena(state, TOURNAMENT, matchId);
    expect(view.sealed).toBe(false);
    for (const fighter of Object.values(view.props?.fighters ?? {})) {
      expect(new Set(fighter.crew.map((member) => member.from)), fighter.entrantId).toEqual(
        new Set([fighter.entrantId]),
      );
    }
  });

  it("grows only by matches that are complete", () => {
    const state = playMatch(freshState(), quarterId(0));
    const { chart } = selectOrgCharts(state, TOURNAMENT);
    const crew = crewOf({ tournament: TOURNAMENT, chart, entrantId: "permitpilot" });
    expect(new Set(crew.map((member) => member.from))).toEqual(new Set(["permitpilot", "fogcast"]));
  });
});
