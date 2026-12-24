/**
 * Render the deterministic pre-vis motion clips and write the manifest.
 *
 * Usage:
 *   pnpm --filter @sf-fight-club/video previs
 *   pnpm --filter @sf-fight-club/video previs -- --only round-1,ko
 *
 * Output (apps/web/public/media/h3):
 *   previs/<variant>.mp4          motion reference for MiniMax H3
 *   previs/<variant>.cardtrack.json  normalized blank-placard keyframes
 *   posters/<variant>.png         poster frame
 *   manifest.json                 points at the best clip available per slot
 */

import { existsSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";

import { FINISHER_OUTCOMES, ROUND_CARD_IDS } from "../src/manifest.js";
import { isRoundCardVariant, previsCardTrack, previsFrameCount, renderPrevisFrame, resolvePrevisSpec } from "../src/previs.js";
import {
  ALL_VARIANTS,
  buildManifest,
  clipFileName,
  posterFileName,
  encodeMp4,
  encodePoster,
  ensureDirs,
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

function parseOnly(): string[] | null {
  const index = process.argv.indexOf("--only");
  if (index === -1) return null;
  const value = process.argv[index + 1];
  if (!value) throw new Error("--only needs a comma-separated variant list");
  return value.split(",").map((v) => v.trim()).filter((v) => v.length > 0);
}

async function main(): Promise<void> {
  await ensureDirs();
  const only = parseOnly();
  const variants = ALL_VARIANTS.filter((v) => !only || only.includes(v));
  if (variants.length === 0) throw new Error(`no known variants matched --only ${only?.join(",")}`);

  for (const variant of variants) {
    const spec = resolvePrevisSpec(variant);
    const frameCount = previsFrameCount(spec);
    const outPath = join(PREVIS_DIR, clipFileName(variant));
    const t0 = Date.now();

    const frameAt = (index: number): Uint8Array =>
      renderPrevisFrame(spec, (index / spec.fps) * 1000);

    await encodeMp4({
      outPath,
      width: spec.width,
      height: spec.height,
      fps: spec.fps,
      frames: (function* () {
        for (let i = 0; i < frameCount; i += 1) yield frameAt(i);
      })(),
    });

    // Poster on the settled frame for round cards, late frame for finishers.
    const posterIndex = isRoundCardVariant(variant) ? Math.min(frameCount - 1, Math.round(frameCount * 0.85)) : frameCount - 1;
    await encodePoster({
      outPath: join(POSTER_DIR, posterFileName(variant)),
      width: spec.width,
      height: spec.height,
      frame: frameAt(posterIndex),
    });

    if (isRoundCardVariant(variant)) {
      const track = previsCardTrack(spec);
      await writeFile(
        join(PREVIS_DIR, `${variant}.cardtrack.json`),
        `${JSON.stringify(track, null, 2)}\n`,
        "utf8",
      );
    }

    const probe = await ffprobe(outPath);
    console.log(
      `previs ${variant}: ${probe.width}x${probe.height} ${probe.durationMs}ms ${probe.codec} (${frameCount} frames, ${Date.now() - t0}ms)`,
    );
  }

  // Rebuild the manifest from what is on disk, preserving H3 entries.
  const existing = await readManifest();
  const entries: ClipEntry[] = [];
  for (const variant of ALL_VARIANTS) {
    const h3Path = join(OUT_DIR, clipFileName(variant));
    const previsPath = join(PREVIS_DIR, clipFileName(variant));
    const posterSrc = existsSync(join(POSTER_DIR, posterFileName(variant)))
      ? mediaPath("posters", posterFileName(variant))
      : undefined;
    const previous = existing
      ? [...existing.roundCards, ...Object.values(existing.finishers.defaults)].find(
          (clip) => clip.src === mediaPath(clipFileName(variant)),
        )
      : undefined;
    if (existsSync(h3Path)) {
      entries.push({
        variant,
        mode: "h3",
        src: mediaPath(clipFileName(variant)),
        ...(posterSrc ? { posterSrc } : {}),
        ...(previous?.model ? { model: previous.model } : {}),
        ...(previous?.taskId ? { taskId: previous.taskId } : {}),
        ...(previous?.prompt ? { prompt: previous.prompt } : {}),
        ...(previous?.referenceSrc ? { referenceSrc: previous.referenceSrc } : {}),
      });
    }
    if (existsSync(previsPath)) {
      entries.push({
        variant,
        mode: "previs",
        src: mediaPath("previs", clipFileName(variant)),
        ...(posterSrc ? { posterSrc } : {}),
      });
    }
  }

  const manifest = await writeManifest(
    await buildManifest({
      entries,
      byMatchResult: existing?.finishers.byMatchResult ?? {},
      generatedAt: new Date().toISOString(),
    }),
  );
  console.log(
    `manifest: ${manifest.roundCards.length} round cards, ${Object.keys(manifest.finishers.defaults).length} default finishers -> ${MANIFEST_PATH}`,
  );
  void ROUND_CARD_IDS;
  void FINISHER_OUTCOMES;
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
