/**
 * Stage 2 driver — generate the MiniMax H3 clips.
 *
 * Usage:
 *   MINIMAX_API_KEY=... pnpm --filter @sf-fight-club/video generate:h3
 *   pnpm --filter @sf-fight-club/video generate:h3 -- --dry-run
 *   pnpm --filter @sf-fight-club/video generate:h3 -- --only round-1,ko
 *   pnpm --filter @sf-fight-club/video generate:h3 -- --emit-connector-args ./out --media-urls ./urls.json
 *
 * Round cards use reference-to-video: the pre-vis clip in
 * `apps/web/public/media/h3/previs/` is the motion reference.
 * Finishers use image-to-video: a cropped SF Fight Club stage frame is the
 * opening frame.
 *
 * Without MINIMAX_API_KEY the script refuses to submit and prints what is
 * missing; `--dry-run` and `--emit-connector-args` work without a key.
 */

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import {
  buildRoundCardRequest,
  createH3Client,
  toConnectorArgs,
  type H3SubmitRequest,
} from "../src/h3.js";
import { bespokeFinisherFileName, buildFinisherRequest, createSealedFinisher } from "../src/finishers.js";
import { FINISHER_OUTCOMES, ROUND_CARD_IDS, type FinisherOutcome, type RoundCardId } from "../src/manifest.js";
import { resolvePrevisSpec } from "../src/previs.js";
import {
  buildManifest,
  clipFileName,
  dataUri,
  ensureDirs,
  ffprobe,
  MANIFEST_PATH,
  mediaPath,
  OUT_DIR,
  PREVIS_DIR,
  readManifest,
  REPO_ROOT,
  writeManifest,
  type ClipEntry,
} from "./lib.js";

const ART_DIR = join(REPO_ROOT, "apps/web/screenshots/art");
const SEED_DIR = join(OUT_DIR, "seeds");

/** Stage art per outcome. Cropped to drop the label band and land on 16:9. */
const SEED_ART: Record<FinisherOutcome, string> = {
  ko: "stage-night.png",
  decision: "stage-dusk.png",
  sudden_death: "stage-sudden-death.png",
};
const SEED_CROP = "crop=992:558:30:40";

interface Args {
  only: string[] | null;
  dryRun: boolean;
  emitConnectorArgs: string | null;
  mediaUrls: string | null;
  duration: number;
  resolution: "480P" | "768P" | "2K";
  apiVersion: "v2" | "v1";
  matchId: string | null;
  resultHash: string | null;
  bespokeOutcome: FinisherOutcome | null;
}

function parseArgs(): Args {
  const argv = process.argv.slice(2);
  const value = (flag: string): string | null => {
    const i = argv.indexOf(flag);
    return i === -1 ? null : (argv[i + 1] ?? null);
  };
  const only = value("--only");
  const duration = Number(value("--duration") ?? "4");
  const resolution = (value("--resolution") ?? "768P") as Args["resolution"];
  const apiVersion = (value("--api-version") ?? "v2") as Args["apiVersion"];
  const bespokeOutcome = value("--outcome") as FinisherOutcome | null;
  if (!Number.isInteger(duration) || duration < 4 || duration > 15) {
    throw new Error("--duration must be an integer from 4 to 15");
  }
  if (!["480P", "768P", "2K"].includes(resolution)) throw new Error("--resolution must be 480P, 768P or 2K");
  if (bespokeOutcome && !FINISHER_OUTCOMES.includes(bespokeOutcome)) {
    throw new Error(`--outcome must be one of ${FINISHER_OUTCOMES.join(", ")}`);
  }
  return {
    only: only ? only.split(",").map((v) => v.trim()).filter(Boolean) : null,
    dryRun: argv.includes("--dry-run"),
    emitConnectorArgs: value("--emit-connector-args"),
    mediaUrls: value("--media-urls"),
    duration,
    resolution,
    apiVersion,
    matchId: value("--match-id"),
    resultHash: value("--result-hash"),
    bespokeOutcome,
  };
}

async function run(cmd: string, args: string[]): Promise<void> {
  const child = spawn(cmd, args, { stdio: ["ignore", "inherit", "inherit"] });
  await new Promise<void>((resolvePromise, reject) => {
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolvePromise() : reject(new Error(`${cmd} exit ${code}`))));
  });
}

/** Crop the stage art into clean, text-free 16:9 opening frames. */
async function prepareSeeds(): Promise<Record<FinisherOutcome, string>> {
  await mkdir(SEED_DIR, { recursive: true });
  const out = {} as Record<FinisherOutcome, string>;
  for (const outcome of FINISHER_OUTCOMES) {
    const src = join(ART_DIR, SEED_ART[outcome]);
    if (!existsSync(src)) throw new Error(`missing stage art: ${src}`);
    const dst = join(SEED_DIR, `seed-${outcome.replace(/_/g, "-")}.png`);
    await run("ffmpeg", ["-y", "-loglevel", "error", "-i", src, "-vf", SEED_CROP, "-frames:v", "1", dst]);
    out[outcome] = dst;
  }
  return out;
}

async function download(url: string, outPath: string): Promise<void> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`download failed ${response.status} for ${url}`);
  await writeFile(outPath, Buffer.from(await response.arrayBuffer()));
}

interface Job {
  variant: RoundCardId | FinisherOutcome;
  kind: "round_card" | "finisher";
  request: H3SubmitRequest;
  outPath: string;
  src: string;
  referenceSrc: string;
}

