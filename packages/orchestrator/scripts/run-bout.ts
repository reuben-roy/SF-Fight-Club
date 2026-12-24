import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, resolve } from "node:path";

import * as z from "zod";

import { buildShowCut } from "@sf-fight-club/engine";
import {
  evidenceItemSchema,
  fighterBuildSchema,
  loadVcDefaultRubric,
  loadVcDefaultRubricDocument,
  matchEventSchema,
  matchStatusSchema,
  repoRoot,
  rubricSchema,
  standardBriefSchema,
  type BroadcastScript,
  type FighterBuild,
} from "@sf-fight-club/schemas";

import {
  OPENCODE_GO_API_BASE,
  OPENCODE_GO_MODELS,
  OrchestratorError,
  assertPinnedBuildModels,
  canonicalJson,
  computePromptHashes,
  createOpenCodeTransport,
  runLiveMatch,
  type MatchRun,
} from "../src/index.js";
import { llmCallSchema } from "../src/types.js";

const fighterInputSchema = z.strictObject({
  name: z.string().min(1),
  seed: z.number().int().positive(),
  tier: z.string().min(1),
  spriteSeed: z.string().min(1),
  category: z.string().min(1),
  ideaId: z.string().min(1),
  weighinTotal: z.number(),
  brief: standardBriefSchema,
  dossierSummary: z.string().min(1),
});

const boutBuildSchema = fighterBuildSchema.extend({
  promptHashes: z.record(z.string(), z.string()).optional(),
  rubricHash: z.string().min(1).optional(),
});

const boutInputSchema = z.strictObject({
  matchId: z.string().min(1),
  matchSeed: z.string().min(1),
  status: matchStatusSchema,
  at: z.string().optional(),
  build: boutBuildSchema.optional(),
  rubric: rubricSchema.optional(),
  fighters: z.strictObject({
    A: fighterInputSchema,
    B: fighterInputSchema,
  }),
  identityTerms: z.array(z.string()).optional(),
  productUrls: z.array(z.string().url()).optional(),
  dossierEvidence: z.array(evidenceItemSchema),
  budget: z
    .strictObject({
      remainingUsd: z.number().nonnegative(),
      medianMatchUsd: z.number().nonnegative(),
    })
    .optional(),
});

const priorSchema = z.object({
  events: z.array(matchEventSchema),
  calls: z.array(llmCallSchema),
});

interface CliArgs {
  input: string;
  out: string;
  resume?: string;
  publish: boolean;
  apiBase?: string;
}

const DEFAULT_PINNED_BUILD: Omit<FighterBuild, "promptHashes" | "rubricHash"> = {
  models: { ...OPENCODE_GO_MODELS },
  params: {
    fighterTemperature: 0.6,
    judgeTemperature: 0,
    weighinSamples: 3,
    weighinTemperature: 0.3,
    suddenDeathSamplesPerOrder: 2,
    suddenDeathTemperature: 0.5,
  },
  budgets: {
    researchSearches: 8,
    researchEvidenceKept: 12,
    scoutingSearches: 3,
    scoutingEvidenceKept: 4,
    volleyMaxWords: 180,
    shotMaxWords: 60,
    shotsPerVolley: [2, 4],
    headlineMaxWords: 12,
    closingMaxWords: 120,
  },
  engineVersion: "1",
  tiebreakers: ["sudden_death_judge", "vc_panel", "weighin_total", "seed"],
  disabledTiebreakers: ["vc_panel"],
};

function loadDotEnvFiles(): void {
  if (process.env.SF_NO_DOTENV === "1") return;
  const candidates = [
    resolve(repoRoot(), ".env"),
    resolve(process.cwd(), ".env"),
    ...(process.env.INIT_CWD ? [resolve(process.env.INIT_CWD, ".env")] : []),
  ];
  const seen = new Set<string>();
  for (const candidate of candidates) {
    if (seen.has(candidate) || !existsSync(candidate)) continue;
    seen.add(candidate);
    const content = readFileSync(candidate, "utf8");
    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (line.length === 0 || line.startsWith("#")) continue;
      const cleaned = line.startsWith("export ") ? line.slice("export ".length).trim() : line;
      const eqIndex = cleaned.indexOf("=");
      if (eqIndex <= 0) continue;
      const key = cleaned.slice(0, eqIndex).trim();
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
      if (Object.prototype.hasOwnProperty.call(process.env, key)) continue;
      let value = cleaned.slice(eqIndex + 1).trim();
      if (
        (value.startsWith("\"") && value.endsWith("\"") && value.length >= 2) ||
        (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
      ) {
        value = value.slice(1, -1);
      }
      process.env[key] = value;
    }
  }
}

