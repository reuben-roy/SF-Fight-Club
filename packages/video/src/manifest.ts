import { z } from "zod";
import type { MatchStatus } from "@sf-fight-club/schemas";

/**
 * Strict manifest contract for pre-generated MiniMax H3 media.
 *
 * Sources of truth, in order: schemas/contracts.ts (MatchStatus),
 * schemas/rubric.vc-default.json, docs/02-fight-system.md.
 *
 * Invariants enforced here:
 * - Results stay sealed: no finisher media is resolvable before `status === "complete"`.
 * - Card text is never baked into a clip: round cards carry a `cardTrack` so the web app
 *   can composite sharp HTML text onto a blank placard.
 * - Every absent clip has explicit in-engine fallback metadata.
 */

// ---------------------------------------------------------------------------
// Enums
// ---------------------------------------------------------------------------

export const MATCH_STATUSES = [
  "scheduled",
  "betting_open",
  "locked",
  "computing",
  "awaiting_vc",
  "sealed",
  "airing",
  "complete",
  "failed",
  "void",
] as const satisfies readonly MatchStatus[];

// Compile-time exhaustiveness: MatchStatus must not gain a value we do not gate on.
type MissingStatus = Exclude<MatchStatus, (typeof MATCH_STATUSES)[number]>;
const _allStatusesCovered: MissingStatus extends never ? true : never = true;
void _allStatusesCovered;

export const matchStatusSchema = z.enum(MATCH_STATUSES);

export const ROUND_CARD_IDS = ["round-1", "round-2", "round-3", "sudden-death"] as const;
export const roundCardIdSchema = z.enum(ROUND_CARD_IDS);
export type RoundCardId = z.infer<typeof roundCardIdSchema>;

export const FINISHER_OUTCOMES = ["ko", "decision", "sudden_death"] as const;
export const finisherOutcomeSchema = z.enum(FINISHER_OUTCOMES);
export type FinisherOutcome = z.infer<typeof finisherOutcomeSchema>;

export const clipModeSchema = z.enum(["h3", "previs"]);
export type ClipMode = z.infer<typeof clipModeSchema>;

// ---------------------------------------------------------------------------
// Card track
// ---------------------------------------------------------------------------

const unit = z.number().min(0).max(1);

/**
 * One normalized keyframe for the blank placard.
 * `x`/`y` are the top-left of the axis-aligned bounding box in 0..1 frame
 * coordinates, `width`/`height` are normalized sizes, `rotateDeg` is the
 * clockwise rotation of the card about its centre.
 */
export const cardTrackKeyframeSchema = z.strictObject({
  tMs: z.number().int().min(0),
  x: unit,
  y: unit,
  width: z.number().gt(0).max(1),
  height: z.number().gt(0).max(1),
  rotateDeg: z.number().min(-180).max(180),
});
export type CardTrackKeyframe = z.infer<typeof cardTrackKeyframeSchema>;

export const cardTrackSchema = z
  .array(cardTrackKeyframeSchema)
  .min(2)
  .superRefine((track, ctx) => {
    const first = track[0];
    if (first && first.tMs !== 0) {
      ctx.addIssue({ code: "custom", message: "cardTrack must start at tMs 0", path: [0, "tMs"] });
    }
    for (let i = 1; i < track.length; i += 1) {
      const prev = track[i - 1];
      const cur = track[i];
      if (prev && cur && cur.tMs <= prev.tMs) {
        ctx.addIssue({
          code: "custom",
          message: "cardTrack tMs must be strictly increasing",
          path: [i, "tMs"],
        });
      }
    }
    const last = track[track.length - 1];
    if (last && (last.x + last.width > 1 || last.y + last.height > 1)) {
      ctx.addIssue({
        code: "custom",
        message: "settled card keyframe must be fully inside the frame",
        path: [track.length - 1],
      });
    }
  });
export type CardTrack = z.infer<typeof cardTrackSchema>;

/** Linear interpolation between keyframes; clamps outside the tracked range. */
export function sampleCardTrack(track: CardTrack, tMs: number): CardTrackKeyframe {
  const first = track[0];
  const last = track[track.length - 1];
  if (!first || !last) {
    throw new Error("cardTrack is empty");
  }
  if (tMs <= first.tMs) return first;
  if (tMs >= last.tMs) return last;

  for (let i = 1; i < track.length; i += 1) {
    const a = track[i - 1];
    const b = track[i];
    if (!a || !b) continue;
    if (tMs <= b.tMs) {
      const span = b.tMs - a.tMs;
      const k = span === 0 ? 0 : (tMs - a.tMs) / span;
      const mix = (from: number, to: number): number => from + (to - from) * k;
      return {
        tMs: Math.round(tMs),
        x: mix(a.x, b.x),
        y: mix(a.y, b.y),
        width: mix(a.width, b.width),
        height: mix(a.height, b.height),
        rotateDeg: mix(a.rotateDeg, b.rotateDeg),
      };
    }
  }
  return last;
}

// ---------------------------------------------------------------------------
// Clips
// ---------------------------------------------------------------------------

const mediaPath = z
  .string()
  .min(1)
  .refine((src) => src.startsWith("/media/h3/"), { message: "src must live under /media/h3/" });

export const videoClipSchema = z.strictObject({
  src: mediaPath,
  mode: clipModeSchema,
  durationMs: z.number().int().min(1000).max(20000),
  width: z.number().int().min(256).max(5760),
  height: z.number().int().min(256).max(5760),
  posterSrc: mediaPath.optional(),
  /** Present only for mode "h3". */
  model: z.string().min(1).optional(),
  taskId: z.string().min(1).optional(),
  prompt: z.string().min(1).optional(),
  /** Reference media the clip was generated from (pre-vis motion or arena frame). */
  referenceSrc: z.string().min(1).optional(),
});
export type VideoClip = z.infer<typeof videoClipSchema>;