async function main(): Promise<void> {
  const args = parseArgs();
  await ensureDirs();
  const seeds = await prepareSeeds();
  const manifest = await readManifest();
  if (!manifest) {
    throw new Error(`no manifest at ${MANIFEST_PATH}; run "pnpm --filter @sf-fight-club/video previs" first`);
  }

  const mediaUrls = args.mediaUrls ? (JSON.parse(await readFile(args.mediaUrls, "utf8")) as Record<string, string>) : null;

  const jobs: Job[] = [];
  for (const id of ROUND_CARD_IDS) {
    if (args.only && !args.only.includes(id)) continue;
    const motionPath = join(PREVIS_DIR, clipFileName(id));
    if (!existsSync(motionPath)) throw new Error(`missing pre-vis motion clip: ${motionPath}`);
    const probe = await ffprobe(motionPath);
    const motionUrl = mediaUrls?.[id] ?? dataUri(motionPath, "video/mp4");
    jobs.push({
      variant: id,
      kind: "round_card",
      request: buildRoundCardRequest({
        id,
        motionVideoUrl: motionUrl,
        motionDurationSeconds: Math.ceil(probe.durationMs / 1000),
        duration: args.duration,
        resolution: args.resolution,
        ratio: "16:9",
      }),
      outPath: join(OUT_DIR, clipFileName(id)),
      src: mediaPath(clipFileName(id)),
      referenceSrc: mediaPath("previs", clipFileName(id)),
    });
  }

  const bespoke = args.matchId && args.resultHash && args.bespokeOutcome;
  if ((args.matchId || args.resultHash || args.bespokeOutcome) && !bespoke) {
    throw new Error("bespoke finishers need --match-id, --result-hash and --outcome together");
  }

  for (const outcome of FINISHER_OUTCOMES) {
    if (args.only && !args.only.includes(outcome)) continue;
    const seedUrl = mediaUrls?.[outcome] ?? dataUri(seeds[outcome], "image/png");
    const request = buildFinisherRequest({
      outcome,
      seedImageUrl: seedUrl,
      seedImageMimeType: "image/png",
      duration: args.duration,
      resolution: args.resolution,
    });
    const isBespoke = bespoke && args.bespokeOutcome === outcome;
    const fileName = isBespoke
      ? bespokeFinisherFileName(args.matchId!, args.resultHash!, outcome)
      : clipFileName(outcome);
    jobs.push({
      variant: outcome,
      kind: "finisher",
      request,
      outPath: join(OUT_DIR, fileName),
      src: mediaPath(fileName),
      referenceSrc: mediaPath("seeds", `seed-${outcome.replace(/_/g, "-")}.png`),
    });
  }

  if (args.emitConnectorArgs) {
    await mkdir(args.emitConnectorArgs, { recursive: true });
    for (const job of jobs) {
      const file = join(args.emitConnectorArgs, `${job.variant}.json`);
      await writeFile(file, `${JSON.stringify(toConnectorArgs(job.request), null, 2)}\n`, "utf8");
      console.log(`connector args -> ${file}`);
    }
    return;
  }

  if (args.dryRun) {
    for (const job of jobs) {
      console.log(
        `dry-run ${job.kind} ${job.variant}: model=${job.request.model} duration=${job.request.duration}s resolution=${job.request.resolution} ratio=${job.request.ratio ?? "adaptive"} promptChars=${job.request.prompt.length}`,
      );
    }
    return;
  }

  const apiKey = process.env.MINIMAX_API_KEY;
  if (!apiKey) {
    console.error(
      [
        "MINIMAX_API_KEY is not set, so no MiniMax H3 task was submitted.",
        "Provide a key and re-run:",
        "  MINIMAX_API_KEY=... pnpm --filter @sf-fight-club/video generate:h3",
        "Or emit connector arguments for a MiniMax Code session that has H3 access:",
        "  pnpm --filter @sf-fight-club/video generate:h3 -- --emit-connector-args ./h3-args --media-urls ./urls.json",
      ].join("\n"),
    );
    process.exitCode = 1;
    return;
  }

  const client = createH3Client({ apiKey, apiVersion: args.apiVersion });
  const entries: ClipEntry[] = [];
  const byMatchResult = { ...manifest.finishers.byMatchResult };

  for (const job of jobs) {
    console.log(`submitting ${job.kind} ${job.variant}...`);
    const { taskId } = await client.submit(job.request);
    console.log(`  task ${taskId} submitted; polling`);
    const task = await client.waitForVideo(taskId);
    await download(task.videoUrl!, job.outPath);
    const probe = await ffprobe(job.outPath);
    console.log(`  saved ${job.outPath} (${probe.width}x${probe.height} ${probe.durationMs}ms ${probe.codec})`);
    entries.push({
      variant: job.variant,
      mode: "h3",
      src: job.src,
      model: job.request.model ?? "MiniMax-H3",
      taskId,
      prompt: job.request.prompt,
      referenceSrc: job.referenceSrc,
    });

    if (bespoke && job.kind === "finisher" && args.bespokeOutcome === job.variant) {
      byMatchResult[`${args.matchId}:${args.resultHash}`] = createSealedFinisher({
        matchId: args.matchId!,
        resultHash: args.resultHash!,
        outcome: args.bespokeOutcome!,
        clip: {
          outcome: args.bespokeOutcome!,
          src: job.src,
          mode: "h3",
          durationMs: probe.durationMs,
          width: probe.width,
          height: probe.height,
          model: job.request.model ?? "MiniMax-H3",
          taskId,
          prompt: job.request.prompt,
          referenceSrc: job.referenceSrc,
        },
      });
    }
  }

  // Keep pre-vis entries for slots that were not regenerated in this run.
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
    });
  }

  const written = await writeManifest(
    await buildManifest({ entries, byMatchResult, generatedAt: new Date().toISOString() }),
  );
  console.log(`manifest updated: ${MANIFEST_PATH} (${written.roundCards.length} round cards)`);
  void resolvePrevisSpec;
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
