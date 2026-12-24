import {
  type FighterBuild,
  type JsonSchema,
} from "@sf-fight-club/schemas";

import { OrchestratorError } from "./errors.js";
import type { RenderedPrompt } from "./prompts.js";
import type { LlmCall } from "./types.js";

export interface HttpResponseLike {
  ok: boolean;
  status: number;
  statusText?: string;
  text(): Promise<string>;
}

export type FetchLike = (
  url: string,
  init?: {
    method?: string;
    headers?: Record<string, string>;
    body?: string;
    signal?: AbortSignal;
    redirect?: "error";
  },
) => Promise<HttpResponseLike>;

/** Returns current monotonic or epoch time in milliseconds. */
export type ClockMs = () => number;

export interface ModelPricing {
  inputPerMillionUsd: number;
  outputPerMillionUsd: number;
}

export type OpenCodeModelApi = "chat-completions" | "responses";

export interface ToolDefinition {
  name: string;
  description: string;
  parameters: JsonSchema;
}

export interface ToolCallInvocation {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
  rawArguments: string;
}

export type ToolExecutor = (call: ToolCallInvocation) => Promise<unknown>;

export interface TransportCallRequest {
  matchId: string;
  stepKey: string;
  role: LlmCall["role"];
  model: string;
  temperature: number;
  schemaName: string;
  jsonSchema: JsonSchema;
  prompt: RenderedPrompt;
  packet: unknown;
  attempt: number;
  timeoutMs?: number;
  /** Optional function tools made available to the model during this call. */
  tools?: readonly ToolDefinition[];
  /** Handler invoked when the model emits tool / function calls. */
  executeTool?: ToolExecutor;
  /** Maximum number of tool-execution rounds before returning an error. Defaults to 3. */
  maxToolRounds?: number;
}

export type TransportCallResult =
  | {
      kind: "output";
      output: unknown;
      moderation?: "ok" | "flag";
      latencyMs: number;
      tokensIn: number;
      tokensOut: number;
      costUsd: number;
    }
  | {
      kind: "refusal";
      reason?: string;
      latencyMs: number;
      tokensIn: number;
      tokensOut: number;
      costUsd: number;
    }
  | {
      kind: "malformed_json";
      raw: string;
      error: string;
      latencyMs: number;
      tokensIn: number;
      tokensOut: number;
      costUsd: number;
    }
  | {
      kind: "transport";
      error: string;
      status?: number;
      retryable: boolean;
      latencyMs: number;
      tokensIn: number;
      tokensOut: number;
      costUsd: number;
    };

export interface LiveTransport {
  call(request: TransportCallRequest): Promise<TransportCallResult>;
  moderate?(input: { text: string; model: string; timeoutMs?: number }): Promise<"ok" | "flag">;
}

export interface OpenCodeChatToolCall {
  id: string;
  type: "function";
  function: {
    name: string;
    arguments: string;
  };
}

export type OpenCodeChatMessage =
  | { role: "system"; content: string }
  | { role: "user"; content: string }
  | {
      role: "assistant";
      content: string | null;
      tool_calls?: OpenCodeChatToolCall[];
    }
  | {
      role: "tool";
      tool_call_id: string;
      name?: string;
      content: string;
    };

export interface OpenCodeChatToolDefinition {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: JsonSchema;
  };
}

export type ChatReasoningEffort = "none" | "minimal" | "low" | "medium" | "high" | "default";
export type ResponsesReasoningEffort = "minimal" | "low" | "medium" | "high" | "xhigh" | "max" | "default";

export interface OpenCodeChatCompletionPayload {
  model: string;
  temperature: number;
  reasoning_effort?: Exclude<ChatReasoningEffort, "default">;
  messages: [
    { role: "system"; content: string },
    { role: "user"; content: string },
    ...OpenCodeChatMessage[],
  ];
  response_format: {
    type: "json_schema";
    json_schema: {
      name: string;
      schema: JsonSchema;
      strict: true;
    };
  };
  tools?: OpenCodeChatToolDefinition[];
}

export interface OpenCodeResponsesToolDefinition {
  type: "function";
  name: string;
  description: string;
  parameters: JsonSchema;
}

export type OpenCodeResponsesInputItem =
  | { role: "user"; content: string }
  | { type: "function_call"; call_id: string; name: string; arguments: string }
  | { type: "function_call_output"; call_id: string; output: string };

