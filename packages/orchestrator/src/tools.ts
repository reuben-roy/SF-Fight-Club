import type { EvidenceItem } from "@sf-fight-club/schemas";

import { OrchestratorError } from "./errors.js";
import type { FetchLike, ToolCallInvocation, ToolDefinition, ToolExecutor } from "./opencode.js";
import { clipChars } from "./text.js";

export const HN_ALGOLIA_SEARCH_URL = "https://hn.algolia.com/api/v1/search";

const DEFAULT_TOOL_TIMEOUT_MS = 10_000;
const DEFAULT_TOOL_USER_AGENT = "sf-fight-club-tools/1.0";
const MAX_HN_SNIPPET_CHARS = 500;
const MAX_HN_LIMIT = 8;
const DEFAULT_HN_LIMIT = 5;
const MAX_PAGE_SNIPPET_CHARS = 1_500;
const DEFAULT_EVIDENCE_LIMIT = 6;

export interface ResearchToolkitOptions {
  evidence?: readonly EvidenceItem[];
  fetch?: FetchLike;
  timeoutMs?: number;
  userAgent?: string;
}

export interface HnSearchHit {
  objectId: string;
  title: string;
  url: string | null;
  hnUrl: string;
  author: string | null;
  points: number | null;
  numComments: number | null;
  createdAt: string | null;
  snippet: string;
}

export interface HnSearchResult {
  query: string;
  hits: HnSearchHit[];
}

export interface PageSnippetResult {
  url: string;
  status: number;
  title: string | null;
  snippet: string;
  truncated: boolean;
}

export interface EvidenceLookupResult {
  query: string;
  totalInLocker: number;
  matches: {
    id: string;
    title: string;
    url: string;
    snippet: string;
    retrievedAt: string;
  }[];
}

export const SEARCH_HN_TOOL: ToolDefinition = {
  name: "search_hn",
  description:
    "Search Hacker News stories and comments via HN Algolia to find real discussions, competitors, and user feedback.",
  parameters: {
    type: "object",
    properties: {
      query: {
        type: "string",
        description: "Search keywords (startup name, competitor, problem space, or customer pain).",
      },
      limit: {
        type: "integer",
        description: "Maximum number of results to return (1 to 8, default 5).",
      },
    },
    required: ["query"],
    additionalProperties: false,
  },
};

export const FETCH_PAGE_SNIPPET_TOOL: ToolDefinition = {
  name: "fetch_page_snippet",
  description:
    "Fetch a public http(s) webpage and return a stripped plain-text excerpt (<= 1,500 chars). Private and loopback addresses are blocked.",
  parameters: {
    type: "object",
    properties: {
      url: {
        type: "string",
        description: "Public http:// or https:// URL to fetch.",
      },
      maxChars: {
        type: "integer",
        description: "Maximum excerpt length in characters (capped at 1500).",
      },
    },
    required: ["url"],
    additionalProperties: false,
  },
};

export const LOOKUP_EVIDENCE_TOOL: ToolDefinition = {
  name: "lookup_evidence",
  description:
    "Search the match's existing evidence locker by keyword query to find relevant evidence IDs and snippets.",
  parameters: {
    type: "object",
    properties: {
      query: {
        type: "string",
        description: "Keyword query to search across evidence titles, snippets, and URLs.",
      },
      limit: {
        type: "integer",
        description: "Maximum number of matching evidence items to return (default 6).",
      },
    },
    required: ["query"],
    additionalProperties: false,
  },
};

export const RESEARCH_TOOL_DEFINITIONS: readonly ToolDefinition[] = [
  SEARCH_HN_TOOL,
  FETCH_PAGE_SNIPPET_TOOL,
  LOOKUP_EVIDENCE_TOOL,
];

function resolveFetch(fetchImpl?: FetchLike): FetchLike {
  if (fetchImpl) return fetchImpl;
  return (url, init) => {
    if (typeof globalThis.fetch !== "function") {
      throw new OrchestratorError("missing_fetch", "global fetch is unavailable; inject a fetch implementation");
    }
    return globalThis.fetch(url, init);
  };
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, "\"")
    .replace(/&#39;|&#x27;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_match, code: string) => {
      const value = Number.parseInt(code, 10);
      return Number.isFinite(value) && value >= 32 && value <= 126 ? String.fromCharCode(value) : " ";
    })
    .replace(/&#x([0-9a-f]+);/gi, (_match, hex: string) => {
      const value = Number.parseInt(hex, 16);
      return Number.isFinite(value) && value >= 32 && value <= 126 ? String.fromCharCode(value) : " ";
    });
}

