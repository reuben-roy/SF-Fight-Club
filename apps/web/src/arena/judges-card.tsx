/**
 * The Judge's Card: the bout read as a scored contest, live.
 *
 * Everything here derives from cues the broadcast clock has already aired
 * (scorecard cues at or before now, impacts at or before now, receipts
 * already shown), so a live or replayed fight never leaks a sealed result.
 * Damage and scores are never recomputed: momentum reads `hpAfter` off the
 * script, rubric points are summed off aired scorecard rows, and evidence
 * counts come from the aired receipts. Presentation only.
 */

import type { ReactElement } from "react";

import type { Slot } from "@sf-fight-club/schemas";

import {
  CRITERION_LABELS,
  impactTimeOf,
  type ArenaState,
  type ArenaTimeline,
  type Receipt,
  type ScorecardCue,
} from "./timeline.js";
import type { ArenaFighter } from "./types.js";

export interface MomentumPoint {
  /** Cue id of the aired impact, or "start" for the opening 100-100. */
  cueId: string;
  atMs: number;
  hpA: number;
  hpB: number;
  /** A minus B. Positive means slot A is ahead on health. */
  diff: number;
}

/** HP differential after every aired shot/hammer impact, opening at 0. */
export function momentumPoints(timeline: ArenaTimeline, timeMs: number): MomentumPoint[] {
  const points: MomentumPoint[] = [{ cueId: "start", atMs: 0, hpA: 100, hpB: 100, diff: 0 }];
  for (const cue of timeline.cues) {
    if (cue.kind !== "shot" && cue.kind !== "hammer") continue;
    const atMs = impactTimeOf(cue, timeline);
    if (atMs > timeMs) break;
    points.push({
      cueId: cue.id,
      atMs,
      hpA: cue.hpAfter.A,
      hpB: cue.hpAfter.B,
      diff: cue.hpAfter.A - cue.hpAfter.B,
    });
  }
  return points;
}

/** Scorecard cues the clock has reached. A later round's card never appears early. */
export function airedScorecards(timeline: ArenaTimeline, timeMs: number): ScorecardCue[] {
  return timeline.cues.filter(
    (cue): cue is ScorecardCue => cue.kind === "scorecard" && cue.t <= timeMs,
  );
}

/**
 * Rubric points banked per corner from aired cards. A row's `to` is the
 * damaged corner, so the points belong to the other corner. Clashes
 * (`to: null`) bank nothing. Backfire penalties are not on card rows;
 * they land on the guilty corner at −1.5 each (docs/02).
 */
export function runningRubric(cards: readonly ScorecardCue[]): Record<Slot, number> {
  const totals: Record<Slot, number> = { A: 0, B: 0 };
  for (const card of cards) {
    for (const row of card.rows) {
      if (row.to === "A") totals.B += row.points;
      else if (row.to === "B") totals.A += row.points;
    }
  }
  return totals;
}

export interface StakesRemaining {
  round: number;
  name: string;
  weight: number;
}

/** Weighted points in rounds whose scorecard has not aired yet. */
export function stakesRemaining(
  timeline: ArenaTimeline,
  cards: readonly ScorecardCue[],
): { rounds: StakesRemaining[]; total: number } {
  const scored = new Set(cards.map((card) => card.round));
  const rounds = timeline.rounds
    .filter((slice) => !scored.has(slice.round))
    .map((slice) => ({
      round: slice.round,
      name: slice.name,
      weight: slice.criteria.reduce((sum, criterion) => sum + criterion.weight, 0),
    }));
  return { rounds, total: rounds.reduce((sum, round) => sum + round.weight, 0) };
}

export type EvidenceStatus = "supported" | "partial" | "estimate" | "fabricated";

export const EVIDENCE_STATUSES: readonly EvidenceStatus[] = [
  "supported",
  "partial",
  "estimate",
  "fabricated",
];

/** Aired-receipt evidence counted per corner and verdict. */
export function evidenceLedger(
  receipts: readonly Receipt[],
): Record<Slot, Record<EvidenceStatus, number>> {
  const ledger: Record<Slot, Record<EvidenceStatus, number>> = {
    A: { supported: 0, partial: 0, estimate: 0, fabricated: 0 },
    B: { supported: 0, partial: 0, estimate: 0, fabricated: 0 },
  };
  for (const receipt of receipts) {
    for (const item of receipt.evidence) {
      ledger[receipt.actor][item.status] += 1;
    }
  }
  return ledger;
}

