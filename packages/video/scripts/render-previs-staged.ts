/**
 * Render round-card pre-vis motion references into `prepared-media/` without
 * touching the shipped pre-vis clips, posters or manifest.
 *
 * Use this when a new pre-vis revision needs to be sent to MiniMax H3 as a
 * motion reference while the currently shipped clips still reference the
 * pre-vis in `apps/web/public/media/h3/previs/`. Promote the staged files into
 * that folder only once the new clips are accepted.
 *
 * Usage:
 *   pnpm --filter @sf-fight-club/video exec tsx scripts/render-previs-staged.ts
 *   pnpm --filter @sf-fight-club/video exec tsx scripts/render-previs-staged.ts round-1
 */

import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { ROUND_CARD_IDS, type RoundCardId } from "../src/manifest.js";
import { previsFrameCount, renderPrevisFrame, resolvePrevisSpec } from "../src/previs.js";
import { encodeMp4 } from "./lib.js";

const outDir = fileURLToPath(new URL("../prepared-media", import.meta.url));

async function main(): Promise<void> {
  const requested = process.argv.slice(2).filter((arg) => !arg.startsWith("--"));
  const ids = (requested.length > 0 ? requested : [...ROUND_CARD_IDS]) as RoundCardId[];
  await mkdir(outDir, { recursive: true });

  for (const id of ids) {
    const spec = resolvePrevisSpec(id);
    const frameCount = previsFrameCount(spec);
    const outPath = join(outDir, `${id}-video-creater-ready.mp4`);
    await encodeMp4({
      outPath,
      width: spec.width,
      height: spec.height,
      fps: spec.fps,
      frames: (function* () {
        for (let i = 0; i < frameCount; i += 1) yield renderPrevisFrame(spec, (i / spec.fps) * 1000);
      })(),
    });
    console.log(`staged ${outPath} (${frameCount} frames)`);
  }
}

await main();
