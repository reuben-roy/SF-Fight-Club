import Ajv2020 from "ajv/dist/2020.js";
import { describe, expect, it } from "vitest";

import {
  investorEvaluationSchema,
  investorFloorSummarySchema,
  investorPersonaSchema,
  parseMistralOutput,
  sharkRebuttalRequestSchema,
  sharkRebuttalResponseSchema,
  toMistralJsonSchema,
  type JsonSchema,
} from "../src/index.js";

const ajv = new Ajv2020({ allErrors: true, strict: false });

function isObject(value: unknown): value is JsonSchema {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function assertStrictObjects(node: unknown): void {
  if (Array.isArray(node)) {
    for (const item of node) assertStrictObjects(item);
    return;
  }
  if (!isObject(node)) return;
  if (isObject(node.properties)) {
    expect(node.additionalProperties).toBe(false);
    expect(node.required).toEqual(Object.keys(node.properties));
  }
  for (const value of Object.values(node)) assertStrictObjects(value);
}

describe("investor panel and shark rebuttal schemas", () => {
  it("validates investor persona, evaluation, floor summary, and shark rebuttal contracts", () => {
    const persona = investorPersonaSchema.parse({
      id: "solo-contrarian",
      name: "Mina Sato",
      fundName: "Anti-Consensus Syndicate",
      domain: "generalist",
      secondaryDomains: ["devtools", "ai"],
      motivation: "Back non-consensus technical founders before consensus prices them up.",
      thesisLens: "Look for unfair wedge distribution and founder speed over polished TAM slides.",
      maxCheckUsd: 100_000,
      fundSizeUsd: 2_500_000,
      stageFocus: "Pre-Seed",
      riskStyle: "contrarian",
    });
    expect(persona.maxCheckUsd).toBe(100_000);

    const evaluation = investorEvaluationSchema.parse({
      investorId: "solo-contrarian",
      pick: "A",
      scoreA: 84,
      scoreB: 61,
      convictionPct: 95,
      checkSizeUsd: 95_000,
      oneLineThesis: "Fighter A sells directly into an acute pain with immediate cash collection.",
      redFlag: "City-by-city regulatory drift could cap expansion speed.",
      pushbackToA: "How do you avoid turning into a tech-enabled consulting shop?",
      pushbackToB: "Why won't incumbents bundle this feature for free next quarter?",
      sourcesUsed: ["E1", "E11"],
    });
    expect(evaluation.convictionPct).toBe(95);

    const floor = investorFloorSummarySchema.parse({
      matchId: "m-101",
      totalInvestors: 1,
      votesA: 1,
      votesB: 0,
      avgConvictionPctA: 95,
      avgConvictionPctB: 0,
      capitalDeployedA: 95_000,
      capitalDeployedB: 0,
      capitalShareA: 1,
      evaluations: [evaluation],
      spotlightIds: ["solo-contrarian"],
    });
    expect(floor.capitalShareA).toBe(1);

    const request = sharkRebuttalRequestSchema.parse({
      matchId: "m-101",
      investorId: "solo-contrarian",
      hostArgument: "Fighter B has faster viral distribution across developers.",
      hostPick: "B",
    });
    expect(request.hostPick).toBe("B");

    const rebuttal = sharkRebuttalResponseSchema.parse({
      investorId: "solo-contrarian",
      stance: "doubled_down",
      reply: "Developer virality without budget ownership stalls at $500K ARR.",
      updatedConvictionPct: 98,
      citedPoint: "E11",
    });
    expect(rebuttal.stance).toBe("doubled_down");
  });

  it("produces strict OpenCode/Mistral JSON schemas and handles nullable optional fields", () => {
    const evalSchema = toMistralJsonSchema(investorEvaluationSchema);
    const rebuttalSchema = toMistralJsonSchema(sharkRebuttalResponseSchema);
    const floorSchema = toMistralJsonSchema(investorFloorSummarySchema);

    assertStrictObjects(evalSchema);
    assertStrictObjects(rebuttalSchema);
    assertStrictObjects(floorSchema);

    const validateEval = ajv.compile(evalSchema);
    expect(
      validateEval({
        investorId: "devtools-fund",
        pick: "B",
        scoreA: 65,
        scoreB: 82,
        convictionPct: 75,
        checkSizeUsd: 4_500_000,
        oneLineThesis: "Fighter B owns the workflow where engineering teams already live.",
        redFlag: "High churn risk among hobbyist teams.",
        pushbackToA: "Services gross margin looks thin.",
        pushbackToB: "Enterprise security review will slow PLG conversion.",
        sourcesUsed: ["E2"],
      }),
    ).toBe(true);

    // Out-of-range convictionPct rejected.
    expect(
      validateEval({
        investorId: "devtools-fund",
        pick: "B",
        scoreA: 65,
        scoreB: 105,
        convictionPct: 75,
        checkSizeUsd: 4_500_000,
        oneLineThesis: "Test",
        redFlag: "Test",
        pushbackToA: "Test",
        pushbackToB: "Test",
        sourcesUsed: [],
      }),
    ).toBe(false);

    // Strict schema allows null for optional citedPoint, and parseMistralOutput strips null to undefined.
    const validateRebuttal = ajv.compile(rebuttalSchema);
    const rawWithNull = {
      investorId: "devtools-fund",
      stance: "conceded_point",
      reply: "Fair point on enterprise security, trimming my conviction slightly.",
      updatedConvictionPct: 68,
      citedPoint: null,
    };
    expect(validateRebuttal(rawWithNull), JSON.stringify(validateRebuttal.errors)).toBe(true);

    const parsed = parseMistralOutput(sharkRebuttalResponseSchema, rawWithNull);
    expect(parsed.citedPoint).toBeUndefined();
    expect(parsed.updatedConvictionPct).toBe(68);
  });
});
