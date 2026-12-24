import { turnStartMs, type ArenaTimeline } from "./timeline.js";

export type Speed = 1 | 2 | 4;

export const SPEEDS: readonly Speed[] = [1, 2, 4];

export interface PlaybackState {
  positionMs: number;
  playing: boolean;
  completed: boolean;
}

export const PLAYBACK_START: PlaybackState = { positionMs: 0, playing: true, completed: false };

export function isSpeed(value: number): value is Speed {
  return value === 1 || value === 2 || value === 4;
}

export function play(state: PlaybackState): PlaybackState {
  if (state.completed) return { positionMs: 0, playing: true, completed: false };
  return { ...state, playing: true };
}

export function pause(state: PlaybackState): PlaybackState {
  return { ...state, playing: false };
}

export function togglePlay(state: PlaybackState): PlaybackState {
  return state.playing ? pause(state) : play(state);
}

export function restart(state: PlaybackState): PlaybackState {
  return { positionMs: 0, playing: true, completed: false };
}

export function tick(state: PlaybackState, input: { dtMs: number; durationMs: number; speed: Speed }): PlaybackState {
  if (!state.playing || state.completed) return state;
  const positionMs = Math.min(input.durationMs, state.positionMs + Math.max(0, input.dtMs) * input.speed);
  if (positionMs >= input.durationMs) {
    return { positionMs: input.durationMs, playing: false, completed: true };
  }
  return { ...state, positionMs };
}

export function seek(state: PlaybackState, input: { positionMs: number; durationMs: number }): PlaybackState {
  const positionMs = Math.max(0, Math.min(input.durationMs, input.positionMs));
  return { positionMs, playing: state.playing, completed: positionMs >= input.durationMs };
}

export function jumpToTurn(state: PlaybackState, input: { timeline: ArenaTimeline; turn: number }): PlaybackState {
  return seek(state, {
    positionMs: turnStartMs(input.timeline, input.turn),
    durationMs: input.timeline.durationMs,
  });
}

export function jumpToMs(state: PlaybackState, input: { timeline: ArenaTimeline; timeMs: number }): PlaybackState {
  return seek(state, { positionMs: input.timeMs, durationMs: input.timeline.durationMs });
}

export function nextTurn(state: PlaybackState, input: { timeline: ArenaTimeline }): PlaybackState {
  const next = input.timeline.turns.find((turn) => turn.startMs > state.positionMs + 1);
  if (!next) return seek(state, { positionMs: input.timeline.durationMs, durationMs: input.timeline.durationMs });
  return seek(state, { positionMs: next.startMs, durationMs: input.timeline.durationMs });
}

export function previousTurn(state: PlaybackState, input: { timeline: ArenaTimeline }): PlaybackState {
  const earlier = input.timeline.turns.filter((turn) => turn.startMs < state.positionMs - 400);
  const target = earlier[earlier.length - 1];
  if (!target) return seek(state, { positionMs: 0, durationMs: input.timeline.durationMs });
  return seek(state, { positionMs: target.startMs, durationMs: input.timeline.durationMs });
}

export const PACING_MODES = ["Auto", "Host", "Pause on Beats", "Step"] as const;

export type PacingMode = (typeof PACING_MODES)[number];

export interface AnchorBeat {
  at: number;
  label: string;
  revealAt?: number;
}

export function anchorBeats(timeline: ArenaTimeline, pacing: PacingMode): AnchorBeat[] {
  if (pacing === "Auto") return [];
  return timeline.cues.flatMap((cue): AnchorBeat[] => {
    switch (cue.kind) {
      case "outcome":
      case "winner":
        return [{ at: Math.max(0, cue.t - 1), label: cue.kind === "outcome" ? "Verdict" : "Winner", revealAt: cue.t }];
      case "shot": {
        const turn = timeline.turnByNumber.get(cue.turn);
        if (!turn) return [];
        const label = cue.outcome === "backfire" ? "Fact-check" : cue.outcome === "crit" ? "Critical hit" : "Impact";
        const impact = { at: turn.impactAt, label };
        if (pacing === "Host") return [{ at: turn.endMs - 1, label: "Host take" }];
        if (pacing === "Step") return [{ at: turn.startMs, label: `Turn ${turn.turn}` }, impact];
        return cue.outcome === "crit" || cue.outcome === "backfire" ? [impact] : [];
      }
      case "scorecard":
        return [{ at: cue.t, label: "Round scorecard" }];
      case "status":
        return [];
      default:
        return pacing === "Step" ? [{ at: cue.t, label: cue.kind.replaceAll("_", " ") }] : [];
    }
  }).sort((a, b) => a.at - b.at);
}

export function positionInCut(from: ArenaTimeline, to: ArenaTimeline, positionMs: number): number {
  const beats = from.cues.filter((cue) => cue.kind !== "status");
  const nextIndex = beats.findIndex((cue) => cue.t > positionMs);
  const index = nextIndex < 0 ? beats.length - 1 : nextIndex - 1;
  const beat = beats[index];
  if (!beat) return 0;
  const targetIndex = to.cues.findIndex((cue) => cue.id === beat.id);
  const target = to.cues[targetIndex];
  if (!target) {
    const nextShared = beats.slice(index + 1)
      .map((cue) => to.cues.find((candidate) => candidate.id === cue.id))
      .find((cue) => cue !== undefined);
    return nextShared ? Math.max(0, nextShared.t - 1) : to.durationMs;
  }
  if (beat.kind === "shot" && target.kind === "shot") {
    const phase = from.turnByNumber.get(beat.turn)?.phases.find((window) =>
      positionMs >= window.startMs && positionMs < window.endMs,
    );
    const mapped = to.turnByNumber.get(target.turn)?.phases.find((window) => window.phase === phase?.phase);
    if (phase && mapped) {
      const progress = (positionMs - phase.startMs) / Math.max(1, phase.endMs - phase.startMs);
      return mapped.startMs + progress * (mapped.endMs - mapped.startMs);
    }
  }
  const end = beats[index + 1]?.t ?? from.durationMs;
  const targetEnd = to.cues.slice(targetIndex + 1).find((cue) => cue.kind !== "status")?.t ?? to.durationMs;
  const fraction = (positionMs - beat.t) / Math.max(1, end - beat.t);
  return target.t + fraction * (targetEnd - target.t);
}
