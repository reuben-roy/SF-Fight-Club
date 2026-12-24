/**
 * Shared I/O helpers for the video scripts.
 *
 * Everything here is I/O: ffmpeg encoding, file reads, manifest persistence.
 * The rendering and prompt logic stay pure in `src/`.
 */

import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  FINISHER_OUTCOMES,
  ROUND_CARD_IDS,
  videoManifestSchema,
  type CardTrack,
  type ClipMode,
  type FinisherClip,
  type FinisherOutcome,
  type RoundCard,
  type RoundCardId,
  type VideoManifest,
} from "../src/manifest.js";
import { DEFAULT_FINISHER_FILE, finisherFallback, roundCardFallback } from "../src/finishers.js";
import { isRoundCardVariant, previsCardTrack, resolvePrevisSpec, type PrevisVariant } from "../src/previs.js";
const here = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = resolve(here, "../../..");
export const OUT_DIR = join(REPO_ROOT, "apps/web/public/media/h3");
export const PREVIS_DIR = join(OUT_DIR, "previs");
export const POSTER_DIR = join(OUT_DIR, "posters");
export const MANIFEST_PATH = join(OUT_DIR, "manifest.json");

export const ALL_VARIANTS: PrevisVariant[] = [...ROUND_CARD_IDS, ...FINISHER_OUTCOMES];

export function mediaPath(...parts: string[]): string {
  return `/media/h3/${parts.join("/")}`;
}

export function posterFileName(variant: PrevisVariant): string {
  return clipFileName(variant).replace(/\.mp4$/, ".png");
}

export function clipFileName(variant: PrevisVariant): string {
  // Round cards own `<id>.mp4`; finishers are prefixed so `sudden_death` cannot
  // collide with the `sudden-death` round card.
  if (isRoundCardVariant(variant)) return `${variant}.mp4`;
  return DEFAULT_FINISHER_FILE[variant];
}

export async function ensureDirs(): Promise<void> {
  await mkdir(PREVIS_DIR, { recursive: true });
  await mkdir(POSTER_DIR, { recursive: true });
}

/** Pipe RGB24 frames into ffmpeg and encode an H.264 MP4. */
export async function encodeMp4(args: {
  outPath: string;
  width: number;
  height: number;
  fps: number;
  frames: AsyncIterable<Uint8Array> | Iterable<Uint8Array>;
}): Promise<void> {
  await mkdir(dirname(args.outPath), { recursive: true });
  const child = spawn(
    "ffmpeg",
    [
      "-y",
      "-loglevel",
      "error",
      "-f",
      "rawvideo",
      "-pix_fmt",
      "rgb24",
      "-s",
      `${args.width}x${args.height}`,
      "-r",
      String(args.fps),
      "-i",
      "-",
      "-an",
      "-c:v",
      "libx264",
      "-preset",
      "medium",
      "-crf",
      "18",
      "-pix_fmt",
      "yuv420p",
      "-movflags",
      "+faststart",
      args.outPath,
    ],
    { stdio: ["pipe", "inherit", "inherit"] },
  );

  const done = new Promise<void>((resolvePromise, reject) => {
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolvePromise();
      else reject(new Error(`ffmpeg exited with code ${code}`));
    });
  });

  for await (const frame of args.frames) {
    if (!child.stdin.write(frame)) {
      await new Promise<void>((r) => child.stdin.once("drain", r));
    }
  }
  child.stdin.end();
  await done;
}

/** Write a single RGB24 frame as a PNG poster. */
export async function encodePoster(args: {
  outPath: string;
  width: number;
  height: number;
  frame: Uint8Array;
}): Promise<void> {
  await mkdir(dirname(args.outPath), { recursive: true });
  const child = spawn(
    "ffmpeg",
    [
      "-y",
      "-loglevel",
      "error",
      "-f",
      "rawvideo",
      "-pix_fmt",
      "rgb24",
      "-s",
      `${args.width}x${args.height}`,
      "-i",
      "-",
      "-frames:v",
      "1",
      args.outPath,
    ],
    { stdio: ["pipe", "inherit", "inherit"] },
  );
  const done = new Promise<void>((resolvePromise, reject) => {
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolvePromise() : reject(new Error(`ffmpeg poster exit ${code}`))));
  });
  child.stdin.write(args.frame);
  child.stdin.end();
  await done;
}

export interface ProbeResult {
  width: number;
  height: number;
  durationMs: number;
  codec: string;
}

