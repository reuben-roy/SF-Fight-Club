import { z } from "zod";
import { opinion, review, pollStats, predictions } from "./ballots.js";
import { compareCards } from "./audit.js";
import { type Episode, type Scene, scenes, stageOf, stepOf } from "./format.js";
import { type Member, type Phase, type Ballot, type HostView, type Prompt, type Room, panel, member, points, prompt, room, tally, majority, side, floorQuestion } from "./ballots.js";

export const modes = ["Full cast", "I’ll host", "Silent"] as const;
export type Mode = typeof modes[number];
const take = z.strictObject({
  episodeId: z.string(),
  matchId: z.string(),
  info: prompt,
  mode: z.enum(modes),
  scene: z.enum(scenes),
  furthest: z.enum(scenes),
  people: z.array(member),
  room: room.optional(),
  promoted: floorQuestion.optional(),
  pivot: z.string().max(300),
  openedAt: z.number(),
  reachedAt: z.record(z.string(), z.number()),
  receipts: z.array(z.string()),
  interviews: z.number().int().nonnegative(),
  questions: z.array(floorQuestion),
  review: review.optional(),
  marks: z.array(opinion).default([]),
  checkDismissed: z.boolean().default(false),
});
export type Take = z.infer<typeof take>;
export function start(episode: Episode, info: Prompt, mode: Mode, room?: Room, film = true): Take {
  const now = Date.now();
  const scene = film ? "film" : "hook";
  return {
    episodeId: episode.id, matchId: episode.record.matchId, info, mode, scene, furthest: scene, people: panel(info), room,
    pivot: "", openedAt: now, reachedAt: { [scene]: now }, receipts: [], interviews: 0, questions: [], marks: [], checkDismissed: false,
  };
}
export const sessionKey = "fight-night/session-1";
export const invitationKey = "fight-night/invites";
export function recover(lineup: Episode[]) {
  try {
    const data = take.parse(JSON.parse(sessionStorage.getItem(sessionKey) || "null"));
    const episode = lineup.find((e) => e.id === data.episodeId && e.record.matchId === data.matchId);
    if (episode && stepOf(data.scene) <= stepOf(data.furthest) &&
        episode.names.every((name, i) => name === data.info.fighters[i])) return data;
  } catch { /* Old or closed sessions start in the lobby. */ }
  return null;
}
export function remember(data: Take | null) {
  try {
    if (data) sessionStorage.setItem(sessionKey, JSON.stringify(data));
    else sessionStorage.removeItem(sessionKey);
    return true;
  } catch { return false; }
}

export function castLocal(current: Take, name: string, phase: Phase, vote: Ballot): Take {
  if (current.scene !== current.furthest || current.scene !== phase) return current;
  return { ...current, people: current.people.map((p) => p.name === name && !p[phase] ? { ...p, [phase]: vote } : p) };
}

export function canMove(current: Take, view: HostView | null) {
  const phase = current.scene;
  const check = view?.review ?? current.review;
  if (phase === "questions" && check && !check.result) return false;
  if (phase !== current.furthest || (phase !== "opening" && phase !== "final")) return true;
  if (current.room) return Boolean(view && view.stage === phase && view.seats.length && view.seats.every((seat) => seat[phase]));
  return current.people.filter((m) => m.role !== "audience").every((m) => m[phase]);
}
export function move(current: Take, next: Scene, view: HostView | null, now: number): Take {
  const fresh = stepOf(next) > stepOf(current.furthest);
  if (fresh && (stepOf(next) !== stepOf(current.scene) + 1 || !canMove(current, view))) return current;
  return {
    ...current, scene: next, furthest: fresh ? next : current.furthest,
    reachedAt: fresh ? { ...current.reachedAt, [next]: now } : current.reachedAt,
    promoted: next === "questions" || next === "rescue" ? current.promoted : undefined,
    questions: view?.questions.filter((q) => q.approved) ?? current.questions,
  };
}

export function withResponse(current: Take, data: HostView) {
  const people = ["panel", "verdict", "rescue", "wrap"].includes(data.stage) ? data.members : current.people;
  return { ...current, people, review: data.review ?? current.review, questions: data.questions.filter((q) => q.approved) };
}
export function resumeOnDevice(current: Take): Take {
  const missing = current.people.filter((p) => p.role !== "audience");
  const opened = stepOf(current.furthest) >= stepOf("panel");
  const mustVote = !opened && missing.some((p) => !p.opening) && stepOf(current.furthest) >= stepOf("opening");
  const scene = mustVote ? "opening" : current.scene;
  return { ...current, room: undefined, scene, furthest: mustVote ? "opening" : current.furthest,
    review: current.review?.result ? current.review : undefined };
}

