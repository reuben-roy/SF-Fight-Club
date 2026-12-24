export { DEMO_ENTRANTS, makeFighterInput } from "./demo/entrants.js";
export type { DemoEntrant } from "./demo/entrants.js";
export { DEMO_AT_DEFAULT, DEMO_SEED, runDemoTournament } from "./demo/runner.js";
export type { DemoMatchResult, DemoTournament, RunDemoTournamentInput } from "./demo/runner.js";
export {
  dermaVsCurbTape,
  dermaVsLoopTape,
  finalTape,
  flakeVsCurbTape,
  permitVsTabTape,
  tabVsPaperTape,
} from "./demo/tapes.js";
export { OrchestratorError, StepFailed } from "./errors.js";
export { mergeFactChecks } from "./factcheck.js";
export { guardPacket } from "./guard.js";
export { createFixturePlayer, parseFixtureTape } from "./fixtures.js";
export type { FixtureAttempt, FixturePlayer, FixtureStep, FixtureTape } from "./fixtures.js";
export { buildHash, canonicalJson } from "./hash.js";
export {
  INVESTOR_ROSTER,
  runInvestorPanel,
  runSharkRebuttal,
  selectSpotlightSharks,
} from "./investors.js";
export type {
  InvestorFighterBrief,
  InvestorPanelResult,
  RunInvestorPanelInput,
  RunSharkRebuttalInput,
  SharkRebuttalResult,
} from "./investors.js";
export { closingScope, shotId, stepKey, volleyScope } from "./keys.js";
export { liveBuildHash, runLiveMatch, scoutingOutputSchema } from "./live.js";
export type { RunLiveMatchInput, SleepFn } from "./live.js";
export {
  OPENCODE_GO_API_BASE,
  OPENCODE_GO_MODELS,
  assertPinnedBuildModels,
  assertPinnedModelId,
  createOpenCodeTransport,
  estimateCostUsd,
  resolveModelApi,
} from "./opencode.js";
export type {
  ClockMs,
  FetchLike,
  HttpResponseLike,
  LiveTransport,
  ModelPricing,
  OpenCodeChatCompletionPayload,
  OpenCodeChatMessage,
  OpenCodeChatToolCall,
  OpenCodeChatToolDefinition,
  OpenCodeModelApi,
  OpenCodeResponsesInputItem,
  OpenCodeResponsesPayload,
  OpenCodeResponsesToolDefinition,
  OpenCodeTransportOptions,
  ToolCallInvocation,
  ToolDefinition,
  ToolExecutor,
  TransportCallRequest,
  TransportCallResult,
} from "./opencode.js";
export {
  FETCH_PAGE_SNIPPET_TOOL,
  HN_ALGOLIA_SEARCH_URL,
  LOOKUP_EVIDENCE_TOOL,
  RESEARCH_TOOL_DEFINITIONS,
  SEARCH_HN_TOOL,
  createResearchToolkit,
  fetchPageSnippet,
  isBlockedPublicUrl,
  lookupEvidence,
  searchHn,
  stripHtmlToText,
} from "./tools.js";
export type {
  EvidenceLookupResult,
  HnSearchHit,
  HnSearchResult,
  PageSnippetResult,
  ResearchToolkitOptions,
} from "./tools.js";
export {
  MATCH_PROMPT_FILES,
  PROMPT_FILES,
  UNTRUSTED_XML_TAGS,
  computePromptHashes,
  defaultPromptsDir,
  escapeClosingXmlTags,
  formatCalibration,
  formatCriteria,
  loadPromptTemplate,
  loadPromptTemplates,
  parsePromptMarkdown,
  renderFactCheckPrompt,
  renderFightReportPrompt,
  renderRoundJudgePrompt,
  renderScoutPrompt,
  renderSuddenDeathJudgePrompt,
  renderTemplate,
  renderVolleyPrompt,
} from "./prompts.js";
export type {
  MatchPromptFileName,
  ParsedPromptTemplate,
  PromptFileName,
  PromptTemplates,
  RenderedPrompt,
  RetryPromptHints,
} from "./prompts.js";
export { markComplete, redirect, toPublicMatch } from "./public.js";
export { randomFighter1, runMatch } from "./run.js";
export { permitVsFogcastTape, suddenDeathTape, withStep } from "./tapes.js";
export { truncateAtCap, wordCount } from "./text.js";
export type { FighterInput, LlmCall, MatchRun, OrchestratorWarning, PublicFighter, PublicMatch, RunMatchInput } from "./types.js";
export { blindText, castIdentityTerms, scoringDossier } from "./blind.js";
export { sourceKind } from "./research.js";
