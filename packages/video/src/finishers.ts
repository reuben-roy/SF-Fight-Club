/**
 * Pre-generated sealed video finishers.
 *
 * Finishers are image-to-video: the opening frame is an actual SF Fight Club
 * arena frame, so the generated clip matches the arena's pixel-art look with no
 * asset-flip whiplash and no baked text.
 *
 * Bespoke per-match finishers are keyed strictly by `matchId + resultHash` and
 * are only resolvable through `resolveSealedFinisher` once the match is
 * `complete`.
 */

import { buildFinisherPrompt, H3_MODEL, type H3SubmitRequest } from "./h3.js";
import { finisherKey, type Fallback, type FinisherClip, type FinisherOutcome, type SealedFinisher } from "./manifest.js";

export interface FinisherSpec {
  outcome: FinisherOutcome;
  label: string;
  summary: string;
}

export const FINISHER_SPECS: Record<FinisherOutcome, FinisherSpec> = {
  ko: {
    outcome: "ko",
    label: "Knockout",
    summary: "Clean finishing blow, opponent drops to the canvas, winner raises both arms.",
  },
  decision: {
    outcome: "decision",
    label: "Decision",
    summary: "Referee steps in and raises the winner's hand.",
  },
  sudden_death: {
    outcome: "sudden_death",
    label: "Sudden death",
    summary: "Strobing spotlight, simultaneous lunge, deciding blow and knockout.",
  },
};

export const DEFAULT_FINISHER_FILE: Record<FinisherOutcome, string> = {
  ko: "finisher-ko.mp4",
  decision: "finisher-decision.mp4",
  sudden_death: "finisher-sudden-death.mp4",
};

export interface BuildFinisherRequestArgs {
  outcome: FinisherOutcome;
  /** Public URL of the arena frame used as the opening frame. */
  seedImageUrl: string;
  seedImageMimeType?: "image/jpeg" | "image/png" | "image/webp";
  duration?: number;
  resolution?: "480P" | "768P" | "2K";
}

/** Image-to-video request for one outcome treatment. */
export function buildFinisherRequest(args: BuildFinisherRequestArgs): H3SubmitRequest {
  return {
    model: H3_MODEL,
    prompt: buildFinisherPrompt(args.outcome),
    duration: args.duration ?? 4,
    resolution: args.resolution ?? "768P",
    // Image-to-video takes its ratio from the opening frame.
    ratio: "adaptive",
    firstFrame: {
      url: args.seedImageUrl,
      ...(args.seedImageMimeType ? { mimeType: args.seedImageMimeType } : {}),
    },
  };
}

/** Deterministic, non-guessable-from-outcome file name for a bespoke clip. */
export function bespokeFinisherFileName(matchId: string, resultHash: string, outcome: FinisherOutcome): string {
  const safe = (value: string): string => value.replace(/[^a-zA-Z0-9]/g, "").slice(0, 24);
  return `finisher-${safe(matchId)}-${safe(resultHash).slice(0, 12)}-${outcome.replace(/_/g, "-")}.mp4`;
}

export function createSealedFinisher(args: {
  matchId: string;
  resultHash: string;
  outcome: FinisherOutcome;
  clip: FinisherClip;
}): SealedFinisher {
  if (args.clip.outcome !== args.outcome) {
    throw new Error(`clip outcome ${args.clip.outcome} does not match sealed outcome ${args.outcome}`);
  }
  return {
    matchId: args.matchId,
    resultHash: args.resultHash,
    outcome: args.outcome,
    clip: args.clip,
  };
}

export function sealedFinisherKey(entry: Pick<SealedFinisher, "matchId" | "resultHash">): string {
  return finisherKey(entry.matchId, entry.resultHash);
}

/** Explicit in-engine fallback when a clip is absent. */
export function finisherFallback(reason: string): Fallback {
  return {
    strategy: "arena-sprite-cutscene",
    label: "Play the in-engine arena result cutscene",
    reason,
  };
}

export function roundCardFallback(reason: string): Fallback {
  return {
    strategy: "dom-card",
    label: "Render the round card as a DOM overlay",
    reason,
  };
}