export interface OpenCodeResponsesPayload {
  model: string;
  instructions: string;
  input: string | OpenCodeResponsesInputItem[];
  previous_response_id?: string;
  reasoning?: { effort: Exclude<ResponsesReasoningEffort, "default"> };
  text: {
    format: {
      type: "json_schema";
      name: string;
      schema: JsonSchema;
      strict: true;
    };
  };
  tools?: OpenCodeResponsesToolDefinition[];
}

export interface OpenCodeTransportOptions {
  apiKey: string;
  apiBase?: string;
  fetch?: FetchLike;
  clock?: ClockMs;
  defaultTimeoutMs?: number;
  pricing?: Readonly<Record<string, ModelPricing>>;
  /** Override which OpenAI-style endpoint a model uses (`chat-completions` vs `responses`). */
  modelApis?: Readonly<Record<string, OpenCodeModelApi>>;
  /** Reasoning effort overrides; defaults to `"none"` on chat-completions and `"minimal"` on responses to avoid multi-minute hidden thinking delays. */
  reasoningEffort?: {
    chat?: ChatReasoningEffort;
    responses?: ResponsesReasoningEffort;
  };
  /** Prefix used to build stable `x-opencode-session` headers per match and role. */
  sessionPrefix?: string;
  /** Descriptive User-Agent sent on OpenCode Go requests. */
  userAgent?: string;
  /** When true, also calls `/moderations` via `moderate()`. Defaults to false. */
  enableModeration?: boolean;
}

export const OPENCODE_GO_API_BASE = "https://opencode.ai/inference/go/openai/v1";

export const OPENCODE_GO_MODELS = {
  fighter: "deepseek-v4.1-flash",
  judge: "deepseek-v4.1-flash",
  utility: "muse-ember-1.1",
  moderation: "muse-ember-1.1",
  embed: "text-embedding-3-small",
} as const;

const DEFAULT_TIMEOUT_MS = 180_000;
const DEFAULT_MAX_TOOL_ROUNDS = 3;
/**
 * Appended once when the tool budget runs out. The next request is sent with no
 * tools at all, so the model has to answer with the structured output instead
 * of looping on tool calls until the step fails.
 */
const TOOL_BUDGET_NUDGE =
  "Tool budget exhausted: no tools are available for this turn. Answer now with the required JSON object only, using what you already gathered.";
const DEFAULT_SESSION_PREFIX = "sfc-match";
const DEFAULT_USER_AGENT = "sf-fight-club/1.0";

/** List-price defaults (USD per 1M tokens) from OpenCode Go `/models`, used when usage lacks `opencode.list_cost`. */
const DEFAULT_PRICING: Readonly<Record<string, ModelPricing>> = {
  "deepseek-v4.1-flash": { inputPerMillionUsd: 0.15, outputPerMillionUsd: 0.6 },
  "deepseek-v4-pro": { inputPerMillionUsd: 0.66, outputPerMillionUsd: 1.98 },
  "muse-ember-1.1": { inputPerMillionUsd: 0.07, outputPerMillionUsd: 0.35 },
  "muse-spark-1.3-contributor": { inputPerMillionUsd: 0.1, outputPerMillionUsd: 0.2 },
  "muse-spark-1.2-contributor": { inputPerMillionUsd: 0.1, outputPerMillionUsd: 0.2 },
  "minimax-m3.1-flash": { inputPerMillionUsd: 0.15, outputPerMillionUsd: 0.6 },
  "minimax-m4": { inputPerMillionUsd: 0.8, outputPerMillionUsd: 3.1 },
};

/**
 * Enforces the AGENTS.md invariant that tournament models are pinned IDs,
 * never floating `-latest` aliases.
 */
export function assertPinnedModelId(model: string, role?: string): void {
  const trimmed = model.trim();
  const label = role ? `build.models.${role}` : "model";
  if (trimmed.length === 0) {
    throw new OrchestratorError("unpinned_model", `${label} must be a non-empty pinned model ID`);
  }
  if (/(?:^|[-_:])latest$/i.test(trimmed)) {
    throw new OrchestratorError(
      "unpinned_model",
      `${label} "${model}" uses a floating -latest alias; pin a concrete model ID (e.g. deepseek-v4.1-flash)`,
    );
  }
}

