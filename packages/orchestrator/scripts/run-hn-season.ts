import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import * as z from "zod";

import {
  buildShowCut,
  resolveBracket,
  seedBracket,
  WEEKLY_WEIGHIN_TOTAL,
  weeklyDraw,
  type Bracket,
  type SlotResolution,
} from "@sf-fight-club/engine";
import {
  evidenceItemSchema,
  fighterBuildSchema,
  investorFloorSummarySchema,
  loadVcDefaultRubric,
  loadVcDefaultRubricDocument,
  matchEventSchema,
  repoRoot,
  standardBriefSchema,
  type BroadcastScript,
  type EvidenceItem,
  type FighterBuild,
  type InvestorFloorSummary,
  type Slot,
  type StandardBrief,
} from "@sf-fight-club/schemas";

import {
  INVESTOR_ROSTER,
  OPENCODE_GO_API_BASE,
  OPENCODE_GO_MODELS,
  OrchestratorError,
  assertPinnedBuildModels,
  canonicalJson,
  castIdentityTerms,
  scoringDossier,
  computePromptHashes,
  createOpenCodeTransport,
  runInvestorPanel,
  runLiveMatch,
  type FighterInput,
  type LlmCall,
  type MatchRun,
} from "../src/index.js";
import { llmCallSchema } from "../src/types.js";

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const DEFAULT_CAST_PATH = resolve(SCRIPT_DIR, "../../intake/data/hn-weekly-cast.json");

interface CliArgs {
  cast: string;
  out: string;
  matchIndex: number;
  full: boolean;
  tools: boolean;
  resume?: string;
  publish: boolean;
  investorsLimit?: number;
  hostPick?: Slot;
  apiBase?: string;
}

interface NormalizedEntrant {
  founderHandle?: string;
  id: string;
  ideaId: string;
  name: string;
  category: string;
  oneLiner: string;
  url?: string;
  brief: StandardBrief;
  dossierSummary: string;
  dossierEvidence: EvidenceItem[];
  weighinTotal: number;
  tier: string;
  spriteSeed: string;
}

interface MatchOutputEntry {
  matchId: string;
  roundIndex: number;
  slotIndex: number;
  entrantA: { id: string; name: string; category: string; seed: number };
  entrantB: { id: string; name: string; category: string; seed: number };
  run: MatchRun;
  showCut: BroadcastScript | null;
  investorFloor: InvestorFloorSummary | null;
  investorCalls: LlmCall[];
  stats: {
    matchCalls: number;
    investorCalls: number;
    tokensIn: number;
    tokensOut: number;
    costUsd: number;
  };
}

interface SeasonOutput {
  schemaVersion: 1;
  mode: "match" | "full";
  generatedAt: string;
  castSource: string;
  toolsEnabled: boolean;
  seasonSeed: string;
  bracket: Bracket | null;
  resolutions: SlotResolution[] | null;
  entrants: {
    id: string;
    name: string;
    category: string;
    oneLiner: string;
    url?: string;
    tier: string;
    weighinTotal: number;
    spriteSeed: string;
  }[];
  matches: MatchOutputEntry[];
  totals: {
    matchesRun: number;
    totalCalls: number;
    tokensIn: number;
    tokensOut: number;
    totalCostUsd: number;
  };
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

const priorMatchSchema = z.object({
  matchId: z.string().min(1),
  run: z.object({
    status: z.string(),
    events: z.array(matchEventSchema),
    calls: z.array(llmCallSchema),
  }),
  investorFloor: investorFloorSummarySchema.nullable().optional(),
  investorCalls: z.array(llmCallSchema).optional(),
});

const priorSeasonSchema = z.object({
  matches: z.array(priorMatchSchema),
});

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
    "  pnpm --filter @sf-fight-club/orchestrator run:hn -- \\",
    "    [--cast <hn-weekly-cast.json>] [--match <0..N> | --full] [--out <season.json>] \\",
    "    [--tools | --dossier-only] [--resume <prior.json>] [--investors <1..14>] [--host-pick <A|B>] [--sealed] [--api-base <url>]",
    "",
    "Reads a weekly HN cast JSON (default packages/intake/data/hn-weekly-cast.json),",
    "runs live matches + 14-fund investor panels via OpenCode Go (OPENCODE_GO_KEY from .env),",
    "and writes a web-consumable match or full 8-entrant bracket JSON file.",
  ].join("\n");
}

