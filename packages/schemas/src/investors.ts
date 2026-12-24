import * as z from "zod";

import { slotSchema } from "./common.js";

export const INVESTOR_RISK_STYLES = [
  "conservative",
  "balanced",
  "high_conviction",
  "contrarian",
] as const;

export const investorRiskStyleSchema = z.enum(INVESTOR_RISK_STYLES);

export const investorPersonaSchema = z
  .strictObject({
    id: z.string().min(1),
    name: z.string().min(1),
    fundName: z.string().min(1),
    domain: z.string().min(1),
    secondaryDomains: z.array(z.string().min(1)),
    motivation: z.string().min(1),
    thesisLens: z.string().min(1),
    maxCheckUsd: z.number().positive(),
    fundSizeUsd: z.number().positive(),
    stageFocus: z.string().min(1),
    riskStyle: investorRiskStyleSchema,
  })
  .meta({
    title: "InvestorPersona",
    description: "Domain-specialist investor persona and fund sizing metadata.",
  });

export const investorEvaluationSchema = z
  .strictObject({
    investorId: z.string().min(1),
    pick: slotSchema.describe("Preferred fighter slot: A or B."),
    scoreA: z.number().min(0).max(100).describe("Score for Fighter A from 0 to 100."),
    scoreB: z.number().min(0).max(100).describe("Score for Fighter B from 0 to 100."),
    convictionPct: z
      .number()
      .min(0)
      .max(100)
      .describe("Percentage of this fund's maxCheckUsd budget committed (0 to 100)."),
    checkSizeUsd: z
      .number()
      .nonnegative()
      .describe("Dollar check size committed, bounded by maxCheckUsd."),
    oneLineThesis: z.string().min(1).describe("Sharp one-sentence thesis explaining the pick."),
    redFlag: z.string().min(1).describe("Single biggest risk or diligence red flag."),
    pushbackToA: z.string().min(1).describe("Direct pushback or tough question for Fighter A."),
    pushbackToB: z.string().min(1).describe("Direct pushback or tough question for Fighter B."),
    sourcesUsed: z.array(z.string()).describe("Evidence IDs or URLs referenced during diligence."),
  })
  .meta({
    title: "InvestorEvaluation",
    description: "One investor persona's structured evaluation and capital commitment.",
  });

export const investorFloorSummarySchema = z
  .strictObject({
    matchId: z.string().min(1),
    totalInvestors: z.number().int().nonnegative(),
    votesA: z.number().int().nonnegative(),
    votesB: z.number().int().nonnegative(),
    avgConvictionPctA: z.number().min(0).max(100),
    avgConvictionPctB: z.number().min(0).max(100),
    capitalDeployedA: z.number().nonnegative(),
    capitalDeployedB: z.number().nonnegative(),
    capitalShareA: z.number().min(0).max(1),
    evaluations: z.array(investorEvaluationSchema),
    spotlightIds: z.array(z.string().min(1)),
  })
  .meta({
    title: "InvestorFloorSummary",
    description: "Aggregated Market Floor metrics and spotlight sharks for a match.",
  });

export const SHARK_REBUTTAL_STANCES = [
  "held_firm",
  "doubled_down",
  "conceded_point",
] as const;

export const sharkRebuttalStanceSchema = z.enum(SHARK_REBUTTAL_STANCES);

export const sharkRebuttalRequestSchema = z
  .strictObject({
    matchId: z.string().min(1),
    investorId: z.string().min(1),
    hostArgument: z.string().min(1),
    hostPick: slotSchema.optional(),
  })
  .meta({
    title: "SharkRebuttalRequest",
    description: "Host counter-argument directed at one investor shark.",
  });

export const sharkRebuttalResponseSchema = z
  .strictObject({
    investorId: z.string().min(1),
    stance: sharkRebuttalStanceSchema.describe("Whether the shark held firm, doubled down, or conceded a point."),
    reply: z.string().min(1).describe("In-character spoken rebuttal reply to the host."),
    updatedConvictionPct: z
      .number()
      .min(0)
      .max(100)
      .describe("Updated % of maxCheckUsd conviction after hearing the host argument."),
    citedPoint: z
      .string()
      .min(1)
      .optional()
      .describe("Optional specific fact, evidence ID, or point cited in the rebuttal."),
  })
  .meta({
    title: "SharkRebuttalResponse",
    description: "In-character shark response to a live host counter-argument.",
  });

export type InvestorRiskStyle = z.infer<typeof investorRiskStyleSchema>;
export type InvestorPersona = z.infer<typeof investorPersonaSchema>;
export type InvestorEvaluation = z.infer<typeof investorEvaluationSchema>;
export type InvestorFloorSummary = z.infer<typeof investorFloorSummarySchema>;
export type SharkRebuttalStance = z.infer<typeof sharkRebuttalStanceSchema>;
export type SharkRebuttalRequest = z.infer<typeof sharkRebuttalRequestSchema>;
export type SharkRebuttalResponse = z.infer<typeof sharkRebuttalResponseSchema>;