export function assertPinnedBuildModels(build: FighterBuild): void {
  assertPinnedModelId(build.models.fighter, "fighter");
  assertPinnedModelId(build.models.judge, "judge");
  assertPinnedModelId(build.models.utility, "utility");
  assertPinnedModelId(build.models.moderation, "moderation");
  assertPinnedModelId(build.models.embed, "embed");
}

function normalizeEndpoint(apiBase: string, resourcePath: string): string {
  const stripped = apiBase.replace(/\/+$/, "");
  const cleanResource = resourcePath.replace(/^\/+/, "");
  if (/\/v1$/i.test(stripped)) {
    return `${stripped}/${cleanResource}`;
  }
  return `${stripped}/v1/${cleanResource}`;
}

export function resolveModelApi(
  model: string,
  overrides?: Readonly<Record<string, OpenCodeModelApi>>,
): OpenCodeModelApi {
  const explicit = overrides?.[model];
  if (explicit) return explicit;
  return /^muse-/i.test(model.trim()) ? "responses" : "chat-completions";
}

export function estimateCostUsd(
  model: string,
  tokensIn: number,
  tokensOut: number,
  pricing?: Readonly<Record<string, ModelPricing>>,
): number {
  const exact = pricing?.[model];
  const rates =
    exact ??
    Object.entries(pricing ?? {}).find(([prefix]) => model.startsWith(prefix))?.[1] ??
    DEFAULT_PRICING[model] ??
    Object.entries(DEFAULT_PRICING).find(([prefix]) => model.startsWith(prefix))?.[1];
  if (!rates) return 0;
  const raw = (tokensIn * rates.inputPerMillionUsd + tokensOut * rates.outputPerMillionUsd) / 1_000_000;
  return Number.isFinite(raw) && raw > 0 ? Number(raw.toFixed(8)) : 0;
}

interface OpenCodeUsageMetadata {
  opencode?: {
    list_cost?: number;
  };
}

interface ChatCompletionUsage extends OpenCodeUsageMetadata {
  prompt_tokens?: number;
  completion_tokens?: number;
  total_tokens?: number;
}

interface ChatCompletionEnvelope {
  choices?: {
    finish_reason?: string | null;
    message?: {
      role?: string;
      content?: string | { type?: string; text?: string }[] | null;
      refusal?: string | null;
      tool_calls?: OpenCodeChatToolCall[] | null;
    };
  }[];
  usage?: ChatCompletionUsage;
}

interface ResponsesUsage extends OpenCodeUsageMetadata {
  input_tokens?: number;
  output_tokens?: number;
  total_tokens?: number;
}

interface ResponsesOutputPart {
  type?: string;
  text?: string;
  refusal?: string;
}

interface ResponsesOutputItem {
  id?: string;
  type?: string;
  status?: string;
  role?: string;
  refusal?: string;
  content?: ResponsesOutputPart[];
  call_id?: string;
  name?: string;
  arguments?: string;
}

interface ResponsesEnvelope {
  id?: string | null;
  status?: string | null;
  error?: { message?: string; type?: string; code?: string } | string | null;
  incomplete_details?: { reason?: string } | null;
  output?: ResponsesOutputItem[];
  usage?: ResponsesUsage;
}

function resolveReportedOrEstimatedCost(
  usage: OpenCodeUsageMetadata | undefined,
  model: string,
  tokensIn: number,
  tokensOut: number,
  pricing?: Readonly<Record<string, ModelPricing>>,
): number {
  const listCost = usage?.opencode?.list_cost;
  if (typeof listCost === "number" && Number.isFinite(listCost) && listCost >= 0) {
    return Number(listCost.toFixed(8));
  }
  return estimateCostUsd(model, tokensIn, tokensOut, pricing);
}

function addCostUsd(a: number, b: number): number {
  return Number((a + b).toFixed(8));
}

function extractChatText(
  content: string | { type?: string; text?: string }[] | null | undefined,
): string | null {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    const parts = content
      .map((chunk) => (typeof chunk?.text === "string" ? chunk.text : ""))
      .filter((part) => part.length > 0);
    return parts.length > 0 ? parts.join("") : null;
  }
  return null;
}

