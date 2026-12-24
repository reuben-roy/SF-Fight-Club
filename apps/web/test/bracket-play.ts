/**
 * Test helper: play the fixture tournament the way the app does — open the
 * matchup, ring the bell to lock the wagers, install the recorded result,
 * then finish and settle. Bets lock before compute, so the result only lands
 * on a locked slot.
 */

import { reduceAppState, type AppState } from "../src/data/store.js";
import { DEMO_RESULTS, TOURNAMENT } from "./tournament-fixture.js";

/** One full match: open, lock, install the recorded result, settle. */
export function playMatch(state: AppState, matchId: string): AppState {
  let next = reduceAppState(state, { type: "open_betting", matchId }, TOURNAMENT);
  next = reduceAppState(next, { type: "ring_bell", matchId }, TOURNAMENT);
  next = reduceAppState(
    next,
    { type: "install_result", matchId, result: DEMO_RESULTS[matchId] },
    TOURNAMENT,
  );
  return reduceAppState(next, { type: "finish", matchId }, TOURNAMENT);
}

/** Every match on the card, in round order. */
export function playTournament(state: AppState): AppState {
  return TOURNAMENT.slots.reduce((next, slot) => playMatch(next, slot.matchId), state);
}