export function stripHtmlToText(html: string): string {
  const withoutBlocks = html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ");
  const withoutTags = withoutBlocks.replace(/<[^>]+>/g, " ");
  return decodeHtmlEntities(withoutTags).replace(/\s+/g, " ").trim();
}

function extractHtmlTitle(html: string): string | null {
  const match = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  if (!match || typeof match[1] !== "string") return null;
  const cleaned = decodeHtmlEntities(match[1]).replace(/\s+/g, " ").trim();
  return cleaned.length > 0 ? clipChars(cleaned, 200).text : null;
}

function parseIpv4Part(part: string): number | null {
  if (/^0x[0-9a-f]+$/i.test(part)) {
    const value = Number.parseInt(part.slice(2), 16);
    return Number.isFinite(value) ? value : null;
  }
  if (/^0[0-7]+$/.test(part)) {
    const value = Number.parseInt(part, 8);
    return Number.isFinite(value) ? value : null;
  }
  if (/^\d+$/.test(part)) {
    const value = Number.parseInt(part, 10);
    return Number.isFinite(value) ? value : null;
  }
  return null;
}

/** Parses standard or legacy numeric IPv4 hostnames into a 4-octet tuple. */
function parseIpv4Octets(hostname: string): [number, number, number, number] | null {
  const parts = hostname.split(".");
  if (parts.length === 0 || parts.length > 4) return null;
  const values: number[] = [];
  for (const part of parts) {
    if (part.length === 0) return null;
    const parsed = parseIpv4Part(part);
    if (parsed === null || parsed < 0) return null;
    values.push(parsed);
  }

  let address: number;
  if (values.length === 1) {
    const v0 = values[0]!;
    if (v0 > 0xffffffff) return null;
    address = v0;
  } else if (values.length === 2) {
    const [v0, v1] = values as [number, number];
    if (v0 > 0xff || v1 > 0xffffff) return null;
    address = ((v0 << 24) | v1) >>> 0;
  } else if (values.length === 3) {
    const [v0, v1, v2] = values as [number, number, number];
    if (v0 > 0xff || v1 > 0xff || v2 > 0xffff) return null;
    address = ((v0 << 24) | (v1 << 16) | v2) >>> 0;
  } else {
    const [v0, v1, v2, v3] = values as [number, number, number, number];
    if (v0 > 0xff || v1 > 0xff || v2 > 0xff || v3 > 0xff) return null;
    return [v0, v1, v2, v3];
  }

  return [
    (address >>> 24) & 0xff,
    (address >>> 16) & 0xff,
    (address >>> 8) & 0xff,
    address & 0xff,
  ];
}

function isBlockedIpv4(octets: [number, number, number, number]): string | null {
  const [a, b, c] = octets;
  if (a === 0) return "IPv4 current-network range 0.0.0.0/8 is blocked";
  if (a === 10) return "IPv4 private range 10.0.0.0/8 is blocked";
  if (a === 100 && b >= 64 && b <= 127) return "IPv4 shared CGNAT range 100.64.0.0/10 is blocked";
  if (a === 127) return "IPv4 loopback range 127.0.0.0/8 is blocked";
  if (a === 169 && b === 254) return "IPv4 link-local/metadata range 169.254.0.0/16 is blocked";
  if (a === 172 && b >= 16 && b <= 31) return "IPv4 private range 172.16.0.0/12 is blocked";
  if (a === 192 && b === 0 && c === 0) return "IPv4 protocol-assignment range 192.0.0.0/24 is blocked";
  if (a === 192 && b === 0 && c === 2) return "IPv4 documentation range 192.0.2.0/24 is blocked";
  if (a === 192 && b === 168) return "IPv4 private range 192.168.0.0/16 is blocked";
  if (a === 198 && (b === 18 || b === 19)) return "IPv4 benchmark range 198.18.0.0/15 is blocked";
  if (a === 198 && b === 51 && c === 100) return "IPv4 documentation range 198.51.100.0/24 is blocked";
  if (a === 203 && b === 0 && c === 113) return "IPv4 documentation range 203.0.113.0/24 is blocked";
  if (a >= 224) return "IPv4 multicast/reserved range 224.0.0.0/4+ is blocked";
  return null;
}

