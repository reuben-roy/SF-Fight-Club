import { describe, expect, it } from "vitest";

import { DEMO_MATCHES } from "../src/arena/fixtures/index.js";
import {
  airedScorecards,
  evidenceLedger,
  momentumPoints,
  runningRubric,
  stakesRemaining,
} from "../src/arena/judges-card.js";
import { buildTimeline, receiptsAt } from "../src/arena/timeline.js";

const timeline = buildTimeline(DEMO_MATCHES[0]!.script);

describe("judges card derivations", () => {
  it("never shows a scorecard before its cue airs", () => {
    expect(airedScorecards(timeline, 0)).toEqual([]);
    const firstCardAt = timeline.cues.find((cue) => cue.kind === "scorecard")!.t;
    expect(airedScorecards(timeline, firstCardAt - 1)).toEqual([]);
    expect(airedScorecards(timeline, firstCardAt)).toHaveLength(1);
    expect(airedScorecards(timeline, timeline.durationMs)).toHaveLength(3);
  });

  it("momentum only counts impacts the clock has reached, opening level", () => {
    expect(momentumPoints(timeline, 0)).toEqual([{ cueId: "start", atMs: 0, hpA: 100, hpB: 100, diff: 0 }]);
    const midway = momentumPoints(timeline, Math.floor(timeline.durationMs / 2));
    const all = momentumPoints(timeline, timeline.durationMs);
    expect(midway.length).toBeLessThan(all.length);
    expect(midway.every((point) => point.atMs <= timeline.durationMs / 2)).toBe(true);
    const last = all[all.length - 1]!;
    expect(last.diff).toBe(last.hpA - last.hpB);
    // Pin the first aired impact's real values so an A/B swap cannot pass silently.
    expect(all[1]).toMatchObject({ hpA: 100, hpB: 78, diff: 22 });
  });

  it("running rubric credits the undamaged corner and ignores clashes", () => {
    const cards = airedScorecards(timeline, timeline.durationMs);
    const rubric = runningRubric(cards);
    let expectedA = 0;
    let expectedB = 0;
    for (const card of cards) {
      for (const row of card.rows) {
        if (row.to === "B") expectedA += row.points;
        else if (row.to === "A") expectedB += row.points;
      }
    }
    expect(rubric.A).toBeCloseTo(expectedA, 6);
    expect(rubric.B).toBeCloseTo(expectedB, 6);
    expect(rubric.A + rubric.B).toBeGreaterThan(0);
  });

  it("stakes remaining shrinks as cards air and totals 100 at the bell", () => {
    const before = stakesRemaining(timeline, []);
    expect(before.total).toBe(100);
    expect(before.rounds.map((round) => round.weight)).toEqual([35, 32, 33]);
    const after = stakesRemaining(timeline, airedScorecards(timeline, timeline.durationMs));
    expect(after.total).toBe(0);
    expect(after.rounds).toEqual([]);
  });

  it("evidence ledger counts aired receipts per corner", () => {
    const receipts = receiptsAt(timeline, timeline.durationMs);
    // Exact buckets, so a corner or status swap fails instead of hiding in the total.
    expect(evidenceLedger(receipts)).toEqual({
      A: { supported: 2, partial: 0, estimate: 0, fabricated: 0 },
      B: { supported: 0, partial: 0, estimate: 0, fabricated: 1 },
    });
    expect(evidenceLedger([])).toEqual({
      A: { supported: 0, partial: 0, estimate: 0, fabricated: 0 },
      B: { supported: 0, partial: 0, estimate: 0, fabricated: 0 },
    });
  });
});
