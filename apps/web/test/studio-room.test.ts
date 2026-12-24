import { describe, expect, it } from "vitest";
import { gunzipSync } from "node:zlib";
import { companion, Floor } from "../server/room.js";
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
  it("reserves all six guest seats when the audience fills a 150-person room", () => {
    const guests = ["A","B","C","D","E","F"];
    const floor = new Floor({ ...info, guests });
    const crowd = Array.from({ length:143 }, (_,i) => floor.join(floor.audience, "Viewer " + i));
    expect(() => floor.join(floor.audience,"Late")).toThrow(/full/);
    floor.advance("opening");
    for (const id of crowd) floor.phone(id,{ type:"vote", stage:"opening",vote:b });
    for (const id of floor.seats) floor.phone(id,{ type:"vote",stage:"opening",vote:a });
    floor.cast("Jo","opening",pass);
    const snapshot = hostView.parse(floor.read());
    expect(snapshot.members).toHaveLength(150);
    expect(snapshot.voted.opening).toBe(143);
    expect(snapshot.seats.filter((s) => s.opening)).toHaveLength(7);
    expect(snapshot.members.some((p) => p.opening)).toBe(false);
    floor.advance("floor");
  });
  it("counts the check in the panel vote and the independent prediction in the game", () => {
    const floor = new Floor(info);
    const guest = floor.seats[0]!;
    const viewer = floor.join(floor.audience,"Lou");
    const split = { ...b, prediction:"A" as const };
    const vote = { type:"vote",stage:"final",vote:split };
    expect(points(split,"A")).toBe(1);
    expect(points(split,"B")).toBe(-1);
    floor.advance("opening");
    expect(() => floor.cast("Jo","opening",split)).toThrow();
    expect(() => floor.phone(guest,{ ...vote,stage:"opening" })).toThrow();
    for (const name of ["Jo","Maya","Kim"]) floor.cast(name,"opening",a);
    floor.advance("floor");
    floor.advance("final");
    expect(() => floor.phone(guest,{ ...vote,vote:{...pass,prediction:"A"} })).toThrow();
    floor.cast("Jo","final",{ ...b, prediction:"A",card:{gtm:"A"} });
    floor.cast("Maya","final",pass);
    floor.phone(guest,vote);
    floor.phone(viewer,{ ...vote,vote:{ ...a,prediction:"B" } });
    expect(JSON.stringify(floor.read())).not.toContain("prediction");
    floor.advance("panel");
    const panel = floor.read().members.filter((m) => m.role !== "audience");
    expect(majority(tally(panel,"final"))).toBe("B");
    expect(floor.phone(guest,read).hostCall).toBeUndefined();
    floor.advance("verdict","A");
    expect(floor.phone(guest,read).hostCall).toEqual({pick:"B",prediction:"A",confidence:1,reason:""});
    expect(floor.phone(guest,read).night).toEqual({mine:1,host:1,played:1});
    expect(floor.phone(viewer,read).night).toEqual({mine:-3,host:1,played:1});
  });
  it("serves only the phone client and fails closed on a recorded verdict imported into its build", async () => {
    const assets = await companion();
    expect([...assets.keys()].sort()).toEqual(["/","/seat.css","/seat.js"]);
    for (const { text,gzip } of assets.values()) {
      expect(gunzipSync(gzip).toString()).toEqual(text);
      expect(text).not.toMatch(/OPENCODE_GO_KEY|\/api\/|fight-night-habit-card1/);
    }
    await expect(companion("src/studio/episodes/habit.json")).rejects.toThrow(/private import/);
  });
  it("carries seats and personal points through the card without carrying votes, questions or duplicate results", () => {
    const { floor, seat, viewer } = recording();
    const second = { ...info,title:"A new matchup",fighters:["M","Z"] as [string,string] };
    expect(() => floor.next(0,second)).toThrow();
    floor.advance("floor");
    floor.phone(viewer,{ type:"ask",text:"First question?" });
    const finish = (winner: "A"|"B") => {
      floor.advance("final");
      for (const name of ["Jo","Maya"]) floor.cast(name,"final",b);
      floor.cast("Kim","final",a);
      floor.advance("panel");
      floor.advance("verdict",winner,{ market:winner });
      floor.advance("rescue");
      floor.advance("wrap");
    };
    finish("A");
    expect(() => floor.next(0,{ ...second, guests:["Other","Maya"] })).toThrow();
    floor.next(0,second);
    floor.next(0,second);
    expect(floor.phone(seat,read)).toMatchObject({ bout:1, stage:"waiting", me:{name:"Kim"},
      night:{ played:1,mine:3,host:-1 }, prompt:second, questions:[] });
    expect(floor.phone(viewer,read).night).toBeUndefined();
    expect(floor.phone(seat,read).winner).toBeUndefined();
    expect(floor.phone(viewer,read).me.opening).toBeUndefined();
    expect(floor.read().voted).toEqual({ opening:0,final:0 });
    for (const bout of [1,2]) {
      floor.advance("opening");
      expect(() => floor.phone(seat,{ type:"vote",bout:bout-1,stage:"opening",vote:a })).toThrow(/another fight/);
      floor.phone(seat,{ type:"vote",bout,stage:"opening",vote:a });
      for (const name of ["Jo","Maya"]) floor.cast(name,"opening",pass);
      floor.advance("floor");
      expect(() => floor.phone(viewer,{ type:"ask",bout:0,text:"Stale" })).toThrow(/another fight/);
      finish("B");
      expect(floor.phone(seat,read).night).toEqual({ played:2, mine:0, host:0 });
      floor.next(bout,info);
    }
  });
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
    expect(floor.phone(viewer, read)).toMatchObject({ winner: "A", hostCall: { ...b, reason: "" } });
    expect(JSON.stringify(floor.phone(viewer, read))).not.toContain("Private comment");
    expect(() => floor.advance("opening")).toThrow();
    floor.advance("rescue");
    floor.advance("wrap");
    expect(() => floor.join(floor.audience,"Late")).toThrow();
  });
  it("keeps individual judging cards private and only offers the AI comparison at the verdict", () => {
    const floor = new Floor(info);
    const seat = floor.seats[0]!;
    const crowd = floor.join(floor.audience, "Ash");
    const card = { problem:"B", gtm:"tie" } as const;
    const vote = { type:"vote",stage:"final", vote:{ ...b,card } };
    expect(() => floor.advance("opening","B",card)).toThrow();
    floor.advance("opening");
    expect(() => floor.phone(seat,{ ...vote,stage:"opening" })).toThrow();
    expect(() => floor.cast("Jo","opening",{ ...a,card })).toThrow();
    for (const name of ["Jo","Kim","Maya"]) floor.cast(name,"opening",a);
    floor.advance("floor");
    floor.advance("final");
    expect(() => floor.phone(crowd,vote)).toThrow();
    expect(() => floor.phone(seat,{ ...vote,vote:{ ...a,card:{ popularity:"A" } } })).toThrow();
    floor.phone(seat,vote);
    floor.cast("Jo","final",{ ...a,card:{ feasibility:"tie" } });
    floor.cast("Maya","final",pass);
    expect(JSON.stringify(floor.read())).not.toContain("problem");
    floor.advance("panel");
    expect(floor.read().members[1]?.final?.card).toEqual(card);
    expect(floor.phone(seat,read).grades).toBeUndefined();
    expect(JSON.stringify(floor.phone(crowd,read))).not.toContain("problem");
    floor.advance("verdict","A",{ problem:"A",gtm:"A" });
    expect(floor.phone(seat,read).grades).toEqual({problem:"A",gtm:"A"});
    expect(floor.phone(seat,read).hostCall?.card).toBeUndefined();
    expect(floor.phone(crowd,read).grades).toBeUndefined();
    expect(floor.phone(crowd,read).hostCall?.card).toBeUndefined();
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
  it("collects private source checks once per seat and publishes only the comparison", () => {
    const { floor, seat, viewer } = recording();
    const item = { shotId: "shot", evidenceId: "src", claim: "The product is free.", excerpt: "Free trial.", source: "example.org" };
    const model = { verdict: "partial" as const, note: "Only the trial is free." };
    const answer = { type: "rate", choice: "unsupported" };
    expect(() => floor.present(item)).toThrow();
    floor.advance("floor");
    expect(() => floor.phone(seat,answer)).toThrow();
    floor.present(item);
    expect(() => floor.present(item)).toThrow();
    expect(() => floor.phone(viewer,{ ...answer, name: "Jo" })).toThrow();
    expect(() => floor.phone(viewer,{ type: "compare", model })).toThrow();
    floor.rate("Jo","partial");
    floor.phone(seat,answer);
    expect(() => floor.phone(seat,answer)).toThrow();
    expect(() => floor.rate("Kim","supported")).toThrow();
    expect(() => floor.rate("Ash","supported")).toThrow();
    expect(floor.phone(viewer,read).check?.mine).toBeUndefined();
    expect(JSON.stringify(floor.phone(viewer,read))).not.toContain("unsupported");
    floor.phone(viewer,{ type: "rate", choice: "supported" });
    const before = hostView.parse(floor.read()).review;
    expect(before).toMatchObject({ count: 3, panel: ["Jo","Kim"] });
    expect(JSON.stringify(before)).not.toContain("unsupported");
    expect(before?.result).toBeUndefined();
    expect(() => floor.advance("final")).toThrow();
    floor.compare(model);
    floor.compare({ ...model, verdict: "unsupported" });
    expect(() => floor.rate("Maya","supported")).toThrow();
    expect(floor.phone(viewer,read).check?.result).toEqual({ model, judges: ["partial","unsupported"], audience: ["supported"] });
    floor.advance("final");
    expect(floor.phone(seat,read).check).toBeUndefined();
    expect(() => floor.phone(seat,answer)).toThrow();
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
