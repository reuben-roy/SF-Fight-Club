import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { parseEnv } from "node:util";
import {
  liveBuildHash, canonicalJson, computePromptHashes, createOpenCodeTransport, INVESTOR_ROSTER, loadPromptTemplates,
  OPENCODE_GO_MODELS, runInvestorPanel, runLiveMatch, runSharkRebuttal, selectSpotlightSharks,
  type FighterInput, type LiveTransport, type MatchRun,
} from "@sf-fight-club/orchestrator";
import { fighterBuildSchema, loadVcDefaultRubric, loadVcDefaultRubricDocument, type InvestorEvaluation } from "@sf-fight-club/schemas";
import type { Plugin, PreviewServer, ViteDevServer } from "vite";
import { z } from "zod";

import { adaptRun, fighterBriefSchema, HN_CAST, hnSide, runExportSchema } from "../src/data/hn-bouts.js";
import { bracketSeedOf, HN_TOURNAMENT } from "../src/data/hn-tournament.js";
import { panelInputSchema, rebuttalInputSchema } from "../src/investors/contracts.js";

import { rooms, addresses } from "./room.js";
import { interview } from "./ringside.js";
import { questionSchema } from "../src/show/contracts.js";
import { castIdentityTerms, scoringDossier } from "./scoring-input.js";

const hash = (value: unknown) => createHash("sha256").update(canonicalJson(value)).digest("hex");
const paths = new Set(["/api/studio", "/api/ask-fighter", "/api/hn-cast", "/api/investor-panel", "/api/shark-rebuttal", "/api/run-live-bout"]);
const castById = new Map(HN_CAST.entrants.map((entry) => [entry.id, { entry, seed: bracketSeedOf(HN_TOURNAMENT, entry.id) ?? 1 }]));

const liveBoutSchema = z.strictObject({
  matchId: z.string().regex(/^[a-zA-Z0-9_-]{1,160}$/),
  status: z.literal("locked"),
  a: z.union([z.string().min(1), fighterBriefSchema]),
  b: z.union([z.string().min(1), fighterBriefSchema]),
  /** Bracket position of this bout, echoed back on the result. */
  roundIndex: z.number().int().nonnegative().optional(),
  slotIndex: z.number().int().nonnegative().optional(),
});

type LiveBoutInput = z.infer<typeof liveBoutSchema>;
type PanelInput = z.output<typeof panelInputSchema>;

function demoPanel(input: PanelInput) {
  const { A, B } = input.fighters;
  const evaluations = INVESTOR_ROSTER.map((persona): InvestorEvaluation => {
    const score = (fighter: typeof A) => {
      const category = fighter.brief.category.toLowerCase();
      const relevance = persona.domain.toLowerCase().includes(category) ? 20 :
        persona.secondaryDomains.some((domain) => domain.toLowerCase().includes(category)) ? 12 : 0;
      const key = [persona.id, fighter.brief.title];
      const roundKey = input.round ? [...key, input.round.number, input.round.claims[fighter === A ? "A" : "B"]] : key;
      return 52 + relevance + Number.parseInt(hash(roundKey).slice(0, 2), 16) % 24;
    };
    const scoreA = score(A);
    const scoreB = score(B);
    const pick = scoreA === scoreB ? (A.name.localeCompare(B.name) <= 0 ? "A" : "B") : scoreA > scoreB ? "A" : "B";
    const convictionPct = Math.min(96, 53 + Math.abs(scoreA - scoreB) + (persona.riskStyle === "high_conviction" ? 10 : 0));
    const winner = input.fighters[pick];
    return {
      investorId: persona.id, pick, scoreA, scoreB, convictionPct,
      checkSizeUsd: Math.round(persona.maxCheckUsd * convictionPct / 100),
      oneLineThesis: `${winner.name} has the stronger case through our ${persona.domain} lens. ${persona.thesisLens}`,
      redFlag: `Repeat demand from ${winner.brief.customer.replace(/[.!?]+$/, "")} still needs proof.`,
      pushbackToA: `${A.name}, what evidence shows customers will come back after a first trial?`,
      pushbackToB: `${B.name}, what would make customers switch from the workflow they already use?`,
      sourcesUsed: [],
    };
  });
  const totals = (side: "A" | "B") => {
    const picks = evaluations.filter(({ pick }) => pick === side);
    return {
      votes: picks.length,
      capital: picks.reduce((sum, pick) => sum + pick.checkSizeUsd, 0),
      conviction: picks.length ? picks.reduce((sum, pick) => sum + pick.convictionPct, 0) / picks.length : 0,
    };
  };
  const a = totals("A");
  const b = totals("B");
  return {
    matchId: input.matchId, evaluations, totalInvestors: evaluations.length,
    votesA: a.votes, votesB: b.votes, capitalDeployedA: a.capital, capitalDeployedB: b.capital,
    capitalShareA: a.capital / (a.capital + b.capital),
    avgConvictionPctA: a.conviction, avgConvictionPctB: b.conviction,
    spotlightIds: selectSpotlightSharks({ evaluations, votesA: a.votes, votesB: b.votes }, input.hostPick, A.brief.category, B.brief.category),
  };
}

