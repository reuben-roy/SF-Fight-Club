import { AsyncLocalStorage } from "node:async_hooks";

import { buildShowCut } from "@sf-fight-club/engine";
import { evidenceItemSchema, standardBriefSchema } from "@sf-fight-club/schemas";
import { describe, expect, it } from "vitest";

import {
  OPENCODE_GO_API_BASE,
  OPENCODE_GO_MODELS,
  OrchestratorError,
  assertPinnedModelId,
  computePromptHashes,
  createFixturePlayer,
  createOpenCodeTransport,
  markComplete,
  parseFixtureTape,
  permitVsFogcastTape,
  runLiveMatch,
  runMatch,
  stepKey,
  suddenDeathTape,
  toPublicMatch,
  withStep,
  type FetchLike,
  type FixtureTape,
  type LiveTransport,
  type OpenCodeChatCompletionPayload,
  type OpenCodeResponsesPayload,
} from "../src/index.js";
import {
  AT,
  MATCH_ID,
  MATCH_SEED,
  SPRITE_A,
  SPRITE_B,
  WEIGH_A,
  WEIGH_B,
  build,
  dossierEvidence,
  matchInput,
  rubric,
} from "./helpers.js";

interface RecordedHttpCall {
  url: string;
  headers: Record<string, string>;
  body: OpenCodeChatCompletionPayload | OpenCodeResponsesPayload;
}

const PINNED_BUILD = {
  ...build(),
  models: { ...OPENCODE_GO_MODELS },
  promptHashes: computePromptHashes(),
};

const NOOP_SLEEP = async () => {};

function isResponsesPayload(
  body: OpenCodeChatCompletionPayload | OpenCodeResponsesPayload,
): body is OpenCodeResponsesPayload {
  return "input" in body;
}

function chatOkResponse(output: unknown, promptTokens = 420, completionTokens = 180) {
  return {
    ok: true,
    status: 200,
    statusText: "OK",
    text: async () =>
      JSON.stringify({
        id: "gw-test",
        choices: [
          {
            index: 0,
            finish_reason: "stop",
            message: {
              role: "assistant",
              content: JSON.stringify(output),
            },
          },
        ],
        usage: {
          prompt_tokens: promptTokens,
          completion_tokens: completionTokens,
          total_tokens: promptTokens + completionTokens,
          opencode: { list_cost: 0.000171 },
        },
      }),
  };
}

function responsesOkResponse(output: unknown, inputTokens = 310, outputTokens = 140) {
  return {
    ok: true,
    status: 200,
    statusText: "OK",
    text: async () =>
      JSON.stringify({
        id: "resp_test",
        status: "completed",
        model: OPENCODE_GO_MODELS.utility,
        error: null,
        output: [
          { id: "rs_1", type: "reasoning", status: "completed", encrypted_content: "..." },
          {
            id: "msg_1",
            type: "message",
            status: "completed",
            role: "assistant",
            content: [{ type: "output_text", text: JSON.stringify(output) }],
          },
        ],
        usage: {
          input_tokens: inputTokens,
          output_tokens: outputTokens,
          total_tokens: inputTokens + outputTokens,
          opencode: { list_cost: 0.000059 },
        },
      }),
  };
}

/**
 * Replays a FixtureTape through the real `createOpenCodeTransport` HTTP client by serving
 * each step's canned response from an injected mock `fetch` in deterministic pipeline order.
 */