function parseArgs(argv: string[]): CliArgs {
  let cast = DEFAULT_CAST_PATH;
  let out = "hn-season-run.json";
  let matchIndex = 0;
  let full = false;
  let tools = true;
  let resume: string | undefined;
  let publish = true;
  let investorsLimit: number | undefined;
  let hostPick: Slot | undefined;
  let apiBase: string | undefined;

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--help" || arg === "-h") {
      console.log(usage());
      process.exit(0);
    }
    if (arg === "--") continue;
    if (arg === "--full") {
      full = true;
      continue;
    }
    if (arg === "--dossier-only") {
      tools = false;
      continue;
    }
    if (arg === "--tools") {
      tools = true;
      continue;
    }
    if (arg === "--publish") {
      publish = true;
      continue;
    }
    if (arg === "--sealed") {
      publish = false;
      continue;
    }
    if (
      arg === "--cast" ||
      arg === "--out" ||
      arg === "--match" ||
      arg === "--resume" ||
      arg === "--investors" ||
      arg === "--host-pick" ||
      arg === "--api-base"
    ) {
      const value = argv[index + 1];
      if (!value || value.startsWith("--")) {
        throw new Error(`${arg} requires a value`);
      }
      index += 1;
      if (arg === "--cast") cast = value;
      else if (arg === "--out") out = value;
      else if (arg === "--resume") resume = value;
      else if (arg === "--api-base") apiBase = value;
      else if (arg === "--match") {
        const parsed = Number.parseInt(value, 10);
        if (!Number.isInteger(parsed) || parsed < 0) {
          throw new Error(`--match must be a non-negative integer (got "${value}")`);
        }
        matchIndex = parsed;
      } else if (arg === "--investors") {
        if (value.toLowerCase() !== "all") {
          const parsed = Number.parseInt(value, 10);
          if (!Number.isInteger(parsed) || parsed < 1 || parsed > INVESTOR_ROSTER.length) {
            throw new Error(`--investors must be 1..${INVESTOR_ROSTER.length} or "all" (got "${value}")`);
          }
          investorsLimit = parsed;
        }
      } else if (arg === "--host-pick") {
        const upper = value.toUpperCase();
        if (upper !== "A" && upper !== "B") {
          throw new Error(`--host-pick must be "A" or "B" (got "${value}")`);
        }
        hostPick = upper;
      }
      continue;
    }
    throw new Error(`Unknown argument: ${arg}`);
  }

  return { cast, out, matchIndex, full, tools, resume, publish, investorsLimit, hostPick, apiBase };
}

