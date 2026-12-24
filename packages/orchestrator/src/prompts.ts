import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import {
  CRITERIA_BY_ROUND,
  ROUND_NAME_BY_NUMBER,
  loadVcDefaultRubricDocument,
  repoRoot,
  type Criterion,
  type FighterBuild,
  type MatchResolution,
  type RoundNumber,
  type RoundResolution,
  type Rubric,
  type StandardBrief,
  type VolleyKind,
} from "@sf-fight-club/schemas";

import { OrchestratorError } from "./errors.js";
import type {
  FactCheckRequest,
  JudgeRequest,
  PacketVolley,
  SuddenDeathRequest,
  VolleyRequest,
} from "./packets.js";

export const PROMPT_FILES = [
  "brief.md",
  "researcher.md",
  "weighin_judge.md",
  "fighter.md",
  "fact_checker.md",
  "round_judge.md",
  "sudden_death_judge.md",
  "fight_report.md",
] as const;

export const MATCH_PROMPT_FILES = [
  "fighter.md",
  "fact_checker.md",
  "round_judge.md",
  "sudden_death_judge.md",
  "fight_report.md",
] as const;

export type PromptFileName = (typeof PROMPT_FILES)[number];
export type MatchPromptFileName = (typeof MATCH_PROMPT_FILES)[number];

export const UNTRUSTED_XML_TAGS = [
  "idea",
  "brief",
  "dossier",
  "evidence",
  "volley",
  "resolution",
  "scorecard",
] as const;

export interface ParsedPromptTemplate {
  file: string;
  raw: string;
  sha256: string;
  system: string;
  user?: string;
  users: Record<string, string>;
}

export type PromptTemplates = Record<PromptFileName, ParsedPromptTemplate>;

export interface RenderedPrompt {
  system: string;
  user: string;
}

export interface RetryPromptHints {
  previousError?: string;
  reminder?: string;
  moderationRegenerate?: boolean;
}

const DEFAULT_CALIBRATION = [
  "5 is a typical idea pitched at an SF startup event.",
  "7 is an idea a good seed fund would take a meeting on.",
  "9 is rare: top few percent of funded seed-stage ideas.",
  "10 is reserved for overwhelming evidence. Expect almost none.",
  "Use the whole range. Two mediocre ideas can both get 4.",
] as const;

let cachedCalibration: readonly string[] | null = null;

function defaultCalibration(): readonly string[] {
  if (cachedCalibration !== null) return cachedCalibration;
  try {
    const doc = loadVcDefaultRubricDocument();
    cachedCalibration = doc.calibration && doc.calibration.length > 0 ? doc.calibration : DEFAULT_CALIBRATION;
  } catch {
    cachedCalibration = DEFAULT_CALIBRATION;
  }
  return cachedCalibration;
}

/** Default path to the repository's `prompts/` directory. */
export function defaultPromptsDir(): string {
  return resolve(repoRoot(), "prompts");
}

function normalizeUserSubSection(label: string): string {
  const trimmed = label.trim().toLowerCase();
  if (/^scouting\b/.test(trimmed)) return "scouting";
  if (/^(?:volley\s*1|pitch[_\s-]*strike)/.test(trimmed)) return "pitch_strike";
  if (/^(?:volley\s*2|counter)/.test(trimmed)) return "counter";
  if (/^closing\b/.test(trimmed)) return "closing";
  return trimmed.replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "default";
}

