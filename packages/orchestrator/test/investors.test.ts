import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import {
  investorFloorSummarySchema,
  investorPersonaSchema,
  sharkRebuttalResponseSchema,
  type InvestorEvaluation,
} from "@sf-fight-club/schemas";
import { describe, expect, it } from "vitest";

import {
  INVESTOR_ROSTER,
  OPENCODE_GO_API_BASE,
  OPENCODE_GO_MODELS,
  computePromptHashes,
  createFixturePlayer,
  createOpenCodeTransport,
  parseFixtureTape,
  permitVsFogcastTape,
  runInvestorPanel,
  runLiveMatch,
  runSharkRebuttal,
  selectSpotlightSharks,
  suddenDeathTape,
  type LiveTransport,
  type OpenCodeChatCompletionPayload,
  type OpenCodeResponsesPayload,
} from "../src/index.js";
import { AT, MATCH_ID, build, dossierEvidence, matchInput, rubric } from "./helpers.js";

const PINNED_BUILD = {
  ...build(),
  models: { ...OPENCODE_GO_MODELS },
  promptHashes: computePromptHashes(),
};

function isResponsesPayload(
  body: OpenCodeChatCompletionPayload | OpenCodeResponsesPayload,
): body is OpenCodeResponsesPayload {
  return "input" in body;
}

function responsesJson(output: unknown, inputTokens = 260, outputTokens = 110) {
  return {
    ok: true,
    status: 200,
    text: async () =>
      JSON.stringify({
        id: "resp_investor",
        status: "completed",
        output: [
          {
            type: "message",
            role: "assistant",
            content: [{ type: "output_text", text: JSON.stringify(output) }],
          },
        ],
        usage: {
          input_tokens: inputTokens,
          output_tokens: outputTokens,
          opencode: { list_cost: 0.000048 },
        },
      }),
  };
}

function chatJson(output: unknown, promptTokens = 300, completionTokens = 120) {
  return {
    ok: true,
    status: 200,
    text: async () =>
      JSON.stringify({
        choices: [
          {
            finish_reason: "stop",
            message: { role: "assistant", content: JSON.stringify(output) },
          },
        ],
        usage: {
          prompt_tokens: promptTokens,
          completion_tokens: completionTokens,
          opencode: { list_cost: 0.000117 },
        },
      }),
  };
}

