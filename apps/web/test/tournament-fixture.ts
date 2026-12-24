/**
 * Test fixture: the committed demo tournament expressed as a `Tournament`, with
 * its recorded results installed in state. The demo bundle is test data only —
 * the app itself never reads it, every screen runs on the real HN cast.
 */

import { DEMO_BUNDLE } from "../src/data/generated/demo.js";
import { buildTournament, type Tournament } from "../src/data/hn-tournament.js";
import { initialAppState, type AppState } from "../src/data/store.js";
import type { BundleMatch } from "../src/data/demo-bundle.js";

export const TOURNAMENT: Tournament = buildTournament({
  seed: DEMO_BUNDLE.demoSeed,
  buildHash: DEMO_BUNDLE.buildHash,
  bracket: DEMO_BUNDLE.bracket,
  entrants: DEMO_BUNDLE.entrants,
  profiles: DEMO_BUNDLE.profiles,
  matchId: (roundIndex, slotIndex) => `demo-r${roundIndex}s${slotIndex}`,
});

export const DEMO_RESULTS: Record<string, BundleMatch> = Object.fromEntries(
  DEMO_BUNDLE.matches.map((match) => [match.matchId, match]),
);

/** A fresh state over the fixture tournament: openers open for betting, no results. */
export function freshState(): AppState {
  return initialAppState(TOURNAMENT);
}

/** Every recorded result installed and complete, as if the whole season had aired. */
export function completedState(overrides: Partial<AppState> = {}): AppState {
  const base = initialAppState(TOURNAMENT);
  return {
    ...base,
    results: { ...DEMO_RESULTS },
    statuses: {
      ...base.statuses,
      ...Object.fromEntries(DEMO_BUNDLE.matches.map((match) => [match.matchId, "complete" as const])),
    },
    completedOrder: DEMO_BUNDLE.matches.map((match) => match.matchId),
    ...overrides,
  };
}