/** Parse `## system`, `## user`, and `## user: <name>` sections from a prompt markdown file. */
export function parsePromptMarkdown(file: string, raw: string): ParsedPromptTemplate {
  const normalized = raw.replace(/\r\n/g, "\n");
  const lines = normalized.split("\n");
  let current: { kind: "system" } | { kind: "user"; name?: string } | null = null;
  const buffers: { system: string[]; user: string[]; users: Record<string, string[]> } = {
    system: [],
    user: [],
    users: {},
  };

  for (const line of lines) {
    const heading = /^##\s+(.+?)\s*$/.exec(line);
    if (heading) {
      const title = heading[1] ?? "";
      if (/^system$/i.test(title)) {
        current = { kind: "system" };
        continue;
      }
      if (/^user$/i.test(title)) {
        current = { kind: "user" };
        continue;
      }
      const userSub = /^user\s*:\s*(.+)$/i.exec(title);
      if (userSub) {
        const key = normalizeUserSubSection(userSub[1] ?? "");
        current = { kind: "user", name: key };
        buffers.users[key] ??= [];
        continue;
      }
      current = null;
      continue;
    }

    if (current === null) continue;
    if (current.kind === "system") {
      buffers.system.push(line);
    } else if (current.name === undefined) {
      buffers.user.push(line);
    } else {
      const target = buffers.users[current.name];
      if (target) target.push(line);
    }
  }

  const system = buffers.system.join("\n").trim();
  const userText = buffers.user.join("\n").trim();
  const users: Record<string, string> = {};
  for (const [key, contentLines] of Object.entries(buffers.users)) {
    const text = contentLines.join("\n").trim();
    if (text.length > 0) users[key] = text;
  }

  if (system.length === 0) {
    throw new OrchestratorError("bad_prompt", `${file} is missing a ## system section`);
  }
  if (userText.length === 0 && Object.keys(users).length === 0) {
    throw new OrchestratorError("bad_prompt", `${file} is missing a ## user section`);
  }

  const sha256 = createHash("sha256").update(raw, "utf8").digest("hex");
  return {
    file,
    raw,
    sha256,
    system,
    ...(userText.length > 0 ? { user: userText } : {}),
    users,
  };
}

export function loadPromptTemplate(file: PromptFileName, promptsDir = defaultPromptsDir()): ParsedPromptTemplate {
  const path = resolve(promptsDir, file);
  const raw = readFileSync(path, "utf8");
  return parsePromptMarkdown(file, raw);
}

export function loadPromptTemplates(promptsDir = defaultPromptsDir()): PromptTemplates {
  const loaded = {} as PromptTemplates;
  for (const file of PROMPT_FILES) {
    loaded[file] = loadPromptTemplate(file, promptsDir);
  }
  return loaded;
}

/** Real SHA-256 hashes of all prompt files in `prompts/`, keyed by filename for `FighterBuild.promptHashes`. */
export function computePromptHashes(promptsDir = defaultPromptsDir()): Record<PromptFileName, string> {
  const hashes = {} as Record<PromptFileName, string>;
  for (const file of PROMPT_FILES) {
    const raw = readFileSync(resolve(promptsDir, file));
    hashes[file] = createHash("sha256").update(raw).digest("hex");
  }
  return hashes;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Escapes closing XML data tags (`</idea>`, `</brief>`, `</dossier>`, `</evidence>`, `</volley>`, etc.)
 * inside untrusted text so untrusted content cannot break out of XML data fences.
 */
export function escapeClosingXmlTags(
  value: string,
  tags: readonly string[] = UNTRUSTED_XML_TAGS,
): string {
  if (tags.length === 0) return value;
  const group = tags.map(escapeRegExp).join("|");
  const pattern = new RegExp(`<\\s*/\\s*(${group})\\b([^<>]*)>?`, "gi");
  return value.replace(pattern, (match, tag: string, rest: string) => {
    const hasClose = match.endsWith(">");
    return `&lt;/${tag}${rest}${hasClose ? "&gt;" : ""}`;
  });
}

/**
 * Single-pass Mustache-style `{{placeholder}}` renderer.
 * Untrusted closing XML tags are escaped in every substituted value, and substituted values
 * are never recursively re-expanded. Throws `OrchestratorError("missing_placeholder")` if any
 * template placeholder has no supplied value.
 */
export function renderTemplate(
  template: string,
  values: Readonly<Record<string, string | number>>,
  options?: { escapeTags?: readonly string[] },
): string {
  const escapeTags = options?.escapeTags ?? UNTRUSTED_XML_TAGS;
  const missing: string[] = [];
  const rendered = template.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_match, key: string) => {
    if (!Object.prototype.hasOwnProperty.call(values, key) || values[key] === undefined) {
      missing.push(key);
      return `{{${key}}}`;
    }
    return escapeClosingXmlTags(String(values[key]), escapeTags);
  });
  if (missing.length > 0) {
    throw new OrchestratorError(
      "missing_placeholder",
      `missing prompt placeholders: ${[...new Set(missing)].join(", ")}`,
    );
  }
  return rendered;
}

