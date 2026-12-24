import type { EvidenceItem, StandardBrief } from "@sf-fight-club/schemas";

interface EntrantIdentity {
  id: string;
  founderHandle?: string;
}

const aliases: Record<string, string[]> = {
  draftmux: ["raine"],
  gomodel: ["Jakub", "a solo founder based in Warsaw"],
  misa77: ["welcome-to-the-sunny-side"],
  archlang: ["Chan Meng", "chanmeng666"],
  kanly: ["Piotr Migdał", "Piotr Migdal"],
};

export function castIdentityTerms(entrant: EntrantIdentity): string[] {
  const extra = Object.hasOwn(aliases, entrant.id) ? aliases[entrant.id]! : [];
  return [entrant.founderHandle, ...extra].filter((value): value is string => Boolean(value?.trim()));
}

export function blindText(terms: readonly string[]) {
  const patterns = [...new Set(terms.filter((term) => term.trim()))]
    .sort((a, b) => b.length - a.length)
    .map((term) => {
      const literal = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      return new RegExp(`(?<![\\p{L}\\p{N}_])${literal}(?![\\p{L}\\p{N}_])`, "giu");
    });
  return (text: string) => patterns.reduce((value, pattern) => value.replace(pattern, "[submitter]"),
    text.replace(/\b(?:hi(?: there| hn)?[,!. ]+|hello[,!. ]+)?(?:[Ii][’']m|[Mm]y name is|[Ii] am)\s+\p{Lu}[\p{L}'’.-]*(?:\s+\p{Lu}[\p{L}'’.-]*){0,2}(?=,|[.!]|\s+(?:from|and I|the founder)\b)/gu, "[submitter]")
      .replace(/\b\d[\d,]*\s+(?:HN\s+)?(?:points|upvotes|comments)\b/gi, "[engagement]")
      .replace(/\b(?:HN\s+)?(?:points|upvotes|comments)\s*[:=]\s*\d[\d,]*/gi, "[engagement]"));
}

export function scoringDossier(entrant: EntrantIdentity & {
  ideaId?: string;
  brief: StandardBrief;
  dossierSummary: string;
  evidence: readonly EvidenceItem[];
}) {
  const ideaId = entrant.ideaId ?? `idea_${entrant.id}`;
  const scrub = blindText(castIdentityTerms(entrant));
  const brief = { ...entrant.brief, strippedContent: [] as string[] };
  for (const key of Object.keys(brief) as (keyof StandardBrief)[]) {
    if (key !== "strippedContent") brief[key] = scrub(brief[key]);
  }
  return {
    ideaId,
    brief,
    dossierSummary: scrub(entrant.dossierSummary),
    evidence: entrant.evidence.map((item) => ({
      ...item, title: scrub(item.title), snippet: scrub(item.snippet).slice(0, 500),
      foundBy: { kind: "dossier" as const, ideaId },
    })),
  };
}
