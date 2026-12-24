import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import {
  evidenceItemSchema,
  standardBriefSchema,
  type EvidenceItem,
  type StandardBrief,
} from "@sf-fight-club/schemas";
import * as z from "zod";

import { scoreClout, type CloutTier } from "../src/clout.js";
import { getJsonWithRetry, getTextRaw } from "../src/http.js";
import type { FetchFn, NetworkDeps } from "../src/types.js";
import { fetchWeb } from "../src/web.js";

const HN_API = "https://hn.algolia.com/api/v1";
const DEFAULT_DAYS = 10;
const TARGET_COUNT = 8;

export interface WeeklyCastEntrant {
  id: string;
  name: string;
  hnItemId: string;
  hnUrl: string;
  productUrl: string;
  hnPoints: number;
  hnComments: number;
  postedAt: string;
  founderHandle: string;
  category: string;
  spriteSeed: string;
  cloutScore: number;
  cloutTier: CloutTier;
  brief: StandardBrief;
  dossierSummary: string;
  evidence: EvidenceItem[];
}

export interface HnWeeklyCast {
  collectedAt: string;
  sourceWindow: string;
  entrants: WeeklyCastEntrant[];
}

const searchHitSchema = z.object({
  objectID: z.string(),
  author: z.string().nullable().optional(),
  title: z.string().nullable().optional(),
  url: z.string().nullable().optional(),
  story_text: z.string().nullable().optional(),
  points: z.number().nullable().optional(),
  num_comments: z.number().nullable().optional(),
  created_at: z.string(),
  created_at_i: z.number(),
});

const searchResponseSchema = z.object({
  hits: z.array(searchHitSchema),
});

interface HnCommentNode {
  id: number;
  author?: string | null;
  text?: string | null;
  children?: HnCommentNode[];
}

const hnCommentNodeSchema: z.ZodType<HnCommentNode> = z.lazy(() =>
  z.object({
    id: z.number(),
    author: z.string().nullable().optional(),
    text: z.string().nullable().optional(),
    children: z.array(hnCommentNodeSchema).optional(),
  }),
);

const hnItemResponseSchema = z.object({
  id: z.number(),
  author: z.string().nullable().optional(),
  title: z.string().nullable().optional(),
  url: z.string().nullable().optional(),
  text: z.string().nullable().optional(),
  points: z.number().nullable().optional(),
  created_at: z.string(),
  children: z.array(hnCommentNodeSchema).optional(),
});

const hnUserResponseSchema = z.object({
  username: z.string(),
  karma: z.number(),
});

type SearchHit = z.infer<typeof searchHitSchema>;

const NON_PRODUCT_PATTERNS: readonly RegExp[] = [
  /\b(manual|ebook|handbook|font|typeface|blog|essay|surrendered|retrospective|decompiled)\b/i,
  /\b(prediction market game|board game|city builder|indie shooter|puzzles?|simulating a 1975)\b/i,
  /\b(vim manual|early web|tech demos|programming language|code like a viking|gully cricket|live replica)\b/i,
  /\b(analysis of .* predictions|predictions since)\b/i,
  /\bfuck_|\bf-ck_/i,
];