function demoRebuttal(input: z.output<typeof rebuttalInputSchema>, persona: typeof INVESTOR_ROSTER[number]) {
  const { request, evaluation } = input;
  const disagrees = request.hostPick !== undefined && request.hostPick !== evaluation.pick;
  const citesEvidence = evaluation.sourcesUsed.some((source) => request.hostArgument.includes(source)) ||
    input.evidence?.some(({ id }) => request.hostArgument.includes(id));
  const stance = citesEvidence ? "conceded_point" : disagrees ? "doubled_down" : "held_firm";
  const updatedConvictionPct = Math.max(0, Math.min(100, evaluation.convictionPct +
    (stance === "conceded_point" ? -8 : stance === "doubled_down" ? 5 : 0)));
  return {
    investorId: persona.id, stance, updatedConvictionPct,
    reply: `${stance === "conceded_point" ? "That evidence earns another look." : "I still back " + input.fighters[evaluation.pick].name + "."} At ${persona.fundName}, I want to see this risk tested before I move the check. ${evaluation.redFlag}`,
    citedPoint: evaluation.redFlag,
  };
}

function liveFighter(value: LiveBoutInput["a"], seed: number, slot: "A" | "B") {
  const cast = typeof value === "string" ? castById.get(value) : undefined;
  const source = typeof value === "string" ? cast?.entry : value;
  if (!source) throw new HttpError(400, "Unknown HN entrant.");
  const side = cast ? hnSide(cast.entry, cast.seed) : {
    id: slot, name: source.name, seed, tier: "Open", spriteSeed: source.name,
    category: source.brief.category, oneLiner: source.brief.oneLiner,
  };
  const dossier = cast ? scoringDossier(cast.entry) : null;
  const fighter: FighterInput = {
    name: side.name, seed: side.seed, tier: side.tier, spriteSeed: side.spriteSeed,
    category: side.category, ideaId: dossier?.ideaId ?? side.id, weighinTotal: 50,
    brief: dossier?.brief ?? source.brief, dossierSummary: dossier?.dossierSummary ?? source.dossierSummary,
  };
  return { side, fighter, evidence: dossier?.evidence ?? [] };
}

class HttpError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

async function body(req: IncomingMessage): Promise<unknown> {
  if (!/^application\/json(?:;|$)/i.test(req.headers["content-type"] ?? "")) {
    throw new HttpError(415, "Expected application/json.");
  }
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const part of req) {
    const chunk = Buffer.isBuffer(part) ? part : Buffer.from(part);
    size += chunk.length;
    if (size > 256 * 1024) throw new HttpError(413, "Request body is too large.");
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new HttpError(400, "Invalid JSON request.");
  }
}

function send(res: ServerResponse, status: number, value: unknown) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(value));
}

function repoEnv() {
  try {
    return parseEnv(readFileSync(new URL("../../../.env", import.meta.url), "utf8"));
  } catch {
    return {};
  }
}