export const roundCardSchema = videoClipSchema.extend({
  id: roundCardIdSchema,
  /** Blank-placard track used to composite HTML text. Required for every round card. */
  cardTrack: cardTrackSchema,
  /**
   * Where the track came from: the pre-vis choreography (`previs`) or measured
   * from the generated clip (`measured`).
   */
  cardTrackSource: z.enum(["previs", "measured"]).optional(),
});
export type RoundCard = z.infer<typeof roundCardSchema>;

export const finisherClipSchema = videoClipSchema.extend({
  outcome: finisherOutcomeSchema,
});
export type FinisherClip = z.infer<typeof finisherClipSchema>;

export const sealedFinisherSchema = z.strictObject({
  matchId: z.string().min(1),
  resultHash: z.string().min(1),
  outcome: finisherOutcomeSchema,
  clip: finisherClipSchema,
});
export type SealedFinisher = z.infer<typeof sealedFinisherSchema>;

// ---------------------------------------------------------------------------
// Fallbacks
// ---------------------------------------------------------------------------

export const fallbackSchema = z.strictObject({
  strategy: z.enum(["dom-card", "arena-sprite-cutscene"]),
  label: z.string().min(1),
  reason: z.string().min(1),
});
export type Fallback = z.infer<typeof fallbackSchema>;

// ---------------------------------------------------------------------------
// Manifest
// ---------------------------------------------------------------------------

export const videoManifestSchema = z
  .strictObject({
    version: z.literal(1),
    basePath: z.literal("/media/h3"),
    generatedAt: z.string().min(1),
    roundCards: z.array(roundCardSchema).min(1),
    finishers: z.strictObject({
      /** Reusable per-outcome clips. An absent outcome falls back in-engine. */
      defaults: z.partialRecord(finisherOutcomeSchema, finisherClipSchema),
      byMatchResult: z.record(z.string().min(1), sealedFinisherSchema),
    }),
    fallbacks: z.strictObject({
      roundCard: fallbackSchema,
      finisher: fallbackSchema,
    }),
  })
  .superRefine((manifest, ctx) => {
    const seen = new Set<string>();
    manifest.roundCards.forEach((card, index) => {
      if (seen.has(card.id)) {
        ctx.addIssue({ code: "custom", message: `duplicate round card ${card.id}`, path: ["roundCards", index, "id"] });
      }
      seen.add(card.id);
      if (card.durationMs < card.cardTrack[card.cardTrack.length - 1]!.tMs) {
        ctx.addIssue({
          code: "custom",
          message: "cardTrack runs past the clip duration",
          path: ["roundCards", index, "cardTrack"],
        });
      }
    });

    for (const [key, entry] of Object.entries(manifest.finishers.byMatchResult)) {
      const expected = finisherKey(entry.matchId, entry.resultHash);
      if (key !== expected) {
        ctx.addIssue({
          code: "custom",
          message: `byMatchResult key must be "${expected}"`,
          path: ["finishers", "byMatchResult", key],
        });
      }
      if (entry.clip.outcome !== entry.outcome) {
        ctx.addIssue({
          code: "custom",
          message: "sealed finisher outcome must match its clip outcome",
          path: ["finishers", "byMatchResult", key, "clip", "outcome"],
        });
      }
    }
  });
export type VideoManifest = z.infer<typeof videoManifestSchema>;

// ---------------------------------------------------------------------------
// Resolvers
// ---------------------------------------------------------------------------

export function finisherKey(matchId: string, resultHash: string): string {
  return `${matchId}:${resultHash}`;
}

export type ResolvedClip<T> = { ok: true; clip: T } | { ok: false; fallback: Fallback };

/** Round cards are reusable and never sealed: safe to resolve at any match status. */
export function resolveRoundCard(manifest: VideoManifest, id: RoundCardId): ResolvedClip<RoundCard> {
  const clip = manifest.roundCards.find((card) => card.id === id);
  if (!clip) return { ok: false, fallback: manifest.fallbacks.roundCard };
  return { ok: true, clip };
}

/** Default (non-bespoke) outcome finisher, used when no sealed clip matches. */
export function resolveDefaultFinisher(
  manifest: VideoManifest,
  outcome: FinisherOutcome,
): ResolvedClip<FinisherClip> {
  const clip = manifest.finishers.defaults[outcome];
  if (!clip) return { ok: false, fallback: manifest.fallbacks.finisher };
  return { ok: true, clip };
}

/**
 * Sealed per-match finisher.
 *
 * Returns `null` unless the match is `complete`; a sealed, airing or otherwise
 * in-flight match never exposes winner media. The lookup is keyed by
 * `matchId + resultHash`, so a stale or guessed hash cannot leak a clip either.
 */
export function resolveSealedFinisher(
  manifest: VideoManifest,
  args: { matchId: string; resultHash: string; status: MatchStatus },
): SealedFinisher | null {
  if (args.status !== "complete") return null;
  if (args.matchId.length === 0 || args.resultHash.length === 0) return null;
  const entry = manifest.finishers.byMatchResult[finisherKey(args.matchId, args.resultHash)];
  if (!entry) return null;
  if (entry.matchId !== args.matchId || entry.resultHash !== args.resultHash) return null;
  return entry;
}