describe("14-fund domain investor panel, spotlight selection, shark rebuttals, and judge isolation", () => {
  it("defines 14 distinct domain specialists spanning $100K solo angel to $15M applied-AI fund", () => {
    expect(INVESTOR_ROSTER).toHaveLength(14);
    const ids = new Set(INVESTOR_ROSTER.map((p) => p.id));
    expect(ids.size).toBe(14);
    for (const persona of INVESTOR_ROSTER) {
      expect(() => investorPersonaSchema.parse(persona)).not.toThrow();
    }

    const byId = new Map(INVESTOR_ROSTER.map((p) => [p.id, p]));
    expect(byId.get("built-world-fund")?.maxCheckUsd).toBe(4_000_000);
    expect(byId.get("healthcare-fund")?.maxCheckUsd).toBe(8_000_000);
    expect(byId.get("edtech-fund")?.maxCheckUsd).toBe(3_000_000);
    expect(byId.get("devtools-fund")?.maxCheckUsd).toBe(6_000_000);
    expect(byId.get("enterprise-saas-fund")?.maxCheckUsd).toBe(12_000_000);
    expect(byId.get("applied-ai-fund")?.maxCheckUsd).toBe(15_000_000);
    expect(byId.get("climate-grid-fund")?.maxCheckUsd).toBe(10_000_000);
    expect(byId.get("fintech-fund")?.maxCheckUsd).toBe(8_000_000);
    expect(byId.get("logistics-fund")?.maxCheckUsd).toBe(5_000_000);
    expect(byId.get("consumer-fund")?.maxCheckUsd).toBe(2_000_000);
    expect(byId.get("hardware-robotics-fund")?.maxCheckUsd).toBe(7_000_000);
    expect(byId.get("cybersecurity-fund")?.maxCheckUsd).toBe(9_000_000);
    expect(byId.get("govtech-fund")?.maxCheckUsd).toBe(3_000_000);
    expect(byId.get("contrarian-solo-angel")?.maxCheckUsd).toBe(100_000);
  });

  it("runs the full 14-investor panel over createOpenCodeTransport with bounded concurrency, budget-normalized % conviction, and 3-shark spotlight", async () => {
    const base = matchInput({ build: PINNED_BUILD });
    let activeRequests = 0;
    let maxObservedConcurrency = 0;

    const transport = createOpenCodeTransport({
      apiKey: "oc-panel-key",
      fetch: async (url, init) => {
        expect(url).toBe(`${OPENCODE_GO_API_BASE}/responses`);
        activeRequests += 1;
        maxObservedConcurrency = Math.max(maxObservedConcurrency, activeRequests);
        await new Promise((resolvePromise) => setTimeout(resolvePromise, 5));
        activeRequests -= 1;

        const body = JSON.parse(init?.body ?? "{}") as OpenCodeResponsesPayload;
        expect(body.text.format.name).toBe("InvestorEvaluation");
        expect(body.text.format.strict).toBe(true);

        const idMatch = body.instructions.match(/Set investorId to exactly "([^"]+)"/);
        if (!idMatch?.[1]) throw new Error("missing investorId instruction");
        const investorId = idMatch[1];
        const persona = INVESTOR_ROSTER.find((p) => p.id === investorId)!;

        // Solo angel has highest % conviction (98%) on A ($98K check),
        // applied-ai has huge raw check ($9M = 60%) on B, cybersecurity dissents sharply on B (92%).
        const pick: "A" | "B" =
          persona.id === "built-world-fund" ||
          persona.id === "contrarian-solo-angel" ||
          persona.id === "govtech-fund"
            ? "A"
            : "B";
        const convictionPct =
          persona.id === "contrarian-solo-angel"
            ? 98
            : persona.id === "cybersecurity-fund"
              ? 92
              : persona.id === "built-world-fund"
                ? 82
                : persona.id === "govtech-fund"
                  ? 74
                  : 60;
        const scoreA = pick === "A" ? 86 : 55;
        const scoreB = pick === "B" ? 84 : 58;

        const evalPayload: InvestorEvaluation = {
          investorId: persona.id,
          pick,
          scoreA,
          scoreB,
          convictionPct,
          // Deliberately pass an oversized raw check to prove runInvestorPanel normalizes to maxCheckUsd * convictionPct!
          checkSizeUsd: persona.maxCheckUsd * 2,
          oneLineThesis: `${persona.fundName} backs ${pick} based on ${persona.domain} unit economics.`,
          redFlag: `${persona.fundName} flags regulatory and GTM timing risk.`,
          pushbackToA: "Can you automate filings without hiring an army of expediters?",
          pushbackToB: "Who actually pays for hyper-local fog forecasts?",
          sourcesUsed: ["E1", "E11"],
        };
        return responsesJson(evalPayload);
      },
    });

    const result = await runInvestorPanel({
      matchId: MATCH_ID,
      fighters: {
        A: { name: base.fighters.A.name, brief: base.fighters.A.brief, dossierSummary: base.fighters.A.dossierSummary },
        B: { name: base.fighters.B.name, brief: base.fighters.B.brief, dossierSummary: base.fighters.B.dossierSummary },
      },
      evidence: dossierEvidence(),
      transport,
      concurrency: 3,
      hostPick: "A",
    });

    expect(maxObservedConcurrency).toBeLessThanOrEqual(3);
    expect(result.calls).toHaveLength(14);
    expect(() => investorFloorSummarySchema.parse(result.summary)).not.toThrow();
    expect(result.summary.totalInvestors).toBe(14);
    expect(result.summary.votesA).toBe(3);
    expect(result.summary.votesB).toBe(11);
    expect(result.summary.evaluations).toHaveLength(14);

    // Every investor's checkSizeUsd is normalized to round(convictionPct/100 * maxCheckUsd).
    const soloEval = result.summary.evaluations.find((e) => e.investorId === "contrarian-solo-angel")!;
    expect(soloEval.convictionPct).toBe(98);
    expect(soloEval.checkSizeUsd).toBe(98_000);
    const aiEval = result.summary.evaluations.find((e) => e.investorId === "applied-ai-fund")!;
    expect(aiEval.convictionPct).toBe(60);
    expect(aiEval.checkSizeUsd).toBe(9_000_000);

    // Average % conviction on A is (82 + 74 + 98) / 3 = 84.67% — much higher than B even though B has bigger raw checks!
    expect(result.summary.avgConvictionPctA).toBeCloseTo(84.67, 2);
    expect(result.summary.capitalDeployedB).toBeGreaterThan(result.summary.capitalDeployedA);

    // Spotlight Sharks:
    // 1. Domain specialist: Fighter B has primary category "climate" -> climate-grid-fund (exact primary match)
    // 2. Highest % of budget conviction -> contrarian-solo-angel (98% of $100K beats 60% of $15M!)
    // 3. Sharpest dissenter against hostPick ("A") -> cybersecurity-fund (92% on B)
    expect(result.summary.spotlightIds).toEqual([
      "climate-grid-fund",
      "contrarian-solo-angel",
      "cybersecurity-fund",
    ]);

    // Standalone selectSpotlightSharks is deterministic and responds to category & hostPick changes.
    const flippedSpotlights = selectSpotlightSharks(result.summary, "B", "proptech", "weather");
    expect(flippedSpotlights).toEqual([
      "built-world-fund",
      "contrarian-solo-angel",
      "govtech-fund", // remaining dissenter against hostPick "B"
    ]);
  });

  it("supports tool-calling investor evaluations on deepseek-v4.1-flash (/chat/completions)", async () => {
    const base = matchInput({ build: PINNED_BUILD });
    let turn = 0;
    const transport = createOpenCodeTransport({
      apiKey: "oc-investor-tools",
      fetch: async (url) => {
        expect(url).toBe(`${OPENCODE_GO_API_BASE}/chat/completions`);
        turn += 1;
        if (turn === 1) {
          return {
            ok: true,
            status: 200,
            text: async () =>
              JSON.stringify({
                choices: [
                  {
                    finish_reason: "tool_calls",
                    message: {
                      role: "assistant",
                      content: null,
                      tool_calls: [
                        {
                          id: "call_inv_1",
                          type: "function",
                          function: {
                            name: "lookup_evidence",
                            arguments: JSON.stringify({ query: "permit" }),
                          },
                        },
                      ],
                    },
                  },
                ],
                usage: { prompt_tokens: 200, completion_tokens: 30, opencode: { list_cost: 0.00005 } },
              }),
          };
        }
        return chatJson({
          investorId: "built-world-fund",
          pick: "A",
          scoreA: 88,
          scoreB: 57,
          convictionPct: 80,
          checkSizeUsd: 3_200_000,
          oneLineThesis: "Verified permit backlog in E1 drives immediate contractor demand.",
          redFlag: "Municipal integrations vary by city.",
          pushbackToA: "Show city #2 repeatability.",
          pushbackToB: "Weather widget monetization is weak.",
          sourcesUsed: ["E1"],
        });
      },
    });

    const panel = await runInvestorPanel({
      matchId: MATCH_ID,
      fighters: {
        A: { name: base.fighters.A.name, brief: base.fighters.A.brief, dossierSummary: base.fighters.A.dossierSummary },
        B: { name: base.fighters.B.name, brief: base.fighters.B.brief, dossierSummary: base.fighters.B.dossierSummary },
      },
      evidence: dossierEvidence(),
      investors: ["built-world-fund"],
      model: OPENCODE_GO_MODELS.fighter,
      enableTools: true,
      transport,
    });

    expect(turn).toBe(2);
    expect(panel.summary.totalInvestors).toBe(1);
    expect(panel.summary.evaluations[0]!.sourcesUsed).toEqual(["E1"]);
    expect(panel.calls[0]!.tokensIn).toBe(500); // 200 + 300 accumulated across tool round
  });

  it("runs interactive live Shark rebuttal over real createOpenCodeTransport and handles nullable citedPoint", async () => {
    const base = matchInput({ build: PINNED_BUILD });
    const persona = INVESTOR_ROSTER.find((p) => p.id === "contrarian-solo-angel")!;
    const priorEval: InvestorEvaluation = {
      investorId: persona.id,
      pick: "A",
      scoreA: 90,
      scoreB: 55,
      convictionPct: 95,
      checkSizeUsd: 95_000,
      oneLineThesis: "Contractors already pay expediters cash today.",
      redFlag: "City-by-city permit rules slow expansion.",
      pushbackToA: "Automate form validation before hiring ops staff.",
      pushbackToB: "Weather data is a race to the bottom.",
      sourcesUsed: ["E11"],
    };

    const recordedBodies: (OpenCodeChatCompletionPayload | OpenCodeResponsesPayload)[] = [];
    let callIndex = 0;

    const transport = createOpenCodeTransport({
      apiKey: "oc-rebuttal-key",
      fetch: async (_url, init) => {
        const body = JSON.parse(init?.body ?? "{}") as OpenCodeChatCompletionPayload | OpenCodeResponsesPayload;
        recordedBodies.push(body);
        callIndex += 1;

        if (callIndex === 1) {
          return responsesJson({
            investorId: persona.id,
            stance: "doubled_down",
            reply: "Expediter rate cards in E11 prove contractors already pay thousands per permit; that is immediate pull, not a vitamin.",
            updatedConvictionPct: 99,
            citedPoint: "E11",
          });
        }
        return chatJson({
          investorId: persona.id,
          stance: "conceded_point",
          reply: "Fair point on SF-specific zoning drift; I am trimming my allocation slightly until they prove city #2.",
          updatedConvictionPct: 84,
          citedPoint: null,
        });
      },
    });

    // 1. Over /responses (muse-ember-1.1) with citedPoint.
    const doubled = await runSharkRebuttal({
      matchId: MATCH_ID,
      persona,
      evaluation: priorEval,
      fighters: {
        A: { name: base.fighters.A.name, brief: base.fighters.A.brief, dossierSummary: base.fighters.A.dossierSummary },
        B: { name: base.fighters.B.name, brief: base.fighters.B.brief, dossierSummary: base.fighters.B.dossierSummary },
      },
      hostArgument: "Isn't PermitPilot just a tech-enabled services business that breaks outside San Francisco?",
      hostPick: "B",
      evidence: dossierEvidence(),
      transport,
    });
    expect(() => sharkRebuttalResponseSchema.parse(doubled.rebuttal)).not.toThrow();
    expect(doubled.rebuttal.stance).toBe("doubled_down");
    expect(doubled.rebuttal.updatedConvictionPct).toBe(99);
    expect(doubled.rebuttal.citedPoint).toBe("E11");
    expect(doubled.call.ok).toBe(true);
    expect(isResponsesPayload(recordedBodies[0]!)).toBe(true);

    // 2. Over /chat/completions (deepseek-v4.1-flash) with citedPoint: null -> undefined.
    const conceded = await runSharkRebuttal({
      matchId: MATCH_ID,
      persona,
      evaluation: priorEval,
      fighters: {
        A: { name: base.fighters.A.name, brief: base.fighters.A.brief },
        B: { name: base.fighters.B.name, brief: base.fighters.B.brief },
      },
      hostArgument: "What happens when every county has totally different municipal zoning rules?",
      hostPick: "B",
      transport,
      model: OPENCODE_GO_MODELS.fighter,
    });
    expect(conceded.rebuttal.stance).toBe("conceded_point");
    expect(conceded.rebuttal.updatedConvictionPct).toBe(84);
    expect(conceded.rebuttal.citedPoint).toBeUndefined();
    expect(isResponsesPayload(recordedBodies[1]!)).toBe(false);
  });

  it("enforces strict blind-judge isolation: zero investor evaluations, host picks, or shark takes ever reach round_judge or sudden_death_judge", async () => {
    const SENTINEL_THESIS = "SENTINEL_INVESTOR_THESIS_ZX99";
    const SENTINEL_REDFLAG = "SENTINEL_RED_FLAG_QY77";
    const SENTINEL_REBUTTAL = "SENTINEL_SHARK_REBUTTAL_KM44";
    const SENTINEL_HOST_PICK = "SENTINEL_HOST_PICK_B_ONLY";

    const base = matchInput({ build: PINNED_BUILD });

    // Run investor panel + shark rebuttal with unique sentinels first.
    const investorTransport = createOpenCodeTransport({
      apiKey: "oc-iso-key",
      fetch: async () =>
        responsesJson({
          investorId: "built-world-fund",
          pick: "B",
          scoreA: 40,
          scoreB: 92,
          convictionPct: 90,
          checkSizeUsd: 3_600_000,
          oneLineThesis: SENTINEL_THESIS,
          redFlag: SENTINEL_REDFLAG,
          pushbackToA: "Pushback sentinel A",
          pushbackToB: "Pushback sentinel B",
          sourcesUsed: ["E1"],
        }),
    });

    const panel = await runInvestorPanel({
      matchId: base.matchId,
      fighters: {
        A: { name: base.fighters.A.name, brief: base.fighters.A.brief, dossierSummary: base.fighters.A.dossierSummary },
        B: { name: base.fighters.B.name, brief: base.fighters.B.brief, dossierSummary: base.fighters.B.dossierSummary },
      },
      evidence: dossierEvidence(),
      investors: ["built-world-fund", "contrarian-solo-angel"],
      hostPick: "B",
      transport: investorTransport,
    });
    expect(panel.summary.evaluations[0]!.oneLineThesis).toBe(SENTINEL_THESIS);

    const rebuttalTransport = createOpenCodeTransport({
      apiKey: "oc-iso-key",
      fetch: async () =>
        responsesJson({
          investorId: "built-world-fund",
          stance: "held_firm",
          reply: `${SENTINEL_REBUTTAL} ${SENTINEL_HOST_PICK}`,
          updatedConvictionPct: 90,
          citedPoint: null,
        }),
    });
    const rebuttal = await runSharkRebuttal({
      matchId: base.matchId,
      persona: INVESTOR_ROSTER[0]!,
      evaluation: panel.summary.evaluations[0]!,
      fighters: {
        A: { name: base.fighters.A.name, brief: base.fighters.A.brief },
        B: { name: base.fighters.B.name, brief: base.fighters.B.brief },
      },
      hostArgument: SENTINEL_HOST_PICK,
      hostPick: "B",
      transport: rebuttalTransport,
    });
    expect(rebuttal.rebuttal.reply).toContain(SENTINEL_REBUTTAL);

    // Now run BOTH a normal match and a sudden-death match, auditing every HTTP payload sent to judges.
    for (const tape of [permitVsFogcastTape(), suddenDeathTape()]) {
      const player = createFixturePlayer(parseFixtureTape(tape));
      const judgePayloads: { stepKey: string; payloadText: string }[] = [];
      let currentStepKey = "";

      const inner = createOpenCodeTransport({
        apiKey: "oc-match-key",
        fetch: async (url, init) => {
          const rawBody = init?.body ?? "{}";
          if (currentStepKey.includes("/judge/")) {
            judgePayloads.push({ stepKey: currentStepKey, payloadText: rawBody });
          }
          const next = player.next(currentStepKey);
          if (next.kind !== "output") throw new Error("unexpected non-output");
          if (currentStepKey.startsWith("scout/")) return chatJson({ sourceIds: [] });
          return url.endsWith("/responses") ? responsesJson(next.output) : chatJson(next.output);
        },
      });

      const matchTransport: LiveTransport = {
        async call(req) {
          currentStepKey = req.stepKey;
          return inner.call(req);
        },
      };

      const run = await runLiveMatch({
        matchId: base.matchId,
        matchSeed: base.matchSeed,
        status: "locked",
        at: AT,
        build: PINNED_BUILD,
        rubric: rubric(),
        fighters: base.fighters,
        dossierEvidence: dossierEvidence(),
        transport: matchTransport,
        sleep: async () => {},
      });

      expect(run.status).toBe("sealed");
      expect(judgePayloads.length).toBeGreaterThanOrEqual(6);

      for (const { stepKey, payloadText } of judgePayloads) {
        expect(payloadText, `${stepKey} leaked investor thesis`).not.toContain(SENTINEL_THESIS);
        expect(payloadText, `${stepKey} leaked investor red flag`).not.toContain(SENTINEL_REDFLAG);
        expect(payloadText, `${stepKey} leaked shark rebuttal`).not.toContain(SENTINEL_REBUTTAL);
        expect(payloadText, `${stepKey} leaked host pick`).not.toContain(SENTINEL_HOST_PICK);
        expect(payloadText, `${stepKey} mentioned investorId`).not.toContain("investorId");
        expect(payloadText, `${stepKey} mentioned convictionPct`).not.toContain("convictionPct");
        expect(payloadText, `${stepKey} mentioned hostPick`).not.toContain("hostPick");
        expect(payloadText, `${stepKey} mentioned shark`).not.toMatch(/\bshark\b/i);
        expect(payloadText, `${stepKey} mentioned investor fund`).not.toContain("Rebar & Concrete Ventures");
        expect(payloadText, `${stepKey} mentioned Anti-Consensus Syndicate`).not.toContain("Anti-Consensus Syndicate");
        expect(payloadText, `${stepKey} mentioned odds or bets`).not.toMatch(/\b(odds|bets?)\b/i);
      }
    }
  });

  it("fails clearly in run-hn-season CLI when OPENCODE_GO_KEY is absent", () => {
    const scriptPath = fileURLToPath(new URL("../scripts/run-hn-season.ts", import.meta.url));
    const tsxBin = fileURLToPath(new URL("../node_modules/.bin/tsx", import.meta.url));
    const env: NodeJS.ProcessEnv = { ...process.env, SF_NO_DOTENV: "1" };
    delete env.OPENCODE_GO_KEY;

    let stderr = "";
    let status = 0;
    try {
      execFileSync(tsxBin, [scriptPath, "--match", "0", "--out", "/tmp/unused-hn-season.json"], {
        env,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      });
    } catch (error) {
      const execErr = error as { status?: number; stderr?: string };
      status = execErr.status ?? 1;
      stderr = execErr.stderr ?? "";
    }
    expect(status).toBe(1);
    expect(stderr).toContain("OPENCODE_GO_KEY is not set");
  });
});