function MomentumChart({ points }: { points: readonly MomentumPoint[] }): ReactElement {
  const width = 120;
  const height = 36;
  const mid = height / 2;
  const maxAbs = Math.max(10, ...points.map((point) => Math.abs(point.diff)));
  const coords = points.map((point, index) => {
    const x = points.length <= 1 ? 0 : (index / (points.length - 1)) * width;
    const y = mid - (point.diff / maxAbs) * (mid - 2);
    return { x, y };
  });
  // Step shape: the diff holds its value until the next aired blow lands.
  const stepPath = coords
    .map((coord, index) =>
      index === 0
        ? `M${coord.x.toFixed(1)},${coord.y.toFixed(1)}`
        : `H${coord.x.toFixed(1)}V${coord.y.toFixed(1)}`,
    )
    .join(" ");
  const last = points[points.length - 1];
  return (
    <svg
      className="arena-judges__chart"
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      role="img"
      aria-label={`Momentum chart. Health differential is ${last ? last.diff : 0}, ${last && last.diff > 0 ? "slot A ahead" : last && last.diff < 0 ? "slot B ahead" : "level"}.`}
    >
      <line x1="0" y1={mid} x2={width} y2={mid} className="arena-judges__chart-axis" />
      <path d={stepPath} className="arena-judges__chart-line" fill="none" />
      {last ? (
        <circle
          cx={points.length <= 1 ? 0 : width}
          cy={mid - (last.diff / maxAbs) * (mid - 2)}
          r="2"
          className="arena-judges__chart-dot"
        />
      ) : null}
    </svg>
  );
}

export interface JudgesCardProps {
  timeline: ArenaTimeline;
  state: ArenaState;
  fighters: Record<Slot, ArenaFighter>;
  receipts: readonly Receipt[];
}

export function JudgesCard({ timeline, state, fighters, receipts }: JudgesCardProps): ReactElement {
  const points = momentumPoints(timeline, state.timeMs);
  const last = points[points.length - 1];
  const leader =
    !last || last.diff === 0
      ? "LEVEL"
      : `${fighters[last.diff > 0 ? "A" : "B"].name.toUpperCase()} BY ${Math.abs(last.diff)} HP`;
  const cards = airedScorecards(timeline, state.timeMs);
  const latestCard = cards[cards.length - 1] ?? null;
  const rubric = runningRubric(cards);
  const stakes = stakesRemaining(timeline, cards);
  const ledger = evidenceLedger(receipts);
  const backfires = receipts.filter((receipt) => receipt.outcome === "backfire").length;

  return (
    <section className="arena-judges" aria-label="Judge's card">
      <div className="arena-judges__head">
        <span className="arena-judges__title">JUDGE&apos;S CARD</span>
        <span className="arena-judges__leader" data-slot={last && last.diff < 0 ? "B" : "A"}>
          {leader}
        </span>
        <span className="arena-judges__basis">AIRED CUES ONLY · RUBRIC PTS BANKED {rubric.A.toFixed(1)}—{rubric.B.toFixed(1)}</span>
      </div>

      <div className="arena-judges__grid">
        <div className="arena-judges__module">
          <h3>MOMENTUM · HP DIFF</h3>
          <MomentumChart points={points} />
          <p className="arena-judges__note">
            {fighters.A.name} minus {fighters.B.name} after every aired blow. The final gap is the
            weighted rubric gap, scaled for drama.
          </p>
        </div>

        <div className="arena-judges__module">
          <h3>{latestCard ? `ROUND ${latestCard.round} CARD` : "NO CARD AIRED YET"}</h3>
          {latestCard ? (
            <>
              <ul className="arena-judges__rows">
                {latestCard.rows.map((row) => (
                  <li key={row.criterion}>
                    <span>{CRITERION_LABELS[row.criterion]}</span>
                    <span data-slot="A" data-win={row.to === "B"}>
                      {row.A.toFixed(1)}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span data-slot="B" data-win={row.to === "A"}>
                      {row.B.toFixed(1)}
                    </span>
                    <span>{row.points.toFixed(1)} PTS</span>
                  </li>
                ))}
              </ul>
              <p className="arena-judges__note">
                {Math.round(latestCard.agreement * 100)}% judge agreement
                {stakes.total > 0
                  ? ` · ${stakes.total} pts still in play (${stakes.rounds.map((round) => `R${round.round} ${round.weight}`).join(" + ")})`
                  : " · every card aired"}
                .
              </p>
            </>
          ) : (
            <p className="arena-judges__note">
              Cards air at each round&apos;s end. {stakes.total} weighted points are at stake
              across R1–R3 ({stakes.rounds.map((round) => `${round.name} ${round.weight}`).join(" · ")}).
            </p>
          )}
        </div>

        <div className="arena-judges__module">
          <h3>EVIDENCE LEDGER</h3>
          <ul className="arena-judges__ledger">
            {(["A", "B"] as const).map((slot) => {
              const row = ledger[slot];
              const total = EVIDENCE_STATUSES.reduce((sum, status) => sum + row[status], 0);
              return (
                <li key={slot} data-slot={slot}>
                  <span className="arena-judges__ledger-name">{fighters[slot].name}</span>
                  <span>
                    {row.supported} supported · {row.partial} partial · {row.estimate} estimate · {row.fabricated} fabricated
                  </span>
                  <span>{total} aired</span>
                </li>
              );
            })}
          </ul>
          <p className="arena-judges__note">
            No source, no damage. Fabricated evidence backfires at −1.5 rubric pts each, max 3
            charges per fighter (−4.5), charged outside the banked card points above
            {backfires > 0 ? ` — ${backfires} on the clock so far` : ""}.
          </p>
        </div>
      </div>
    </section>
  );
}
