import { describe, expect, it } from "vitest";
import { Floor } from "../server/room.js";
import { hostView, majority, points, prompt, tally, type Ballot, type Member } from "../src/studio/ballots.js";

const info = prompt.parse({
  title: "The first dollar", host: "Jo", guests: ["Kim", "Maya"],
  fighters: ["K", "D"], briefs: ["Study", "Record"],
});
const a: Ballot = { pick: "A", reason: "Private comment", confidence: 3 };
const b: Ballot = { pick: "B", reason: "New angle", confidence: 1 };
const pass: Ballot = { pick: "pass", reason: "", confidence: 1 };
const read = { type: "read" };

function recording() {
  const floor = new Floor(info);
  const seat = floor.seats[0]!;
  const viewer = floor.join(floor.audience, "Ash");
  floor.advance("opening");
  floor.cast("Jo", "opening", a);
  floor.phone(seat, { type: "vote", stage: "opening", vote: b });
  floor.cast("Maya", "opening", pass);
  floor.phone(viewer, { type: "vote", stage: "opening", vote: b });
  return { floor, seat, viewer };
}

describe("Ringside ballots", () => {
  it("supports an empty panel or six distinct guests, plus a separate audience", () => {
    expect(new Floor({ ...info, guests: [] }).seats).toHaveLength(0);
    expect(new Floor(prompt.parse({ ...info, guests: ["a","b","c","d","e","f"] })).seats).toHaveLength(6);
    expect(prompt.safeParse({ ...info, guests: ["a","b","c","d","e","f","g"] }).success).toBe(false);
    expect(prompt.safeParse({ ...info, guests: [" jo "] }).success).toBe(false);
    const floor = new Floor(info);
    expect(() => floor.join("bogus", "Rae")).toThrow();
    expect(() => floor.join(floor.audience, "MAYA")).toThrow();
    expect(() => floor.phone(floor.audience, read)).toThrow();
    expect(() => floor.phone(floor.seats[0]!, { type: "advance", stage: "verdict" })).toThrow();
  });
  it("seals human votes until panel, and the host comparison until verdict", () => {
    const { floor, seat, viewer } = recording();
    expect(hostView.parse(floor.read()).voted.opening).toBe(1);
    expect(JSON.stringify(floor.read())).not.toContain("Private comment");
    expect(JSON.stringify(floor.read())).not.toContain("New angle");
    expect(floor.phone(seat, read).me.opening).toEqual(b);
    expect(() => floor.cast("Kim", "opening", a)).toThrow();
    expect(() => floor.cast("Ash", "opening", a)).toThrow();
    expect(() => floor.phone(viewer, { type: "vote", stage: "opening", vote: a })).toThrow();
    expect(() => floor.advance("panel")).toThrow();
    floor.advance("floor");
    floor.advance("floor");
    expect(() => floor.phone(floor.seats[1]!, { type: "vote", stage: "opening", vote: a })).toThrow();
    floor.advance("final");
    floor.cast("Jo", "final", b);
    floor.cast("Maya", "final", a);
    expect(() => floor.advance("panel")).toThrow();
    floor.phone(seat, { type: "vote", stage: "final", vote: a });
    expect(JSON.stringify(floor.read())).not.toContain("pick");
    floor.advance("panel");
    expect(hostView.parse(floor.read()).members[0]!.final).toEqual(b);
    expect(floor.phone(seat, read).winner).toBeUndefined();
    expect(floor.phone(seat, read).hostCall).toBeUndefined();
    expect(() => floor.advance("verdict")).toThrow();
    floor.advance("verdict", "A");
    floor.advance("verdict", "B");
    expect(floor.phone(viewer, read)).toMatchObject({ winner: "A", hostCall: b });
    expect(JSON.stringify(floor.phone(viewer, read))).not.toContain("Private comment");
    expect(() => floor.advance("opening")).toThrow();
    floor.advance("rescue");
    floor.advance("wrap");
    expect(() => floor.join(floor.audience,"Late")).toThrow();
  });
  it("requires moderation before distribution and caps submissions and upvotes", () => {
    const { floor, seat, viewer } = recording();
    const ask = { type: "ask", text: "Could a school pay?" };
    expect(() => floor.phone(viewer, ask)).toThrow();
    floor.advance("floor");
    const id = floor.phone(viewer, ask).questions[0]!.id;
    expect(floor.phone(seat, read).questions).toHaveLength(0);
    const like = { type: "upvote", id };
    expect(() => floor.phone(seat, like)).toThrow();
    floor.moderate(id, true);
    expect(() => floor.phone(viewer, like)).toThrow();
    floor.phone(seat, like);
    expect(floor.phone(seat, like).questions[0]?.votes).toBe(1);
    floor.moderate(id, false);
    expect(floor.phone(seat, read).questions).toHaveLength(0);
    floor.phone(viewer, ask);
    expect(() => floor.phone(viewer, ask)).toThrow();
    floor.advance("final");
    for (const name of ["Jo", "Kim", "Maya"]) floor.cast(name, "final", a);
    floor.advance("panel");
    floor.advance("verdict", "B");
    floor.advance("rescue");
    expect(floor.phone(viewer, ask).questions.at(-1)?.rescue).toBe(true);
  });
  it("uses one person per vote, treats a pass distinctly and scores conviction separately", () => {
    const people: Member[] = [
      { name: "Jo", role: "host", opening: b, final: a },
      { name: "Kim", role: "guest", opening: b, final: b },
      { name: "Maya", role: "guest", opening: pass, final: b },
    ];
    const total = tally(people, "final");
    expect(total).toMatchObject({ A: 1, B: 2, switched: 2, money: { A: 50, B: 20 } });
    expect(majority(total)).toBe("B");
    expect(majority(tally(people.slice(0,2), "final"))).toBe("split");
    expect(majority(tally([{ ...people[0]!, final: pass }], "final"))).toBe("pass");
    expect([a,b,pass,undefined].map((vote) => points(vote,"B"))).toEqual([-3,1,0,0]);
  });
});
