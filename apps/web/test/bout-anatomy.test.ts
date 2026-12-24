import { describe, expect, it } from "vitest";

import { BOUT_ROUNDS, boutRoundStakes } from "../src/app/bout-anatomy.js";

// Pins the presentation table to schemas/rubric.vc-default.json: if the rubric
// weights change, this test fails until the table (and docs/10) catch up.
const EXPECTED_WEIGHTS: Record<string, number> = {
  problem: 15,
  market: 12,
  wtp: 8,
  differentiation: 12,
  moat: 10,
  timing: 10,
  gtm: 12,
  feasibility: 11,
  scale: 10,
};

describe("bout anatomy weights", () => {
  it("matches the rubric: round totals 35 / 32 / 33 = 100", () => {
    expect(BOUT_ROUNDS.map(boutRoundStakes)).toEqual([35, 32, 33]);
    expect(BOUT_ROUNDS.reduce((sum, round) => sum + boutRoundStakes(round), 0)).toBe(100);
  });

  it("pins every criterion weight and keeps nine criteria in rubric order", () => {
    const weights = Object.fromEntries(
      BOUT_ROUNDS.flatMap((round) => round.criteria.map((criterion) => [criterion.id, criterion.weight])),
    );
    expect(weights).toEqual(EXPECTED_WEIGHTS);
    expect(BOUT_ROUNDS.flatMap((round) => round.criteria.map((criterion) => criterion.id))).toEqual(
      Object.keys(EXPECTED_WEIGHTS),
    );
  });
});
