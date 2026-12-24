import { AsyncLocalStorage } from "node:async_hooks";
import { describe, expect, it } from "vitest";

import {
  HN_ALGOLIA_SEARCH_URL,
  OPENCODE_GO_API_BASE,
  OPENCODE_GO_MODELS,
  computePromptHashes,
  createFixturePlayer,
  createOpenCodeTransport,
  createResearchToolkit,
  fetchPageSnippet,
  isBlockedPublicUrl,
  lookupEvidence,
  parseFixtureTape,
  permitVsFogcastTape,
  runLiveMatch,
  searchHn,
  type FetchLike,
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

const SIMPLE_SCHEMA = {
  type: "object",
  properties: {
    summary: { type: "string" },
    sources: { type: "array", items: { type: "string" } },
  },
  required: ["summary", "sources"],
  additionalProperties: false,
};

describe("OpenCode Go multi-turn tool calling & research tools", () => {
  it("runs multi-turn tool calling on /chat/completions (deepseek-v4.1-flash) and accumulates tokens and cost", async () => {
    const sentPayloads: OpenCodeChatCompletionPayload[] = [];
    let turn = 0;
    let now = 5_000;

    const mockFetch: FetchLike = async (url, init) => {
      now += 35;
      expect(url).toBe(`${OPENCODE_GO_API_BASE}/chat/completions`);
      const body = JSON.parse(init?.body ?? "{}") as OpenCodeChatCompletionPayload;
      sentPayloads.push(body);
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
                        id: "call_hn_1",
                        type: "function",
                        function: {
                          name: "search_hn",
                          arguments: JSON.stringify({ query: "permit backlog", limit: 2 }),
                        },
                      },
                      {
                        id: "call_ev_1",
                        type: "function",
                        function: {
                          name: "lookup_evidence",
                          arguments: JSON.stringify({ query: "microclimate" }),
                        },
                      },
                    ],
                  },
                },
              ],
              usage: { prompt_tokens: 400, completion_tokens: 60, opencode: { list_cost: 0.0001 } },
            }),
        };
      }

      if (turn === 2) {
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
                        id: "call_page_2",
                        type: "function",
                        function: {
                          name: "fetch_page_snippet",
                          arguments: JSON.stringify({ url: "https://example.com/sf-permits" }),
                        },
                      },
                    ],
                  },
                },
              ],
              usage: { prompt_tokens: 550, completion_tokens: 45, opencode: { list_cost: 0.00012 } },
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
                finish_reason: "stop",
                message: {
                  role: "assistant",
                  content: JSON.stringify({
                    summary: "Verified SF permit delays on HN and public page.",
                    sources: ["E11", "https://example.com/sf-permits"],
                  }),
                },
              },
            ],
            usage: { prompt_tokens: 700, completion_tokens: 95, opencode: { list_cost: 0.00015 } },
          }),
      };
    };

    const toolFetch: FetchLike = async (url) => {
      if (url.startsWith(HN_ALGOLIA_SEARCH_URL)) {
        return {
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              hits: [
                {
                  objectID: "42001",
                  title: "SF building permits take 6 months",
                  url: "https://example.com/sf-permits",
                  author: "builder42",
                  points: 210,
                  num_comments: 94,
                  story_text: "<p>Contractors pay expediters thousands just to chase queues.</p>",
                },
              ],
            }),
        };
      }
      return {
        ok: true,
        status: 200,
        text: async () =>
          "<html><head><title>SF Permits Report</title><style>body{color:red}</style></head><body><script>evil()</script><h1>Permit Delays</h1><p>Average wait is 180 days.</p></body></html>",
      };
    };

    const toolkit = createResearchToolkit({ evidence: dossierEvidence(), fetch: toolFetch });
    const transport = createOpenCodeTransport({
      apiKey: "oc-tool-test",
      fetch: mockFetch,
      clock: () => now,
    });

    const result = await transport.call({
      matchId: MATCH_ID,
      stepKey: "scout/A",
      role: "fighter",
      model: OPENCODE_GO_MODELS.fighter,
      temperature: 0.2,
      schemaName: "ScoutNotes",
      jsonSchema: SIMPLE_SCHEMA,
      prompt: { system: "Research competitor", user: "Check permit backlog" },
      packet: {},
      attempt: 1,
      tools: toolkit.tools,
      executeTool: toolkit.executeTool,
      maxToolRounds: 3,
    });

    expect(result.kind).toBe("output");
    if (result.kind !== "output") throw new Error("expected output");
    expect(result.output).toEqual({
      summary: "Verified SF permit delays on HN and public page.",
      sources: ["E11", "https://example.com/sf-permits"],
    });
    // Accumulated across all 3 turns!
    expect(result.tokensIn).toBe(400 + 550 + 700);
    expect(result.tokensOut).toBe(60 + 45 + 95);
    expect(result.costUsd).toBeCloseTo(0.00037, 8);
    expect(result.latencyMs).toBe(105);

    // Check OpenAI /chat/completions wire format across turns.
    expect(sentPayloads).toHaveLength(3);
    expect(sentPayloads[0]!.tools?.map((t) => t.function.name)).toEqual([
      "search_hn",
      "fetch_page_snippet",
      "lookup_evidence",
    ]);
    // Turn 2 includes assistant tool_calls + 2 tool responses.
    expect(sentPayloads[1]!.messages.map((m) => m.role)).toEqual([
      "system",
      "user",
      "assistant",
      "tool",
      "tool",
    ]);
    const evToolMsg = sentPayloads[1]!.messages[4]!;
    expect(evToolMsg.role === "tool" && evToolMsg.content).toContain("E2");
    // Turn 3 includes second assistant tool_calls + page snippet response (HTML stripped).
    expect(sentPayloads[2]!.messages.map((m) => m.role)).toEqual([
      "system",
      "user",
      "assistant",
      "tool",
      "tool",
      "assistant",
      "tool",
    ]);
    const pageToolMsg = sentPayloads[2]!.messages[6]!;
    expect(pageToolMsg.role === "tool" && pageToolMsg.content).toContain("Average wait is 180 days.");
    expect(pageToolMsg.role === "tool" && pageToolMsg.content).not.toContain("evil()");
  });

  it("runs multi-turn tool calling on /responses (muse-ember-1.1) with and without previous_response_id", async () => {
    // 1. With envelope.id -> sends previous_response_id + function_call_output items.
    const withIdPayloads: OpenCodeResponsesPayload[] = [];
    let withIdTurn = 0;
    let now = 10_000;

    const withIdTransport = createOpenCodeTransport({
      apiKey: "oc-muse-test",
      clock: () => {
        now += 20;
        return now;
      },
      fetch: async (url, init) => {
        expect(url).toBe(`${OPENCODE_GO_API_BASE}/responses`);
        const body = JSON.parse(init?.body ?? "{}") as OpenCodeResponsesPayload;
        withIdPayloads.push(body);
        withIdTurn += 1;

        if (withIdTurn === 1) {
          return {
            ok: true,
            status: 200,
            text: async () =>
              JSON.stringify({
                id: "resp_round_1",
                status: "completed",
                output: [
                  {
                    id: "fc_1",
                    type: "function_call",
                    call_id: "call_lookup_1",
                    name: "lookup_evidence",
                    arguments: JSON.stringify({ query: "permit" }),
                  },
                ],
                usage: { input_tokens: 200, output_tokens: 30, opencode: { list_cost: 0.00004 } },
              }),
          };
        }

        return {
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              id: "resp_round_2",
              status: "completed",
              output: [
                {
                  type: "message",
                  role: "assistant",
                  content: [
                    {
                      type: "output_text",
                      text: JSON.stringify({ summary: "Backed by E1", sources: ["E1"] }),
                    },
                  ],
                },
              ],
              usage: { input_tokens: 320, output_tokens: 55, opencode: { list_cost: 0.00006 } },
            }),
        };
      },
    });

    const toolkit = createResearchToolkit({ evidence: dossierEvidence() });
    const withIdResult = await withIdTransport.call({
      matchId: MATCH_ID,
      stepKey: "investor/built-world-fund",
      role: "utility",
      model: OPENCODE_GO_MODELS.utility,
      temperature: 0.3,
      schemaName: "ScoutNotes",
      jsonSchema: SIMPLE_SCHEMA,
      prompt: { system: "Investor diligence", user: "Check evidence" },
      packet: {},
      attempt: 1,
      tools: toolkit.tools,
      executeTool: toolkit.executeTool,
    });

    expect(withIdResult.kind).toBe("output");
    expect(withIdResult.tokensIn).toBe(520);
    expect(withIdResult.tokensOut).toBe(85);
    expect(withIdResult.costUsd).toBeCloseTo(0.0001, 8);
    expect(withIdPayloads).toHaveLength(2);
    expect(withIdPayloads[0]!.tools?.map((t) => t.name)).toEqual([
      "search_hn",
      "fetch_page_snippet",
      "lookup_evidence",
    ]);
    expect(withIdPayloads[1]!.previous_response_id).toBe("resp_round_1");
    expect(Array.isArray(withIdPayloads[1]!.input)).toBe(true);
    if (Array.isArray(withIdPayloads[1]!.input)) {
      expect(withIdPayloads[1]!.input[0]).toMatchObject({
        type: "function_call_output",
        call_id: "call_lookup_1",
      });
    }

    // 2. Without envelope.id -> falls back to accumulated conversation input items.
    const noIdPayloads: OpenCodeResponsesPayload[] = [];
    let noIdTurn = 0;

    const noIdTransport = createOpenCodeTransport({
      apiKey: "oc-muse-test",
      clock: () => now,
      fetch: async (_url, init) => {
        const body = JSON.parse(init?.body ?? "{}") as OpenCodeResponsesPayload;
        noIdPayloads.push(body);
        noIdTurn += 1;
        if (noIdTurn === 1) {
          return {
            ok: true,
            status: 200,
            text: async () =>
              JSON.stringify({
                status: "completed",
                output: [
                  {
                    type: "function_call",
                    call_id: "call_no_id_1",
                    name: "lookup_evidence",
                    arguments: JSON.stringify({ query: "queue" }),
                  },
                ],
                usage: { input_tokens: 180, output_tokens: 25 },
              }),
          };
        }
        return {
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              status: "completed",
              output: [
                {
                  type: "message",
                  role: "assistant",
                  content: [{ type: "output_text", text: JSON.stringify({ summary: "Accumulated OK", sources: ["E1"] }) }],
                },
              ],
              usage: { input_tokens: 260, output_tokens: 40 },
            }),
        };
      },
    });

    const noIdResult = await noIdTransport.call({
      matchId: MATCH_ID,
      stepKey: "investor/built-world-fund",
      role: "utility",
      model: OPENCODE_GO_MODELS.utility,
      temperature: 0.3,
      schemaName: "ScoutNotes",
      jsonSchema: SIMPLE_SCHEMA,
      prompt: { system: "Investor diligence", user: "Check queue evidence" },
      packet: {},
      attempt: 1,
      tools: toolkit.tools,
      executeTool: toolkit.executeTool,
    });

    expect(noIdResult.kind).toBe("output");
    expect(noIdResult.tokensIn).toBe(440);
    expect(noIdResult.tokensOut).toBe(65);
    expect(noIdPayloads).toHaveLength(2);
    expect(noIdPayloads[1]!.previous_response_id).toBeUndefined();
    expect(Array.isArray(noIdPayloads[1]!.input)).toBe(true);
    if (Array.isArray(noIdPayloads[1]!.input)) {
      expect(noIdPayloads[1]!.input).toHaveLength(3);
      expect(noIdPayloads[1]!.input[0]).toEqual({ role: "user", content: "Check queue evidence" });
      expect(noIdPayloads[1]!.input[1]).toMatchObject({ type: "function_call", call_id: "call_no_id_1" });
      expect(noIdPayloads[1]!.input[2]).toMatchObject({ type: "function_call_output", call_id: "call_no_id_1" });
    }
  });

  it("returns a clean error with accumulated usage when maxToolRounds is exceeded on both endpoints", async () => {
    const toolkit = createResearchToolkit({ evidence: dossierEvidence() });

    const chatLoopTransport = createOpenCodeTransport({
      apiKey: "oc-loop",
      fetch: async () => ({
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
                      id: "call_loop",
                      type: "function",
                      function: { name: "lookup_evidence", arguments: JSON.stringify({ query: "permit" }) },
                    },
                  ],
                },
              },
            ],
            usage: { prompt_tokens: 100, completion_tokens: 20, opencode: { list_cost: 0.00005 } },
          }),
      }),
    });

    const chatErr = await chatLoopTransport.call({
      matchId: MATCH_ID,
      stepKey: "scout/A",
      role: "fighter",
      model: OPENCODE_GO_MODELS.fighter,
      temperature: 0,
      schemaName: "ScoutNotes",
      jsonSchema: SIMPLE_SCHEMA,
      prompt: { system: "s", user: "u" },
      packet: {},
      attempt: 1,
      tools: toolkit.tools,
      executeTool: toolkit.executeTool,
      maxToolRounds: 2,
    });
    expect(chatErr.kind).toBe("transport");
    if (chatErr.kind === "transport") {
      expect(chatErr.retryable).toBe(false);
      expect(chatErr.error).toContain("maxToolRounds (2)");
      // 1 initial + 2 follow-ups = 3 calls before refusing a 3rd tool round.
      expect(chatErr.tokensIn).toBe(300);
      expect(chatErr.tokensOut).toBe(60);
      expect(chatErr.costUsd).toBeCloseTo(0.00015, 8);
    }

    const responsesLoopTransport = createOpenCodeTransport({
      apiKey: "oc-loop",
      fetch: async () => ({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            id: "resp_loop",
            status: "completed",
            output: [
              {
                type: "function_call",
                call_id: "fc_loop",
                name: "lookup_evidence",
                arguments: JSON.stringify({ query: "permit" }),
              },
            ],
            usage: { input_tokens: 80, output_tokens: 15, opencode: { list_cost: 0.00002 } },
          }),
      }),
    });

    const responsesErr = await responsesLoopTransport.call({
      matchId: MATCH_ID,
      stepKey: "investor/devtools-fund",
      role: "utility",
      model: OPENCODE_GO_MODELS.utility,
      temperature: 0,
      schemaName: "ScoutNotes",
      jsonSchema: SIMPLE_SCHEMA,
      prompt: { system: "s", user: "u" },
      packet: {},
      attempt: 1,
      tools: toolkit.tools,
      executeTool: toolkit.executeTool,
      maxToolRounds: 1,
    });
    expect(responsesErr.kind).toBe("transport");
    if (responsesErr.kind === "transport") {
      expect(responsesErr.retryable).toBe(false);
      expect(responsesErr.error).toContain("maxToolRounds (1)");
      expect(responsesErr.tokensIn).toBe(160);
      expect(responsesErr.tokensOut).toBe(30);
    }
  });

  it("withdraws tools after the budget so a tool-happy model still returns structured output", async () => {
    const toolkit = createResearchToolkit({ evidence: dossierEvidence() });
    const sentPayloads: OpenCodeChatCompletionPayload[] = [];
    let turn = 0;

    const mockFetch: FetchLike = async (_url, init) => {
      sentPayloads.push(JSON.parse(init?.body ?? "{}") as OpenCodeChatCompletionPayload);
      turn += 1;
      if (turn <= 2) {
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
                        id: `call_${turn}`,
                        type: "function",
                        function: { name: "lookup_evidence", arguments: JSON.stringify({ query: "permit" }) },
                      },
                    ],
                  },
                },
              ],
              usage: { prompt_tokens: 10, completion_tokens: 5 },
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
                finish_reason: "stop",
                message: { role: "assistant", content: JSON.stringify({ summary: "answered", sources: [] }) },
              },
            ],
            usage: { prompt_tokens: 10, completion_tokens: 5 },
          }),
      };
    };

    const transport = createOpenCodeTransport({ apiKey: "oc-final", fetch: mockFetch });
    const result = await transport.call({
      matchId: MATCH_ID,
      stepKey: "scout/A",
      role: "fighter",
      model: OPENCODE_GO_MODELS.fighter,
      temperature: 0,
      schemaName: "ScoutNotes",
      jsonSchema: SIMPLE_SCHEMA,
      prompt: { system: "s", user: "u" },
      packet: {},
      attempt: 1,
      tools: toolkit.tools,
      executeTool: toolkit.executeTool,
      maxToolRounds: 2,
    });

    expect(result.kind).toBe("output");
    if (result.kind !== "output") throw new Error("expected output");
    expect(result.output).toEqual({ summary: "answered", sources: [] });
    expect(sentPayloads).toHaveLength(3);
    expect(sentPayloads[0]?.tools).toBeDefined();
    expect(sentPayloads[1]?.tools).toBeDefined();
    // The final round carries no tools and tells the model to answer now.
    expect(sentPayloads[2]?.tools).toBeUndefined();
    const lastMessage = sentPayloads[2]?.messages.at(-1);
    expect(lastMessage).toMatchObject({ role: "user" });
    expect(lastMessage && "content" in lastMessage ? lastMessage.content : "").toContain("Tool budget exhausted");
  });

  it("executes multiple tool calls within a single turn concurrently", async () => {
    let activeTools = 0;
    let maxActiveTools = 0;
    let turn = 0;
    const mockFetch: FetchLike = async () => {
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
                      { id: "c1", type: "function", function: { name: "search_hn", arguments: "{\"query\":\"a\"}" } },
                      { id: "c2", type: "function", function: { name: "search_hn", arguments: "{\"query\":\"b\"}" } },
                    ],
                  },
                },
              ],
              usage: { prompt_tokens: 100, completion_tokens: 20 },
            }),
        };
      }
      return {
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            choices: [
              { finish_reason: "stop", message: { role: "assistant", content: JSON.stringify({ summary: "ok", sources: [] }) } },
            ],
            usage: { prompt_tokens: 120, completion_tokens: 20 },
          }),
      };
    };

    const transport = createOpenCodeTransport({ apiKey: "oc-par-tools", fetch: mockFetch });
    const result = await transport.call({
      matchId: MATCH_ID,
      stepKey: "scout/A",
      role: "fighter",
      model: OPENCODE_GO_MODELS.fighter,
      temperature: 0,
      schemaName: "ScoutNotes",
      jsonSchema: SIMPLE_SCHEMA,
      prompt: { system: "s", user: "u" },
      packet: {},
      attempt: 1,
      tools: createResearchToolkit().tools.slice(0, 1),
      executeTool: async (call) => {
        activeTools += 1;
        maxActiveTools = Math.max(maxActiveTools, activeTools);
        await new Promise((resolve) => setTimeout(resolve, 10));
        activeTools -= 1;
        return { query: call.arguments.query };
      },
    });

    expect(result.kind).toBe("output");
    expect(maxActiveTools).toBe(2);
  });

  it("strictly blocks SSRF private, loopback, metadata, .local, IPv6, and non-http URLs in fetch_page_snippet", async () => {
    const blockedUrls = [
      "http://localhost/admin",
      "http://localhost:8080/secret",
      "http://api.localhost/v1",
      "http://printer.local/status",
      "http://metadata.google.internal/computeMetadata/v1/",
      "http://redis:6379/",
      "http://127.0.0.1/",
      "http://127.42.0.1:9000/",
      "http://10.0.0.1/internal",
      "http://172.16.0.1/",
      "http://172.31.255.254/",
      "http://192.168.1.1/",
      "http://169.254.169.254/latest/meta-data/",
      "http://0.0.0.0/",
      "http://100.64.0.1/",
      "http://2130706433/", // decimal 127.0.0.1
      "http://0x7f000001/", // hex 127.0.0.1
      "http://0177.0.0.1/", // octal 127.0.0.1
      "http://[::1]/",
      "http://[::]/",
      "http://[fc00::1]/",
      "http://[fd12:3456::1]/",
      "http://[fe80::1]/",
      "http://[::ffff:127.0.0.1]/",
      "http://[::ffff:10.0.0.1]/",
      "http://[::ffff:169.254.169.254]/",
      "http://[::ffff:192.168.1.1]/",
      "file:///etc/passwd",
      "ftp://example.com/file",
      "javascript:alert(1)",
      "https://user:pass@example.com/private",
    ];

    let fetchCalls = 0;
    const neverFetch: FetchLike = async () => {
      fetchCalls += 1;
      return { ok: true, status: 200, text: async () => "should never be fetched" };
    };

    for (const url of blockedUrls) {
      expect(isBlockedPublicUrl(url).blocked, `expected blocked: ${url}`).toBe(true);
      await expect(fetchPageSnippet({ url }, { fetch: neverFetch })).rejects.toMatchObject({
        code: "ssrf_blocked",
      });
    }
    expect(fetchCalls).toBe(0);

    // Public URLs are allowed and snippets are stripped & capped <= 1500 chars.
    const allowedUrls = [
      "https://example.com/article",
      "https://news.ycombinator.com/item?id=12345",
      "https://172.32.0.1/public",
      "https://8.8.8.8/",
    ];
    for (const url of allowedUrls) {
      expect(isBlockedPublicUrl(url).blocked, `expected allowed: ${url}`).toBe(false);
    }

    const longBody = `<html><head><title>Public Startup</title></head><body><p>${"hello world ".repeat(300)}</p></body></html>`;
    const snippet = await fetchPageSnippet(
      { url: "https://example.com/article" },
      {
        fetch: async () => ({ ok: true, status: 200, text: async () => longBody }),
      },
    );
    expect(snippet.title).toBe("Public Startup");
    expect(snippet.snippet.length).toBeLessThanOrEqual(1_500);
    expect(snippet.truncated).toBe(true);
  });

  it("caps search_hn snippets to <= 500 chars and searches the match evidence locker", async () => {
    const longComment = `<p>${"HN feedback ".repeat(120)}</p>`;
    const hn = await searchHn(
      { query: "permit software", limit: 3 },
      {
        fetch: async (url) => {
          expect(url).toContain("https://hn.algolia.com/api/v1/search?query=permit%20software&hitsPerPage=3");
          return {
            ok: true,
            status: 200,
            text: async () =>
              JSON.stringify({
                hits: [
                  {
                    objectID: "998877",
                    title: "Show HN: Permit tooling",
                    url: "https://permit.example.com",
                    author: "founder",
                    points: 145,
                    num_comments: 62,
                    comment_text: longComment,
                  },
                ],
              }),
          };
        },
      },
    );
    expect(hn.hits).toHaveLength(1);
    expect(hn.hits[0]!.snippet.length).toBeLessThanOrEqual(500);
    expect(hn.hits[0]!.snippet).not.toContain("<p>");
    expect(hn.hits[0]!.hnUrl).toBe("https://news.ycombinator.com/item?id=998877");

    const found = lookupEvidence({ query: "microclimate" }, dossierEvidence());
    expect(found.totalInLocker).toBe(dossierEvidence().length);
    expect(found.matches.length).toBeGreaterThan(0);
    expect(found.matches[0]!.id).toBe("E2");
  });

  it("wires optional scouting tools into runLiveMatch only for scouting steps, never for judges", async () => {
    const tape = permitVsFogcastTape();
    const player = createFixturePlayer(parseFixtureTape(tape));
    const toolsByStep = new Map<string, string[]>();
    const stepScope = new AsyncLocalStorage<string>();
    let scoutATurn = 0;

    const inner = createOpenCodeTransport({
      apiKey: "oc-scout-tools",
      fetch: async (url, init) => {
        const activeStep = stepScope.getStore() ?? "";
        const body = JSON.parse(init?.body ?? "{}") as OpenCodeChatCompletionPayload | OpenCodeResponsesPayload;
        if (activeStep === "scout/A") {
          scoutATurn += 1;
          if (scoutATurn === 1) {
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
                            id: "call_scout_ev",
                            type: "function",
                            function: {
                              name: "lookup_evidence",
                              arguments: JSON.stringify({ query: "E1" }),
                            },
                          },
                        ],
                      },
                    },
                  ],
                  usage: { prompt_tokens: 200, completion_tokens: 30 },
                }),
            };
          }
        }
        const next = player.next(activeStep);
        if (next.kind !== "output") throw new Error("unexpected non-output");
        if (url.endsWith("/responses")) {
          return {
            ok: true,
            status: 200,
            text: async () =>
              JSON.stringify({
                id: "resp_ok",
                status: "completed",
                output: [
                  {
                    type: "message",
                    role: "assistant",
                    content: [{ type: "output_text", text: JSON.stringify(next.output) }],
                  },
                ],
                usage: { input_tokens: 150, output_tokens: 50 },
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
                  finish_reason: "stop",
                  message: { role: "assistant", content: JSON.stringify(activeStep.startsWith("scout/") ? { sourceIds: [] } : next.output) },
                },
              ],
              usage: { prompt_tokens: 150, completion_tokens: 50 },
            }),
        };
      },
    });

    const spyTransport: LiveTransport = {
      async call(req) {
        toolsByStep.set(
          req.stepKey,
          (req.tools ?? []).map((t) => t.name),
        );
        return stepScope.run(req.stepKey, () => inner.call(req));
      },
    };

    const base = matchInput({ build: PINNED_BUILD });
    const run = await runLiveMatch({
      matchId: base.matchId,
      matchSeed: base.matchSeed,
      status: "locked",
      at: AT,
      build: PINNED_BUILD,
      rubric: rubric(),
      fighters: base.fighters,
      dossierEvidence: dossierEvidence(),
      transport: spyTransport,
      sleep: async () => {},
      enableScoutingTools: true,
    });

    expect(run.status).toBe("sealed");
    expect(scoutATurn).toBe(2);
    expect(toolsByStep.get("scout/A")).toEqual(["search_hn", "fetch_page_snippet", "lookup_evidence"]);
    expect(toolsByStep.get("scout/B")).toEqual(["search_hn", "fetch_page_snippet", "lookup_evidence"]);
    // Judges NEVER receive tools.
    for (const [step, toolNames] of toolsByStep.entries()) {
      if (step.includes("/judge/")) {
        expect(toolNames, `${step} must not have tools`).toEqual([]);
      }
    }
  });
});
