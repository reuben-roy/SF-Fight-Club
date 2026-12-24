/**
 * Import finished MiniMax-H3 clips into the web app's media directory.
 *
 * Usage:
 *   pnpm --filter @sf-fight-club/video exec tsx scripts/import-h3.ts --results ./results.json
 *
 * `results.json` maps a variant to the connector's query output:
 *   { "round-1": { "task_id": "...", "video_url": "...", "node_id": "..." }, ... }
 *
 * For every clip this downloads the MP4, probes it, and — for round cards —
 * measures where the blank placard actually is so the composited HTML text
 * lands on the card rather than on the pre-vis plan.
 */

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { buildFinisherPrompt, buildRoundCardPrompt } from "../src/h3.js";
import { detectCard } from "../src/measure.js";
import {
  cardTrackSchema,
  FINISHER_OUTCOMES,
  ROUND_CARD_IDS,
  type CardTrack,
  type CardTrackKeyframe,
  type RoundCardId,
} from "../src/manifest.js";
import { isRoundCardVariant, previsCardTrack, resolvePrevisSpec, type PrevisVariant } from "../src/previs.js";
import {
  buildManifest,
  clipFileName,
  posterFileName,
  ffprobe,
  MANIFEST_PATH,
  mediaPath,
  OUT_DIR,
  POSTER_DIR,
  PREVIS_DIR,
  readManifest,
  writeManifest,
  type ClipEntry,
} from "./lib.js";

interface TaskResult {
  task_id?: string;
  video_url?: string;
  node_id?: string;
}

function argValue(flag: string): string {
  const index = process.argv.indexOf(flag);
  const value = index === -1 ? null : process.argv[index + 1];
  if (!value) throw new Error(`${flag} needs a value`);
  return value;
}

/** Decode `count` evenly spaced RGB24 frames from a clip. */
async function decodeFrames(path: string, width: number, height: number, count: number): Promise<Uint8Array[]> {
  const fps = count / 4;
  const child = spawn(
    "ffmpeg",
    [
      "-loglevel",
      "error",
      "-i",
      path,
      "-vf",
      `fps=${fps}`,
      "-frames:v",
      String(count),
      "-f",
      "rawvideo",
      "-pix_fmt",
      "rgb24",
      "-",
    ],
    { stdio: ["ignore", "pipe", "inherit"] },
  );
  const chunks: Buffer[] = [];
  child.stdout.on("data", (chunk: Buffer) => chunks.push(chunk));
  await new Promise<void>((resolvePromise, reject) => {
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolvePromise() : reject(new Error(`ffmpeg decode exit ${code}`))));
  });
  const all = Buffer.concat(chunks);
  const frameSize = width * height * 3;
  const frames: Uint8Array[] = [];
  for (let offset = 0; offset + frameSize <= all.length; offset += frameSize) {
    frames.push(new Uint8Array(all.subarray(offset, offset + frameSize)));
  }
  return frames;
}

/**
 * Measure the placard track from a generated clip.
 * Frames where the card cannot be found (entering frame, occluded, glare) keep
 * the pre-vis value; the track is only used when the settled frames are solid.
 */
async function measureTrack(variant: RoundCardId, path: string, width: number, height: number, durationMs: number): Promise<CardTrack | null> {
  const spec = resolvePrevisSpec(variant);
  const planned = previsCardTrack(spec);
  const sampleCount = Math.min(40, Math.max(8, Math.round(durationMs / 100)));
  const frames = await decodeFrames(path, width, height, sampleCount);
  if (frames.length === 0) return null;

  const keyframes: CardTrackKeyframe[] = [];
  let detected = 0;
  let settledDetected = 0;
  const settleFrom = Math.floor(frames.length * 0.6);

  for (let i = 0; i < frames.length; i += 1) {
    const tMs = Math.round((i / (frames.length - 1)) * durationMs);
    const detection = detectCard(frames[i]!, width, height);
    if (detection) {
      detected += 1;
      if (i >= settleFrom) settledDetected += 1;
      keyframes.push({
        tMs: i === 0 ? 0 : tMs,
        x: detection.x,
        y: detection.y,
        width: detection.width,
        height: detection.height,
        rotateDeg: detection.rotateDeg,
      });
    } else {
      const fallback = planned[Math.min(planned.length - 1, Math.round((tMs / durationMs) * (planned.length - 1)))]!;
      keyframes.push({ ...fallback, tMs: i === 0 ? 0 : tMs });
    }
  }

  const settledFrames = frames.length - settleFrom;
  const coverage = detected / frames.length;
  const settledCoverage = settledDetected / settledFrames;
  console.log(
    `  card measurement: ${detected}/${frames.length} frames detected (settled ${settledDetected}/${settledFrames})`,
  );
  if (settledCoverage < 0.9 || coverage < 0.5) return null;

  // Enforce strictly increasing time and a settled card inside the frame.
  for (let i = 1; i < keyframes.length; i += 1) {
    if (keyframes[i]!.tMs <= keyframes[i - 1]!.tMs) keyframes[i]!.tMs = keyframes[i - 1]!.tMs + 1;
  }
  const last = keyframes[keyframes.length - 1]!;
  last.x = Math.min(last.x, 1 - last.width);
  last.y = Math.min(last.y, 1 - last.height);

  const parsed = cardTrackSchema.safeParse(keyframes);
  if (!parsed.success) {
    console.log(`  measured track rejected by schema: ${parsed.error.issues[0]?.message}`);
    return null;
  }
  return parsed.data;
}

