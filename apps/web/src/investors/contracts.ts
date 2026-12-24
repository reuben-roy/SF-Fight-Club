import {
  evidenceItemSchema, roundNumberSchema, investorEvaluationSchema, investorFloorSummarySchema, investorPersonaSchema,
  sharkRebuttalRequestSchema, sharkRebuttalResponseSchema,
} from "@sf-fight-club/schemas";
import { z } from "zod";

import { fighterBriefSchema } from "../data/hn-bouts.js";

export const fighterPairSchema = z.strictObject({ A: fighterBriefSchema, B: fighterBriefSchema });
export const panelInputSchema = z.strictObject({
  matchId: z.string().min(1).max(200),
  fighters: fighterPairSchema,
  evidence: z.array(evidenceItemSchema).max(64).optional(),
  hostPick: z.enum(["A", "B"]).optional(),
  mode: z.enum(["demo", "live"]).default("demo"),
  enableTools: z.boolean().optional(),
  round: z.strictObject({
    number: roundNumberSchema,
    claims: z.strictObject({
      A: z.array(z.string().min(1).max(1200)).max(20),
      B: z.array(z.string().min(1).max(1200)).max(20),
    }),
  }).optional(),
});

export const panelResponseSchema = z.strictObject({
  summary: investorFloorSummarySchema,
  roster: z.array(investorPersonaSchema),
  mode: z.enum(["demo", "live"]),
});

export const rebuttalInputSchema = panelInputSchema.omit({ hostPick: true, matchId: true, round: true }).extend({
  mode: z.enum(["demo", "live"]).default("live"),
  request: sharkRebuttalRequestSchema.extend({ hostArgument: z.string().trim().min(1).max(800) }),
  evaluation: investorEvaluationSchema,
}).refine(({ request, evaluation }) => request.investorId === evaluation.investorId, "Shark evaluation must match request");

export const debateTurnSchema = z.strictObject({
  argument: z.string().min(1).max(800),
  response: sharkRebuttalResponseSchema,
});

export type InvestorPanel = z.infer<typeof panelResponseSchema>;
export type DebateTurn = z.infer<typeof debateTurnSchema>;
export type PanelInput = z.input<typeof panelInputSchema>;
