import { z } from "zod";

export const seatName = z.string().trim().min(1).max(26);
export const side = z.enum(["A", "B"]);
export const ballot = z.strictObject({
  pick: z.enum(["A", "B", "pass"]),
  confidence: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  reason: z.string().trim().max(160),
});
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
export const hostView = z.strictObject({
  stage, members: z.array(member), questions: z.array(floorQuestion),
  seats: z.array(z.strictObject({ name: seatName, connected: z.boolean(), opening: z.boolean(), final: z.boolean() })),
  voted: z.strictObject({ opening: z.number(), final: z.number() }),
});
const seatUrl = z.url({ protocol: /^http$/ }).refine((url) => /^#(join|seat)=[0-9a-f]{40}$/.test(new URL(url).hash));
export const room = z.strictObject({ key: z.string().regex(/^[0-9a-f]{40}$/), guestLinks: z.array(seatUrl).max(6), audienceLink: seatUrl });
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
  prompt: Prompt;
  stage: Stage;
  me: Member;
  winner?: Side;
  hostCall?: Ballot;
  questions: (FloorQuestion & { mine: boolean; liked: boolean })[];
}

export const sizes = ["S$10k", "S$25k", "S$50k"] as const;
export function callName(pick: Ballot["pick"], fighters: readonly [string, string]) {
  return pick === "pass" ? "Pass" : fighters[pick === "A" ? 0 : 1];
}
export function points(vote: Ballot | undefined, winner: Side) {
  return !vote || vote.pick === "pass" ? 0 : vote.pick === winner ? vote.confidence : -vote.confidence;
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