function extractResponsesFunctionCalls(envelope: ResponsesEnvelope): {
  id: string;
  name: string;
  rawArguments: string;
}[] {
  const items = Array.isArray(envelope.output) ? envelope.output : [];
  const calls: { id: string; name: string; rawArguments: string }[] = [];
  for (let index = 0; index < items.length; index += 1) {
    const item = items[index];
    if (!item || item.type !== "function_call") continue;
    if (typeof item.name !== "string" || item.name.trim().length === 0) continue;
    const callId =
      typeof item.call_id === "string" && item.call_id.trim().length > 0
        ? item.call_id
        : typeof item.id === "string" && item.id.trim().length > 0
          ? item.id
          : `call_${index + 1}`;
    calls.push({
      id: callId,
      name: item.name,
      rawArguments: typeof item.arguments === "string" ? item.arguments : "{}",
    });
  }
  return calls;
}

function extractResponsesOutput(envelope: ResponsesEnvelope):
  | { kind: "refusal"; reason: string }
  | { kind: "text"; text: string }
  | { kind: "empty"; error: string } {
  const items = Array.isArray(envelope.output) ? envelope.output : [];
  const textParts: string[] = [];

  for (const item of items) {
    if (item.type === "refusal") {
      return { kind: "refusal", reason: item.refusal?.trim() || "refusal" };
    }
    if (item.type !== "message" || !Array.isArray(item.content)) continue;
    for (const part of item.content) {
      if (part.type === "refusal") {
        return { kind: "refusal", reason: part.refusal?.trim() || "refusal" };
      }
      if ((part.type === "output_text" || part.type === "text") && typeof part.text === "string") {
        if (part.text.length > 0) textParts.push(part.text);
      }
    }
  }

  if (textParts.length > 0) {
    return { kind: "text", text: textParts.join("") };
  }
  if (envelope.status === "incomplete") {
    const reason = envelope.incomplete_details?.reason ?? "incomplete";
    return { kind: "empty", error: `OpenCode Responses API returned incomplete output (${reason})` };
  }
  return { kind: "empty", error: "OpenCode Responses API returned empty message content" };
}

function isRetryableStatus(status: number): boolean {
  return status === 408 || status === 409 || status === 429 || status >= 500;
}

function safeNonNegative(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : 0;
}

function truncateErrorBody(text: string): string {
  const collapsed = text.trim().replace(/\s+/g, " ");
  if (collapsed.length <= 240) return collapsed;
  return `${collapsed.slice(0, 237)}...`;
}

function parseToolArguments(raw: string): { ok: true; value: Record<string, unknown> } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return { ok: true, value: {} };
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return { ok: false, error: "tool arguments must be a JSON object" };
    }
    return { ok: true, value: parsed as Record<string, unknown> };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "invalid tool arguments JSON" };
  }
}

async function runToolCall(
  executor: ToolExecutor,
  call: { id: string; name: string; rawArguments: string },
): Promise<string> {
  const parsedArgs = parseToolArguments(call.rawArguments);
  if (!parsedArgs.ok) {
    return JSON.stringify({ error: `Invalid arguments for ${call.name}: ${parsedArgs.error}` });
  }
  try {
    const result = await executor({
      id: call.id,
      name: call.name,
      arguments: parsedArgs.value,
      rawArguments: call.rawArguments,
    });
    return typeof result === "string" ? result : JSON.stringify(result);
  } catch (error) {
    return JSON.stringify({
      error: `Tool ${call.name} failed: ${error instanceof Error ? error.message : String(error)}`,
    });
  }
}

function normalizeMaxToolRounds(value: number | undefined): number {
  if (value === undefined) return DEFAULT_MAX_TOOL_ROUNDS;
  if (!Number.isFinite(value) || value < 0) return 0;
  return Math.floor(value);
}

/**
 * Native-`fetch` OpenCode Go structured-output transport supporting both `/chat/completions`
 * (`deepseek-v4.1-flash`) and `/responses` (`muse-ember-1.1`), including multi-turn
 * function tool calling with accumulated token/cost telemetry.
 * Dependency-inject `fetch` and `clock` for deterministic offline tests.
 */
