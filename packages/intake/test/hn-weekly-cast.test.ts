import { readFile } from "node:fs/promises";

import { describe, expect, it } from "vitest";

import { evidenceItemSchema, isoDateTimeSchema, standardBriefSchema } from "../../schemas/src/index.js";
import { inferCategory, type HnWeeklyCast } from "../scripts/collect-hn-cast.js";
import { tierFor } from "../src/clout.js";

function wordCount(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

describe("hn-weekly-cast.json", () => {
  it("contains 8 unique real Show HN entrants with schema-valid briefs, evidence, and https URLs", async () => {
    const raw = await readFile(new URL("../data/hn-weekly-cast.json", import.meta.url), "utf8");
    const cast = JSON.parse(raw) as HnWeeklyCast;

    expect(() => isoDateTimeSchema.parse(cast.collectedAt)).not.toThrow();
    expect(cast.sourceWindow.trim().length).toBeGreaterThan(0);
    expect(cast.entrants).toHaveLength(8);

    const ids = new Set<string>();
    const hnIds = new Set<string>();
    const productUrls = new Set<string>();
    const categories = new Set<string>();

    for (const entrant of cast.entrants) {
      expect(entrant.id).toMatch(/^[a-z0-9-]+$/);
      expect(ids.has(entrant.id)).toBe(false);
      ids.add(entrant.id);

      expect(hnIds.has(entrant.hnItemId)).toBe(false);
      hnIds.add(entrant.hnItemId);

      expect(entrant.hnUrl).toBe(`https://news.ycombinator.com/item?id=${entrant.hnItemId}`);
      expect(() => new URL(entrant.hnUrl)).not.toThrow();

      expect(entrant.productUrl.startsWith("https://"), entrant.id).toBe(true);
      expect(entrant.productUrl).not.toContain("example.com");
      expect(() => new URL(entrant.productUrl)).not.toThrow();
      expect(productUrls.has(entrant.productUrl)).toBe(false);
      productUrls.add(entrant.productUrl);

      expect(entrant.hnPoints).toBeGreaterThanOrEqual(0);
      expect(entrant.hnComments).toBeGreaterThanOrEqual(0);
      expect(() => isoDateTimeSchema.parse(entrant.postedAt)).not.toThrow();
      expect(entrant.founderHandle.trim().length).toBeGreaterThan(0);
      expect(entrant.spriteSeed.trim().length).toBeGreaterThan(0);

      categories.add(entrant.category);

      expect(Number.isInteger(entrant.cloutScore)).toBe(true);
      expect(entrant.cloutScore).toBeGreaterThanOrEqual(0);
      expect(entrant.cloutScore).toBeLessThanOrEqual(100);
      expect(entrant.cloutTier).toBe(tierFor(entrant.cloutScore));

      const parsedBrief = standardBriefSchema.parse(entrant.brief);
      expect(parsedBrief.category).toBe(entrant.category);
      expect(parsedBrief.strippedContent).toEqual([]);
      expect(wordCount(parsedBrief.problem), `${entrant.id} problem words`).toBeLessThanOrEqual(60);
      expect(wordCount(parsedBrief.customer), `${entrant.id} customer words`).toBeLessThanOrEqual(40);
      expect(wordCount(parsedBrief.solution), `${entrant.id} solution words`).toBeLessThanOrEqual(60);
      expect(wordCount(parsedBrief.businessModel), `${entrant.id} businessModel words`).toBeLessThanOrEqual(40);
      expect(wordCount(parsedBrief.whyNow), `${entrant.id} whyNow words`).toBeLessThanOrEqual(40);

      expect(entrant.dossierSummary.trim().length).toBeGreaterThan(20);
      expect(wordCount(entrant.dossierSummary), `${entrant.id} dossierSummary words`).toBeLessThanOrEqual(150);

      expect(entrant.evidence.length).toBeGreaterThanOrEqual(2);
      expect(entrant.evidence.length).toBeLessThanOrEqual(4);

      const evIds = new Set<string>();
      for (const item of entrant.evidence) {
        const parsedEvidence = evidenceItemSchema.parse(item);
        expect(parsedEvidence.url.startsWith("https://"), parsedEvidence.id).toBe(true);
        expect(() => new URL(parsedEvidence.url)).not.toThrow();
        expect(parsedEvidence.snippet.length).toBeLessThanOrEqual(500);
        expect(parsedEvidence.foundBy).toEqual({
          kind: "dossier",
          ideaId: `idea_${entrant.id.replace(/-/g, "_")}`,
        });
        expect(evIds.has(parsedEvidence.id)).toBe(false);
        evIds.add(parsedEvidence.id);
      }
    }

    expect(categories.size).toBe(8);
  });

  it("classifies representative Show HN titles into diverse startup categories", () => {
    expect(inferCategory("Show HN: ArchLang – floor plans as code, compiled to SVG/DXF/PDF", "")).toBe("proptech");
    expect(inferCategory("Show HN: GoModel – an open-source AI gateway – LiteLLM alternative", "")).toBe("ai");
    expect(inferCategory("Show HN: misa77 – Up to 3x faster decompression than zstd", "")).toBe("infra");
    expect(inferCategory("Show HN: Device, a free open-source DAW for Mac, Windows and Linux", "")).toBe("media");
  });
});
