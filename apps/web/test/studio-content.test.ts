import { statSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { CRITERION_IDS } from "@sf-fight-club/schemas";
import { caseFile, compareCards, coverage, recordedCard, testVerdict, traceResearch } from "../src/studio/audit.js";
import { features, replays } from "../src/studio/episodes.js";
import { assessment, exhibit, questionForCall, type Prompt, type Room } from "../src/studio/ballots.js";
import { checkFor, beatOf, scenes } from "../src/studio/format.js";
import { pictureOf } from "../src/studio/Board.js";
import { keepResult, move, participation, recap, start, type Take } from "../src/studio/session.js";
import { completedState } from "./tournament-fixture.js";
import { captions, cues } from "../src/studio/trailer.js";

const feature = features[0]!;
const info: Prompt = { title: feature.title, fighters: feature.names, briefs: feature.briefs, host: "Rae", guests: ["Kai"] };
const call = { pick: "A" as const, confidence: 3 as const, reason: "Private reasoning" };
const room: Room = { bout: 0, audienceLink: "http://localhost:3001/#join=secret", guestLinks: ["http://localhost:3001/#seat=guest"], key: "admin" };
const take: Take = {
  ...start(feature,info,"Silent",room), scene: "opening", furthest: "opening",
  people: [{ name: "Rae", role: "host", opening: call, final: call }, { name: "Kai", role: "guest", opening: call, final: call },
    { name: "Crowd member", role: "audience", opening: call, final: call }],
};

describe("Fight Night recordings", () => {
  it("keeps the trailer captions timed, spoiler-free and aligned with each spoken line", () => {
    const beats = scenes.slice(0,scenes.indexOf("verdict")).map((s) => beatOf(feature,s));
    for (const [clip,,lines] of cues) {
      const words = lines.map(([, ,text]) => text).join(" ");
      expect(beats.find((b) => b.audio === clip)?.line).toBe(words);
    }
    let previous = 0;
    for (const { start,end } of captions) {
      expect(start).toBeGreaterThanOrEqual(previous);
      expect(end).toBeGreaterThan(start);
      expect(end).toBeLessThanOrEqual(60);
      previous = end;
    }
  });
  it("shows both sides of a disputed criterion and keeps empty or poorly supported cases visible", () => {
    for (const {record} of features) {
      const groups = CRITERION_IDS.map((id) => caseFile(record,id));
      const ids = groups.flatMap((g) => g.sides.flatMap((s) => s.shots.map((shot) => shot.id)));
      expect(ids.sort()).toEqual(record.film.shots.map((shot) => shot.id).sort());
      expect(groups.flatMap((g) => g.sides).reduce((n,s) => n+s.fragments,0)).toBe(record.research?.fragments.length);
    }
    expect(caseFile(feature.record,"timing").sides.map((s) => s.supported)).toEqual([0,0]);
    expect(caseFile(feature.record,"problem").sides.map((s) => s.shots.length)).toEqual([3,3]);
  });
  it("uses one frozen build, completed exhibitions and accessible media", () => {
    expect(new Set(features.map((e) => e.record.buildHash)).size).toBe(1);
    expect(new Set(features.map((e) => e.record.matchId)).size).toBe(3);
    const assets = new Set(["preview.mp4","opening.mp4","opening.webm","title.webp","bay.webp","bridge.webp","lights.webp","ring.webp"]);
    for (const episode of features) {
      expect(episode.record.buildHash).toBeTruthy();
      expect(episode.record.status).toBe("complete");
      for (const id of episode.record.ids) {
        assets.add("pitch-" + id + ".mp4");
        assets.add("print-" + id + ".webp");
      }
      for (const scene of scenes) {
        const { audio } = beatOf(episode,scene);
        if (audio) assets.add(audio + ".mp3");
      }
    }
    expect([...assets].filter((f) => f.endsWith(".mp3"))).toHaveLength(38);
    for (const file of assets) expect(statSync(new URL("../public/media/studio/" + file,import.meta.url)).size).toBeGreaterThan(1000);
  });
  it("reserves the recorded ending for the right result and the explicit reveal", () => {
    for (const [i,feature] of features.entries()) {
      const result = feature.record.resolution;
      const decision = beatOf(feature,"verdict");
      expect(decision.line).toContain(result.outcome === "KO" ? "knockout" : "unanimous decision");
      expect(result.winner).toBe(i === 0 ? "A" : "B");
      for (const scene of scenes) {
        const beat = beatOf(feature,scene);
        if (scene !== "film") {
          expect(beat.audio).toBeTruthy();
          expect(beat.line.trim()).toBeTruthy();
        }
        if (scene !== "verdict") expect(beat.audio).not.toBe(decision.audio);
      }
    }
  });

  it.each(features)("links each voice beat in $id to an intact argument, citation and both judge passes", (episode) => {
    const { record, chapters } = episode;
    expect(chapters).toHaveLength(3);
    expect(record.notes).toHaveLength(18);
    for (const row of record.film.rounds.flatMap((r) => r.criteria)) {
      const passes = record.notes.filter((n) => n.criterion === row.criterion);
      expect(passes.map((p) => p.order).sort()).toEqual(["AB","BA"]);
      for (const note of passes) for (const side of ["A","B"] as const) {
        const reason = note[side];
        expect(reason.score).toBe(row.scores[side][note.order]);
        expect(reason.rationale.trim()).toBeTruthy();
        expect(reason.rationale).not.toMatch(/^(placeholder|unused|TBD)/i);
        expect(note.comparison ?? "missing").not.toMatch(/^(placeholder|unused|TBD|\s*$)/i);
        for (const cap of reason.caps) expect(reason.score).toBeLessThanOrEqual(cap.maxScore);
      }
    }
    const challenge = checkFor(episode)!;
    expect(exhibit.parse(challenge.item)).toEqual(challenge.item);
    expect(assessment.parse(challenge.model)).toEqual(challenge.model);
    for (const shot of record.film.shots) {
      expect(shot.claim.trim()).toBeTruthy();
      expect(shot.claim).not.toMatch(/\b(?:placeholder|unused|TBD)\b/i);
      expect(shot.factCheck?.shotId).toBe(shot.id);
      for (const id of shot.evidence) {
        expect(record.film.evidence.find((e) => e.id === id)?.snippet.trim()).toBeTruthy();
      }
    }
    for (const [i,chapter] of chapters.entries()) {
      expect(chapter.turns).toHaveLength(2);
      const [a,b] = chapter.turns.map((turn) => turn.shot);
      expect(a?.fighter).not.toBe(b?.fighter);
      expect(a?.volley).toBe(1);
      expect(b?.volley).toBe(2);
      for (const { shot } of chapter.turns) {
        expect(shot.round).toBe(i+1);
        expect(record.research!.fragments).not.toContain(shot.id);
        expect(shot.evidence.length).toBeGreaterThan(0);
        expect(record.notes.filter((n) => n.criterion === shot.criterion).map((n) => n.order).sort()).toEqual(["AB","BA"]);
      }
    }
  });

  it("does not show a scheduled, open, locked or live Tower result even if it exists in local memory", () => {
    const state = completedState();
    const id = state.completedOrder[0]!;
    const [entrantA,entrantB] = feature.record.ids;
    state.results[id] = { ...state.results[id]!, entrantA, entrantB, film: feature.record.film, resolution: feature.record.resolution };
    state.completedOrder = [id];
    expect(replays(state)).toHaveLength(1);
    for (const status of ["scheduled","betting_open","locked","live"] as const) {
      state.statuses[id] = status;
      expect(replays(state)).toEqual([]);
    }
  });

  it.each(features)("reproduces $id and removes only the selected criteria for every combination", ({ record }) => {
    const original = JSON.stringify(record);
    const replay = testVerdict(record,[])!;
    expect(replay.leader).toBe(record.resolution.winner);
    expect(replay.outcome).toBe(record.resolution.outcome);
    expect(replay.gap.final).toBeCloseTo(record.resolution.delta);
    for (let mask = 0; mask < (1 << CRITERION_IDS.length); mask++) {
      const even = CRITERION_IDS.filter((_,i) => (mask & (1 << i)));
      const test = testVerdict(record,even)!;
      for (const pass of ["AB","BA","final"] as const) {
        const remaining = record.film.rounds.flatMap((r) => r.criteria).filter((c) => !even.includes(c.criterion));
        const total = remaining.reduce((s,c) => s + c.weight * (c.scores.A[pass] - c.scores.B[pass]) / 10,0);
        expect(test.gap[pass]).toBeCloseTo(total);
      }
    }
    expect(testVerdict(record,CRITERION_IDS)?.outcome).toBe("SUDDEN_DEATH");
    const backfire = { ...record, resolution: { ...record.resolution, delta: record.resolution.delta-1.5 } };
    expect(testVerdict(backfire,CRITERION_IDS)?.gap.final).toBeCloseTo(-1.5);
    expect(JSON.stringify(record)).toBe(original);
    const counts = coverage(record.film.shots,"A");
    expect(counts.full + counts.partial + counts.unsupported + counts.contradicted).toBe(counts.total);
  });

  it("keeps the private host, guest invitations, seat reasons and audience identity off the projector", () => {
    const view = { seconds: 30, locked: 1, reduced: true, currentGuest: "Kai" };
    const early = pictureOf(feature,take,view);
    expect(early.panel).toHaveLength(0);
    expect(early.audience).toBeUndefined();
    expect(early.qr).toBe(room.audienceLink);
    const later = pictureOf(feature,{ ...take,scene:"verdict",furthest:"verdict" },view);
    expect(later.panel).toHaveLength(2);
    expect(JSON.stringify([early,later])).not.toMatch(/Private reasoning|Crowd member|admin|seat=guest/);
    expect(move(take,"panel",null,0)).toBe(take);
    expect(() => recap(feature,take)).toThrow();
    const notes = recap(feature,{ ...take,scene:"wrap",furthest:"wrap" });
    expect(JSON.stringify(notes)).not.toMatch(/Crowd member|admin|#seat=|#join=/);
    expect(notes.panel[0]!.opening?.reason).toBe("Private reasoning");
  });

  it("asks about what changed using only the two votes on stage", () => {
    const person = take.people[1]!;
    const update = (opening: typeof person.opening, final: typeof person.final) =>
      questionForCall({ ...person,opening,final },feature.names);
    const passed = { ...call, pick:"pass" as const };
    expect(update(call,passed)).toContain("pull your check");
    expect(update(passed,passed)).toContain("proof");
    expect(update(passed,call)).toContain("off the fence");
    expect(update(call,{ ...call,pick:"B" })).toContain("switch from Kanly to Device");
    expect(update(call,{ ...call,confidence:1 })).toContain("cut your check");
    expect(update({ ...call,confidence:1 },call)).toContain("bigger check");
    expect(update(call,call)).toContain("strongest argument against Kanly");
  });

  it("counts retrieval, use and unique additional pages separately", () => {
    const reports = features.map(({record}) => {
      const {rows,...counts} = traceResearch(record);
      expect(rows).toHaveLength(record.research!.kept);
      for (const row of rows) for (const citation of row.citations) expect(citation.verdict).toBeTruthy();
      return counts;
    });
    expect(reports).toEqual([
      { used:1, newPages:0, citations:5 },{ used:3, newPages:2, citations:8 },{ used:3, newPages:2, citations:13 },
    ]);
  });

  it("tracks returning audience ballots separately from late votes and anonymizes counts", () => {
    const stats = participation({ ...take,people:[...take.people,
      { name:"New",role:"audience",final:call },{ name:"Left",role:"audience",opening:call },
      { name:"Changed",role:"audience",opening:call,final:{...call,pick:"pass"} },
      { name:"Silent",role:"audience" }], receipts:["S1","S2"],
      questions:[{ name:"New",text:"Can you prove this?",approved:true,id:"q",votes:1,rescue:false }] }, "B");
    expect(stats).toEqual({opening:3, returned:2, switched:1, final:3, panelSwitches:0, panelCalls:2,
      panelPredictions:2, differentPredictions:0,
      questions:1, inspections:2, sourceVotes:0, sourceMatches:0, panelVerdict:"opposed"});
  });

  it("counts even calls, excludes abstentions and crowd ballots and keeps cards out of the picture", () => {
    const people = take.people.map((p) => ({ ...p,final:{ ...call,card:p.role === "guest" ?
      { problem:"tie" as const, market:"B" as const } : { problem:"A" as const } } }));
    const grades = recordedCard(feature.record);
    expect(Object.keys(grades)).toHaveLength(9);
    expect(grades).toMatchObject({problem:"A",market:"B"});
    const comparison = compareCards(feature.record,people);
    expect(comparison).toHaveLength(2);
    expect(comparison[0]).toMatchObject({criterion:"problem", total:2, matched:1, different:1, votes:{ A:1,B:0,tie:1 }});
    expect(comparison[1]).toMatchObject({criterion:"market", total:1, matched:1, different:0});
    const output = pictureOf(feature,{...take,people,scene:"verdict",furthest:"verdict"},
      {seconds:30,locked:0,reduced:false,currentGuest:"Kai"});
    expect(JSON.stringify(output)).not.toMatch(/"card"|Private reasoning/);
  });

  it("counts only the first reveal and never credits an audience seat", () => {
    const storage = new Map();
    vi.stubGlobal("localStorage",{ getItem: (key: string) => storage.get(key), setItem: (key: string,value:string) => storage.set(key,value) });
    try {
      expect(keepResult(feature,take)).toHaveLength(0);
      const finished = { ...take,scene:"verdict" as const,furthest:"verdict" as const };
      const first = keepResult(feature,finished);
      expect(first[0]?.calls).toHaveLength(2);
      expect(JSON.stringify(first)).not.toMatch(/Private reasoning|Crowd member|admin|#seat=|#join=/);
      expect(keepResult(feature,{...finished,people:[]})).toEqual(first);
    } finally { vi.unstubAllGlobals(); }
  });
});
