import * as z from "zod";
import type { EvidenceItem, Slot } from "@sf-fight-club/schemas";
import { createResearchToolkit, type ResearchToolkitOptions, type HnSearchResult, type PageSnippetResult } from "./tools.js";

const receipt = z.strictObject({
  id: z.string().regex(/^R\d+$/),
  url: z.string().url(),
  title: z.string(),
  snippet: z.string().min(1).max(500),
});
export const researchLogSchema = z.object({
  spent: z.number().int().nonnegative(),
  receipts: z.array(receipt),
});
type ResearchLog = z.infer<typeof researchLogSchema>;

export function sourceKind(item: EvidenceItem, products: readonly string[]) {
  const domain = (url: string) => {
    try { return new URL(url).hostname.toLowerCase().replace(/^www\./, ""); } catch { return ""; }
  };
  const host = domain(item.url);
  if (host === "news.ycombinator.com") return "Launch or community discussion";
  if (host === "github.com" || host === "gitlab.com") return "Repository";
  if (host && products.some((url) => domain(url) === host)) return "Product site · first party";
  return item.foundBy.kind === "dossier" ? "Supplied dossier" : "Retrieved page · independence unknown";
}

export function openResearch(options: ResearchToolkitOptions & {
  allowance: number;
  scrub: (text: string) => string;
  prior?: ResearchLog;
}) {
  const toolkit = createResearchToolkit(options);
  const log = researchLogSchema.parse(options.prior ?? { spent: 0, receipts: [] });
  function save(url: string, title: string, excerpt: string) {
    const snippet = options.scrub(excerpt.trim()).slice(0, 500);
    if (!snippet) return [];
    let result = log.receipts.find((r) => r.url === url && r.snippet === snippet);
    if (!result) {
      result = receipt.parse({ id: "R" + (log.receipts.length + 1), title: options.scrub(title), url, snippet });
      log.receipts.push(result);
    }
    return [{ id: result.id, title: result.title, snippet: result.snippet, domain: new URL(url).hostname }];
  }
  const executeTool: typeof toolkit.executeTool = async (call) => {
    if (call.name === "lookup_evidence") {
      const result = await toolkit.executeTool(call) as { matches: EvidenceItem[] };
      return { matches: result.matches.map(({ id, title, snippet }) =>
        ({ id, title: options.scrub(title), snippet: options.scrub(snippet) })) };
    }
    if (call.name !== "search_hn" && call.name !== "fetch_page_snippet") return { error: "Unknown tool" };
    if (log.spent >= options.allowance) return { error: "Research budget exhausted. Select existing IDs." };
    log.spent++;
    try {
      if (call.name === "search_hn") {
        const { hits } = await toolkit.executeTool(call) as HnSearchResult;
        return { sources: hits.flatMap((hit) => /^\d+$/.test(hit.objectId) ? save(hit.hnUrl, hit.title, hit.snippet) : []) };
      }
      const source = options.evidence?.find(({ id }) => id === call.arguments.evidenceId);
      if (!source) return { error: "Choose an ID from the supplied dossiers." };
      const page = await toolkit.executeTool({ ...call, arguments: { url: source.url } }) as PageSnippetResult;
      return { sources: save(page.url, page.title ?? new URL(page.url).hostname, page.snippet) };
    } catch {
      return { error: "Retrieval failed. No source available for this request." };
    }
  };
  const tools = toolkit.tools.map((tool) => tool.name !== "fetch_page_snippet" ? tool : {
    ...tool,
    description: "Read a fresh excerpt from an existing dossier link using its evidence ID.",
    parameters: {
      type: "object", properties: { evidenceId: { type: "string" } },
      required: ["evidenceId"], additionalProperties: false,
    },
  });
  return { tools, executeTool, snapshot: () => researchLogSchema.parse(log) };
}

export function selectReceipts(
  research: ResearchLog, ids: readonly string[], max: number, slot: Slot, at: string,
): EvidenceItem[] {
  const selected = [...new Set(ids)].flatMap((id) => research.receipts.find((item) => item.id === id) ?? []);
  return selected.slice(0, max).map((item, index) => ({
    id: `S${slot}${index + 1}`, title: item.title, snippet: item.snippet, url: item.url, retrievedAt: at,
    foundBy: { kind: "scouting", fighter: slot },
  }));
}