async function download(url: string, outPath: string): Promise<void> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`download failed ${response.status}`);
  await writeFile(outPath, Buffer.from(await response.arrayBuffer()));
}

async function main(): Promise<void> {
  const resultsPath = argValue("--results");
  const results = JSON.parse(await readFile(resultsPath, "utf8")) as Record<string, TaskResult>;
  const manifest = await readManifest();
  if (!manifest) throw new Error(`no manifest at ${MANIFEST_PATH}; run the previs script first`);

  const entries: ClipEntry[] = [];
  const measuredTracks: Partial<Record<RoundCardId, CardTrack>> = {};

  for (const variant of [...ROUND_CARD_IDS, ...FINISHER_OUTCOMES] as PrevisVariant[]) {
    const result = results[variant];
    if (!result?.video_url) continue;

    const outPath = join(OUT_DIR, clipFileName(variant));
    await download(result.video_url, outPath);
    const probe = await ffprobe(outPath);
    console.log(
      `${variant}: ${probe.width}x${probe.height} ${probe.durationMs}ms ${probe.codec} -> ${outPath}`,
    );

    const posterPath = join(POSTER_DIR, posterFileName(variant));
    const entry: ClipEntry = {
      variant,
      mode: "h3",
      src: mediaPath(clipFileName(variant)),
      model: "MiniMax-H3",
      durationMs: probe.durationMs,
      width: probe.width,
      height: probe.height,
      ...(result.task_id ? { taskId: result.task_id } : {}),
      ...(existsSync(posterPath) ? { posterSrc: mediaPath("posters", posterFileName(variant)) } : {}),
      prompt: isRoundCardVariant(variant) ? buildRoundCardPrompt(variant) : buildFinisherPrompt(variant),
      referenceSrc: isRoundCardVariant(variant)
        ? mediaPath("previs", clipFileName(variant))
        : mediaPath("seeds", `seed-${variant.replace(/_/g, "-")}.png`),
    };
    entries.push(entry);

    if (isRoundCardVariant(variant)) {
      const track = await measureTrack(variant, outPath, probe.width, probe.height, probe.durationMs);
      if (track) {
        measuredTracks[variant] = track;
        console.log(`  using measured cardTrack for ${variant}`);
      } else {
        console.log(`  keeping pre-vis cardTrack for ${variant}`);
      }
    }
  }

  // Keep whatever is already on disk for slots this run did not touch.
  for (const clip of [...manifest.roundCards, ...Object.values(manifest.finishers.defaults)]) {
    const variant = "id" in clip ? clip.id : clip.outcome;
    if (entries.some((e) => e.variant === variant)) continue;
    entries.push({
      variant,
      mode: clip.mode,
      src: clip.src,
      ...(clip.posterSrc ? { posterSrc: clip.posterSrc } : {}),
      ...(clip.model ? { model: clip.model } : {}),
      ...(clip.taskId ? { taskId: clip.taskId } : {}),
      ...(clip.prompt ? { prompt: clip.prompt } : {}),
      ...(clip.referenceSrc ? { referenceSrc: clip.referenceSrc } : {}),
      ...(clip.mode === "h3" ? { durationMs: clip.durationMs, width: clip.width, height: clip.height } : {}),
    });
  }

  const written = await writeManifest(
    await buildManifest({
      entries,
      byMatchResult: manifest.finishers.byMatchResult,
      generatedAt: new Date().toISOString(),
      measuredTracks,
    }),
  );
  const measured = written.roundCards.filter((c) => c.cardTrackSource === "measured").length;
  console.log(
    `manifest: ${written.roundCards.length} round cards (${measured} with measured tracks), ${Object.keys(written.finishers.defaults).length} default finishers`,
  );
  void PREVIS_DIR;
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