function usage(): string {
  return [
    "Usage:",
    "  pnpm --filter @sf-fight-club/orchestrator run:bout -- \\",
    "    --input <bout.json> --out <run.json> [--resume <prior.json>] [--publish] [--api-base <url>]",
    "",
    "Runs a sealed live match against OpenCode Go using OPENCODE_GO_KEY (loaded automatically from .env).",
    "Bets must be locked (status: \"locked\") before compute starts.",
  ].join("\n");
}

function parseArgs(argv: string[]): CliArgs {
  let input: string | undefined;
  let out: string | undefined;
  let resume: string | undefined;
  let publish = false;
  let apiBase: string | undefined;

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--help" || arg === "-h") {
      console.log(usage());
      process.exit(0);
    }
    if (arg === "--") continue;
    if (arg === "--publish") {
      publish = true;
      continue;
    }
    if (arg === "--input" || arg === "--out" || arg === "--resume" || arg === "--api-base") {
      const value = argv[index + 1];
      if (!value || value.startsWith("--")) {
        throw new Error(`${arg} requires a value`);
      }
      index += 1;
      if (arg === "--input") input = value;
      else if (arg === "--out") out = value;
      else if (arg === "--resume") resume = value;
      else apiBase = value;
      continue;
    }
    throw new Error(`Unknown argument: ${arg}`);
  }

  if (!input) throw new Error("Missing required flag: --input <bout.json>");
  if (!out) throw new Error("Missing required flag: --out <run.json>");

  return { input, out, resume, publish, apiBase };
}