function parseIpv6Hextets(rawHost: string): number[] | null {
  const withoutZone = rawHost.split("%")[0] ?? "";
  if (!withoutZone.includes(":")) return null;

  let host = withoutZone;
  // Convert trailing embedded IPv4 (e.g. ::ffff:127.0.0.1) into two hex groups.
  const lastColon = host.lastIndexOf(":");
  const tail = host.slice(lastColon + 1);
  if (tail.includes(".")) {
    const octets = parseIpv4Octets(tail);
    if (!octets) return null;
    const high = ((octets[0] << 8) | octets[1]).toString(16);
    const low = ((octets[2] << 8) | octets[3]).toString(16);
    host = `${host.slice(0, lastColon + 1)}${high}:${low}`;
  }

  const doubleColonParts = host.split("::");
  if (doubleColonParts.length > 2) return null;

  const parseSide = (side: string): number[] | null => {
    if (side.length === 0) return [];
    const groups = side.split(":");
    const parsed: number[] = [];
    for (const group of groups) {
      if (!/^[0-9a-f]{1,4}$/i.test(group)) return null;
      parsed.push(Number.parseInt(group, 16));
    }
    return parsed;
  };

  if (doubleColonParts.length === 1) {
    const groups = parseSide(doubleColonParts[0]!);
    return groups && groups.length === 8 ? groups : null;
  }

  const left = parseSide(doubleColonParts[0]!);
  const right = parseSide(doubleColonParts[1]!);
  if (!left || !right) return null;
  const missing = 8 - (left.length + right.length);
  if (missing < 1) return null;
  return [...left, ...Array<number>(missing).fill(0), ...right];
}

function isBlockedIpv6(hextets: number[]): string | null {
  const allZero = hextets.every((value) => value === 0);
  if (allZero) return "IPv6 unspecified address :: is blocked";

  const isLoopback =
    hextets.slice(0, 7).every((value) => value === 0) && hextets[7] === 1;
  if (isLoopback) return "IPv6 loopback address ::1 is blocked";

  const isIpv4Mapped =
    hextets.slice(0, 5).every((value) => value === 0) && hextets[5] === 0xffff;
  if (isIpv4Mapped) {
    const hi = hextets[6]!;
    const lo = hextets[7]!;
    const v4Reason = isBlockedIpv4([(hi >>> 8) & 0xff, hi & 0xff, (lo >>> 8) & 0xff, lo & 0xff]);
    if (v4Reason) return `IPv4-mapped IPv6 address blocked (${v4Reason})`;
  }

  const isIpv4Compatible =
    hextets.slice(0, 6).every((value) => value === 0) && (hextets[6] !== 0 || hextets[7]! > 1);
  if (isIpv4Compatible) {
    const hi = hextets[6]!;
    const lo = hextets[7]!;
    const v4Reason = isBlockedIpv4([(hi >>> 8) & 0xff, hi & 0xff, (lo >>> 8) & 0xff, lo & 0xff]);
    if (v4Reason) return `IPv4-compatible IPv6 address blocked (${v4Reason})`;
  }

  const isNat64 =
    hextets[0] === 0x0064 &&
    hextets[1] === 0xff9b &&
    hextets[2] === 0 &&
    hextets[3] === 0 &&
    hextets[4] === 0 &&
    hextets[5] === 0;
  if (isNat64) {
    const hi = hextets[6]!;
    const lo = hextets[7]!;
    const v4Reason = isBlockedIpv4([(hi >>> 8) & 0xff, hi & 0xff, (lo >>> 8) & 0xff, lo & 0xff]);
    if (v4Reason) return `NAT64 IPv6 address blocked (${v4Reason})`;
  }

  const first = hextets[0]!;
  if ((first & 0xfe00) === 0xfc00) return "IPv6 unique-local range fc00::/7 is blocked";
  if ((first & 0xffc0) === 0xfe80) return "IPv6 link-local range fe80::/10 is blocked";
  if ((first & 0xffc0) === 0xfec0) return "IPv6 site-local range fec0::/10 is blocked";
  if ((first & 0xff00) === 0xff00) return "IPv6 multicast range ff00::/8 is blocked";
  if (first === 0x2001 && hextets[1] === 0x0db8) return "IPv6 documentation range 2001:db8::/32 is blocked";

  return null;
}