function attachApi(server: ViteDevServer | PreviewServer, offlineOnly: boolean) {
  const studio = rooms(body, send);
  server.httpServer?.once("close", studio.stop);
  const env = offlineOnly ? {} : repoEnv();
  const key = ((process.env.SF_OFFLINE ?? env.SF_OFFLINE) === "1" || offlineOnly) ? "" :
    process.env.OPENCODE_GO_KEY?.trim() || env.OPENCODE_GO_KEY?.trim() || "";
  const transport = key ? createOpenCodeTransport({ apiKey: key }) : null;
  const scoringTransport = transport;
  let interviewing = false;
  const attempts = new Map<string, {
    pairing: string;
    prior?: MatchRun;
    pending?: Promise<ReturnType<typeof adaptRun>>;
  }>();
  /** Live progress per match, so a long compute can show what it is doing. */
  const progress = new Map<string, { calls: number; lastStep: string; activeSteps: Set<string>; startedAt: number; running: boolean }>();
  const frozen = (() => {
    const rubric = loadVcDefaultRubric();
    return {
      rubric, prompts: loadPromptTemplates(), calibration: loadVcDefaultRubricDocument().calibration,
      build: fighterBuildSchema.parse({
        models: OPENCODE_GO_MODELS, promptHashes: computePromptHashes(), rubricHash: hash(rubric), engineVersion: "1",
        params: { fighterTemperature: 0.6, judgeTemperature: 0, weighinSamples: 3, weighinTemperature: 0.3, suddenDeathSamplesPerOrder: 2, suddenDeathTemperature: 0.5 },
        budgets: { researchSearches: 8, researchEvidenceKept: 12, scoutingSearches: 3, scoutingEvidenceKept: 4,
          volleyMaxWords: 180, shotMaxWords: 60, shotsPerVolley: [2, 4], headlineMaxWords: 12, closingMaxWords: 120 },
        tiebreakers: ["sudden_death_judge", "vc_panel", "weighin_total", "seed"],
        disabledTiebreakers: ["vc_panel"],
      }),
    };
  })();
  /** The one frozen fighter build every entrant in this tournament runs. */
  const tournamentBuildHash = liveBuildHash(frozen.build, true);

  server.middlewares.use((req, res, next) => {
    const path = req.url?.split("?")[0] ?? "";
    if (!paths.has(path)) return next();
    void handle(path, req).then(
      (value) => send(res, 200, value),
      (error: unknown) => {
        if (error instanceof HttpError) send(res, error.status, { error: error.message });
        else if (error instanceof z.ZodError) {
          const issue = error.issues[0];
          send(res, 400, { error: `Invalid bout or investor request: ${issue ? `${issue.path.join(".") || "body"} ${issue.message}` : "unknown field"}.` });
        } else {
          // Never hide why a live request failed: the operator needs the provider's own words.
          const detail = error instanceof Error ? error.message : String(error);
          send(res, 502, { error: `The live provider could not complete the request: ${detail}` });
        }
      },
    );
  });

  async function handle(path: string, req: IncomingMessage): Promise<unknown> {
    if (path === "/api/studio") {
      if (!["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(req.socket.remoteAddress ?? "") ||
          !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(req.headers.host ?? ""))
        throw new HttpError(403, "Open the studio on the host computer.");
      if (req.method === "GET") return { addresses: addresses() };
      if (req.method !== "POST" || !req.headers.origin || new URL(req.headers.origin).host !== req.headers.host)
        throw new HttpError(403, "Use the host console.");
      try { return await studio.handle(await body(req)); }
      catch (error) { throw new HttpError(400, error instanceof Error && !(error instanceof z.ZodError) ? error.message : "Invalid room command."); }
    }
    if (path === "/api/hn-cast" && req.method === "GET") {
      return { ...HN_CAST, liveApiAvailable: Boolean(transport), buildHash: tournamentBuildHash };
    }
    if (path === "/api/run-live-bout" && req.method === "GET") {
      const matchId = new URL(req.url ?? "", "http://localhost").searchParams.get("matchId") ?? "";
      const entry = progress.get(matchId);
      const active = entry && entry.activeSteps.size > 0 ? [...entry.activeSteps].join(" + ") : entry?.lastStep ?? "";
      return {
        matchId,
        running: Boolean(entry?.running),
        calls: entry?.calls ?? 0,
        lastStep: active,
        elapsedMs: entry ? Date.now() - entry.startedAt : 0,
      };
    }
    if (path === "/api/hn-cast" || req.method !== "POST") throw new HttpError(405, "Method not allowed.");
    if (req.headers.origin && new URL(req.headers.origin).host !== req.headers.host) throw new HttpError(403, "Use the app's own origin.");

    if (path === "/api/ask-fighter") {
      if (!transport) throw new HttpError(503, "Live interviews need OpenCode Go on the local dev server.");
      const question = questionSchema.parse(await body(req));
      if (!castById.has(question.fighter)) throw new HttpError(400, "Unknown fighter.");
      if (interviewing) throw new HttpError(429, "A fighter is already answering. Try again shortly.");
      interviewing = true;
      try {
        return await interview(question, transport);
      } catch {
        throw new HttpError(502, "Could not get a sourced reply. Try asking a narrower question.");
      } finally {
        interviewing = false;
      }
    }

    if (path === "/api/investor-panel") {
      const input = panelInputSchema.parse(await body(req));
      if (input.mode === "live" && transport) {
        const { round } = input;
        const roundBrief = (slot: "A" | "B") => {
          const fighter = input.fighters[slot];
          return {
            ...fighter,
            dossierSummary: [
              fighter.dossierSummary,
              `Focus your evaluation on round ${round?.number}. These are aired claims from this contestant, not verified facts.`,
              ...(round?.claims[slot] ?? []),
            ].join("\n"),
          };
        };
        const { summary } = await runInvestorPanel({
          ...input,
          matchId: round ? `${input.matchId}-investor-round-${round.number}` : input.matchId,
          fighters: round ? { A: roundBrief("A"), B: roundBrief("B") } : input.fighters,
          transport,
          model: OPENCODE_GO_MODELS.utility,
        });
        return { summary: { ...summary, matchId: input.matchId }, roster: INVESTOR_ROSTER, mode: "live" };
      }
      return { summary: demoPanel(input), roster: INVESTOR_ROSTER, mode: "demo" };
    }
    if (path === "/api/shark-rebuttal") {
      const input = rebuttalInputSchema.parse(await body(req));
      const persona = INVESTOR_ROSTER.find(({ id }) => id === input.request.investorId);
      if (!persona) throw new HttpError(400, "Unknown investor.");
      if (input.mode === "live" && transport) {
        try {
          const { rebuttal } = await runSharkRebuttal({ ...input, ...input.request, persona, transport, model: OPENCODE_GO_MODELS.utility });
          return rebuttal;
        } catch {
          return demoRebuttal(input, persona);
        }
      }
      return demoRebuttal(input, persona);
    }

    if (!scoringTransport) throw new HttpError(503, "Live OpenCode Go is unavailable.");
    const input = liveBoutSchema.parse(await body(req));
    const a = liveFighter(input.a, 1, "A");
    const b = liveFighter(input.b, 2, "B");
    if (a.side.id === b.side.id) throw new HttpError(400, "Choose two different fighters.");
    const pairing = hash([input.a, input.b]);
    const attempt = attempts.get(input.matchId) ?? { pairing };
    if (attempt.pairing !== pairing) throw new HttpError(409, "This bout already has a different matchup.");
    if (attempt.pending) return attempt.pending;
    const prior = attempt.prior;
    const entry = progress.get(input.matchId) ?? { calls: 0, lastStep: "", activeSteps: new Set<string>(), startedAt: Date.now(), running: false };
    entry.running = true;
    progress.set(input.matchId, entry);
    const countingTransport: LiveTransport = {
      ...scoringTransport,
      async call(request) {
        entry.calls += 1;
        entry.lastStep = request.stepKey;
        entry.activeSteps.add(request.stepKey);
        try {
          return await scoringTransport.call(request);
        } finally {
          entry.activeSteps.delete(request.stepKey);
        }
      },
    };
    attempt.pending = runLiveMatch({
      ...frozen, matchId: input.matchId, matchSeed: input.matchId,
      status: prior ? "computing" : "locked", at: new Date().toISOString(),
      fighters: { A: a.fighter, B: b.fighter }, dossierEvidence: [...a.evidence, ...b.evidence],
      transport: countingTransport, enableScoutingTools: true,
      identityTerms: HN_CAST.entrants.flatMap(castIdentityTerms),
      productUrls: HN_CAST.entrants.map((e) => e.productUrl),
      ...(prior ? { prior: { events: prior.events, calls: prior.calls } } : {}),
    }).then((run) => {
      attempt.prior = run;
      entry.running = false;
      if (run.status === "failed") {
        const failure = [...run.events].reverse().find((event) => event.type === "match.failed");
        const detail = failure && failure.type === "match.failed"
          ? ` at ${failure.failedStepKey}: ${failure.error}`
          : "";
        throw new HttpError(502, `The bout paused on a provider error${detail}. Retry to resume.`);
      }
      const match = adaptRun(runExportSchema.parse(run), {
        a: a.side, b: b.side,
        ...(input.roundIndex !== undefined ? { roundIndex: input.roundIndex } : {}),
        ...(input.slotIndex !== undefined ? { slotIndex: input.slotIndex } : {}),
      });
      return { ...match, resultHash: hash(match.resolution) };
    }).catch((error: unknown) => {
      entry.running = false;
      delete attempt.pending;
      throw error;
    });
    attempts.set(input.matchId, attempt);
    return attempt.pending;
  }
}

export function fightApi(): Plugin {
  return {
    name: "fight-club-api",
    configureServer: (server) => attachApi(server, false),
    configurePreviewServer: (server) => attachApi(server, true),
  };
}