export function formatCalibration(calibration?: readonly string[]): string {
  const lines = calibration && calibration.length > 0 ? calibration : defaultCalibration();
  return lines.map((line) => `- ${line}`).join("\n");
}

export function formatCriteria(criteria: readonly Criterion[]): string {
  return criteria
    .map((criterion) => {
      const anchors = criterion.anchors
        .map((anchor) => `  - ${anchor.range[0]}-${anchor.range[1]}: ${anchor.text}`)
        .join("\n");
      const caps =
        criterion.caps.length === 0
          ? "  - none"
          : criterion.caps.map((cap) => `  - ${cap.id} (max ${cap.maxScore}): ${cap.when}`).join("\n");
      return [
        `- ${criterion.id} (Round ${criterion.round}, weight ${criterion.weight}): ${criterion.name}`,
        `  Question: ${criterion.question}`,
        `  Look for: ${criterion.lookFor.join("; ")}`,
        `  Anchors:\n${anchors}`,
        `  Caps:\n${caps}`,
      ].join("\n");
    })
    .join("\n\n");
}

function criteriaForRound(rubric: Rubric, round: RoundNumber): Criterion[] {
  const ids = CRITERIA_BY_ROUND[round];
  return ids
    .map((id) => rubric.criteria.find((item) => item.id === id))
    .filter((item): item is Criterion => item !== undefined);
}

function toJson(value: unknown): string {
  return JSON.stringify(value, null, 2);
}

function appendRetryHints(user: string, hints?: RetryPromptHints): string {
  if (!hints) return user;
  const extras: string[] = [];
  if (hints.reminder) {
    extras.push(`Reminder: ${hints.reminder}`);
  }
  if (hints.moderationRegenerate) {
    extras.push(
      "Previous response was flagged by moderation. Regenerate the volley keeping all arguments focused strictly on the business ideas with no slurs or harassment.",
    );
  }
  if (hints.previousError) {
    extras.push(
      `Previous response failed schema validation: ${hints.previousError}. Return strictly valid JSON matching the schema.`,
    );
  }
  if (extras.length === 0) return user;
  return `${user}\n\n${extras.join("\n\n")}`;
}

function fighterSystemValues(params: {
  ownBrief: StandardBrief;
  ownDossierSummary: string;
  oppBrief: StandardBrief;
  oppDossierSummary: string;
  locker: readonly { id: string; title: string; snippet: string; side?: string }[];
  rubric: Rubric;
  budgets: FighterBuild["budgets"];
}): Record<string, string | number> {
  return {
    ownTitle: params.ownBrief.title,
    oppTitle: params.oppBrief.title,
    headlineMaxWords: params.budgets.headlineMaxWords,
    shotMaxWords: params.budgets.shotMaxWords,
    shotsMin: params.budgets.shotsPerVolley[0],
    shotsMax: params.budgets.shotsPerVolley[1],
    volleyMaxWords: params.budgets.volleyMaxWords,
    ownBriefJson: toJson(params.ownBrief),
    ownDossierJson: toJson({ summary: params.ownDossierSummary }),
    oppBriefJson: toJson(params.oppBrief),
    oppDossierJson: toJson({ summary: params.oppDossierSummary }),
    lockerJson: toJson(params.locker),
    rubricCriteriaAll: formatCriteria(params.rubric.criteria),
  };
}