const BLOCKED_HOST_SUFFIXES = [
  ".localhost",
  ".local",
  ".internal",
  ".home.arpa",
  ".localdomain",
  ".lan",
];

/**
 * Validates that a URL targets a public http(s) host, strictly blocking SSRF targets:
 * non-http(s) schemes, embedded credentials, localhost, `.local`/`.internal`, single-label hosts,
 * and private/loopback/link-local/metadata IPv4 and IPv6 ranges.
 */
export function isBlockedPublicUrl(rawUrl: string): { blocked: boolean; reason?: string; normalizedUrl?: string } {
  const trimmed = rawUrl.trim();
  if (trimmed.length === 0) {
    return { blocked: true, reason: "URL must be non-empty" };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { blocked: true, reason: "invalid URL syntax" };
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { blocked: true, reason: `disallowed URL protocol "${parsed.protocol}" (only http: and https: are allowed)` };
  }

  if (parsed.username.length > 0 || parsed.password.length > 0) {
    return { blocked: true, reason: "URLs with embedded credentials are blocked" };
  }

  const rawHost = parsed.hostname.toLowerCase();
  const unwrapped =
    rawHost.startsWith("[") && rawHost.endsWith("]") ? rawHost.slice(1, -1) : rawHost;
  const host = unwrapped.replace(/\.+$/, "");

  if (host.length === 0) {
    return { blocked: true, reason: "URL hostname is empty" };
  }

  if (host === "localhost" || host === "ip6-localhost" || host === "ip6-loopback") {
    return { blocked: true, reason: `localhost host "${host}" is blocked` };
  }

  for (const suffix of BLOCKED_HOST_SUFFIXES) {
    if (host.endsWith(suffix)) {
      return { blocked: true, reason: `local/internal host "${host}" (${suffix}) is blocked` };
    }
  }

  if (host.includes(":")) {
    const hextets = parseIpv6Hextets(host);
    if (!hextets) {
      return { blocked: true, reason: `unparseable IPv6 host "${host}" is blocked` };
    }
    const v6Reason = isBlockedIpv6(hextets);
    if (v6Reason) return { blocked: true, reason: v6Reason };
    return { blocked: false, normalizedUrl: parsed.toString() };
  }

  const octets = parseIpv4Octets(host);
  if (octets) {
    const v4Reason = isBlockedIpv4(octets);
    if (v4Reason) return { blocked: true, reason: v4Reason };
    return { blocked: false, normalizedUrl: parsed.toString() };
  }

  if (!host.includes(".")) {
    return { blocked: true, reason: `single-label host "${host}" is blocked` };
  }

  return { blocked: false, normalizedUrl: parsed.toString() };
}

