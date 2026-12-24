import { outcomeFromDelta, signedGap, stabilityOf } from "@sf-fight-club/engine";
import type { CriterionId } from "@sf-fight-club/schemas";
import type { FilmShot } from "../data/demo-bundle.js";
import type { Member, Scorecard, Side } from "./ballots.js";
import type { Recording } from "./recording.js";

function lead(a: number, b: number) {
  return a === b ? "tie" as const : a > b ? "A" as const : "B" as const;
}
export function recordedCard(record: Recording): Scorecard {
  return Object.fromEntries(record.film.rounds.flatMap((round) => round.criteria.map(({ criterion,scores }) =>
    [criterion,lead(scores.A.final,scores.B.final)])));
}
export function orderChanges(record: Recording) {
  return record.film.rounds.flatMap((r) => r.criteria).flatMap(({ criterion,scores }) => {
    const AB = lead(scores.A.AB,scores.B.AB);
    const BA = lead(scores.A.BA,scores.B.BA);
    return AB === BA ? [] : [{criterion,AB,BA}];
  });
}

export type CallComparison = ReturnType<typeof compareCards>[number];
export function compareCards(record: Recording, people: Member[]) {
  const panel = people.filter((p) => p.role !== "audience");
  const rows = record.film.rounds.flatMap((r) => r.criteria).map(({ criterion,weight,scores }) => {
    const votes = { A: 0, B: 0, tie: 0 };
    for (const p of panel) {
      const pick = p.final?.card?.[criterion];
      if (pick) votes[pick]++;
    }
    const official = lead(scores.A.final,scores.B.final);
    const total = votes.A + votes.B + votes.tie;
    return {
      criterion, weight, votes, total, matched:votes[official], different:total-votes[official],
      official, AB:lead(scores.A.AB,scores.B.AB), BA:lead(scores.A.BA,scores.B.BA),
    };
  });
  return rows.filter((row) => row.total).sort((a,b) => b.different-a.different || b.weight-a.weight);
}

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

export function caseFile({ film, research }: Recording, criterion: CriterionId) {
  const tagged = film.shots.filter((shot) => shot.criterion === criterion);
  const sides = (["A","B"] as const).map((side) => {
    const shots = tagged.filter((s) => s.fighter === side);
    const intact = shots.filter((s) => !research?.fragments.includes(s.id));
    const cited = new Set(shots.flatMap((s) => s.evidence));
    const pages = new Set(film.evidence.filter((e) => cited.has(e.id)).map((e) => pageKey(e.url)));
    return {
      side, shots, pages: pages.size, fragments: shots.length - intact.length,
      supported: intact.filter((s) => !needsReview(s)).length,
    };
  });
  return { tagged:tagged.length, sides };
}

function pageKey(raw: string) {
  try {
    const url = new URL(raw);
    url.hash = "";
    return url.href;
  } catch { return raw; }
}

export function traceResearch({ film }: Recording) {
  const dossier = new Set(film.evidence.filter((e) => e.foundBy.kind === "dossier").map((e) => pageKey(e.url)));
  const rows = film.evidence.flatMap((item) => {
    if (item.foundBy.kind !== "scouting") return [];
    const page = pageKey(item.url);
    const citations = film.shots.filter((s) => s.evidence.includes(item.id)).map((s) => ({
      id:s.id, headline:s.headline, verdict:s.factCheck?.perEvidence.find((p) => p.evidenceId === item.id)?.verdict,
    }));
    return [{ item, page, slot:item.foundBy.fighter, inDossier:dossier.has(page), citations }];
  });
  const used = rows.filter((r) => r.citations.length > 0);
  const extra = new Set(used.filter((r) => !r.inDossier).map((r) => r.page));
  return { rows, used:used.length, newPages:extra.size, citations:used.flatMap((r) => r.citations).length };
}
