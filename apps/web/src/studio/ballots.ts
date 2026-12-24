import { z } from "zod";
import { criterionIdSchema, type CriterionId } from "@sf-fight-club/schemas/common";

export const seatName = z.string().trim().min(1).max(26);
export const side = z.enum(["A", "B"]);
export const judgment = z.enum(["A","B","tie"]);
export const scorecard = z.partialRecord(criterionIdSchema, judgment);
export type Scorecard = z.infer<typeof scorecard>;
export const focusAreas = ["Market","Moat","Execution"] as const;
export const rubricQuestions: Record<CriterionId,string> = {
  problem:"Whose customers need a fix sooner?",
  market:"Who can reach a larger market in five years?",
  wtp:"Who has a stronger case that buyers will pay?",
  differentiation:"Who improves most on what people do today?",
  moat:"Whose advantage is harder to copy?",
  timing:"Who has a stronger reason to launch now?",
  gtm:"Who can reach the first 10 buyers, then 1,000?",
  feasibility:"Who can ship a useful product in six months?",
  scale:"Who has a stronger path to a billion-dollar business?",
};
export const ballot = z.strictObject({
  pick: z.enum(["A", "B", "pass"]),
  prediction: side.optional(),
  confidence: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  reason: z.string().trim().max(160),
  card: scorecard.optional(),
}).refine((vote) => vote.pick !== "pass" || !vote.prediction, "A pass has no prediction.");
export const stage = z.enum(["waiting", "opening", "floor", "final", "panel", "verdict", "rescue", "wrap"]);
export const prompt = z.strictObject({
  title: z.string().min(1).max(160),
  fighters: z.tuple([z.string().min(1).max(120), z.string().min(1).max(120)]),
  briefs: z.tuple([z.string().max(400), z.string().max(400)]),
  host: seatName,
  guests: z.array(seatName).max(6),
}).refine(({ host, guests }) => new Set([host, ...guests].map((name) => name.toLowerCase())).size === guests.length + 1,
  "Use a different name for every seat.");