function resolveExistingPath(filePath: string): string {
  if (isAbsolute(filePath)) return filePath;
  const candidates = [
    resolve(process.cwd(), filePath),
    ...(process.env.INIT_CWD ? [resolve(process.env.INIT_CWD, filePath)] : []),
    resolve(SCRIPT_DIR, "..", filePath),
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

function slugify(input: string): string {
  const cleaned = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return cleaned.length > 0 ? cleaned.slice(0, 48) : "entrant";
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : undefined;
}

function asNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function normalizeEntrant(raw: unknown, index: number, nowIso: string): NormalizedEntrant {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw new Error(`Cast entry #${index} must be an object`);
  }
  const obj = raw as Record<string, unknown>;
  const company = typeof obj.company === "object" && obj.company !== null ? (obj.company as Record<string, unknown>) : undefined;
  const clout = typeof obj.clout === "object" && obj.clout !== null ? (obj.clout as Record<string, unknown>) : undefined;

  const name =
    asString(obj.name) ??
    asString(company?.name) ??
    asString(obj.title) ??
    `HN Entrant ${index + 1}`;
  const id = asString(obj.id) ?? asString(obj.entrantId) ?? asString(obj.ideaId) ?? `${slugify(name)}-${index + 1}`;
  const category = asString(obj.category) ?? asString(obj.domain) ?? "devtools";
  const briefObj = typeof obj.brief === "object" && obj.brief !== null ? (obj.brief as Record<string, unknown>) : undefined;
  const oneLiner =
    asString(obj.oneLiner) ??
    asString(briefObj?.oneLiner) ??
    asString(company?.tagline) ??
    asString(obj.tagline) ??
    asString(obj.summary) ??
    `${name} launched on Show HN.`;
  const url = asString(obj.productUrl) ?? asString(obj.url) ?? asString(company?.url) ?? asString(obj.hnUrl);

  const briefCandidate = obj.brief;
  const parsedBrief = standardBriefSchema.safeParse(briefCandidate);
  const brief: StandardBrief = parsedBrief.success
    ? parsedBrief.data
    : standardBriefSchema.parse({
        title: name.slice(0, 60),
        oneLiner: oneLiner.slice(0, 140),
        problem:
          asString(obj.problem) ??
          `Teams in ${category} deal with slow manual workflows that ${name} aims to eliminate.`,
        customer: asString(obj.customer) ?? `Early adopters and technical buyers in ${category}.`,
        solution: asString(obj.solution) ?? oneLiner,
        businessModel: asString(obj.businessModel) ?? "Payer and pricing unknown.",
        whyNow: asString(obj.whyNow) ?? "No timing evidence supplied.",
        category,
        strippedContent: [],
      });

  const dossierSummary =
    asString(obj.dossierSummary) ??
    `${brief.title}: ${brief.oneLiner} Category: ${brief.category}.`;

  const rawEvidenceList = Array.isArray(obj.dossierEvidence)
    ? obj.dossierEvidence
    : Array.isArray(obj.evidence)
      ? obj.evidence
      : [];

  let resolvedIdeaId = asString(obj.ideaId);
  const dossierEvidence: EvidenceItem[] = [];
  for (let evIndex = 0; evIndex < rawEvidenceList.length; evIndex += 1) {
    const item = rawEvidenceList[evIndex];
    const direct = evidenceItemSchema.safeParse(item);
    if (direct.success) {
      if (!resolvedIdeaId && direct.data.foundBy.kind === "dossier") {
        resolvedIdeaId = direct.data.foundBy.ideaId;
      }
      dossierEvidence.push(direct.data);
      continue;
    }
    if (typeof item === "object" && item !== null && !Array.isArray(item)) {
      const evObj = item as Record<string, unknown>;
      const evUrl = asString(evObj.url) ?? url ?? `https://news.ycombinator.com/item?id=${encodeURIComponent(id)}`;
      const evTitle = asString(evObj.title) ?? `${name} source ${evIndex + 1}`;
      const evSnippet = (asString(evObj.snippet) ?? asString(evObj.text) ?? oneLiner).slice(0, 500);
      dossierEvidence.push(
        evidenceItemSchema.parse({
          id: asString(evObj.id) ?? `E_${slugify(id)}_${evIndex + 1}`,
          url: evUrl,
          title: evTitle,
          snippet: evSnippet,
          retrievedAt: asString(evObj.retrievedAt) ?? nowIso,
          foundBy: { kind: "dossier", ideaId: resolvedIdeaId ?? id },
        }),
      );
    }
  }
  const ideaId = resolvedIdeaId ?? id;

  // Pull HN posts into evidence if no dossierEvidence was supplied.
  if (dossierEvidence.length === 0 && Array.isArray(obj.posts)) {
    for (let postIndex = 0; postIndex < Math.min(obj.posts.length, 4); postIndex += 1) {
      const post = obj.posts[postIndex];
      if (typeof post !== "object" || post === null || Array.isArray(post)) continue;
      const pObj = post as Record<string, unknown>;
      const postUrl = asString(pObj.url) ?? url ?? `https://news.ycombinator.com/item?id=${encodeURIComponent(id)}`;
      const postTitle = asString(pObj.title) ?? `${name} community post ${postIndex + 1}`;
      const postText = (asString(pObj.text) ?? oneLiner).slice(0, 500);
      dossierEvidence.push(
        evidenceItemSchema.parse({
          id: `E_${slugify(id)}_P${postIndex + 1}`,
          url: postUrl,
          title: postTitle,
          snippet: postText,
          retrievedAt: asString(pObj.postedAt) ?? nowIso,
          foundBy: { kind: "dossier", ideaId },
        }),
      );
    }
  }

  if (dossierEvidence.length === 0) {
    dossierEvidence.push(
      evidenceItemSchema.parse({
        id: `E_${slugify(id)}_1`,
        url: url ?? `https://news.ycombinator.com/item?id=${encodeURIComponent(id)}`,
        title: `${name} Show HN launch`,
        snippet: oneLiner.slice(0, 500),
        retrievedAt: nowIso,
        foundBy: { kind: "dossier", ideaId },
      }),
    );
  }

  const points =
    asNumber(obj.hnPoints) ?? asNumber(obj.points) ?? asNumber(obj.score) ?? asNumber(obj.cloutScore) ?? asNumber(clout?.score) ?? 50;
  const weighinTotal =
    asNumber(obj.weighinTotal) ?? Number(Math.max(40, Math.min(95, 55 + Math.log10(Math.max(1, points)) * 12)).toFixed(2));
  const tier = asString(obj.tier) ?? asString(obj.cloutTier) ?? asString(clout?.tier) ?? (weighinTotal >= 75 ? "A" : "B");
  const spriteSeed =
    asString(obj.spriteSeed) ??
    `sprite-${slugify(id)}-${createHash("sha256").update(id).digest("hex").slice(0, 6)}`;

  return {
    id,
    founderHandle: asString(obj.founderHandle),
    ideaId,
    name,
    category,
    oneLiner,
    ...(url ? { url } : {}),
    brief,
    dossierSummary,
    dossierEvidence,
    weighinTotal,
    tier,
    spriteSeed,
  };
}

function loadCast(
  castPath: string,
  nowIso: string,
): { seasonSeed: string; weekKey: string | null; entrants: NormalizedEntrant[] } {
  const raw: unknown = JSON.parse(readFileSync(castPath, "utf8"));
  let rawEntries: unknown[];
  let seasonSeed = `hn-season-${createHash("sha256").update(JSON.stringify(raw)).digest("hex").slice(0, 10)}`;
  /** Set when the cast is a weekly collection: the app's weekly draw then decides the bracket. */
  let weekKey: string | null = null;

  if (Array.isArray(raw)) {
    rawEntries = raw;
  } else if (typeof raw === "object" && raw !== null) {
    const obj = raw as Record<string, unknown>;
    if (typeof obj.seasonId === "string" && obj.seasonId.trim().length > 0) {
      seasonSeed = obj.seasonId.trim();
    } else if (typeof obj.week === "string" && obj.week.trim().length > 0) {
      seasonSeed = `hn-${obj.week.trim()}`;
    } else if (typeof obj.collectedAt === "string" && obj.collectedAt.trim().length >= 10) {
      weekKey = obj.collectedAt.trim().slice(0, 10);
      seasonSeed = `hn-weekly-${weekKey}`;
    }
    if (Array.isArray(obj.entrants)) rawEntries = obj.entrants;
    else if (Array.isArray(obj.cast)) rawEntries = obj.cast;
    else if (Array.isArray(obj.fighters)) rawEntries = obj.fighters;
    else {
      throw new Error("HN cast JSON must be an array or contain an `entrants`, `cast`, or `fighters` array");
    }
  } else {
    throw new Error("Invalid HN cast JSON root");
  }

  if (rawEntries.length < 2) {
    throw new Error(`HN cast must contain at least 2 entrants (found ${rawEntries.length})`);
  }

  const entrants = rawEntries.map((entry, index) => {
    const raw = normalizeEntrant(entry, index, nowIso);
    const { brief, dossierSummary, evidence } = scoringDossier({ ...raw, evidence: raw.dossierEvidence });
    return { ...raw, brief, dossierSummary, dossierEvidence: evidence };
  });
  // A weekly cast enters level: the app's weekly draw has no weigh-in, so the
  // recorder must not invent one or the season would not import.
  if (weekKey) {
    for (const entrant of entrants) entrant.weighinTotal = WEEKLY_WEIGHIN_TOTAL;
  }
  return { seasonSeed, weekKey, entrants };
}

function toFighterInput(entrant: NormalizedEntrant, seed: number): FighterInput {
  return {
    name: entrant.name,
    seed,
    tier: entrant.tier,
    spriteSeed: entrant.spriteSeed,
    category: entrant.category,
    ideaId: entrant.ideaId,
    weighinTotal: entrant.weighinTotal,
    brief: entrant.brief,
    dossierSummary: entrant.dossierSummary,
  };
}

function deduplicateEvidence(a: readonly EvidenceItem[], b: readonly EvidenceItem[]): EvidenceItem[] {
  const seen = new Set<string>();
  const out: EvidenceItem[] = [];
  for (const item of [...a, ...b]) {
    let nextId = item.id;
    let suffix = 2;
    while (seen.has(nextId)) {
      nextId = `${item.id}_${suffix}`;
      suffix += 1;
    }
    seen.add(nextId);
    out.push(nextId === item.id ? item : { ...item, id: nextId });
  }
  return out;
}

function summarizeCalls(matchCalls: readonly LlmCall[], investorCalls: readonly LlmCall[]) {
  const all = [...matchCalls, ...investorCalls];
  return {
    matchCalls: matchCalls.length,
    investorCalls: investorCalls.length,
    tokensIn: all.reduce((sum, call) => sum + call.tokensIn, 0),
    tokensOut: all.reduce((sum, call) => sum + call.tokensOut, 0),
    costUsd: Number(all.reduce((sum, call) => sum + call.costUsd, 0).toFixed(6)),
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
        "Add OPENCODE_GO_KEY to .env or pass it in your environment before running an HN season, for example:",
        "  OPENCODE_GO_KEY=your_key pnpm --filter @sf-fight-club/orchestrator run:hn -- --cast packages/intake/data/hn-weekly-cast.json --match 0 --out /tmp/hn-match.json",
      ].join("\n"),
    );
    process.exit(1);
  }

  const castPath = resolveExistingPath(args.cast);
  if (!existsSync(castPath)) {
    console.error(`Error: HN cast file not found: ${args.cast}`);
    process.exit(1);
  }

  const nowIso = new Date().toISOString();
  const { seasonSeed, weekKey, entrants } = loadCast(castPath, nowIso);

  const priorByMatchId = new Map<string, z.infer<typeof priorMatchSchema>>();
  if (args.resume) {
    const resumePath = resolveExistingPath(args.resume);
    if (!existsSync(resumePath)) {
      console.error(`Error: resume file not found: ${args.resume}`);
      process.exit(1);
    }
    const parsedPrior = priorSeasonSchema.parse(JSON.parse(readFileSync(resumePath, "utf8")));
    for (const entry of parsedPrior.matches) {
      priorByMatchId.set(entry.matchId, entry);
    }
  }

  const rubricDoc = loadVcDefaultRubricDocument();
  const rubric = loadVcDefaultRubric();
  const rubricHash = createHash("sha256").update(canonicalJson(rubric)).digest("hex");
  const promptHashes = computePromptHashes();
  const build: FighterBuild = fighterBuildSchema.parse({
    ...DEFAULT_PINNED_BUILD,
    promptHashes,
    rubricHash,
  });
  assertPinnedBuildModels(build);

  const apiBase = args.apiBase ?? process.env.OPENCODE_GO_API_BASE ?? OPENCODE_GO_API_BASE;
  const transport = createOpenCodeTransport({ apiKey, apiBase });
  const selectedInvestors =
    args.investorsLimit !== undefined ? INVESTOR_ROSTER.slice(0, args.investorsLimit) : INVESTOR_ROSTER;

  const outPath = resolveOutputPath(args.out);
  const completedMatches: MatchOutputEntry[] = [];
  let bracket: Bracket | null = null;
  let resolutions: SlotResolution[] | null = null;

  const persist = (): void => {
    const totalCalls = completedMatches.reduce((sum, m) => sum + m.stats.matchCalls + m.stats.investorCalls, 0);
    const tokensIn = completedMatches.reduce((sum, m) => sum + m.stats.tokensIn, 0);
    const tokensOut = completedMatches.reduce((sum, m) => sum + m.stats.tokensOut, 0);
    const totalCostUsd = Number(completedMatches.reduce((sum, m) => sum + m.stats.costUsd, 0).toFixed(6));

    const payload: SeasonOutput = {
      schemaVersion: 1,
      mode: args.full ? "full" : "match",
      generatedAt: nowIso,
      castSource: castPath,
      toolsEnabled: args.tools,
      seasonSeed,
      bracket,
      resolutions,
      entrants: entrants.map((e) => ({
        id: e.id,
        name: e.name,
        category: e.category,
        oneLiner: e.oneLiner,
        ...(e.url ? { url: e.url } : {}),
        tier: e.tier,
        weighinTotal: e.weighinTotal,
        spriteSeed: e.spriteSeed,
      })),
      matches: completedMatches,
      totals: {
        matchesRun: completedMatches.length,
        totalCalls,
        tokensIn,
        tokensOut,
        totalCostUsd,
      },
    };
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
  };

  async function executePairing(spec: {
    matchId: string;
    matchSeed: string;
    roundIndex: number;
    slotIndex: number;
    entrantA: NormalizedEntrant;
    entrantB: NormalizedEntrant;
    seedA: number;
    seedB: number;
  }): Promise<MatchOutputEntry> {
    const priorEntry = priorByMatchId.get(spec.matchId);
    const fighters: Record<Slot, FighterInput> = {
      A: toFighterInput(spec.entrantA, spec.seedA),
      B: toFighterInput(spec.entrantB, spec.seedB),
    };
    const dossierEvidence = deduplicateEvidence(spec.entrantA.dossierEvidence, spec.entrantB.dossierEvidence);

    console.log(
      `\n[${spec.matchId}] ${spec.entrantA.name} (#${spec.seedA}) vs ${spec.entrantB.name} (#${spec.seedB})${args.tools ? " [tools ON]" : ""}`,
    );

    const run = await runLiveMatch({
      matchId: spec.matchId,
      matchSeed: spec.matchSeed,
      status: priorEntry ? "computing" : "locked",
      at: nowIso,
      build,
      rubric,
      calibration: rubricDoc.calibration,
      fighters,
      dossierEvidence,
      transport,
      enableScoutingTools: args.tools,
      identityTerms: entrants.flatMap(castIdentityTerms),
      productUrls: entrants.flatMap((e) => e.url ?? []),
      publish: args.publish,
      ...(priorEntry ? { prior: { events: priorEntry.run.events, calls: priorEntry.run.calls } } : {}),
    });

    const showCut = run.script ? buildShowCut(run.script) : null;

    // Investor panel runs independently of blind judges using only public fighter briefs & evidence.
    let investorFloor: InvestorFloorSummary | null = priorEntry?.investorFloor ?? null;
    let investorCalls: LlmCall[] = priorEntry?.investorCalls ?? [];
    if (!investorFloor && run.status !== "failed") {
      const panel = await runInvestorPanel({
        matchId: spec.matchId,
        fighters: {
          A: { name: fighters.A.name, brief: fighters.A.brief, dossierSummary: fighters.A.dossierSummary },
          B: { name: fighters.B.name, brief: fighters.B.brief, dossierSummary: fighters.B.dossierSummary },
        },
        evidence: dossierEvidence,
        transport,
        investors: selectedInvestors,
        enableTools: args.tools,
        ...(args.hostPick ? { hostPick: args.hostPick } : {}),
      });
      investorFloor = panel.summary;
      investorCalls = panel.calls;
    }

    const entry: MatchOutputEntry = {
      matchId: spec.matchId,
      roundIndex: spec.roundIndex,
      slotIndex: spec.slotIndex,
      entrantA: { id: spec.entrantA.id, name: spec.entrantA.name, category: spec.entrantA.category, seed: spec.seedA },
      entrantB: { id: spec.entrantB.id, name: spec.entrantB.name, category: spec.entrantB.category, seed: spec.seedB },
      run,
      showCut,
      investorFloor,
      investorCalls,
      stats: summarizeCalls(run.calls, investorCalls),
    };

    if (run.resolution) {
      const winnerName = fighters[run.resolution.winner].name;
      console.log(
        `  Result: ${winnerName} (${run.resolution.winner}) via ${run.resolution.outcome} (delta ${run.resolution.delta.toFixed(2)})`,
      );
    }
    if (investorFloor) {
      console.log(
        `  Investor Floor (${investorFloor.totalInvestors} funds): A=${investorFloor.votesA} (${investorFloor.avgConvictionPctA}% avg conv) vs B=${investorFloor.votesB} (${investorFloor.avgConvictionPctB}% avg conv) | Spotlights: ${investorFloor.spotlightIds.join(", ")}`,
      );
    }

    return entry;
  }

  if (!args.full) {
    const matchId = `${seasonSeed}-m${args.matchIndex}`;
    if (weekKey) {
      // A weekly cast records an actual bracket matchup, in bracket order, so
      // the export imports onto the app's card.
      const draw = weeklyDraw(entrants.slice(0, 8).map((entrant) => entrant.id), weekKey);
      const slotMatch = draw.bracket.matches.find(
        (match) => match.roundIndex === 0 && match.slotIndex === args.matchIndex,
      );
      if (!slotMatch || slotMatch.a.kind !== "fighter" || slotMatch.b.kind !== "fighter") {
        throw new Error(`--match ${args.matchIndex} is not a first-round slot in this week's draw`);
      }
      const byId = new Map(entrants.map((entrant) => [entrant.id, entrant]));
      const seedById = new Map(draw.bracket.entrants.map((entrant) => [entrant.id, entrant.seed]));
      const entrantA = byId.get(slotMatch.a.id);
      const entrantB = byId.get(slotMatch.b.id);
      if (!entrantA || !entrantB) throw new Error(`Bracket slot r0s${args.matchIndex} has an unknown entrant`);
      const entry = await executePairing({
        matchId,
        matchSeed: `${seasonSeed}/m${args.matchIndex}`,
        roundIndex: 0,
        slotIndex: args.matchIndex,
        entrantA,
        entrantB,
        seedA: seedById.get(entrantA.id) ?? 1,
        seedB: seedById.get(entrantB.id) ?? 2,
      });
      completedMatches.push(entry);
      persist();
    } else {
      const startIdx = args.matchIndex * 2;
      const entrantA = entrants[startIdx];
      const entrantB = entrants[startIdx + 1];
      if (!entrantA || !entrantB) {
        throw new Error(
          `--match ${args.matchIndex} requires entrants at indices ${startIdx} and ${startIdx + 1}, but cast only has ${entrants.length}`,
        );
      }
      const entry = await executePairing({
        matchId,
        matchSeed: `${seasonSeed}/m${args.matchIndex}`,
        roundIndex: 0,
        slotIndex: args.matchIndex,
        entrantA,
        entrantB,
        seedA: startIdx + 1,
        seedB: startIdx + 2,
      });
      completedMatches.push(entry);
      persist();
    }
  } else {
    const bracketEntrants = entrants.slice(0, 8);
    if (bracketEntrants.length < 8) {
      throw new Error(`--full requires at least 8 entrants in the cast (found ${entrants.length})`);
    }
    // A weekly cast uses the app's shared weekly draw; anything else keeps the
    // weigh-in seeding this recorder has always used.
    bracket = weekKey
      ? weeklyDraw(bracketEntrants.map((entrant) => entrant.id), weekKey).bracket
      : seedBracket(
        bracketEntrants.map((entrant) => ({ id: entrant.id, weighinTotal: entrant.weighinTotal })),
        { mode: "weighin", seed: seasonSeed },
      );
    const byId = new Map(bracketEntrants.map((entrant) => [entrant.id, entrant]));
    const seedById = new Map(bracket.entrants.map((entrant) => [entrant.id, entrant.seed]));
    const winners = new Map<string, string>();

    const ordered = bracket.matches
      .slice()
      .sort((left, right) => left.roundIndex - right.roundIndex || left.slotIndex - right.slotIndex);

    for (const slotMatch of ordered) {
      const idA =
        slotMatch.a.kind === "fighter"
          ? slotMatch.a.id
          : winners.get(`${slotMatch.roundIndex - 1}:${slotMatch.slotIndex * 2}`);
      const idB =
        slotMatch.b.kind === "fighter"
          ? slotMatch.b.id
          : winners.get(`${slotMatch.roundIndex - 1}:${slotMatch.slotIndex * 2 + 1}`);
      const entrantA = idA ? byId.get(idA) : undefined;
      const entrantB = idB ? byId.get(idB) : undefined;
      if (!entrantA || !entrantB) {
        throw new Error(`Bracket match r${slotMatch.roundIndex}s${slotMatch.slotIndex} missing entrant`);
      }

      // Corner A is the bracket's side A, so the export imports onto the card as drawn.
      const matchId = `${seasonSeed}-r${slotMatch.roundIndex}s${slotMatch.slotIndex}`;

      const entry = await executePairing({
        matchId,
        matchSeed: `${seasonSeed}/r${slotMatch.roundIndex}s${slotMatch.slotIndex}`,
        roundIndex: slotMatch.roundIndex,
        slotIndex: slotMatch.slotIndex,
        entrantA,
        entrantB,
        seedA: seedById.get(entrantA.id) ?? 1,
        seedB: seedById.get(entrantB.id) ?? 2,
      });

      completedMatches.push(entry);
      persist();

      const winnerSlot = entry.run.resolution?.winner;
      if (!winnerSlot) {
        throw new Error(`Bracket halted: ${matchId} did not resolve a winner (status: ${entry.run.status})`);
      }
      winners.set(`${slotMatch.roundIndex}:${slotMatch.slotIndex}`, winnerSlot === "A" ? entrantA.id : entrantB.id);
    }

    resolutions = resolveBracket({
      bracket,
      results: completedMatches.map((match) => ({
        roundIndex: match.roundIndex,
        slotIndex: match.slotIndex,
        winnerId: match.run.resolution?.winner === "A" ? match.entrantA.id : match.entrantB.id,
        status: "complete" as const,
      })),
    });
    persist();
  }

  console.log(`\nSeason output written to: ${outPath}`);
}

main().catch((error) => {
  if (error instanceof OrchestratorError) {
    console.error(`OrchestratorError [${error.code}]: ${error.message}`);
  } else {
    console.error(error instanceof Error ? error.message : String(error));
  }
  process.exit(1);
});