export async function ffprobe(path: string): Promise<ProbeResult> {
  const child = spawn(
    "ffprobe",
    [
      "-v",
      "error",
      "-select_streams",
      "v:0",
      "-show_entries",
      "stream=width,height,codec_name:format=duration",
      "-of",
      "json",
      path,
    ],
    { stdio: ["ignore", "pipe", "inherit"] },
  );
  let out = "";
  child.stdout.on("data", (chunk: Buffer) => {
    out += chunk.toString();
  });
  await new Promise<void>((resolvePromise, reject) => {
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolvePromise() : reject(new Error(`ffprobe exit ${code}`))));
  });
  const parsed = JSON.parse(out) as {
    streams?: { width?: number; height?: number; codec_name?: string }[];
    format?: { duration?: string };
  };
  const stream = parsed.streams?.[0];
  if (!stream?.width || !stream?.height) throw new Error(`ffprobe found no video stream in ${path}`);
  return {
    width: stream.width,
    height: stream.height,
    durationMs: Math.round(Number(parsed.format?.duration ?? "0") * 1000),
    codec: stream.codec_name ?? "unknown",
  };
}

export function dataUri(path: string, mimeType: string): string {
  // Synchronous read keeps the call sites simple; clips are small.
  const bytes = readFileSync(path);
  return `data:${mimeType};base64,${bytes.toString("base64")}`;
}

export async function readManifest(): Promise<VideoManifest | null> {
  if (!existsSync(MANIFEST_PATH)) return null;
  const raw = await readFile(MANIFEST_PATH, "utf8");
  return videoManifestSchema.parse(JSON.parse(raw));
}

export async function writeManifest(manifest: VideoManifest): Promise<VideoManifest> {
  const parsed = videoManifestSchema.parse(manifest);
  await mkdir(OUT_DIR, { recursive: true });
  await writeFile(MANIFEST_PATH, `${JSON.stringify(parsed, null, 2)}\n`, "utf8");
  return parsed;
}

export interface ClipEntry {
  variant: PrevisVariant;
  mode: ClipMode;
  src: string;
  posterSrc?: string;
  model?: string;
  taskId?: string;
  prompt?: string;
  referenceSrc?: string;
  /** Probed from the real file; falls back to the pre-vis spec when absent. */
  durationMs?: number;
  width?: number;
  height?: number;
}

/**
 * Rebuild the manifest from whatever clips exist on disk.
 * H3 clips win over pre-vis clips; a missing clip leaves the fallback metadata.
 */
export async function buildManifest(args: {
  entries: ClipEntry[];
  byMatchResult?: VideoManifest["finishers"]["byMatchResult"];
  generatedAt: string;
  /** Measured card tracks keyed by round-card id. */
  measuredTracks?: Partial<Record<RoundCardId, CardTrack>>;
}): Promise<VideoManifest> {
  const pick = (variant: PrevisVariant): ClipEntry | undefined =>
    args.entries.find((e) => e.variant === variant && e.mode === "h3") ??
    args.entries.find((e) => e.variant === variant && e.mode === "previs");

  const roundCards: RoundCard[] = [];
  for (const id of ROUND_CARD_IDS) {
    const entry = pick(id);
    if (!entry) continue;
    const spec = resolvePrevisSpec(id);
    const measured = args.measuredTracks?.[id];
    const track: CardTrack = measured ?? previsCardTrack(spec);
    roundCards.push({
      id,
      src: entry.src,
      mode: entry.mode,
      durationMs: entry.durationMs ?? spec.durationMs,
      width: entry.width ?? spec.width,
      height: entry.height ?? spec.height,
      cardTrack: track,
      cardTrackSource: measured ? "measured" : "previs",
      ...(entry.posterSrc ? { posterSrc: entry.posterSrc } : {}),
      ...(entry.model ? { model: entry.model } : {}),
      ...(entry.taskId ? { taskId: entry.taskId } : {}),
      ...(entry.prompt ? { prompt: entry.prompt } : {}),
      ...(entry.referenceSrc ? { referenceSrc: entry.referenceSrc } : {}),
    });
  }

  const defaults = {} as Record<FinisherOutcome, FinisherClip>;
  for (const outcome of FINISHER_OUTCOMES) {
    const entry = pick(outcome);
    if (!entry) continue;
    const spec = resolvePrevisSpec(outcome);
    defaults[outcome] = {
      outcome,
      src: entry.src,
      mode: entry.mode,
      durationMs: entry.durationMs ?? spec.durationMs,
      width: entry.width ?? spec.width,
      height: entry.height ?? spec.height,
      ...(entry.posterSrc ? { posterSrc: entry.posterSrc } : {}),
      ...(entry.model ? { model: entry.model } : {}),
      ...(entry.taskId ? { taskId: entry.taskId } : {}),
      ...(entry.prompt ? { prompt: entry.prompt } : {}),
      ...(entry.referenceSrc ? { referenceSrc: entry.referenceSrc } : {}),
    };
  }

  return {
    version: 1,
    basePath: "/media/h3",
    generatedAt: args.generatedAt,
    roundCards,
    finishers: { defaults, byMatchResult: args.byMatchResult ?? {} },
    fallbacks: {
      roundCard: roundCardFallback("No round-card clip is present for this round; render the card as a DOM overlay."),
      finisher: finisherFallback("No finisher clip is present for this outcome; play the in-engine arena result cutscene."),
    },
  };
}

export { isRoundCardVariant };
export type { RoundCardId };