async function fetchWithTimeout(
  fetchImpl: FetchLike,
  url: string,
  headers: Record<string, string>,
  timeoutMs: number,
): Promise<{ ok: boolean; status: number; statusText?: string; body: string }> {
  const controller = timeoutMs > 0 ? new AbortController() : undefined;
  let timedOut = false;
  const timer =
    controller && timeoutMs > 0
      ? setTimeout(() => {
          timedOut = true;
          controller.abort();
        }, timeoutMs)
      : undefined;

  try {
    const response = await fetchImpl(url, {
      method: "GET",
      redirect: "error",
      headers,
      ...(controller ? { signal: controller.signal } : {}),
    });
    const body = await response.text();
    return {
      ok: response.ok,
      status: response.status,
      ...(response.statusText ? { statusText: response.statusText } : {}),
      body,
    };
  } catch (error) {
    if (timedOut) {
      throw new OrchestratorError("tool_timeout", `request timed out after ${timeoutMs}ms`);
    }
    throw error;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

interface AlgoliaHitRaw {
  objectID?: string;
  title?: string | null;
  story_title?: string | null;
  url?: string | null;
  story_url?: string | null;
  story_text?: string | null;
  comment_text?: string | null;
  author?: string | null;
  points?: number | null;
  num_comments?: number | null;
  created_at?: string | null;
}

export async function searchHn(
  input: { query: string; limit?: number },
  deps?: { fetch?: FetchLike; timeoutMs?: number; userAgent?: string },
): Promise<HnSearchResult> {
  const query = input.query.trim();
  if (query.length === 0) {
    return { query: "", hits: [] };
  }
  const rawLimit = typeof input.limit === "number" && Number.isFinite(input.limit) ? Math.floor(input.limit) : DEFAULT_HN_LIMIT;
  const limit = Math.max(1, Math.min(MAX_HN_LIMIT, rawLimit));
  const fetchImpl = resolveFetch(deps?.fetch);
  const timeoutMs = deps?.timeoutMs ?? DEFAULT_TOOL_TIMEOUT_MS;
  const userAgent = deps?.userAgent ?? DEFAULT_TOOL_USER_AGENT;

  const url = `${HN_ALGOLIA_SEARCH_URL}?query=${encodeURIComponent(query)}&hitsPerPage=${limit}`;
  const response = await fetchWithTimeout(
    fetchImpl,
    url,
    { Accept: "application/json", "User-Agent": userAgent },
    timeoutMs,
  );

  if (!response.ok) {
    throw new OrchestratorError(
      "hn_search_failed",
      `HN Algolia returned HTTP ${response.status}${response.statusText ? ` ${response.statusText}` : ""}`,
    );
  }

  let payload: { hits?: AlgoliaHitRaw[] };
  try {
    payload = JSON.parse(response.body) as { hits?: AlgoliaHitRaw[] };
  } catch (error) {
    throw new OrchestratorError(
      "hn_search_failed",
      `HN Algolia returned invalid JSON: ${error instanceof Error ? error.message : "parse error"}`,
    );
  }

  const rawHits = Array.isArray(payload.hits) ? payload.hits.slice(0, limit) : [];
  const hits: HnSearchHit[] = rawHits.map((hit, index) => {
    const objectId = typeof hit.objectID === "string" && hit.objectID.length > 0 ? hit.objectID : `hit-${index + 1}`;
    const title = (hit.title ?? hit.story_title ?? "HN discussion").trim();
    const rawSnippetSource = hit.comment_text ?? hit.story_text ?? title;
    const cleanSnippet = stripHtmlToText(rawSnippetSource);
    const snippet = clipChars(cleanSnippet.length > 0 ? cleanSnippet : title, MAX_HN_SNIPPET_CHARS).text;
    return {
      objectId,
      title: clipChars(stripHtmlToText(title), 180).text,
      url: hit.url ?? hit.story_url ?? null,
      hnUrl: `https://news.ycombinator.com/item?id=${encodeURIComponent(objectId)}`,
      author: hit.author ?? null,
      points: typeof hit.points === "number" ? hit.points : null,
      numComments: typeof hit.num_comments === "number" ? hit.num_comments : null,
      createdAt: hit.created_at ?? null,
      snippet,
    };
  });

  return { query, hits };
}

export async function fetchPageSnippet(
  input: { url: string; maxChars?: number },
  deps?: { fetch?: FetchLike; timeoutMs?: number; userAgent?: string },
): Promise<PageSnippetResult> {
  const verdict = isBlockedPublicUrl(input.url);
  if (verdict.blocked || !verdict.normalizedUrl) {
    throw new OrchestratorError(
      "ssrf_blocked",
      `Blocked URL "${input.url}": ${verdict.reason ?? "non-public address"}`,
    );
  }

  const maxChars =
    typeof input.maxChars === "number" && Number.isFinite(input.maxChars)
      ? Math.max(100, Math.min(MAX_PAGE_SNIPPET_CHARS, Math.floor(input.maxChars)))
      : MAX_PAGE_SNIPPET_CHARS;
  const fetchImpl = resolveFetch(deps?.fetch);
  const timeoutMs = deps?.timeoutMs ?? DEFAULT_TOOL_TIMEOUT_MS;
  const userAgent = deps?.userAgent ?? DEFAULT_TOOL_USER_AGENT;

  const response = await fetchWithTimeout(
    fetchImpl,
    verdict.normalizedUrl,
    {
      Accept: "text/html,text/plain,application/json;q=0.9,*/*;q=0.5",
      "User-Agent": userAgent,
    },
    timeoutMs,
  );

  if (!response.ok) {
    throw new OrchestratorError(
      "fetch_page_failed",
      `Failed to fetch ${verdict.normalizedUrl}: HTTP ${response.status}${response.statusText ? ` ${response.statusText}` : ""}`,
    );
  }

  const title = extractHtmlTitle(response.body);
  const text = stripHtmlToText(response.body);
  const clipped = clipChars(text, maxChars);

  return {
    url: verdict.normalizedUrl,
    status: response.status,
    title,
    snippet: clipped.text,
    truncated: clipped.truncated,
  };
}

export function lookupEvidence(
  input: { query: string; limit?: number },
  evidence: readonly EvidenceItem[],
): EvidenceLookupResult {
  const query = input.query.trim();
  const rawLimit =
    typeof input.limit === "number" && Number.isFinite(input.limit)
      ? Math.floor(input.limit)
      : DEFAULT_EVIDENCE_LIMIT;
  const limit = Math.max(1, Math.min(20, rawLimit));

  if (evidence.length === 0) {
    return { query, totalInLocker: 0, matches: [] };
  }

  const terms = query
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((term) => term.length >= 2);

  if (terms.length === 0 || query === "*") {
    return {
      query,
      totalInLocker: evidence.length,
      matches: evidence.slice(0, limit).map((item) => ({
        id: item.id,
        title: item.title,
        url: item.url,
        snippet: item.snippet,
        retrievedAt: item.retrievedAt,
      })),
    };
  }

  const scored = evidence
    .map((item, index) => {
      const idLower = item.id.toLowerCase();
      const titleLower = item.title.toLowerCase();
      const snippetLower = item.snippet.toLowerCase();
      const urlLower = item.url.toLowerCase();
      let score = 0;
      for (const term of terms) {
        if (idLower === term) score += 10;
        else if (idLower.includes(term)) score += 4;
        if (titleLower.includes(term)) score += 4;
        if (snippetLower.includes(term)) score += 2;
        if (urlLower.includes(term)) score += 1;
      }
      return { item, score, index };
    })
    .filter((entry) => entry.score > 0)
    .sort((left, right) => right.score - left.score || left.index - right.index);

  return {
    query,
    totalInLocker: evidence.length,
    matches: scored.slice(0, limit).map(({ item }) => ({
      id: item.id,
      title: item.title,
      url: item.url,
      snippet: item.snippet,
      retrievedAt: item.retrievedAt,
    })),
  };
}

/**
 * Builds the dependency-injected research toolkit (`search_hn`, `fetch_page_snippet`, `lookup_evidence`)
 * ready to pass into `TransportCallRequest.tools` and `TransportCallRequest.executeTool`.
 */
export function createResearchToolkit(options: ResearchToolkitOptions = {}): {
  tools: readonly ToolDefinition[];
  executeTool: ToolExecutor;
} {
  const evidence = options.evidence ?? [];
  const deps = {
    ...(options.fetch ? { fetch: options.fetch } : {}),
    ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
    ...(options.userAgent ? { userAgent: options.userAgent } : {}),
  };

  const executeTool: ToolExecutor = async (call: ToolCallInvocation) => {
    if (call.name === "search_hn") {
      const query = typeof call.arguments.query === "string" ? call.arguments.query : "";
      const limit = typeof call.arguments.limit === "number" ? call.arguments.limit : undefined;
      return await searchHn({ query, ...(limit !== undefined ? { limit } : {}) }, deps);
    }
    if (call.name === "fetch_page_snippet") {
      const url = typeof call.arguments.url === "string" ? call.arguments.url : "";
      const maxChars = typeof call.arguments.maxChars === "number" ? call.arguments.maxChars : undefined;
      return await fetchPageSnippet({ url, ...(maxChars !== undefined ? { maxChars } : {}) }, deps);
    }
    if (call.name === "lookup_evidence") {
      const query = typeof call.arguments.query === "string" ? call.arguments.query : "";
      const limit = typeof call.arguments.limit === "number" ? call.arguments.limit : undefined;
      return lookupEvidence({ query, ...(limit !== undefined ? { limit } : {}) }, evidence);
    }
    throw new OrchestratorError("unknown_tool", `Unknown tool "${call.name}"`);
  };

  return {
    tools: RESEARCH_TOOL_DEFINITIONS,
    executeTool,
  };
}
