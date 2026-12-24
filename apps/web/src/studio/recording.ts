import { matchResolutionSchema } from "@sf-fight-club/schemas";
import { z } from "zod";
import { filmDataSchema } from "../data/demo-bundle.js";

export const recording = z.strictObject({
  matchId: z.string().min(1),
  status: z.literal("complete"),
  ids: z.tuple([z.string(), z.string()]),
  film: filmDataSchema,
  resolution: matchResolutionSchema,
  buildHash: z.string().min(1).nullable(),
  thresholds: z.object({ drawMargin: z.number().positive(), koMargin: z.number().positive() }).optional(),
  date: z.iso.datetime().nullable(),
  notes: z.array(z.strictObject({
    order: z.enum(["AB", "BA"]), criterion: z.string(), comparison: z.string(),
  })),
  research: z.object({
    fragments: z.array(z.string()),
    attempts: z.number().int(), found: z.number().int(), kept: z.number().int(),
    flags: z.number().int(), shortened: z.number().int(),
  }).nullable(),
  origins: z.record(z.string(), z.string()),
});
export type Recording = z.infer<typeof recording>;