const CATEGORY_RULES: ReadonlyArray<{ category: string; pattern: RegExp }> = [
  { category: "proptech", pattern: /\b(floor plans?|architect\w*|building permits?|real estate|proptech)\b/i },
  { category: "productivity", pattern: /\b(pdf viewer|notes|markdown|calendar|email|reader|keyboard|dictation)\b/i },
  { category: "health", pattern: /\b(clinic|health|medical|patient|biotech|diagnosis|therapy)\b/i },
  { category: "security", pattern: /\b(security|auth|sso|rce|vuln|privacy|sandbox|yubikey|memory-safe|wordpress)\b/i },
  { category: "education", pattern: /\b(learn|math|algebra|kanji|teacher|student|spaced repetition|flashcard|tutor)\b/i },
  { category: "media", pattern: /\b(daw|audio|music|guitar|video|podcast|studio|synthesizer|midi)\b/i },
  { category: "infra", pattern: /\b(compress\w*|decompression|zstd|lz4|postgres|database|kubernetes|docker|fleet|nixos|registry|kernel|archive)\b/i },
  { category: "ai", pattern: /\b(ai gateway|llm|inference|litellm|mcp|agentic|vllm|prompt|ai model|language model)\b/i },
  { category: "devtools", pattern: /\b(coding agent|pr description|git|ci\b|compiler|validator|sdk|ide|terminal|ssh|developer)\b/i },
  { category: "fintech", pattern: /\b(invoice|billing|payment|stripe|fintech|accounting|banking|expense|forgotten subscriptions)\b/i },
  { category: "commerce", pattern: /\b(shop|store|ecommerce|merch|knit|fulfillment|retail)\b/i },
  { category: "robotics", pattern: /\b(robot|drone|hardware|firmware|embedded|sensor)\b/i },
  { category: "climate", pattern: /\b(climate|weather|solar|grid|energy|carbon)\b/i },
  { category: "social", pattern: /\b(community|forum|chat|messaging|neighborhood|voice room)\b/i },
];

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolvePromise) => {
    setTimeout(resolvePromise, ms);
  });
}

function createLiveFetch(): FetchFn {
  return async (url, init) => {
    const headers: Record<string, string> = {
      "User-Agent": "SF-Fight-Club-Intake/1.0 (+https://github.com/sf-fight-club)",
      Accept: "text/html,application/json;q=0.9,*/*;q=0.8",
      ...init?.headers,
    };
    const response = await fetch(url, { headers });
    return {
      status: response.status,
      headers: {
        get: (name: string) => response.headers.get(name),
      },
      text: () => response.text(),
    };
  };
}

function stripHtmlAndEntities(raw: string): string {
  return raw
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/&#x2F;/g, "/")
    .replace(/\s+/g, " ")
    .trim();
}

function clampWords(text: string, maxWords: number): string {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length <= maxWords) return words.join(" ");
  return `${words.slice(0, maxWords - 1).join(" ")}...`;
}

function clampChars(text: string, maxChars: number): string {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (normalized.length <= maxChars) return normalized;
  return `${normalized.slice(0, maxChars - 3).trimEnd()}...`;
}

function slugify(input: string): string {
  const slug = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug.slice(0, 32) || "entrant";
}

function extractProductName(title: string, siteName?: string, webTitle?: string): string {
  const stripped = title.replace(/^Show HN:\s*/i, "").trim();
  const dashSplit = stripped.split(/\s+[–—-]\s+|\s*:\s*|\s*\/\s*|\s*,\s*/)[0]?.trim();
  if (
    dashSplit &&
    dashSplit.length >= 2 &&
    dashSplit.length <= 32 &&
    !/^(a|an|the|i|open[- ]source|free|how|why)\b/i.test(dashSplit)
  ) {
    return dashSplit;
  }
  if (siteName && siteName.length >= 2 && siteName.length <= 32) {
    return siteName;
  }
  if (webTitle) {
    const webSplit = webTitle.split(/\s+[–—-]\s+|\s*:\s*|\s*\|\s*/)[0]?.trim();
    if (webSplit && webSplit.length >= 2 && webSplit.length <= 32 && !/^github\b/i.test(webSplit)) {
      return webSplit;
    }
  }
  return clampChars(stripped, 40);
}

export function inferCategory(title: string, description: string): string {
  for (const rule of CATEGORY_RULES) {
    if (rule.pattern.test(title)) {
      return rule.category;
    }
  }
  if (description.trim() !== "") {
    for (const rule of CATEGORY_RULES) {
      if (rule.pattern.test(description)) {
        return rule.category;
      }
    }
  }
  return "devtools";
}