function createTapeMockFetch(tape: FixtureTape): {
  fetch: FetchLike;
  recorded: RecordedHttpCall[];
  stepKeysSeen: string[];
  transport: LiveTransport;
} {
  const player = createFixturePlayer(parseFixtureTape(tape));
  const recorded: RecordedHttpCall[] = [];
  const stepKeysSeen: string[] = [];
  let now = 1_700_000_000_000;
  const stepScope = new AsyncLocalStorage<string>();

  const mockFetch: FetchLike = async (url, init) => {
    now += 42;
    const stepKeyValue = stepScope.getStore() ?? "";
    const body = JSON.parse(init?.body ?? "{}") as OpenCodeChatCompletionPayload | OpenCodeResponsesPayload;
    recorded.push({
      url,
      headers: init?.headers ?? {},
      body,
    });
    const next = player.next(stepKeyValue);
    if (next.kind === "transport") {
      return {
        ok: false,
        status: next.error === "429" ? 429 : 503,
        statusText: "Too Many Requests",
        text: async () => JSON.stringify({ message: next.error }),
      };
    }
    if (next.kind === "refusal") {
      if (url.endsWith("/responses")) {
        return {
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              status: "completed",
              error: null,
              output: [{ type: "refusal", refusal: "Policy refusal" }],
              usage: { input_tokens: 120, output_tokens: 10 },
            }),
        };
      }
      return {
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            choices: [
              {
                finish_reason: "refusal",
                message: { role: "assistant", content: null, refusal: "Policy refusal" },
              },
            ],
            usage: { prompt_tokens: 120, completion_tokens: 10 },
          }),
      };
    }
    if (stepKeyValue.startsWith("scout/")) return chatOkResponse({ sourceIds: [] });
    return url.endsWith("/responses") ? responsesOkResponse(next.output) : chatOkResponse(next.output);
  };

  const inner = createOpenCodeTransport({
    apiKey: "oc-test-key",
    apiBase: OPENCODE_GO_API_BASE,
    fetch: mockFetch,
    clock: () => now,
  });

  const transport: LiveTransport = {
    async call(request) {
      stepKeysSeen.push(request.stepKey);
      return stepScope.run(request.stepKey, () => inner.call(request));
    },
  };

  return { fetch: mockFetch, recorded, stepKeysSeen, transport };
}

