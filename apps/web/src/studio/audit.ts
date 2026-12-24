import { outcomeFromDelta, signedGap, stabilityOf } from "@sf-fight-club/engine";
import type { CriterionId } from "@sf-fight-club/schemas";
import type { FilmShot } from "../data/demo-bundle.js";
import type { Side } from "./ballots.js";
import type { Recording } from "./recording.js";

export function testVerdict(record: Recording, even: readonly CriterionId[]) {
  const { resolution, thresholds } = record;
  if (!thresholds) return null;
  const gap = { ...resolution.deltaByOrder, final: resolution.delta };
  for (const item of record.film.rounds.flatMap((r) => r.criteria)) {
    if (!even.includes(item.criterion)) continue;
    for (const pass of ["AB","BA","final"] as const) {
      gap[pass] -= signedGap(item.weight,item.scores.A[pass],item.scores.B[pass]);
      if (Math.abs(gap[pass]) < 1e-9) gap[pass] = 0;
    }
  }
  const stability = stabilityOf(gap,thresholds.drawMargin);
  const outcome = outcomeFromDelta(gap.final,stability,thresholds);
  const leader: Side | null = outcome === "SUDDEN_DEATH" ? null : gap.final > 0 ? "A" : "B";
  return { gap, stability, outcome, leader };
}

export function coverage(shots: readonly FilmShot[], side: Side) {
  const own = shots.filter((s) => s.fighter === side);
  const citations = own.flatMap((s) => s.factCheck?.perEvidence ?? []);
  const count = (mark: string) => citations.filter((item) => item.verdict === mark).length;
  return {
    total: citations.length, full: count("supported"), partial: count("partial"),
    unsupported: count("unsupported"), contradicted: count("contradicted"),
    absent: own.filter((s) => !s.evidence.length).length,
    missing: own.reduce((n,s) => n + (s.factCheck?.missingIds.length ?? 0),0),
    estimates: own.filter((s) => s.estimate).length,
  };
}
export function needsReview(shot: FilmShot) {
  return !shot.evidence.length || !shot.factCheck || shot.factCheck.fabricated ||
    !shot.factCheck.perEvidence.some((c) => c.verdict === "supported") ||
    shot.factCheck.perEvidence.some((c) => c.verdict === "contradicted");
}