function isEligibleLaunch(hit: SearchHit): boolean {
  const title = hit.title ?? "";
  const url = hit.url ?? "";
  if (!/^Show HN:/i.test(title)) return false;
  if (!url.startsWith("https://")) return false;
  if (/\/blog\//i.test(url)) return false;
  if (!hit.author || hit.author.trim() === "") return false;
  if (NON_PRODUCT_PATTERNS.some((pattern) => pattern.test(title))) return false;
  return true;
}

function selectDiverseTopEight(hits: SearchHit[]): Array<{ hit: SearchHit; category: string }> {
  const ranked = [...hits]
    .filter(isEligibleLaunch)
    .sort((a, b) => (b.points ?? 0) + (b.num_comments ?? 0) - ((a.points ?? 0) + (a.num_comments ?? 0)));

  const selected: Array<{ hit: SearchHit; category: string }> = [];
  const usedIds = new Set<string>();
  const usedCategories = new Set<string>();

  for (const hit of ranked) {
    if (selected.length >= TARGET_COUNT) break;
    const category = inferCategory(hit.title ?? "", hit.story_text ?? "");
    if (usedCategories.has(category)) continue;
    usedCategories.add(category);
    usedIds.add(hit.objectID);
    selected.push({ hit, category });
  }

  for (const hit of ranked) {
    if (selected.length >= TARGET_COUNT) break;
    if (usedIds.has(hit.objectID)) continue;
    usedIds.add(hit.objectID);
    selected.push({ hit, category: inferCategory(hit.title ?? "", hit.story_text ?? "") });
  }

  return selected;
}

function collectAuthorReplies(nodes: HnCommentNode[] | undefined, author: string, out: string[] = []): string[] {
  for (const node of nodes ?? []) {
    if (node.author === author && node.text) {
      const cleaned = stripHtmlAndEntities(node.text);
      if (cleaned.length > 0) out.push(cleaned);
    }
    if (node.children && node.children.length > 0) {
      collectAuthorReplies(node.children, author, out);
    }
  }
  return out;
}

async function fetchGithubReadme(productUrl: string, deps: NetworkDeps): Promise<string | null> {
  const match = productUrl.match(/^https:\/\/github\.com\/([^/]+)\/([^/#?]+)/i);
  if (!match?.[1] || !match[2]) return null;
  const owner = match[1];
  const repo = match[2].replace(/\.git$/, "");
  for (const branch of ["main", "master"]) {
    const rawUrl = `https://raw.githubusercontent.com/${owner}/${repo}/${branch}/README.md`;
    const res = await getTextRaw({
      fetch: deps.fetch,
      sleep: deps.sleep,
      url: rawUrl,
      options: { timeoutMs: 7000, maxAttempts: 2 },
    });
    if (res.kind === "ok" && res.text.trim().length > 0) {
      const strippedHtml = stripHtmlAndEntities(res.text);
      return strippedHtml.replace(/!\[[^\]]*\]\([^)]*\)/g, " ").replace(/[#*`>_]/g, " ").replace(/\s+/g, " ").trim();
    }
  }
  return null;
}

function toIsoUtc(raw: string): string {
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) {
    return new Date().toISOString();
  }
  return parsed.toISOString();
}

export async function collectHnWeeklyCast(options?: {
  days?: number;
  deps?: NetworkDeps;
}): Promise<HnWeeklyCast> {
  const days = options?.days ?? DEFAULT_DAYS;
  const deps: NetworkDeps = options?.deps ?? {
    fetch: createLiveFetch(),
    now: () => new Date().toISOString(),
    sleep: sleepMs,
  };

  const recentUrl = `${HN_API}/search_by_date?tags=show_hn&hitsPerPage=100`;
  const recentRes = await getJsonWithRetry({ fetch: deps.fetch, sleep: deps.sleep, url: recentUrl });
  if (recentRes.kind !== "ok") {
    throw new Error(`Failed to fetch recent Show HN feed: ${JSON.stringify(recentRes)}`);
  }
  const recentParsed = searchResponseSchema.parse(recentRes.body);
  if (recentParsed.hits.length === 0) {
    throw new Error("HN search_by_date returned no hits");
  }

  const newestTs = Math.max(...recentParsed.hits.map((hit) => hit.created_at_i));
  const minTs = newestTs - days * 86400;

  const combinedHits = new Map<string, SearchHit>();
  for (const page of [0, 1]) {
    const searchUrl = `${HN_API}/search?tags=show_hn&hitsPerPage=100&page=${page}&numericFilters=created_at_i>=${minTs}`;
    const searchRes = await getJsonWithRetry({ fetch: deps.fetch, sleep: deps.sleep, url: searchUrl });
    if (searchRes.kind !== "ok") {
      if (page === 0) {
        throw new Error(`Failed to search Show HN window: ${JSON.stringify(searchRes)}`);
      }
      break;
    }
    const parsed = searchResponseSchema.parse(searchRes.body);
    for (const hit of parsed.hits) {
      combinedHits.set(hit.objectID, hit);
    }
  }

  const picked = selectDiverseTopEight([...combinedHits.values()]);
  if (picked.length < TARGET_COUNT) {
    throw new Error(`Only found ${picked.length} eligible Show HN launches in the past ${days} days`);
  }

  const startIso = new Date(minTs * 1000).toISOString().slice(0, 10);
  const endIso = new Date(newestTs * 1000).toISOString().slice(0, 10);
  const sourceWindow = `${startIso} to ${endIso} (${days}-day Show HN window)`;
  const entrants: WeeklyCastEntrant[] = [];

  for (const { hit, category } of picked) {
    const itemId = hit.objectID;
    const hnUrl = `https://news.ycombinator.com/item?id=${itemId}`;
    const itemRes = await getJsonWithRetry({
      fetch: deps.fetch,
      sleep: deps.sleep,
      url: `${HN_API}/items/${itemId}`,
    });
    const item =
      itemRes.kind === "ok" ? hnItemResponseSchema.safeParse(itemRes.body).data : undefined;

    const founderHandle = item?.author ?? hit.author ?? "unknown";
    let hnKarma = 0;
    if (founderHandle !== "unknown") {
      const userRes = await getJsonWithRetry({
        fetch: deps.fetch,
        sleep: deps.sleep,
        url: `${HN_API}/users/${encodeURIComponent(founderHandle)}`,
        options: { maxAttempts: 2 },
      });
      if (userRes.kind === "ok") {
        const parsedUser = hnUserResponseSchema.safeParse(userRes.body);
        if (parsedUser.success) {
          hnKarma = parsedUser.data.karma;
        }
      }
    }

    const productUrl = item?.url ?? hit.url ?? hnUrl;
    const rawTitle = item?.title ?? hit.title ?? "Show HN Launch";
    const opText = item?.text ? stripHtmlAndEntities(item.text) : "";
    const authorReplies = collectAuthorReplies(item?.children, founderHandle);

    const webRes = await fetchWeb({ url: productUrl }, deps);
    const webMeta = webRes.kind === "ok" ? webRes.value : {};
    const readmeText = await fetchGithubReadme(productUrl, deps);
    const pageRawRes =
      webRes.kind === "ok"
        ? await getTextRaw({
            fetch: deps.fetch,
            sleep: deps.sleep,
            url: productUrl,
            options: { timeoutMs: 7000, maxAttempts: 1 },
          })
        : null;
    const pageBodyText = pageRawRes?.kind === "ok" ? stripHtmlAndEntities(pageRawRes.text) : "";

    const name = extractProductName(rawTitle, webMeta.siteName, webMeta.title);
    const slug = slugify(name);
    const evidenceSlug = slug.replace(/-/g, "_");
    const hnPoints = item?.points ?? hit.points ?? 0;
    const hnComments = hit.num_comments ?? item?.children?.length ?? 0;
    const clout = scoreClout({ followers: 0, hnKarma, engagement: 0, hnPoints });

    const groundedText = opText || webMeta.description || readmeText || authorReplies[0] || pageBodyText || rawTitle;

    const oneLinerSource =
      webMeta.description ??
      (rawTitle.replace(/^Show HN:\s*/i, "").trim() || `${name} launched on Show HN.`);
    const brief: StandardBrief = standardBriefSchema.parse({
      title: name,
      oneLiner: clampChars(oneLinerSource, 140),
      problem: clampWords(
        opText
          ? opText.split(/(?<=[.!?])\s+/)[0] ?? opText
          : `Users and teams lack a focused solution for ${rawTitle.replace(/^Show HN:\s*/i, "")}.`,
        60,
      ),
      customer: clampWords(
        `Technical builders, operators, and practitioners discovered via Show HN (${category}) seeking ${name}.`,
        40,
      ),
      solution: clampWords(groundedText, 60),
      businessModel: clampWords(
        /free|open[- ]source|mit|agpl|apache/i.test(`${rawTitle} ${opText} ${readmeText ?? ""} ${pageBodyText}`)
          ? "Open-source or free-to-start product with potential commercial, hosted, or pro support tiers."
          : "Software product launched publicly on Show HN with live web or downloadable distribution.",
        40,
      ),
      whyNow: clampWords(
        `Launched on Show HN (${toIsoUtc(item?.created_at ?? hit.created_at).slice(0, 10)}) earning ${hnPoints} points and ${hnComments} comments.`,
        40,
      ),
      category,
      strippedContent: [],
    });

    const retrievedAt = deps.now();
    const evidence: EvidenceItem[] = [
      evidenceItemSchema.parse({
        id: `E_${evidenceSlug}_1`,
        url: hnUrl,
        title: rawTitle,
        snippet: clampChars(
          opText || webMeta.description || `Show HN launch by ${founderHandle} (${hnPoints} points, ${hnComments} comments).`,
          500,
        ),
        retrievedAt,
        foundBy: { kind: "dossier", ideaId: `idea_${evidenceSlug}` },
      }),
    ];

    if (webRes.kind === "ok") {
      evidence.push(
        evidenceItemSchema.parse({
          id: `E_${evidenceSlug}_2`,
          url: productUrl,
          title: webMeta.title ?? `${name} Homepage`,
          snippet: clampChars(
            readmeText || webMeta.description || pageBodyText || `${name} live product page at ${productUrl}.`,
            500,
          ),
          retrievedAt,
          foundBy: { kind: "dossier", ideaId: `idea_${evidenceSlug}` },
        }),
      );
    } else if (authorReplies[0]) {
      evidence.push(
        evidenceItemSchema.parse({
          id: `E_${evidenceSlug}_2`,
          url: hnUrl,
          title: `Founder technical notes on ${name}`,
          snippet: clampChars(authorReplies[0], 500),
          retrievedAt,
          foundBy: { kind: "dossier", ideaId: `idea_${evidenceSlug}` },
        }),
      );
    }

    const dossierSummary = clampWords(
      `${name} (${category}) launched on Show HN with ${hnPoints} points and ${hnComments} comments. ${clampChars(
        webMeta.description || opText || readmeText || rawTitle,
        280,
      )}`,
      150,
    );

    entrants.push({
      id: slug,
      name,
      hnItemId: itemId,
      hnUrl,
      productUrl,
      hnPoints,
      hnComments,
      postedAt: toIsoUtc(item?.created_at ?? hit.created_at),
      founderHandle,
      category,
      spriteSeed: `sprite-${slug}-${itemId.slice(-4)}`,
      cloutScore: clout.score,
      cloutTier: clout.tier,
      brief,
      dossierSummary,
      evidence,
    });
  }

  return {
    collectedAt: deps.now(),
    sourceWindow,
    entrants,
  };
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  let days = DEFAULT_DAYS;
  let dryRun = false;
  const scriptDir = dirname(fileURLToPath(import.meta.url));
  let outPath = resolve(scriptDir, "../data/hn-weekly-cast.json");

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === "--dry-run") {
      dryRun = true;
    } else if (arg === "--days" && args[i + 1]) {
      days = Number(args[i + 1]);
      i += 1;
    } else if (arg === "--out" && args[i + 1]) {
      outPath = resolve(process.cwd(), args[i + 1] ?? "");
      i += 1;
    }
  }

  const cast = await collectHnWeeklyCast({ days });
  if (dryRun) {
    console.log(JSON.stringify(cast, null, 2));
    return;
  }

  await mkdir(dirname(outPath), { recursive: true });
  await writeFile(outPath, `${JSON.stringify(cast, null, 2)}\n`, "utf8");
  console.log(`Wrote ${cast.entrants.length} Show HN entrants (${cast.sourceWindow}) to ${outPath}`);
}

const isEntrypoint = process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isEntrypoint) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
