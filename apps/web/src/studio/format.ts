import type { CriterionId } from "@sf-fight-club/schemas";
import type { FilmShot } from "../data/demo-bundle.js";
import type { Assessment, Exhibit, Side, Stage } from "./ballots.js";
import type { Recording } from "./recording.js";

export const scenes = [
  "film", "hook", "pitchA", "pitchB", "opening",
  "attack1", "counter1", "attack2", "counter2", "attack3", "counter3",
  "questions", "final", "panel", "verdict", "rescue", "wrap",
] as const;
export type Scene = typeof scenes[number];
export const sceneTitle: Record<Scene, string> = {
  film: "Opening film", hook: "Tonight’s story", pitchA: "First pitch", pitchB: "Second pitch",
  opening: "First impressions", attack1: "Market", counter1: "Market reply", attack2: "Moat",
  counter2: "Moat reply", attack3: "Execution", counter3: "Execution reply", questions: "Cross-examination",
  final: "Final call", panel: "Panel reveal", verdict: "Blind verdict", rescue: "Save the runner-up", wrap: "After the bell",
};
export function stageOf(scene: Scene): Stage {
  if (["film", "hook", "pitchA", "pitchB"].includes(scene)) return "waiting";
  if (scene.startsWith("attack") || scene.startsWith("counter") || scene === "questions") return "floor";
  return scene as Stage;
}
export const stepOf = (scene: Scene) => scenes.indexOf(scene);
export const corner = (side: Side) => side === "A" ? 0 : 1;
export const opposite = (side: Side) => side === "A" ? "B" : "A";
export const rounds = ["The market", "The moat", "Execution"] as const;
export const criteria: Record<CriterionId, string> = {
  problem: "Urgency", wtp: "Willingness to pay", market: "Market size", differentiation: "Difference",
  moat: "Defensibility", timing: "Timing", gtm: "Reaching buyers", feasibility: "Feasibility", scale: "Scale",
};
export const briefVoice = {
  questions: "Now it’s your turn. What did they just ask you to believe? Pick a claim. Make them prove it.",
  wrap: "That’s the bell. One judge still hasn’t voted. Go find a customer and ask them. Would you pay?",
  opening: "First impressions. Pick a corner and tell us what could change your mind.",
  final: "Last call. Stand by your pick, switch sides, or walk away.",
  panel: "The panel has spoken. Let’s open the judges’ scorecards.",
} as const;

export interface Exchange {
  shot: FilmShot;
  line: string;
  audio?: string;
}
export interface Chapter {
  title: string;
  question: string;
  turns: Exchange[];
}
export interface Episode {
  id: string;
  title: string;
  issue: string;
  hook: string;
  audio?: string;
  ending?: { verdict: string; rescue: string };
  names: [string, string];
  briefs: [string, string];
  questions?: [string, string];
  challenge?: [string, string];
  pitches: [string, string];
  chapters: Chapter[];
  takeaway: string;
  rescue: string;
  test: string;
  record: Recording;
}

export function checkFor(episode: Episode): { item: Exhibit; model: Assessment } | null {
  if (!episode.challenge) return null;
  const [shotId, evidenceId] = episode.challenge;
  const shot = episode.record.film.shots.find((s) => s.id === shotId);
  const source = episode.record.film.evidence.find((s) => s.id === evidenceId);
  const check = shot?.factCheck?.perEvidence.find((f) => f.evidenceId === evidenceId);
  if (!shot?.evidence.includes(evidenceId) || !source || !check) return null;
  return {
    item: { shotId, evidenceId, claim: shot.claim, excerpt: source.snippet, source: new URL(source.url).hostname },
    model: { verdict: check.verdict, note: check.note },
  };
}

export function beatOf(episode: Episode, scene: Scene) {
  const isDebate = scene.startsWith("attack") || scene.startsWith("counter");
  const index = isDebate ? Number(scene.at(-1)) - 1 : -1;
  const chapter = episode.chapters[index];
  const reply = scene.startsWith("counter");
  const turn = chapter?.turns[reply ? 1 : 0];
  const side = scene === "pitchA" ? "A" : scene === "pitchB" ? "B" : turn?.shot.fighter;
  let line = "";
  let audio: string | undefined;
  if (scene === "hook") {
    line = episode.hook;
    audio = episode.audio;
  } else if (turn) {
    line = turn.line;
    audio = turn.audio;
  } else if (side) {
    line = episode.pitches[corner(side)];
    audio = episode.audio && episode.audio + "-" + side;
  } else if (scene === "opening" || scene === "final" || scene === "panel") {
    line = briefVoice[scene];
    audio = scene;
  } else if (episode.ending && (scene === "questions" || scene === "wrap")) {
    line = briefVoice[scene];
    audio = scene === "questions" ? "floor" : scene;
  } else if (episode.ending && (scene === "verdict" || scene === "rescue")) {
    line = episode.ending[scene];
    audio = episode.audio + "-" + scene;
  }
  return { chapter, turn, index, reply, side, line, audio };
}
export function score(value: number) {
  return Number(value.toFixed(2)).toString();
}
export function leadingCriterion({ film }: Recording) {
  return [...film.rounds.flatMap((r) => r.criteria)].sort((x, y) => {
    const distance = (c: typeof x) => c.weight * Math.abs(c.scores.A.final - c.scores.B.final);
    return distance(y) - distance(x);
  })[0]!;
}
export function outcomeText(gap: number, names: [string, string]) {
  return Math.abs(gap) < 1e-7 ? "Even" : names[gap > 0 ? 0 : 1] + " +" + score(Math.abs(gap));
}
export function winnerLabel(result: Recording["resolution"]) {
  if (result.outcome === "KO") return result.perfect ? "Perfect knockout" : "Knockout";
  if (result.outcome === "SUDDEN_DEATH") return "Sudden death";
  return result.decisionType === "unanimous" ? "Unanimous decision" : "Decision";
}