const count = z.number().int().nonnegative();
const engagement = z.object({
  opening: count, returned: count, switched: count, final: count,
  panelSwitches: count, panelCalls: count, questions: count, inspections: count,
  panelPredictions: count.optional(), differentPredictions: count.optional(),
  sourceVotes: count, sourceMatches: count, panelVerdict: z.enum(["matched","opposed","pass","split"]),
});
export function participation(data: Take, winner: z.infer<typeof side>): z.infer<typeof engagement> {
  const guests = data.people.filter((p) => p.role !== "audience");
  const crowd = data.people.filter((p) => p.role === "audience");
  const opening = crowd.filter((p) => p.opening);
  const final = tally(crowd,"final");
  const panel = tally(guests,"final");
  const game = predictions(guests);
  const pick = majority(panel);
  const poll = data.review?.result;
  const checks = poll ? [...poll.judges,...poll.audience] : [];
  return {
    opening: opening.length, returned: opening.filter((p) => p.final).length, switched: final.switched, final: final.total,
    panelSwitches: panel.switched, panelCalls: panel.total,
    panelPredictions: game.A+game.B, differentPredictions:game.different,
    questions: data.questions.filter((q) => q.approved && !q.rescue).length,
    inspections: data.receipts.length, sourceVotes: checks.length,
    sourceMatches: checks.filter((v) => v === poll?.model.verdict).length,
    panelVerdict: pick === "pass" || pick === "split" ? pick : pick === winner ? "matched" : "opposed",
  };
}
const savedResult = z.object({
  id: z.string(), name: z.string(), winner: side, at: z.number(),
  engagement: engagement.optional(),
  calls: z.array(z.object({ name: z.string(), role: z.enum(["guest","host"]), points: z.number() })),
});
export type Result = z.infer<typeof savedResult>;
const resultsKey = "fight-night/history-1";
export function results(): Result[] {
  try { return z.array(savedResult).parse(JSON.parse(localStorage.getItem(resultsKey) || "[]")); }
  catch { return []; }
}
export function keepResult(episode: Episode, current: Take) {
  const history = results();
  if (stepOf(current.furthest) < stepOf("verdict") || history.some((r) => r.id === current.matchId)) return history;
  const winner = episode.record.resolution.winner;
  const row: Result = {
    id: current.matchId, name: episode.title, winner, at: current.openedAt,
    engagement: participation(current,winner),
    calls: current.people.flatMap((p) => p.role === "audience" ? [] : [{ role: p.role, name: p.name, points: points(p.final, winner) }]),
  };
  const next = [...history, row].slice(-100);
  try { localStorage.setItem(resultsKey, JSON.stringify(next)); } catch { /* No persistent storage. */ }
  return next;
}
export function clearResults() {
  try { localStorage.removeItem(resultsKey); } catch { /* Session still works. */ }
}
export function standings(history: Result[]) {
  const people = new Map<string, { name: string; bouts: number; points: number }>();
  for (const result of history) for (const call of result.calls) {
    const key = call.name.toLowerCase();
    const person = people.get(key) ?? { name: call.name, bouts: 0, points: 0 };
    person.bouts++;
    person.points += call.points;
    people.set(key, person);
  }
  return [...people.values()].sort((a,b) => b.points - a.points || a.name.localeCompare(b.name));
}

export function recap(episode: Episode, data: Take) {
  if (stageOf(data.furthest) !== "wrap") throw new Error("Finish this show before exporting.");
  const named = data.people.filter((p) => p.role !== "audience");
  const audience = data.people.filter((p) => p.role === "audience");
  const total = tally(named, "final");
  const crowd = tally(audience, "final");
  const result = episode.record.resolution;
  const both = audience.filter((p) => p.opening && p.final);
  const host = named.find((p) => p.role === "host")!;
  const hostScore = points(host.final, result.winner);
  return {
    title: episode.title, matchId: data.matchId, recorded: episode.record.date, hosted: new Date(data.openedAt).toISOString(),
    contenders: episode.names, verdict: result.winner, gap: result.delta, gapByOrder: result.deltaByOrder, stability: result.stability,
    buildHash: episode.record.buildHash, research: episode.record.research, panel: named.map((person) => ({
      ...person, points: points(person.final, result.winner),
    })), panelVote: majority(total), crowdVote: crowd.total ? majority(crowd) : null,
    panelPredictions: predictions(named),
    audience: { joined: audience.length, first: tally(audience, "opening"), final: crowd, predictions:predictions(audience),
      votedTwice: both.length, beatHost: audience.filter((p) => p.final && points(p.final, result.winner) > hostScore).length },
    changedPanelCalls: total.switched, pivot: data.pivot,
    criterionComparisons: compareCards(episode.record,named),
    sourceReview: data.review?.result ? {
      shotId: data.review.item.shotId, evidenceId: data.review.item.evidenceId, model: data.review.result.model,
      panel: pollStats(data.review.result.judges), audience: pollStats(data.review.result.audience),
    } : undefined,
    approvedQuestions: data.questions.map(({ text, votes, rescue }) => ({ text, votes, rescue })),
    inspectedArguments: data.receipts, interviewAnswers: data.interviews,
    reachedAfterSeconds: Object.fromEntries(Object.entries(data.reachedAt).map(([key,at]) => [key, Math.round((at - data.openedAt) / 1000)])),
  };
}
