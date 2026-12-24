import {
  broadcastScriptSchema, evidenceItemSchema, investorFloorSummarySchema,
  matchEventSchema, matchResolutionSchema, standardBriefSchema,
} from "@sf-fight-club/schemas";
import { z } from "zod";

import rawCast from "../../../../packages/intake/data/hn-weekly-cast.json";
import { bundleMatchSchema, publicFighterSchema, type BundleMatch } from "./demo-bundle.js";
import { projectFilm } from "./project-film.js";

export const fighterBriefSchema = z.object({
  name: z.string().trim().min(1).max(120),
  brief: standardBriefSchema,
  dossierSummary: z.string().max(12_000),
});

const castEntrantSchema = fighterBriefSchema.extend({
  id: z.string().min(1),
  hnItemId: z.string(),
  hnUrl: z.url({ protocol: /^https$/ }),
  productUrl: z.url({ protocol: /^https?$/ }),
  hnPoints: z.number().int().nonnegative(),
  hnComments: z.number().int().nonnegative(),
  postedAt: z.iso.datetime(),
  founderHandle: z.string(),
  category: z.string(),
  spriteSeed: z.string(),
  cloutScore: z.number().int().min(0).max(100),
  cloutTier: z.enum(["S", "A", "B", "C"]),
  evidence: z.array(evidenceItemSchema),
});

export const hnCastSchema = z.object({
  collectedAt: z.iso.datetime(),
  sourceWindow: z.string(),
  entrants: z.array(castEntrantSchema).length(8),
  liveApiAvailable: z.boolean().default(false),
  /** Hash of the one frozen fighter build this tournament runs, served by the API. */
  buildHash: z.string().min(1).optional(),
});

export const HN_CAST = hnCastSchema.parse(rawCast);
export type CastEntrant = z.infer<typeof castEntrantSchema>;

const boutSideSchema = publicFighterSchema.extend({
  id: z.string().min(1),
  oneLiner: z.string(),
  castId: z.string().optional(),
});

export type BoutSide = z.infer<typeof boutSideSchema>;

export function hnSide(entrant: CastEntrant, seed: number): BoutSide {
  return {
    id: entrant.id, castId: entrant.id, name: entrant.name, category: entrant.category,
    seed, spriteSeed: entrant.spriteSeed, tier: entrant.cloutTier, oneLiner: entrant.brief.oneLiner,
  };
}

export const runExportSchema = z.object({
  matchId: z.string().min(1),
  status: z.enum(["sealed", "complete"]),
  script: broadcastScriptSchema,
  resolution: matchResolutionSchema,
  events: z.array(matchEventSchema),
  fighters: z.object({ A: publicFighterSchema, B: publicFighterSchema }),
  corners: bundleMatchSchema.shape.corners,
});

export type RunExport = z.infer<typeof runExportSchema>;

const seasonExportSchema = z.object({
  schemaVersion: z.literal(1),
  entrants: z.array(z.object({ id: z.string(), oneLiner: z.string() })),
  matches: z.array(z.object({
    matchId: z.string().min(1),
    entrantA: z.object({ id: z.string().min(1) }),
    entrantB: z.object({ id: z.string().min(1) }),
    roundIndex: z.number().int().nonnegative(),
    slotIndex: z.number().int().nonnegative(),
    run: z.unknown(),
    investorFloor: investorFloorSummarySchema.nullish(),
  })).min(1),
});

export function adaptRun(
  run: RunExport,
  options: { a: BoutSide; b: BoutSide; roundIndex?: number; slotIndex?: number },
): BundleMatch {
  const { a, b, roundIndex = 0, slotIndex = 0 } = options;
  const report = run.events.find((event) => event.type === "report.completed")?.report;
  if (!report || run.script.matchId !== run.matchId) throw new Error("Bout has no matching sealed script and report.");
  const dossier = [a, b].flatMap((side) => HN_CAST.entrants.find((entry) => entry.id === side.castId)?.evidence ?? []);
  return bundleMatchSchema.parse({
    roundIndex, slotIndex,
    matchId: run.matchId,
    entrantA: a.id, entrantB: b.id,
    winnerId: run.resolution.winner === "A" ? a.id : b.id,
    fighters: run.fighters,
    corners: run.corners,
    script: run.script,
    resolution: run.resolution,
    report,
    film: projectFilm(run.events, run.resolution, dossier),
  });
}

export interface ImportedRun {
  roundIndex: number | null;
  slotIndex: number | null;
  a: BoutSide;
  b: BoutSide;
  run: RunExport;
  investorFloor: z.infer<typeof investorFloorSummarySchema> | null;
}

/**
 * Reads a `run:bout` export (one bout) or a `run:hn` season export (every bout
 * with its bracket position). Nothing is placed in the bracket here: the caller
 * decides which slot each run belongs to.
 */
export function parseImportedRuns(raw: unknown): ImportedRun[] {
  const season = seasonExportSchema.safeParse(raw);
  const entries = season.success ? season.data.matches : [{
    run: raw, roundIndex: null, slotIndex: null,
    entrantA: { id: null }, entrantB: { id: null }, investorFloor: null,
  }];
  const runs = entries.flatMap((entry) => {
    const parsed = runExportSchema.safeParse(entry.run);
    if (!parsed.success) {
      if (season.success) return [];
      throw new Error("Expected a sealed run:bout or run:hn export with a broadcast script and compute log.");
    }
    const run = parsed.data;
    if (run.script.matchId !== run.matchId || ("matchId" in entry && entry.matchId !== run.matchId)) {
      throw new Error("Export match ID disagrees with its run.");
    }
    const side = (id: string | null, fighter: z.infer<typeof publicFighterSchema>) => {
      // A season export names its entrants. A single run:bout export carries only
      // fighter names, so they are matched to the cast by name; a name that is not
      // in the cast keeps an `unmatched:` id, which placement then rejects.
      const cast = id !== null
        ? HN_CAST.entrants.find((entrant) => entrant.id === id)
        : HN_CAST.entrants.find((entrant) => entrant.name.toLowerCase() === fighter.name.trim().toLowerCase());
      const resolvedId = id ?? cast?.id ?? `unmatched:${fighter.name}`;
      const oneLiner = season.success ? season.data.entrants.find((entrant) => entrant.id === resolvedId)?.oneLiner : undefined;
      return {
        ...fighter, id: resolvedId, oneLiner: oneLiner ?? cast?.brief.oneLiner ?? "Imported bout",
        ...(cast ? { castId: cast.id } : {}),
      };
    };
    return [{
      roundIndex: entry.roundIndex,
      slotIndex: entry.slotIndex,
      a: side(entry.entrantA.id, run.fighters.A),
      b: side(entry.entrantB.id, run.fighters.B),
      run,
      investorFloor: entry.investorFloor ?? null,
    }];
  });
  if (runs.length === 0) throw new Error("This season has no playable sealed bouts.");
  return runs;
}