function resolveExistingPath(filePath: string): string {
  if (isAbsolute(filePath)) return filePath;
  const candidates = [
    resolve(process.cwd(), filePath),
    ...(process.env.INIT_CWD ? [resolve(process.env.INIT_CWD, filePath)] : []),
    resolve(repoRoot(), filePath),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return candidates[0] ?? filePath;
}

function resolveOutputPath(filePath: string): string {
  if (isAbsolute(filePath)) return filePath;
  const base = process.env.INIT_CWD ?? process.cwd();
  return resolve(base, filePath);
}

interface ShowCutStats {
  rawCues: number;
  showCutCues: number;
  rawShots: number;
  showCutShots: number;
  rawDurationMs: number;
  showCutDurationMs: number;
}

function computeShowCutStats(raw: BroadcastScript, cut: BroadcastScript): ShowCutStats {
  return {
    rawCues: raw.cues.length,
    showCutCues: cut.cues.length,
    rawShots: raw.cues.filter((cue) => cue.kind === "shot").length,
    showCutShots: cut.cues.filter((cue) => cue.kind === "shot").length,
    rawDurationMs: raw.durationMs,
    showCutDurationMs: cut.durationMs,
  };
}

async function main(): Promise<void> {
  loadDotEnvFiles();

  let args: CliArgs;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(`Error: ${error instanceof Error ? error.message : String(error)}\n`);
    console.error(usage());
    process.exit(1);
  }

  const apiKey = process.env.OPENCODE_GO_KEY?.trim() ?? "";
  if (apiKey.length === 0) {
    console.error(
      [
        "Error: OPENCODE_GO_KEY is not set.",
        "Add OPENCODE_GO_KEY to .env or pass it in your environment before running a live bout, for example:",
        "  OPENCODE_GO_KEY=your_key pnpm --filter @sf-fight-club/orchestrator run:bout -- --input packages/orchestrator/examples/custom-bout.json --out /tmp/bout-run.json",
      ].join("\n"),
    );
    process.exit(1);
  }

  const inputPath = resolveExistingPath(args.input);
  if (!existsSync(inputPath)) {
    console.error(`Error: bout input file not found: ${args.input}`);
    process.exit(1);
  }

  const rawBout: unknown = JSON.parse(readFileSync(inputPath, "utf8"));
  const bout = boutInputSchema.parse(rawBout);

  if (bout.status === "scheduled" || bout.status === "betting_open") {
    console.error(
      `Error: refusing to compute while match status is "${bout.status}". Bets must be locked ("status": "locked") before compute.`,
    );
    process.exit(1);
  }
  if (!args.resume && bout.status !== "locked") {
    console.error(
      `Error: bout input must have status "locked" to start a new match (got "${bout.status}"). Pass --resume <prior.json> to resume a computing or failed run.`,
    );
    process.exit(1);
  }

  let prior: { events: z.infer<typeof matchEventSchema>[]; calls: z.infer<typeof llmCallSchema>[] } | undefined;
  if (args.resume) {
    const resumePath = resolveExistingPath(args.resume);
    if (!existsSync(resumePath)) {
      console.error(`Error: resume file not found: ${args.resume}`);
      process.exit(1);
    }
    prior = priorSchema.parse(JSON.parse(readFileSync(resumePath, "utf8")));
  }

  const rubricDoc = loadVcDefaultRubricDocument();
  const rubric = bout.rubric ?? loadVcDefaultRubric();
  const rubricHash =
    bout.build?.rubricHash ?? createHash("sha256").update(canonicalJson(rubric)).digest("hex");
  const promptHashes = bout.build?.promptHashes ?? computePromptHashes();

  const build: FighterBuild = fighterBuildSchema.parse({
    ...DEFAULT_PINNED_BUILD,
    ...bout.build,
    promptHashes,
    rubricHash,
  });
  assertPinnedBuildModels(build);

  const apiBase = args.apiBase ?? process.env.OPENCODE_GO_API_BASE ?? OPENCODE_GO_API_BASE;
  const transport = createOpenCodeTransport({ apiKey, apiBase });

  const run: MatchRun = await runLiveMatch({
    matchId: bout.matchId,
    matchSeed: bout.matchSeed,
    status: prior ? "computing" : bout.status,
    at: bout.at ?? new Date().toISOString(),
    build,
    rubric,
    calibration: rubricDoc.calibration,
    fighters: bout.fighters,
    dossierEvidence: bout.dossierEvidence,
    identityTerms: bout.identityTerms,
    productUrls: bout.productUrls,
    enableScoutingTools: true,
    transport,
    ...(prior ? { prior } : {}),
    ...(bout.budget ? { budget: bout.budget } : {}),
    publish: args.publish,
  });

  const showCut = run.script ? buildShowCut(run.script) : null;
  const showCutStats = run.script && showCut ? computeShowCutStats(run.script, showCut) : null;

  const outPath = resolveOutputPath(args.out);
  mkdirSync(dirname(outPath), { recursive: true });
  const outputPayload = {
    ...run,
    showCut,
    showCutStats,
  };
  writeFileSync(outPath, `${JSON.stringify(outputPayload, null, 2)}\n`, "utf8");

  const tokensIn = run.calls.reduce((sum, call) => sum + call.tokensIn, 0);
  const tokensOut = run.calls.reduce((sum, call) => sum + call.tokensOut, 0);
  const totalCostUsd = run.calls.reduce((sum, call) => sum + call.costUsd, 0);
  const totalLatencyMs = run.calls.reduce((sum, call) => sum + call.latencyMs, 0);

  console.log(`Match: ${run.matchId} (${run.fighters.A.name} vs ${run.fighters.B.name})`);
  console.log(`Status: ${run.status}${run.status === "sealed" ? " (results sealed; pass --publish to reveal)" : ""}`);
  if (run.resolution) {
    const winnerName = run.fighters[run.resolution.winner].name;
    console.log(
      `Result: ${winnerName} (${run.resolution.winner}) by ${run.resolution.outcome} via ${run.resolution.decidedBy} (delta ${run.resolution.delta.toFixed(2)})`,
    );
  }
  console.log(
    `Calls: ${run.calls.length} (${run.calls.filter((call) => call.ok).length} ok) | Tokens: ${tokensIn} in / ${tokensOut} out | Est. cost: $${totalCostUsd.toFixed(4)} | Latency: ${totalLatencyMs}ms`,
  );
  if (showCutStats) {
    console.log(
      `Broadcast: ${showCutStats.rawCues} raw cues (${showCutStats.rawShots} shots, ${showCutStats.rawDurationMs}ms) -> showCut ${showCutStats.showCutCues} cues (${showCutStats.showCutShots} shots, ${showCutStats.showCutDurationMs}ms)`,
    );
  }
  if (run.warnings.length > 0) {
    console.log(`Warnings: ${run.warnings.length}`);
  }
  console.log(`Output written to: ${outPath}`);

  if (run.status === "failed") {
    const failedEvent = [...run.events].reverse().find((event) => event.type === "match.failed");
    if (failedEvent && failedEvent.type === "match.failed") {
      console.error(`Failed at ${failedEvent.failedStepKey}: ${failedEvent.error}`);
    }
    process.exit(2);
  }
}

main().catch((error) => {
  if (error instanceof OrchestratorError) {
    console.error(`OrchestratorError [${error.code}]: ${error.message}`);
  } else {
    console.error(error instanceof Error ? error.message : String(error));
  }
  process.exit(1);
});
