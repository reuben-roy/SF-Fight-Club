import { useEffect, useRef, useState, type ReactElement, type RefObject } from "react";
import type { Cue } from "@sf-fight-club/schemas";
import {
  resolveDefaultFinisher, resolveRoundCard, resolveSealedFinisher, sampleCardTrack, videoManifestSchema,
  type CardTrackKeyframe, type FinisherClip, type RoundCard, type VideoManifest,
} from "@sf-fight-club/video";

import type { ArenaScreenProps } from "./types.js";
import type { PlaybackState, Speed } from "./playback.js";

const FINISHER_OUTCOME = { KO: "ko", DECISION: "decision", SUDDEN_DEATH: "sudden_death", BYE: null, WALKOVER: null } as const;
const QUESTIONS = {
  1: "Who has the stronger market?",
  2: "Who can defend their lead?",
  3: "Who can execute faster?",
};

export function useH3Manifest(): VideoManifest | null {
  const [manifest, setManifest] = useState<VideoManifest | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    void fetch("/media/h3/manifest.json", { signal: controller.signal })
      .then(async (response) => response.ok ? videoManifestSchema.parse(await response.json()) : null)
      .then((value) => { if (!controller.signal.aborted) setManifest(value); })
      .catch(() => undefined);
    return () => controller.abort();
  }, []);
  return manifest;
}

export function placardOpacity(box: CardTrackKeyframe): number {
  if (box.width > 0.55 || box.height < 0.18 || box.y > 0.70) return 0;
  return Math.min(1, (0.55 - box.width) / 0.06, (box.height - 0.18) / 0.04, (0.70 - box.y) / 0.05);
}

type MediaScene =
  | { kind: "card"; clip: RoundCard; label: string; question: string }
  | { kind: "finisher"; clip: FinisherClip };

export function selectH3Scene({ manifest, beat, outcome, status, matchId, resultHash, revealHeld }: {
  manifest: VideoManifest | null;
  beat: Cue | null;
  outcome: Extract<Cue, { kind: "outcome" }> | null;
  status: ArenaScreenProps["mediaStatus"];
  matchId: string;
  resultHash?: string;
  revealHeld: boolean;
}): MediaScene | null {
  if (!manifest || !beat) return null;
  if (beat.kind === "round_title" || beat.kind === "sudden_death") {
    const result = resolveRoundCard(manifest, beat.kind === "round_title" ? `round-${beat.round}` : "sudden-death");
    if (!result.ok) return null;
    return beat.kind === "round_title"
      ? { kind: "card", clip: result.clip, label: `Round ${beat.round} · ${beat.name}`, question: QUESTIONS[beat.round] }
      : { kind: "card", clip: result.clip, label: "Sudden death", question: "Who makes the stronger closing case?" };
  }
  if (revealHeld || (status !== "complete" && status !== "live") ||
      (beat.kind !== "finisher" && beat.kind !== "winner") || !outcome || outcome.t > beat.t) return null;
  const sealed = status === "complete" && resultHash ? resolveSealedFinisher(manifest, { matchId, resultHash, status }) : null;
  if (sealed) return { kind: "finisher", clip: sealed.clip };
  const key = FINISHER_OUTCOME[outcome.outcome];
  if (!key) return null;
  const result = resolveDefaultFinisher(manifest, key);
  return result.ok ? { kind: "finisher", clip: result.clip } : null;
}

export function H3MediaOverlay({ scene, playing, speed, muted, playback, startMs, endMs, clockRate, hp }: {
  scene: MediaScene;
  playing: boolean;
  speed: Speed;
  muted: boolean;
  playback: RefObject<PlaybackState>;
  startMs: number;
  endMs: number;
  clockRate: number;
  hp: { A: number; B: number };
}): ReactElement | null {
  const videoRef = useRef<HTMLVideoElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const { clip } = scene;
  const mediaRate = clip.durationMs / Math.max(1, endMs - startMs);
  const track = scene.kind === "card" ? scene.clip.cardTrack : null;

  useEffect(() => {
    const video = videoRef.current;
    if (!video || failed) return;
    let raf = 0;

    function sync() {
      if (!video) return;
      const expected = Math.max(0, Math.min(clip.durationMs / 1000 - 0.04,
        (playback.current.positionMs - startMs) * mediaRate / 1000));
      if (video.readyState >= 1 && !video.seeking && Math.abs(video.currentTime - expected) > (playing ? 0.25 : 0.04)) {
        video.currentTime = expected;
      }
      const placard = cardRef.current;
      if (track && placard) {
        const box = sampleCardTrack(track, video.currentTime * 1000);
        const opacity = placardOpacity(box);
        Object.assign(placard.style, {
          left: `${box.x * 100}%`, top: `${box.y * 100}%`,
          width: `${box.width * 100}%`, height: `${box.height * 100}%`,
          transform: `rotate(${box.rotateDeg}deg)`,
          opacity: String(opacity),
          visibility: opacity > 0 ? "visible" : "hidden",
        });
      }
      raf = requestAnimationFrame(sync);
    }

    video.playbackRate = Math.max(0.0625, Math.min(16, speed * mediaRate * clockRate));
    if (playing) void video.play().catch(() => {
      if (!video.muted) {
        video.muted = true;
        void video.play().catch(() => undefined);
      }
    });
    else if (!video.paused) video.pause();
    sync();
    return () => cancelAnimationFrame(raf);
  }, [clip.durationMs, clockRate, failed, mediaRate, muted, playback, playing, speed, startMs, track]);

  if (failed) return null;
  return (
    <div className="arena-h3" data-h3-kind={scene.kind} data-ready={ready}>
      <video ref={videoRef} src={clip.src} poster={clip.posterSrc} muted={muted} playsInline
        preload="auto" onLoadedData={() => setReady(true)} onError={() => setFailed(true)}
        aria-label={scene.kind === "card" ? "H3 ring card" : "H3 finisher"} />
      {scene.kind === "card" ? <div className="arena-h3__placard" ref={cardRef}>
        <strong>{scene.label}</strong>
        <span>{scene.question}</span>
        <b>{hp.A} HP · {hp.B} HP</b>
      </div> : null}
    </div>
  );
}