export function createOpenCodeTransport(options: OpenCodeTransportOptions): LiveTransport {
  const apiKey = options.apiKey.trim();
  if (apiKey.length === 0) {
    throw new OrchestratorError("missing_api_key", "OpenCode Go apiKey (OPENCODE_GO_KEY) is required");
  }
  const apiBase = options.apiBase ?? OPENCODE_GO_API_BASE;
  const fetchImpl: FetchLike =
    options.fetch ??
    ((url, init) => {
      if (typeof globalThis.fetch !== "function") {
        throw new OrchestratorError("missing_fetch", "global fetch is unavailable; inject a fetch implementation");
      }
      return globalThis.fetch(url, init);
    });
  const clock: ClockMs = options.clock ?? (() => Date.now());
  const defaultTimeoutMs = options.defaultTimeoutMs ?? DEFAULT_TIMEOUT_MS;
  const sessionPrefix = options.sessionPrefix ?? DEFAULT_SESSION_PREFIX;
  const userAgent = options.userAgent ?? DEFAULT_USER_AGENT;
  const chatReasoningEffort = options.reasoningEffort?.chat ?? "none";
  const responsesReasoningEffort = options.reasoningEffort?.responses ?? "minimal";
  const completionsUrl = normalizeEndpoint(apiBase, "chat/completions");
  const responsesUrl = normalizeEndpoint(apiBase, "responses");
  const moderationsUrl = normalizeEndpoint(apiBase, "moderations");

  async function postJson(
    endpointUrl: string,
    sessionId: string,
    payload: OpenCodeChatCompletionPayload | OpenCodeResponsesPayload,
    timeoutMs: number,
  ): Promise<
    | { ok: true; response: HttpResponseLike; rawBody: string }
    | { ok: false; error: string; retryable: boolean; status?: number }
  > {
    const controller = timeoutMs > 0 ? new AbortController() : undefined;
    let timedOut = false;
    const timer =
      controller && timeoutMs > 0
        ? setTimeout(() => {
            timedOut = true;
            controller.abort();
          }, timeoutMs)
        : undefined;

    let response: HttpResponseLike;
    let rawBody: string;
    try {
      response = await fetchImpl(endpointUrl, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          Accept: "application/json",
          "x-opencode-session": sessionId,
          "User-Agent": userAgent,
        },
        body: JSON.stringify(payload),
        ...(controller ? { signal: controller.signal } : {}),
      });
      rawBody = await response.text();
    } catch (error) {
      const message = timedOut
        ? `request timeout after ${timeoutMs}ms`
        : error instanceof Error
          ? error.message
          : "network error";
      return { ok: false, error: message, retryable: true };
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }

    if (!response.ok) {
      const detail = truncateErrorBody(rawBody);
      const statusLine = `HTTP ${response.status}${response.statusText ? ` ${response.statusText}` : ""}`;
      return {
        ok: false,
        status: response.status,
        error: detail.length > 0 ? `${statusLine}: ${detail}` : statusLine,
        retryable: isRetryableStatus(response.status),
      };
    }

    return { ok: true, response, rawBody };
  }

  const transport: LiveTransport = {
    async call(request: TransportCallRequest): Promise<TransportCallResult> {
      assertPinnedModelId(request.model, request.role);

      const apiKind = resolveModelApi(request.model, options.modelApis);
      const endpointUrl = apiKind === "responses" ? responsesUrl : completionsUrl;
      const sessionId = `${sessionPrefix}:${request.matchId}:${request.role}`;
      const timeoutMs = request.timeoutMs ?? defaultTimeoutMs;
      const maxToolRounds = normalizeMaxToolRounds(request.maxToolRounds);
      const hasTools = Array.isArray(request.tools) && request.tools.length > 0;
      const startedAt = clock();

      let totalTokensIn = 0;
      let totalTokensOut = 0;
      let totalCostUsd = 0;
      let toolRoundsUsed = 0;

      if (apiKind === "responses") {
        const responseTools: OpenCodeResponsesToolDefinition[] | undefined = hasTools
          ? request.tools!.map((tool) => ({
              type: "function",
              name: tool.name,
              description: tool.description,
              parameters: tool.parameters,
            }))
          : undefined;

        let nextInput: string | OpenCodeResponsesInputItem[] = request.prompt.user;
        let previousResponseId: string | undefined;
        const accumulatedInput: OpenCodeResponsesInputItem[] = [{ role: "user", content: request.prompt.user }];
        let toolBudgetNudged = false;

        while (true) {
          const allowTools = hasTools && toolRoundsUsed < maxToolRounds;
          if (hasTools && !allowTools && !toolBudgetNudged) {
            toolBudgetNudged = true;
            const nudge: OpenCodeResponsesInputItem = { role: "user", content: TOOL_BUDGET_NUDGE };
            if (Array.isArray(nextInput)) {
              nextInput = [...nextInput, nudge];
            } else {
              accumulatedInput.push(nudge);
              nextInput = [...accumulatedInput];
            }
          }
          const payload: OpenCodeResponsesPayload = {
            model: request.model,
            instructions: request.prompt.system,
            input: nextInput,
            ...(previousResponseId ? { previous_response_id: previousResponseId } : {}),
            ...(responsesReasoningEffort !== "default" ? { reasoning: { effort: responsesReasoningEffort } } : {}),
            text: {
              format: {
                type: "json_schema",
                name: request.schemaName,
                schema: request.jsonSchema,
                strict: true,
              },
            },
            ...(allowTools && responseTools ? { tools: responseTools } : {}),
          };

          const posted = await postJson(endpointUrl, sessionId, payload, timeoutMs);
          if (!posted.ok) {
            return {
              kind: "transport",
              ...(posted.status !== undefined ? { status: posted.status } : {}),
              error: posted.error,
              retryable: posted.retryable,
              latencyMs: Math.max(0, clock() - startedAt),
              tokensIn: totalTokensIn,
              tokensOut: totalTokensOut,
              costUsd: totalCostUsd,
            };
          }

          let envelope: ResponsesEnvelope;
          try {
            envelope = JSON.parse(posted.rawBody) as ResponsesEnvelope;
          } catch (error) {
            return {
              kind: "transport",
              error: `invalid JSON envelope from OpenCode Responses API: ${error instanceof Error ? error.message : "parse error"}`,
              retryable: true,
              latencyMs: Math.max(0, clock() - startedAt),
              tokensIn: totalTokensIn,
              tokensOut: totalTokensOut,
              costUsd: totalCostUsd,
            };
          }

          const roundIn = safeNonNegative(envelope.usage?.input_tokens);
          const roundOut = safeNonNegative(envelope.usage?.output_tokens);
          const roundCost = resolveReportedOrEstimatedCost(
            envelope.usage,
            request.model,
            roundIn,
            roundOut,
            options.pricing,
          );
          totalTokensIn += roundIn;
          totalTokensOut += roundOut;
          totalCostUsd = addCostUsd(totalCostUsd, roundCost);

          if (envelope.error) {
            const message =
              typeof envelope.error === "string"
                ? envelope.error
                : envelope.error.message ?? envelope.error.type ?? "OpenCode Responses API error";
            return {
              kind: "transport",
              error: message,
              retryable: true,
              latencyMs: Math.max(0, clock() - startedAt),
              tokensIn: totalTokensIn,
              tokensOut: totalTokensOut,
              costUsd: totalCostUsd,
            };
          }

          const functionCalls = extractResponsesFunctionCalls(envelope);
          if (functionCalls.length > 0) {
            if (!request.executeTool) {
              return {
                kind: "transport",
                error: "OpenCode Responses API requested function calls but no executeTool handler was provided",
                retryable: false,
                latencyMs: Math.max(0, clock() - startedAt),
                tokensIn: totalTokensIn,
                tokensOut: totalTokensOut,
                costUsd: totalCostUsd,
              };
            }
            if (toolRoundsUsed >= maxToolRounds) {
              return {
                kind: "transport",
                error: `exceeded maxToolRounds (${maxToolRounds}): the model still requested tool calls after tools were withdrawn`,
                retryable: false,
                latencyMs: Math.max(0, clock() - startedAt),
                tokensIn: totalTokensIn,
                tokensOut: totalTokensOut,
                costUsd: totalCostUsd,
              };
            }
            toolRoundsUsed += 1;

            const executeTool = request.executeTool;
            const outputs: OpenCodeResponsesInputItem[] = await Promise.all(
              functionCalls.map(async (fnCall) => ({
                type: "function_call_output" as const,
                call_id: fnCall.id,
                output: await runToolCall(executeTool, fnCall),
              })),
            );

            const responseId = typeof envelope.id === "string" && envelope.id.trim().length > 0 ? envelope.id : undefined;
            if (responseId) {
              previousResponseId = responseId;
              nextInput = outputs;
            } else {
              previousResponseId = undefined;
              for (const fnCall of functionCalls) {
                accumulatedInput.push({
                  type: "function_call",
                  call_id: fnCall.id,
                  name: fnCall.name,
                  arguments: fnCall.rawArguments,
                });
              }
              accumulatedInput.push(...outputs);
              nextInput = [...accumulatedInput];
            }
            continue;
          }

          const extracted = extractResponsesOutput(envelope);
          const latencyMs = Math.max(0, clock() - startedAt);
          if (extracted.kind === "refusal") {
            return {
              kind: "refusal",
              reason: extracted.reason,
              latencyMs,
              tokensIn: totalTokensIn,
              tokensOut: totalTokensOut,
              costUsd: totalCostUsd,
            };
          }
          if (extracted.kind === "empty") {
            return {
              kind: "malformed_json",
              raw: posted.rawBody,
              error: extracted.error,
              latencyMs,
              tokensIn: totalTokensIn,
              tokensOut: totalTokensOut,
              costUsd: totalCostUsd,
            };
          }

          try {
            const parsed = JSON.parse(extracted.text) as unknown;
            return {
              kind: "output",
              output: parsed,
              latencyMs,
              tokensIn: totalTokensIn,
              tokensOut: totalTokensOut,
              costUsd: totalCostUsd,
            };
          } catch (error) {
            return {
              kind: "malformed_json",
              raw: extracted.text,
              error: `malformed JSON content: ${error instanceof Error ? error.message : "parse error"}`,
              latencyMs,
              tokensIn: totalTokensIn,
              tokensOut: totalTokensOut,
              costUsd: totalCostUsd,
            };
          }
        }
      }

      const chatTools: OpenCodeChatToolDefinition[] | undefined = hasTools
        ? request.tools!.map((tool) => ({
            type: "function",
            function: {
              name: tool.name,
              description: tool.description,
              parameters: tool.parameters,
            },
          }))
        : undefined;

      const messages: OpenCodeChatCompletionPayload["messages"] = [
        { role: "system", content: request.prompt.system },
        { role: "user", content: request.prompt.user },
      ];

      let toolBudgetNudged = false;

      while (true) {
        const allowTools = hasTools && toolRoundsUsed < maxToolRounds;
        if (hasTools && !allowTools && !toolBudgetNudged) {
          toolBudgetNudged = true;
          messages.push({ role: "user", content: TOOL_BUDGET_NUDGE });
        }
        const payload: OpenCodeChatCompletionPayload = {
          model: request.model,
          temperature: request.temperature,
          ...(chatReasoningEffort !== "default" ? { reasoning_effort: chatReasoningEffort } : {}),
          messages,
          response_format: {
            type: "json_schema",
            json_schema: {
              name: request.schemaName,
              schema: request.jsonSchema,
              strict: true,
            },
          },
          ...(allowTools && chatTools ? { tools: chatTools } : {}),
        };

        const posted = await postJson(endpointUrl, sessionId, payload, timeoutMs);
        if (!posted.ok) {
          return {
            kind: "transport",
            ...(posted.status !== undefined ? { status: posted.status } : {}),
            error: posted.error,
            retryable: posted.retryable,
            latencyMs: Math.max(0, clock() - startedAt),
            tokensIn: totalTokensIn,
            tokensOut: totalTokensOut,
            costUsd: totalCostUsd,
          };
        }

        let envelope: ChatCompletionEnvelope;
        try {
          envelope = JSON.parse(posted.rawBody) as ChatCompletionEnvelope;
        } catch (error) {
          return {
            kind: "transport",
            error: `invalid JSON envelope from OpenCode Go API: ${error instanceof Error ? error.message : "parse error"}`,
            retryable: true,
            latencyMs: Math.max(0, clock() - startedAt),
            tokensIn: totalTokensIn,
            tokensOut: totalTokensOut,
            costUsd: totalCostUsd,
          };
        }

        const roundIn = safeNonNegative(envelope.usage?.prompt_tokens);
        const roundOut = safeNonNegative(envelope.usage?.completion_tokens);
        const roundCost = resolveReportedOrEstimatedCost(
          envelope.usage,
          request.model,
          roundIn,
          roundOut,
          options.pricing,
        );
        totalTokensIn += roundIn;
        totalTokensOut += roundOut;
        totalCostUsd = addCostUsd(totalCostUsd, roundCost);

        const choice = envelope.choices?.[0];
        if (!choice || !choice.message) {
          return {
            kind: "malformed_json",
            raw: posted.rawBody,
            error: "OpenCode Go API returned no choices",
            latencyMs: Math.max(0, clock() - startedAt),
            tokensIn: totalTokensIn,
            tokensOut: totalTokensOut,
            costUsd: totalCostUsd,
          };
        }

        if (
          (typeof choice.message.refusal === "string" && choice.message.refusal.trim().length > 0) ||
          choice.finish_reason === "refusal" ||
          choice.finish_reason === "content_filter"
        ) {
          return {
            kind: "refusal",
            reason: choice.message.refusal ?? choice.finish_reason ?? "refusal",
            latencyMs: Math.max(0, clock() - startedAt),
            tokensIn: totalTokensIn,
            tokensOut: totalTokensOut,
            costUsd: totalCostUsd,
          };
        }

        const toolCalls = Array.isArray(choice.message.tool_calls)
          ? choice.message.tool_calls.filter(
              (tc): tc is OpenCodeChatToolCall =>
                typeof tc?.id === "string" &&
                typeof tc?.function?.name === "string" &&
                typeof tc?.function?.arguments === "string",
            )
          : [];

        if (toolCalls.length > 0) {
          if (!request.executeTool) {
            return {
              kind: "transport",
              error: "OpenCode Go API requested tool calls but no executeTool handler was provided",
              retryable: false,
              latencyMs: Math.max(0, clock() - startedAt),
              tokensIn: totalTokensIn,
              tokensOut: totalTokensOut,
              costUsd: totalCostUsd,
            };
          }
          if (toolRoundsUsed >= maxToolRounds) {
            return {
              kind: "transport",
              error: `exceeded maxToolRounds (${maxToolRounds}): the model still requested tool calls after tools were withdrawn`,
              retryable: false,
              latencyMs: Math.max(0, clock() - startedAt),
              tokensIn: totalTokensIn,
              tokensOut: totalTokensOut,
              costUsd: totalCostUsd,
            };
          }
          toolRoundsUsed += 1;

          messages.push({
            role: "assistant",
            content: extractChatText(choice.message.content),
            tool_calls: toolCalls,
          });

          const executeTool = request.executeTool;
          const toolResults = await Promise.all(
            toolCalls.map(async (toolCall) => ({
              toolCall,
              output: await runToolCall(executeTool, {
                id: toolCall.id,
                name: toolCall.function.name,
                rawArguments: toolCall.function.arguments,
              }),
            })),
          );
          for (const { toolCall, output } of toolResults) {
            messages.push({
              role: "tool",
              tool_call_id: toolCall.id,
              name: toolCall.function.name,
              content: output,
            });
          }
          continue;
        }

        const latencyMs = Math.max(0, clock() - startedAt);
        const text = extractChatText(choice.message.content);
        if (text === null || text.trim().length === 0) {
          return {
            kind: "malformed_json",
            raw: posted.rawBody,
            error: "OpenCode Go API returned empty message content",
            latencyMs,
            tokensIn: totalTokensIn,
            tokensOut: totalTokensOut,
            costUsd: totalCostUsd,
          };
        }

        let parsed: unknown;
        try {
          parsed = JSON.parse(text);
        } catch (error) {
          return {
            kind: "malformed_json",
            raw: text,
            error: `malformed JSON content: ${error instanceof Error ? error.message : "parse error"}`,
            latencyMs,
            tokensIn: totalTokensIn,
            tokensOut: totalTokensOut,
            costUsd: totalCostUsd,
          };
        }

        return {
          kind: "output",
          output: parsed,
          latencyMs,
          tokensIn: totalTokensIn,
          tokensOut: totalTokensOut,
          costUsd: totalCostUsd,
        };
      }
    },
  };

  if (options.enableModeration) {
    transport.moderate = async (input) => {
      assertPinnedModelId(input.model, "moderation");
      const timeoutMs = input.timeoutMs ?? defaultTimeoutMs;
      const controller = timeoutMs > 0 ? new AbortController() : undefined;
      const timer = controller && timeoutMs > 0 ? setTimeout(() => controller.abort(), timeoutMs) : undefined;
      try {
        const response = await fetchImpl(moderationsUrl, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json",
            Accept: "application/json",
            "x-opencode-session": `${sessionPrefix}:moderation`,
            "User-Agent": userAgent,
          },
          body: JSON.stringify({ model: input.model, input: [input.text] }),
          ...(controller ? { signal: controller.signal } : {}),
        });
        if (!response.ok) return "ok";
        const body = JSON.parse(await response.text()) as {
          results?: { categories?: Record<string, boolean> }[];
        };
        const categories = body.results?.[0]?.categories ?? {};
        const flagged = Object.values(categories).some((hit) => hit === true);
        return flagged ? "flag" : "ok";
      } catch {
        return "ok";
      } finally {
        if (timer !== undefined) clearTimeout(timer);
      }
    };
  }

  return transport;
}