export const member = z.strictObject({
  name: seatName, role: z.enum(["host", "guest", "audience"]),
  opening: ballot.optional(), final: ballot.optional(),
});
export const floorQuestion = z.strictObject({
  id: z.string(), name: seatName, text: z.string().max(220), approved: z.boolean(),
  votes: z.number().int().nonnegative(), rescue: z.boolean(),
});
export const opinion = z.enum(["supported", "partial", "unsupported", "contradicted"]);
export const exhibit = z.strictObject({
  shotId: z.string().max(100), evidenceId: z.string().max(100),
  claim: z.string().min(1).max(1200), excerpt: z.string().min(1).max(500), source: z.string().max(180),
});
export const assessment = z.strictObject({ verdict: opinion, note: z.string().max(1200) });
export const review = z.strictObject({
  item: exhibit,
  panel: z.array(seatName),
  count: z.number().int().nonnegative(),
  result: z.strictObject({
    model: assessment, judges: z.array(opinion), audience: z.array(opinion),
  }).optional(),
});
export type Opinion = z.infer<typeof opinion>;
export type Exhibit = z.infer<typeof exhibit>;
export type Review = z.infer<typeof review>;
export type Assessment = z.infer<typeof assessment>;
export const labels: Record<Opinion, string> = {
  supported: "Supports it", partial: "Partly", unsupported: "No support", contradicted: "Says the opposite",
};
export function pollStats(list: Opinion[]) {
  return opinion.options.map((entry) => ({ entry, count: list.filter((value) => value === entry).length }));
}
export const hostView = z.strictObject({
  review: review.optional(),
  stage, members: z.array(member), questions: z.array(floorQuestion),
  seats: z.array(z.strictObject({ name: seatName, connected: z.boolean(), opening: z.boolean(), final: z.boolean() })),
  voted: z.strictObject({ opening: z.number(), final: z.number() }),
});
const seatUrl = z.url({ protocol: /^http$/ }).refine((url) => /^#(join|seat)=[0-9a-f]{40}$/.test(new URL(url).hash));
export const room = z.strictObject({
  key: z.string().regex(/^[0-9a-f]{40}$/), guestLinks: z.array(seatUrl).max(6),
  audienceLink: seatUrl, bout: z.int().nonnegative().default(0),
});
export type Side = z.infer<typeof side>;
export type Ballot = z.infer<typeof ballot>;
export type Stage = z.infer<typeof stage>;
export type Prompt = z.infer<typeof prompt>;
export type Phase = "opening" | "final";
export type Member = z.infer<typeof member>;
export type FloorQuestion = z.infer<typeof floorQuestion>;
export type HostView = z.infer<typeof hostView>;
export type Room = z.infer<typeof room>;
export interface PhoneView {
  bout: number;
  night?: { played: number; mine: number; host: number };
  prompt: Prompt;
  stage: Stage;
  me: Member;
  winner?: Side;
  grades?: Scorecard;
  hostCall?: Ballot;
  check?: { item: Exhibit; mine?: Opinion; result?: Review["result"] };
  questions: (FloorQuestion & { mine: boolean; liked: boolean })[];
}

export function focusOf(info: Prompt, name: string) {
  return [...info.guests,info.host].indexOf(name) % 3;
}
export function gradeName(grade: "A" | "B" | "tie", fighters: readonly [string,string]) {
  return grade === "tie" ? "Even" : callName(grade,fighters);
}

export const sizes = ["S$10k", "S$25k", "S$50k"] as const;
export function callName(pick: Ballot["pick"], fighters: readonly [string, string]) {
  return pick === "pass" ? "Pass" : fighters[pick === "A" ? 0 : 1];
}
export function points(vote: Ballot | undefined, winner: Side) {
  if (!vote || vote.pick === "pass") return 0;
  return (vote.prediction ?? vote.pick) === winner ? vote.confidence : -vote.confidence;
}
export function publicCall(vote?: Ballot): Ballot | undefined {
  return vote && { pick:vote.pick, confidence:vote.confidence, reason:"", ...(vote.prediction && {prediction:vote.prediction}) };
}
export function predictions(people: Member[]) {
  const result = { A:0, B:0, different:0 };
  for (const { final } of people) {
    if (!final || final.pick === "pass") continue;
    const forecast = final.prediction ?? final.pick;
    result[forecast]++;
    if (forecast !== final.pick) result.different++;
  }
  return result;
}
export function questionForCall(person: Member, fighters: readonly [string,string]) {
  const { opening, final } = person;
  if (!opening || !final) return "Which question would you ask first?";
  const pick = callName(final.pick, fighters);
  const first = callName(opening.pick, fighters);
  if (final.prediction && final.prediction !== final.pick)
    return "You back " + pick + " but expect the judges to pick " + callName(final.prediction,fighters) + ". Where will you disagree?";
  if (final.pick === "pass") return opening.pick === "pass"
    ? "If you could ask both sides for one piece of proof, what would it be?"
    : "What made you pull your check from " + first + "?";
  if (opening.pick === "pass") return "What did " + pick + " say that got you off the fence?";
  if (opening.pick !== final.pick) return "Which argument made you switch from " + first + " to " + pick + "?";
  if (opening.confidence < final.confidence) return "What earned " + pick + " a bigger check?";
  if (opening.confidence > final.confidence) return "What made you cut your check without walking away?";
  return "Give us the strongest argument against " + pick + ". Why back it anyway?";
}
export function signed(value: number) {
  return (value > 0 ? "+" : "") + value;
}
export function tally(people: Member[], phase: Phase) {
  const totals = { A: 0, B: 0, pass: 0, switched: 0, total: 0, money: { A: 0, B: 0 } };
  for (const person of people) {
    const vote = person[phase];
    if (!vote) continue;
    totals[vote.pick]++;
    totals.total++;
    if (vote.pick !== "pass") totals.money[vote.pick] += [10, 25, 50][vote.confidence - 1]!;
    if (phase === "final" && person.opening && person.opening.pick !== vote.pick) totals.switched++;
  }
  return totals;
}
export function majority(totals: ReturnType<typeof tally>) {
  const order = (["A", "B", "pass"] as const).slice().sort((a,b) => totals[b] - totals[a]);
  return totals[order[0]!] > totals.total / 2 ? order[0]! : "split";
}
export function panel(info: Prompt): Member[] {
  return [{ name: info.host, role: "host" }, ...info.guests.map((name) => ({ name, role: "guest" as const }))];
}