describe("live OpenCode Go structured-output match runner", () => {
  it.each(["", "   ", "placeholder", "unused", "placeholder — replaced below", "placeholder (will be replaced below)"])("retries a hollow fighter claim (%j) before judging it", async (claim) => {
    const { transport } = createTapeMockFetch(permitVsFogcastTape());
    const input = matchInput({ build: PINNED_BUILD });
    const key = stepKey.volley(1, 1, "A");
    const run = await runLiveMatch({
      matchId: input.matchId, matchSeed: input.matchSeed, status: "locked", at: AT,
      build: PINNED_BUILD, rubric: rubric(), fighters: input.fighters, dossierEvidence: dossierEvidence(),
      sleep: NOOP_SLEEP, transport: { call: async (request) => {
        if (request.stepKey === key && request.attempt === 1) {
          return { kind: "output" as const, output: { shots: [{ type: "pitch", criterion: "problem",
            headline: "An impressive slogan", claim, estimate: true, evidence: [] }] },
            latencyMs: 1, tokensIn: 1, tokensOut: 1, costUsd: 0 };
        }
        return transport.call(request);
      } },
    });
    expect(run.calls.filter((call) => call.stepKey === key).map((call) => call.ok)).toEqual([false, true]);
    expect(JSON.stringify(run.events)).not.toContain("An impressive slogan");
  });

  it("translates the flat wire format into typed shots and keeps only defense targets", async () => {
    const { transport } = createTapeMockFetch(permitVsFogcastTape());
    const input = matchInput({ build: PINNED_BUILD });
    const run = await runLiveMatch({
      matchId: input.matchId, matchSeed: input.matchSeed, status: "locked", at: AT,
      build: PINNED_BUILD, rubric: rubric(), fighters: input.fighters, dossierEvidence: dossierEvidence(),
      sleep: NOOP_SLEEP, transport: { call: async (request) => {
        const reply = await transport.call(request);
        if (request.schemaName !== "Volley" || reply.kind !== "output") return reply;
        const shots = (reply.output as { shots: { claim: string; respondsTo?: string }[] }).shots;
        return { ...reply, output: { shots: shots.map(({ claim, ...shot }) => ({
          ...shot, argument: claim + " That affects the buyer.", respondsTo: shot.respondsTo ?? "spurious",
        })) } };
      } },
    });
    const shots = run.events.flatMap((e) => e.type === "volley.submitted" ? e.volley.shots : []);
    expect(shots.some((s) => s.claim.includes("affects the buyer"))).toBe(true);
    expect(shots.some((s) => s.type === "defense" && s.respondsTo)).toBe(true);
    expect(shots.every((s) => s.respondsTo !== "spurious")).toBe(true);
  });

  it("runs a full end-to-end sealed match over mocked OpenCode Go HTTP, enforces blind judges, and feeds buildShowCut", async () => {
    const tape = permitVsFogcastTape();
    const { recorded, transport } = createTapeMockFetch(tape);
    const syncBase = runMatch(matchInput({ build: PINNED_BUILD, fixtures: tape }));

    const baseInput = matchInput({ build: PINNED_BUILD });
    const liveRun = await runLiveMatch({
      matchId: baseInput.matchId,
      matchSeed: baseInput.matchSeed,
      status: "locked",
      at: AT,
      build: PINNED_BUILD,
      rubric: rubric(),
      fighters: baseInput.fighters,
      dossierEvidence: dossierEvidence(),
      transport,
      sleep: NOOP_SLEEP,
    });

    expect(liveRun.status).toBe("sealed");
    expect(liveRun.resolution).toEqual(syncBase.resolution);
    expect(liveRun.script).toEqual(syncBase.script);
    expect(liveRun.calls.length).toBe(recorded.length);
    expect(recorded.length).toBeGreaterThan(15);

    // Every HTTP request routed properly: deepseek-v4.1-flash -> /chat/completions, muse-ember-1.1 -> /responses.
    for (const httpCall of recorded) {
      expect(httpCall.headers.Authorization).toBe("Bearer oc-test-key");
      expect(httpCall.headers["x-opencode-session"]).toMatch(new RegExp(`^sfc-match:${baseInput.matchId}:`));
      expect(httpCall.headers["User-Agent"]).toBe("sf-fight-club/1.0");
      expect(httpCall.body.model).not.toMatch(/-latest$/i);

      if (isResponsesPayload(httpCall.body)) {
        expect(httpCall.url).toBe(`${OPENCODE_GO_API_BASE}/responses`);
        expect(httpCall.body.model).toBe(OPENCODE_GO_MODELS.utility);
        expect(httpCall.body.reasoning).toEqual({ effort: "minimal" });
        expect(httpCall.body.text.format.type).toBe("json_schema");
        expect(httpCall.body.text.format.strict).toBe(true);
        expect(httpCall.body.text.format.schema.additionalProperties).toBe(false);
        expect(httpCall.body.instructions).not.toMatch(/\{\{[^}]+\}\}/);
        expect(httpCall.body.input).not.toMatch(/\{\{[^}]+\}\}/);
      } else {
        expect(httpCall.url).toBe(`${OPENCODE_GO_API_BASE}/chat/completions`);
        expect(httpCall.body.reasoning_effort).toBe("none");
        expect(httpCall.body.model).toBe(OPENCODE_GO_MODELS.fighter);
        expect(httpCall.body.response_format.type).toBe("json_schema");
        expect(httpCall.body.response_format.json_schema.strict).toBe(true);
        expect(httpCall.body.response_format.json_schema.schema.additionalProperties).toBe(false);
        for (const msg of httpCall.body.messages) {
          expect(msg.content).not.toMatch(/\{\{[^}]+\}\}/);
        }
      }
    }

    // Both endpoints were exercised in a full bout.
    expect(recorded.some((c) => c.url.endsWith("/chat/completions"))).toBe(true);
    expect(recorded.some((c) => c.url.endsWith("/responses"))).toBe(true);

    // Real non-zero telemetry recorded on every live call.
    for (const call of liveRun.calls) {
      expect(call.latencyMs).toBeGreaterThan(0);
      expect(call.tokensIn).toBeGreaterThan(0);
      expect(call.tokensOut).toBeGreaterThan(0);
      expect(call.costUsd).toBeGreaterThan(0);
    }

    // Strict blind-judge audit on the actual HTTP payloads sent to OpenCode Go.
    const judgeCalls = liveRun.calls
      .map((call, index) => ({ call, http: recorded[index] }))
      .filter(({ call }) => call.role === "judge");
    expect(judgeCalls.length).toBe(6); // 3 rounds x AB & BA
    for (const { http } of judgeCalls) {
      const payloadText = JSON.stringify(http?.body);
      expect(payloadText).not.toContain(MATCH_SEED);
      expect(payloadText).not.toContain(SPRITE_A);
      expect(payloadText).not.toContain(SPRITE_B);
      expect(payloadText).not.toContain(String(WEIGH_A));
      expect(payloadText).not.toContain(String(WEIGH_B));
      expect(payloadText).not.toMatch(/\bodds\b/i);
      expect(payloadText).not.toMatch(/\bbets?\b/i);
      expect(payloadText).not.toMatch(/\bcorner\b/i);
      expect(payloadText).not.toMatch(/\barchetype\b/i);
      expect(payloadText).not.toMatch(/\bsubmitter\b/i);
    }

    // Sealed invariant holds until markComplete.
    const hidden = toPublicMatch(liveRun);
    expect(hidden.winner).toBeNull();
    expect(hidden.script).toBeNull();
    expect(hidden.events).toBeNull();
    expect(hidden.calls).toBeNull();

    const revealed = toPublicMatch(markComplete(liveRun));
    expect(revealed.status).toBe("complete");
    expect(revealed.winner).toBe("A");
    expect(revealed.script).toEqual(liveRun.script);

    // Show cut integrates seamlessly with live scripts.
    expect(liveRun.script).not.toBeNull();
    const showCut = buildShowCut(liveRun.script!);
    expect(showCut.matchId).toBe(MATCH_ID);
    expect(showCut.cues.length).toBeGreaterThan(0);
    expect(showCut.cues.length).toBeLessThanOrEqual(liveRun.script!.cues.length);
  });

  it("handles sudden death end-to-end over mocked OpenCode Go HTTP", async () => {
    const tape = suddenDeathTape();
    const { recorded, transport } = createTapeMockFetch(tape);
    const baseInput = matchInput({ build: PINNED_BUILD });

    const run = await runLiveMatch({
      matchId: baseInput.matchId,
      matchSeed: baseInput.matchSeed,
      status: "locked",
      at: AT,
      build: PINNED_BUILD,
      rubric: rubric(),
      fighters: baseInput.fighters,
      dossierEvidence: dossierEvidence(),
      transport,
      sleep: NOOP_SLEEP,
      publish: true,
    });

    expect(run.status).toBe("complete");
    expect(run.resolution).toMatchObject({
      outcome: "SUDDEN_DEATH",
      winner: "A",
      decidedBy: "sudden_death_judge",
    });
    expect(
      recorded.some(
        (call) => !isResponsesPayload(call.body) && call.body.response_format.json_schema.name === "SuddenDeathVote",
      ),
    ).toBe(true);
    expect(buildShowCut(run.script!).cues.some((cue) => cue.kind === "sudden_death")).toBe(true);
  });

  it("resumes after a mid-match failure without ever re-invoking completed steps", async () => {
    const goodTape = permitVsFogcastTape();
    const failingTape = withStep(goodTape, stepKey.volley(2, 1, "A"), [
      { kind: "output", output: { invalid: true } },
      { kind: "output", output: { invalid: true } },
    ]);
    const first = createTapeMockFetch(failingTape);
    const baseInput = matchInput({ build: PINNED_BUILD });

    const failed = await runLiveMatch({
      matchId: baseInput.matchId,
      matchSeed: baseInput.matchSeed,
      status: "locked",
      at: AT,
      build: PINNED_BUILD,
      rubric: rubric(),
      fighters: baseInput.fighters,
      dossierEvidence: dossierEvidence(),
      transport: first.transport,
      sleep: NOOP_SLEEP,
    });

    expect(failed.status).toBe("failed");
    expect(failed.script).toBeNull();
    expect(failed.events.some((event) => event.type === "match.failed" && event.failedStepKey === "r2/v1/A")).toBe(
      true,
    );
    expect(first.stepKeysSeen).toContain("scout/A");
    expect(first.stepKeysSeen).toContain("r1/judge/BA");

    const resumedMock = createTapeMockFetch(goodTape);
    const resumed = await runLiveMatch({
      matchId: baseInput.matchId,
      matchSeed: baseInput.matchSeed,
      status: "failed",
      at: AT,
      build: PINNED_BUILD,
      rubric: rubric(),
      fighters: baseInput.fighters,
      dossierEvidence: dossierEvidence(),
      transport: resumedMock.transport,
      sleep: NOOP_SLEEP,
      prior: {
        events: failed.events,
        calls: failed.calls,
      },
    });

    expect(resumed.status).toBe("sealed");
    expect(resumed.resolution?.winner).toBe("A");
    // Completed steps from round 1 and scouting were NEVER re-called.
    expect(resumedMock.stepKeysSeen.some((key) => key.startsWith("scout/"))).toBe(false);
    expect(resumedMock.stepKeysSeen.some((key) => key.startsWith("r1/"))).toBe(false);
    // Round 2 step that failed DID run and succeed.
    expect(resumedMock.stepKeysSeen).toContain("r2/v1/A");
    expect(resumedMock.stepKeysSeen).toContain("report");
  });

  it("rejects -latest model aliases before making any network call", async () => {
    let called = false;
    const mockFetch: FetchLike = async () => {
      called = true;
      return chatOkResponse({});
    };
    const transport = createOpenCodeTransport({ apiKey: "test-key", fetch: mockFetch });

    expect(() => assertPinnedModelId("deepseek-latest", "fighter")).toThrow(OrchestratorError);
    await expect(
      transport.call({
        matchId: MATCH_ID,
        stepKey: "scout/A",
        role: "fighter",
        model: "muse-spark-latest",
        temperature: 0,
        schemaName: "Test",
        jsonSchema: { type: "object", properties: {}, required: [], additionalProperties: false },
        prompt: { system: "s", user: "u" },
        packet: {},
        attempt: 1,
      }),
    ).rejects.toMatchObject({ code: "unpinned_model" });

    const baseInput = matchInput({
      build: {
        ...PINNED_BUILD,
        models: { ...PINNED_BUILD.models, judge: "deepseek-latest" },
      },
    });
    await expect(
      runLiveMatch({
        matchId: baseInput.matchId,
        matchSeed: baseInput.matchSeed,
        status: "locked",
        at: AT,
        build: baseInput.build,
        rubric: rubric(),
        fighters: baseInput.fighters,
        dossierEvidence: dossierEvidence(),
        transport,
        sleep: NOOP_SLEEP,
      }),
    ).rejects.toMatchObject({ code: "unpinned_model" });
    expect(called).toBe(false);
  });

  it("refuses compute while bets are open (scheduled or betting_open) without calling transport", async () => {
    let called = false;
    const transport: LiveTransport = {
      async call() {
        called = true;
        throw new Error("should not be called");
      },
    };
    const baseInput = matchInput({ build: PINNED_BUILD });

    for (const status of ["scheduled", "betting_open"] as const) {
      await expect(
        runLiveMatch({
          matchId: baseInput.matchId,
          matchSeed: baseInput.matchSeed,
          status,
          at: AT,
          build: PINNED_BUILD,
          rubric: rubric(),
          fighters: baseInput.fighters,
          dossierEvidence: dossierEvidence(),
          transport,
          sleep: NOOP_SLEEP,
        }),
      ).rejects.toMatchObject({ code: "bets_open" });
    }
    expect(called).toBe(false);
  });

  it("maps HTTP errors, timeouts, refusals (chat & responses), malformed JSON, and retries cleanly", async () => {
    let now = 1000;
    const clock = () => {
      now += 15;
      return now;
    };

    // 1. Malformed JSON content retries once with previousError appended and recovers.
    const tape = permitVsFogcastTape();

    let scoutAttempts = 0;
    const seenUsers: string[] = [];
    const basePlayer = createFixturePlayer(parseFixtureTape(tape));
    const stepScope = new AsyncLocalStorage<string>();

    const transportInner = createOpenCodeTransport({
      apiKey: "test-key",
      clock,
      fetch: async (url, init) => {
        const activeKey = stepScope.getStore() ?? "";
        const body = JSON.parse(init?.body ?? "{}") as OpenCodeChatCompletionPayload | OpenCodeResponsesPayload;
        if (activeKey === "scout/A") {
          scoutAttempts += 1;
          seenUsers.push(
            isResponsesPayload(body)
              ? typeof body.input === "string"
                ? body.input
                : JSON.stringify(body.input)
              : body.messages[1].content,
          );
          if (scoutAttempts === 1) {
            return {
              ok: true,
              status: 200,
              text: async () =>
                JSON.stringify({
                  choices: [{ finish_reason: "stop", message: { role: "assistant", content: "{not-json" } }],
                  usage: { prompt_tokens: 100, completion_tokens: 20 },
                }),
            };
          }
          return chatOkResponse({ sourceIds: [] });
        }
        const next = basePlayer.next(activeKey);
        if (next.kind !== "output") throw new Error("unexpected non-output");
        if (activeKey.startsWith("scout/")) return chatOkResponse({ sourceIds: [] });
        return url.endsWith("/responses") ? responsesOkResponse(next.output) : chatOkResponse(next.output);
      },
    });

    const wrappedTransport: LiveTransport = {
      async call(req) {
        return stepScope.run(req.stepKey, () => transportInner.call(req));
      },
    };

    const baseInput = matchInput({ build: PINNED_BUILD });
    const recovered = await runLiveMatch({
      matchId: baseInput.matchId,
      matchSeed: baseInput.matchSeed,
      status: "locked",
      at: AT,
      build: PINNED_BUILD,
      rubric: rubric(),
      fighters: baseInput.fighters,
      dossierEvidence: dossierEvidence(),
      transport: wrappedTransport,
      sleep: NOOP_SLEEP,
    });
    expect(recovered.status).toBe("sealed");
    expect(scoutAttempts).toBe(2);
    expect(seenUsers[1]).toContain("Previous response failed schema validation");

    // 2. Non-retryable 401 fails fast on attempt 1.
    let authCalls = 0;
    const authTransport = createOpenCodeTransport({
      apiKey: "bad-key",
      clock,
      fetch: async () => {
        authCalls += 1;
        return { ok: false, status: 401, statusText: "Unauthorized", text: async () => "invalid api key" };
      },
    });
    const authFail = await runLiveMatch({
      matchId: baseInput.matchId,
      matchSeed: baseInput.matchSeed,
      status: "locked",
      at: AT,
      build: PINNED_BUILD,
      rubric: rubric(),
      fighters: baseInput.fighters,
      dossierEvidence: dossierEvidence(),
      transport: authTransport,
      sleep: NOOP_SLEEP,
    });
    // Both scout/A and scout/B launch concurrently; neither retries a non-retryable 401.
    expect(authFail.status).toBe("failed");
    expect(authCalls).toBe(2);
    expect(authFail.events.find((e) => e.type === "match.failed")).toMatchObject({
      failedStepKey: "scout/A",
      attempts: 1,
    });

    // 3. Timeout aborts cleanly and reports retryable transport failure.
    const timeoutTransport = createOpenCodeTransport({
      apiKey: "test-key",
      clock,
      defaultTimeoutMs: 15,
      fetch: (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(new Error("aborted"));
          });
        }),
    });
    const timedOut = await timeoutTransport.call({
      matchId: MATCH_ID,
      stepKey: "scout/A",
      role: "fighter",
      model: OPENCODE_GO_MODELS.fighter,
      temperature: 0,
      schemaName: "ScoutingOutput",
      jsonSchema: { type: "object", properties: {}, required: [], additionalProperties: false },
      prompt: { system: "sys", user: "usr" },
      packet: {},
      attempt: 1,
      timeoutMs: 10,
    });
    expect(timedOut.kind).toBe("transport");
    if (timedOut.kind === "transport") {
      expect(timedOut.retryable).toBe(true);
      expect(timedOut.error).toContain("timeout");
    }

    // 4. Muse `/responses` refusal maps to refusal result.
    const museRefusalTransport = createOpenCodeTransport({
      apiKey: "test-key",
      clock,
      fetch: async () => ({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            status: "completed",
            error: null,
            output: [{ type: "refusal", refusal: "Blocked by safety filter" }],
            usage: { input_tokens: 40, output_tokens: 5 },
          }),
      }),
    });
    const refused = await museRefusalTransport.call({
      matchId: MATCH_ID,
      stepKey: "report",
      role: "utility",
      model: OPENCODE_GO_MODELS.utility,
      temperature: 0,
      schemaName: "FightReport",
      jsonSchema: { type: "object", properties: {}, required: [], additionalProperties: false },
      prompt: { system: "sys", user: "usr" },
      packet: {},
      attempt: 1,
    });
    expect(refused.kind).toBe("refusal");
  });

  it("runs independent pairs and sudden-death judge samples concurrently while preserving deterministic event order", async () => {
    const tape = suddenDeathTape();
    const player = createFixturePlayer(parseFixtureTape(tape));
    let inFlight = 0;
    let maxInFlight = 0;
    const transport: LiveTransport = {
      async call(req) {
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        await new Promise((resolve) => setTimeout(resolve, req.stepKey.endsWith("/A") ? 15 : 2));
        inFlight -= 1;
        const next = player.next(req.stepKey);
        if (next.kind !== "output") throw new Error("unexpected non-output");
        return {
          kind: "output",
          output: req.stepKey.startsWith("scout/") ? { sourceIds: [] } : next.output,
          latencyMs: 10,
          tokensIn: 100,
          tokensOut: 50,
          costUsd: 0.0001,
        };
      },
    };
    const baseInput = matchInput({ build: PINNED_BUILD });
    const run = await runLiveMatch({
      matchId: baseInput.matchId,
      matchSeed: baseInput.matchSeed,
      status: "locked",
      at: AT,
      build: PINNED_BUILD,
      rubric: rubric(),
      fighters: baseInput.fighters,
      dossierEvidence: dossierEvidence(),
      transport,
      sleep: NOOP_SLEEP,
    });

    expect(run.status).toBe("sealed");
    expect(maxInFlight).toBe(4);
    const scoutKeys = run.events.filter((e) => e.type === "scouting.completed").map((e) => e.stepKey);
    expect(scoutKeys).toEqual(["scout/A", "scout/B"]);
    const judgeKeys = run.events.filter((e) => e.type === "judge.completed").map((e) => e.stepKey);
    expect(judgeKeys).toEqual(["r1/judge/AB", "r1/judge/BA", "r2/judge/AB", "r2/judge/BA", "r3/judge/AB", "r3/judge/BA"]);
  });
});
