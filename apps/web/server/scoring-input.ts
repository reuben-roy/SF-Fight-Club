import type { LiveTransport } from "@sf-fight-club/orchestrator";
import { z } from "zod";

import type { CastEntrant } from "../src/data/hn-bouts.js";

const CAST_IDENTITY_ALIASES: Record<string, string[]> = {
  archlang: ["Chan Meng", "chanmeng666"],
  kanly: ["Piotr Migdał"],
};

export function castIdentityTerms(entrant: CastEntrant): string[] {
  return [entrant.founderHandle, ...(CAST_IDENTITY_ALIASES[entrant.id] ?? [])];
}

function hideHnCrowdData(text: string, handles: readonly string[]): string {
  return handles.reduce((value, handle) => {
    const literal = handle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return value.replace(new RegExp(`(?<![\\p{L}\\p{N}_])${literal}(?![\\p{L}\\p{N}_])`, "giu"), "[submitter]");
  }, text
    .replace(/\s*\(\d+\s+(?:HN\s+)?points,?\s+\d+\s+comments\)/gi, "")
    .replace(/\b\d+\s+(?:HN\s+)?points\s+(?:and\s+)?\d+\s+comments[,;]?/gi, "[HN engagement]"));
}

export function scoringDossier(entrant: CastEntrant) {
  const ideaId = `idea_${entrant.id}`;
  const handles = castIdentityTerms(entrant);
  const scrub = (value: string) => hideHnCrowdData(value, handles);
  return {
    ideaId,
    // Every brief field is scrubbed, not just `whyNow`: a handle can sit in the
    // business model or the problem statement and must not reach any prompt.
    brief: {
      ...entrant.brief,
      title: scrub(entrant.brief.title),
      oneLiner: scrub(entrant.brief.oneLiner),
      problem: scrub(entrant.brief.problem),
      customer: scrub(entrant.brief.customer),
      solution: scrub(entrant.brief.solution),
      businessModel: scrub(entrant.brief.businessModel),
      whyNow: scrub(entrant.brief.whyNow),
      strippedContent: entrant.brief.strippedContent.map(scrub),
    },
    dossierSummary: scrub(entrant.dossierSummary),
    evidence: entrant.evidence.map((item) => ({
      ...item, title: scrub(item.title), snippet: scrub(item.snippet),
      foundBy: { kind: "dossier" as const, ideaId },
    })),
  };
}

const hnSearchSchema = z.object({
  query: z.string(),
  hits: z.array(z.object({
    objectId: z.string(), url: z.string().nullable(), hnUrl: z.string(), createdAt: z.string().nullable(),
    title: z.string(), snippet: z.string(),
  })),
});

export function blindScoringTransport(transport: LiveTransport, handles: readonly string[]): LiveTransport {
  return {
    ...transport,
    call(request) {
      const executeTool = request.executeTool;
      const prompt = request.role === "judge"
        ? { ...request.prompt, user: hideHnCrowdData(request.prompt.user, handles) }
        : request.prompt;
      return transport.call({
        ...request,
        prompt,
        ...(executeTool ? { executeTool: async (call) => {
          const result = await executeTool(call);
          if (call.name !== "search_hn") return result;
          const clean = hnSearchSchema.safeParse(result);
          if (!clean.success) return { error: "Could not read the HN search results." };
          return {
            ...clean.data,
            hits: clean.data.hits.map((hit) => ({
              ...hit, title: hideHnCrowdData(hit.title, handles), snippet: hideHnCrowdData(hit.snippet, handles),
            })),
          };
        } } : {}),
      });
    },
  };
}