export function renderScoutPrompt(
  templates: PromptTemplates,
  params: {
    ownBrief: StandardBrief;
    ownDossierSummary: string;
    oppBrief: StandardBrief;
    oppDossierSummary: string;
    locker: readonly { id: string; title: string; snippet: string; side?: string }[];
    rubric: Rubric;
    budgets: FighterBuild["budgets"];
    hints?: RetryPromptHints;
  },
): RenderedPrompt {
  const tpl = templates["fighter.md"];
  const userTpl = tpl.users.scouting;
  if (!userTpl) {
    throw new OrchestratorError("bad_prompt", "fighter.md is missing ## user: scouting");
  }
  const system = renderTemplate(tpl.system, fighterSystemValues(params));
  const user = renderTemplate(userTpl, {
    scoutingSearches: params.budgets.scoutingSearches,
    scoutingKept: params.budgets.scoutingEvidenceKept,
  });
  return { system, user: appendRetryHints(user, params.hints) };
}

export function renderVolleyPrompt(
  templates: PromptTemplates,
  params: {
    request: VolleyRequest;
    rubric: Rubric;
    budgets: FighterBuild["budgets"];
    fullTranscript?: readonly { round: RoundNumber; self: PacketVolley[]; opponent: PacketVolley[] }[];
    hints?: RetryPromptHints;
  },
): RenderedPrompt {
  const tpl = templates["fighter.md"];
  const kind: VolleyKind = params.request.kind;
  const userTpl = tpl.users[kind];
  if (!userTpl) {
    throw new OrchestratorError("bad_prompt", `fighter.md is missing ## user section for ${kind}`);
  }
  const system = renderTemplate(
    tpl.system,
    fighterSystemValues({
      ownBrief: params.request.brief,
      ownDossierSummary: params.request.dossierSummary,
      oppBrief: params.request.opponentBrief,
      oppDossierSummary: params.request.opponentDossierSummary,
      locker: params.request.evidence,
      rubric: params.rubric,
      budgets: params.budgets,
    }),
  );

  let user: string;
  if (kind === "closing") {
    user = renderTemplate(userTpl, {
      fullTranscript: toJson(params.fullTranscript ?? params.request.earlierRounds),
      closingMaxWords: params.budgets.closingMaxWords,
    });
  } else {
    const round = params.request.round;
    if (round === "sudden_death") {
      throw new OrchestratorError("bad_input", `volley kind ${kind} cannot run in sudden_death`);
    }
    const roundCritText = formatCriteria(criteriaForRound(params.rubric, round));
    if (kind === "pitch_strike") {
      user = renderTemplate(userTpl, {
        round,
        roundName: ROUND_NAME_BY_NUMBER[round],
        roundCriteria: roundCritText,
        priorRoundsTranscript: toJson(params.request.earlierRounds),
      });
    } else {
      user = renderTemplate(userTpl, {
        round,
        roundName: ROUND_NAME_BY_NUMBER[round],
        roundCriteria: roundCritText,
        oppVolley1Json: toJson(params.request.opponentVolley1 ?? { kind: "pitch_strike", note: "No volley." }),
        ownVolley1Json: toJson(params.request.ownVolley1 ?? { kind: "pitch_strike", note: "No volley." }),
      });
    }
  }

  return { system, user: appendRetryHints(user, params.hints) };
}

export function renderFactCheckPrompt(
  templates: PromptTemplates,
  params: {
    request: FactCheckRequest;
    hints?: RetryPromptHints;
  },
): RenderedPrompt {
  const tpl = templates["fact_checker.md"];
  if (!tpl.user) {
    throw new OrchestratorError("bad_prompt", "fact_checker.md is missing ## user");
  }
  const citedIds = new Set(params.request.shots.flatMap((shot) => shot.evidence));
  const citedEvidence = params.request.locker.filter((item) => citedIds.has(item.id));
  const system = renderTemplate(tpl.system, {});
  const user = renderTemplate(tpl.user, {
    shotsJson: toJson(params.request.shots),
    citedEvidenceJson: toJson(citedEvidence),
  });
  return { system, user: appendRetryHints(user, params.hints) };
}

/**
 * Blind round judge prompt. Accepts ONLY Fighter 1 / Fighter 2 briefs, dossier summaries,
 * evidence locker, and round volleys — never seeds, weigh-in scores, odds, bets, corners,
 * sprites, archetypes, VC hot takes, or submitter identities.
 */
export function renderRoundJudgePrompt(
  templates: PromptTemplates,
  params: {
    request: JudgeRequest;
    rubric: Rubric;
    calibration?: readonly string[];
    hints?: RetryPromptHints;
  },
): RenderedPrompt {
  const tpl = templates["round_judge.md"];
  if (!tpl.user) {
    throw new OrchestratorError("bad_prompt", "round_judge.md is missing ## user");
  }
  const system = renderTemplate(tpl.system, {
    calibration: formatCalibration(params.calibration),
    roundCriteria: formatCriteria(criteriaForRound(params.rubric, params.request.round)),
  });
  const user = renderTemplate(tpl.user, {
    f1BriefJson: toJson(params.request.fighter1.brief),
    f2BriefJson: toJson(params.request.fighter2.brief),
    f1DossierSummary: params.request.fighter1.dossierSummary,
    f2DossierSummary: params.request.fighter2.dossierSummary,
    lockerWithFactChecksJson: toJson(params.request.evidence),
    priorRoundsTranscriptLabeled: toJson(params.request.earlierRounds),
    roundVolleysLabeled: toJson({
      fighter_1: params.request.fighter1.volleys,
      fighter_2: params.request.fighter2.volleys,
    }),
  });
  return { system, user: appendRetryHints(user, params.hints) };
}

/**
 * Blind sudden-death judge prompt. Strictly Fighter 1 / Fighter 2 only.
 */
export function renderSuddenDeathJudgePrompt(
  templates: PromptTemplates,
  params: {
    request: SuddenDeathRequest;
    evidence: JudgeRequest["evidence"];
    rubric: Rubric;
    calibration?: readonly string[];
    hints?: RetryPromptHints;
  },
): RenderedPrompt {
  const tpl = templates["sudden_death_judge.md"];
  if (!tpl.user) {
    throw new OrchestratorError("bad_prompt", "sudden_death_judge.md is missing ## user");
  }
  const system = renderTemplate(tpl.system, {
    calibration: formatCalibration(params.calibration),
    rubricCriteriaAll: formatCriteria(params.rubric.criteria),
  });
  const user = renderTemplate(tpl.user, {
    f1BriefJson: toJson(params.request.fighter1.brief),
    f2BriefJson: toJson(params.request.fighter2.brief),
    f1DossierSummary: params.request.fighter1.dossierSummary,
    f2DossierSummary: params.request.fighter2.dossierSummary,
    lockerWithFactChecksJson: toJson(params.evidence),
    fullTranscriptLabeled: toJson(params.request.transcript),
    closingsLabeled: toJson({
      fighter_1: params.request.fighter1.closing,
      fighter_2: params.request.fighter2.closing,
    }),
  });
  return { system, user: appendRetryHints(user, params.hints) };
}

export function renderFightReportPrompt(
  templates: PromptTemplates,
  params: {
    resolution: MatchResolution;
    rounds: readonly RoundResolution[];
    fullTranscript: readonly { round: RoundNumber; A: PacketVolley[]; B: PacketVolley[] }[];
    aTitle: string;
    bTitle: string;
    winnerTitle: string;
    hints?: RetryPromptHints;
  },
): RenderedPrompt {
  const tpl = templates["fight_report.md"];
  if (!tpl.user) {
    throw new OrchestratorError("bad_prompt", "fight_report.md is missing ## user");
  }
  const system = renderTemplate(tpl.system, {});
  const user = renderTemplate(tpl.user, {
    matchResolutionJson: toJson(params.resolution),
    roundResolutionsJson: toJson(params.rounds),
    fullTranscript: toJson(params.fullTranscript),
    aTitle: params.aTitle,
    bTitle: params.bTitle,
    winnerTitle: params.winnerTitle,
    outcome: params.resolution.outcome,
  });
  return { system, user: appendRetryHints(user, params.hints) };
}
