import {
  ROUND_NAME_BY_NUMBER,
  broadcastScriptSchema,
  type BroadcastScript,
  type CriterionId,
  type Cue,
  type MatchEvent,
  type Move,
  type RoundNumber,
  type ShotType,
  type Slot,
} from "@sf-fight-club/schemas";
import { describe, expect, it } from "vitest";

import {
  DIRECTOR_VERSION,
  assignCorners,
  buildShowCut,
  direct,
  moveFor,
  resolveMatch,
  resolveRound,
  type ComputeLog,
  type ResolvedMatch,
} from "../src/index.js";
import { judgeCall, makeShot, rubric, scorecard, withScore } from "./helpers.js";

const at = "2026-11-05T20:00:00.000Z";

type ShotCue = Extract<Cue, { kind: "shot" }>;
type ShotOutcome = ShotCue["outcome"];

// ---------------------------------------------------------------------------
// A hand-built script, so each rule can be probed on its own.
// ---------------------------------------------------------------------------

interface ShotSpec {
  id: string;
  shooter: Slot;
  criterion: CriterionId;
  outcome: ShotOutcome;
  damage: number;
  type?: ShotType;
  headline?: string;
  claim?: string;
  judgeNote?: string;
  parry?: { defenseShotId: string; headline: string; claim?: string; judgeNote?: string };
}

interface HammerSpec {
  id: string;
  target: Slot;
  criterion: CriterionId;
  damage: number;
}

type Step = { kind: "title"; round: RoundNumber } | { kind: "shot"; spec: ShotSpec } | { kind: "hammer"; spec: HammerSpec } | { kind: "scorecard"; round: RoundNumber };

function buildScript(steps: readonly Step[]): BroadcastScript {
  const cues: Cue[] = [];
  const hp = { A: 100, B: 100 };
  let t = 0;
  let turn = 0;

  cues.push({
    kind: "intro",
    id: "intro",
    t,
    fighters: {
      A: { name: "PermitPilot", seed: 1, tier: "A", spriteSeed: "pp", corner: "left", category: "proptech" },
      B: { name: "Fogcast", seed: 8, tier: "B", spriteSeed: "fg", corner: "right", category: "climate" },
    },
  });
  t += 2000;

  for (const step of steps) {
    if (step.kind === "title") {
      cues.push({
        kind: "round_title",
        id: `r${step.round}.title`,
        t,
        round: step.round,
        name: ROUND_NAME_BY_NUMBER[step.round],
        criteria: [{ id: step.round === 1 ? "problem" : "gtm", weight: 12 }],
      });
      t += 1500;
      continue;
    }
    if (step.kind === "scorecard") {
      cues.push({
        kind: "scorecard",
        id: `r${step.round}.scorecard`,
        t,
        round: step.round,
        agreement: 1,
        rows: [{ criterion: step.round === 1 ? "problem" : "gtm", A: 8, B: 4, points: 4, hp: 20, to: "B" }],
      });
      t += 4000;
      continue;
    }
    if (step.kind === "hammer") {
      hp[step.spec.target] -= step.spec.damage;
      cues.push({
        kind: "hammer",
        id: step.spec.id,
        t,
        target: step.spec.target,
        criterion: step.spec.criterion,
        reason: "No scoring shot carried the gap",
        damage: step.spec.damage,
        hpAfter: { ...hp },
      });
      t += 2200;
      continue;
    }

    const spec = step.spec;
    const type: ShotType = spec.type ?? (spec.outcome === "parried" ? "attack" : "pitch");
    const move: Move = moveFor({ criterion: spec.criterion, type });
    const target: Slot = spec.outcome === "backfire" ? spec.shooter : spec.shooter === "A" ? "B" : "A";
    hp[target] -= spec.damage;
    turn += 1;
    cues.push({
      kind: "shot",
      id: spec.id,
      t,
      shooter: spec.shooter,
      shotId: spec.id,
      criterion: spec.criterion,
      weapon: "flame_lance",
      impact: spec.outcome === "crit" ? 3 : 2,
      outcome: spec.outcome,
      headline: spec.headline ?? `Turn ${turn}`,
      ...(spec.claim === undefined ? {} : { claim: spec.claim }),
      ...(spec.judgeNote === undefined ? {} : { judgeNote: spec.judgeNote }),
      evidence: [],
      ...(spec.parry === undefined
        ? {}
        : {
            parry: {
              defenseShotId: spec.parry.defenseShotId,
              headline: spec.parry.headline,
              move: moveFor({ criterion: spec.criterion, type: "defense" }),
              ...(spec.parry.claim === undefined ? {} : { claim: spec.parry.claim }),
              ...(spec.parry.judgeNote === undefined ? {} : { judgeNote: spec.parry.judgeNote }),
            },
          }),
      damage: spec.damage,
      hpAfter: { ...hp },
      turn,
      volley: 1,
      move,
      menu: [move],
      verdictLine: "It landed.",
    });
    t += 3600;
  }

  cues.push({ kind: "outcome", id: "outcome", t, outcome: "KO", perfect: false, pyrrhic: false });
  t += 2000;
  cues.push({ kind: "finisher", id: "finisher", t, winner: "A", loser: "B", style: "ko" });
  t += 2000;
  cues.push({ kind: "winner", id: "winner", t, winner: "A", decidedBy: "scores" });
  t += 2500;

  return broadcastScriptSchema.parse({ matchId: "m1", directorVersion: DIRECTOR_VERSION, durationMs: t, cues });
}

function shotCues(script: BroadcastScript): ShotCue[] {
  return script.cues.filter((cue): cue is ShotCue => cue.kind === "shot");
}

function finalHp(script: BroadcastScript): { A: number; B: number } {
  const hp = { A: 100, B: 100 };
  for (const cue of script.cues) {
    if (cue.kind === "hammer") hp[cue.target] -= cue.damage;
    if (cue.kind === "shot") hp[cue.outcome === "backfire" ? cue.shooter : cue.shooter === "A" ? "B" : "A"] -= cue.damage;
  }
  return hp;
}

describe("buildShowCut", () => {
  it("keeps every damage-dealing cue, so display HP is identical at the end", () => {
    const full = buildScript([
      { kind: "title", round: 1 },
      { kind: "shot", spec: { id: "s1", shooter: "A", criterion: "problem", outcome: "hit", damage: 20 } },
      { kind: "shot", spec: { id: "s2", shooter: "B", criterion: "problem", outcome: "whiff", damage: 0 } },
      { kind: "shot", spec: { id: "s3", shooter: "A", criterion: "problem", outcome: "partial", damage: 15 } },
      { kind: "hammer", spec: { id: "h1", target: "B", criterion: "problem", damage: 10 } },
      { kind: "scorecard", round: 1 },
      { kind: "title", round: 2 },
      { kind: "shot", spec: { id: "s4", shooter: "A", criterion: "gtm", outcome: "crit", damage: 55 } },
      { kind: "scorecard", round: 2 },
    ]);
    const cut = buildShowCut(full);

    expect(finalHp(cut)).toEqual(finalHp(full));
    expect(finalHp(cut)).toEqual({ A: 100, B: 0 });
    expect(shotCues(cut).map((cue) => cue.shotId)).toEqual(["s1", "s3", "s4"]);
    expect(cut.cues.filter((cue) => cue.kind === "hammer")).toHaveLength(1);
    expect(cut.cues.filter((cue) => cue.kind === "scorecard")).toHaveLength(2);
    expect(cut.cues.map((cue) => cue.kind)).toContain("intro");
    expect(cut.cues.at(-1)).toMatchObject({ kind: "winner", winner: "A" });
    for (const kind of ["intro", "round_title", "outcome", "finisher", "winner"] as const) {
      expect(cut.cues.some((cue) => cue.kind === kind), kind).toBe(true);
    }
  });

  it("airs no zero-damage shot once a fighter is already at 0 HP", () => {
    const full = buildScript([
      { kind: "title", round: 1 },
      { kind: "shot", spec: { id: "ko", shooter: "A", criterion: "problem", outcome: "crit", damage: 100 } },
      { kind: "shot", spec: { id: "after-whiff", shooter: "B", criterion: "problem", outcome: "whiff", damage: 0 } },
      { kind: "shot", spec: { id: "after-backfire", shooter: "B", criterion: "problem", outcome: "backfire", damage: 0 } },
      {
        kind: "shot",
        spec: {
          id: "after-parry",
          shooter: "B",
          criterion: "problem",
          outcome: "parried",
          damage: 0,
          parry: { defenseShotId: "d1", headline: "Blocked" },
        },
      },
      { kind: "scorecard", round: 1 },
    ]);
    const cut = buildShowCut(full);
    expect(shotCues(cut).map((cue) => cue.shotId)).toEqual(["ko"]);
  });

  it("strips zero-damage whiffs and glancing blows but keeps a zero-damage backfire", () => {
    const full = buildScript([
      { kind: "title", round: 1 },
      { kind: "shot", spec: { id: "hit", shooter: "A", criterion: "problem", outcome: "hit", damage: 20 } },
      { kind: "shot", spec: { id: "whiff", shooter: "B", criterion: "problem", outcome: "whiff", damage: 0 } },
      { kind: "shot", spec: { id: "glance", shooter: "B", criterion: "problem", outcome: "glancing", damage: 0 } },
      { kind: "shot", spec: { id: "factcheck", shooter: "B", criterion: "problem", outcome: "backfire", damage: 0 } },
      { kind: "scorecard", round: 1 },
    ]);
    const cut = buildShowCut(full);
    expect(shotCues(cut).map((cue) => cue.shotId)).toEqual(["hit", "factcheck"]);
  });

  it("keeps a decisive parry and caps extras once the round is already decided", () => {
    const decided = buildScript([
      { kind: "title", round: 1 },
      { kind: "shot", spec: { id: "hit1", shooter: "A", criterion: "problem", outcome: "hit", damage: 20 } },
      {
        kind: "shot",
        spec: {
          id: "parry1",
          shooter: "B",
          criterion: "problem",
          outcome: "parried",
          damage: 0,
          parry: { defenseShotId: "d1", headline: "Delays are normal" },
        },
      },
      {
        kind: "shot",
        spec: {
          id: "parry2",
          shooter: "B",
          criterion: "problem",
          outcome: "parried",
          damage: 0,
          parry: { defenseShotId: "d2", headline: "Covers already exist" },
        },
      },
      { kind: "shot", spec: { id: "hit2", shooter: "A", criterion: "problem", outcome: "hit", damage: 20 } },
      { kind: "scorecard", round: 1 },
    ]);
    const cut = buildShowCut(decided);
    expect(shotCues(cut).map((cue) => cue.shotId)).toEqual(["hit1", "parry1", "hit2"]);
    expect(shotCues(cut).find((cue) => cue.shotId === "parry1")?.parry?.headline).toBe("Delays are normal");

    const thin = buildScript([
      { kind: "title", round: 1 },
      { kind: "shot", spec: { id: "hit1", shooter: "A", criterion: "problem", outcome: "hit", damage: 20 } },
      {
        kind: "shot",
        spec: {
          id: "parry1",
          shooter: "B",
          criterion: "problem",
          outcome: "parried",
          damage: 0,
          parry: { defenseShotId: "d1", headline: "Delays are normal" },
        },
      },
      {
        kind: "shot",
        spec: {
          id: "parry2",
          shooter: "B",
          criterion: "problem",
          outcome: "parried",
          damage: 0,
          parry: { defenseShotId: "d2", headline: "Covers already exist" },
        },
      },
      { kind: "scorecard", round: 1 },
    ]);
    expect(shotCues(buildShowCut(thin)).map((cue) => cue.shotId)).toEqual(["hit1", "parry1", "parry2"]);
  });

  it("drops a parried shot that carries no defense at all", () => {
    const full = buildScript([
      { kind: "title", round: 1 },
      { kind: "shot", spec: { id: "bare", shooter: "B", criterion: "problem", outcome: "parried", damage: 0 } },
      { kind: "scorecard", round: 1 },
    ]);
    expect(shotCues(buildShowCut(full))).toEqual([]);
  });

  it("renumbers turns, re-times cues monotonically and updates durationMs", () => {
    const full = buildScript([
      { kind: "title", round: 1 },
      { kind: "shot", spec: { id: "s1", shooter: "A", criterion: "problem", outcome: "whiff", damage: 0 } },
      { kind: "shot", spec: { id: "s2", shooter: "A", criterion: "problem", outcome: "hit", damage: 20 } },
      { kind: "shot", spec: { id: "s3", shooter: "B", criterion: "problem", outcome: "crit", damage: 30 } },
      { kind: "scorecard", round: 1 },
    ]);
    const cut = buildShowCut(full);

    expect(shotCues(cut).map((cue) => cue.turn)).toEqual([1, 2]);
    expect(() => broadcastScriptSchema.parse(cut)).not.toThrow();
    for (let index = 1; index < cut.cues.length; index += 1) {
      expect(cut.cues[index]!.t).toBeGreaterThanOrEqual(cut.cues[index - 1]!.t);
    }
    expect(cut.durationMs).toBeGreaterThan(cut.cues.at(-1)!.t);
    expect(cut.durationMs).toBeLessThan(full.durationMs);
    // A crit holds longer than a plain hit.
    const hits = shotCues(cut);
    const crit = hits.find((cue) => cue.outcome === "crit")!;
    const hit = hits.find((cue) => cue.outcome === "hit")!;
    const spanOf = (cue: ShotCue): number => {
      const index = cut.cues.indexOf(cue);
      const next = cut.cues.slice(index + 1).find((item) => item.kind !== "status");
      return (next?.t ?? cut.durationMs) - cue.t;
    };
    expect(spanOf(crit)).toBeGreaterThan(spanOf(hit));
    expect(spanOf(hit)).toBeGreaterThanOrEqual(3600);
  });

  it("re-derives statuses from the kept turns and never leaves a dangling badge", () => {
    const full = buildScript([
      { kind: "title", round: 1 },
      { kind: "shot", spec: { id: "a1", shooter: "A", criterion: "problem", outcome: "hit", damage: 20 } },
      { kind: "shot", spec: { id: "a2", shooter: "A", criterion: "problem", outcome: "whiff", damage: 0 } },
      { kind: "shot", spec: { id: "a3", shooter: "A", criterion: "problem", outcome: "hit", damage: 20 } },
      { kind: "scorecard", round: 1 },
    ]);
    const cut = buildShowCut(full);
    const statuses = cut.cues.filter((cue) => cue.kind === "status");

    // The whiff is gone, so A now deals on two turns in a row and earns momentum.
    const on = statuses.find((cue) => cue.kind === "status" && cue.status === "momentum" && cue.on);
    expect(on).toMatchObject({ target: "A", status: "momentum", on: true });
    const secondDeal = shotCues(cut).at(-1)!;
    expect(cut.cues.indexOf(on!)).toBeGreaterThan(cut.cues.indexOf(secondDeal));

    // Every badge switches off only after it switched on, and the round reset lands before the scorecard.
    const seen = new Set<string>();
    for (const cue of statuses) {
      if (cue.kind !== "status") continue;
      const key = `${cue.target}:${cue.status}`;
      if (cue.on) seen.add(key);
      else expect(seen.has(key), `${key} switched off before it switched on`).toBe(true);
    }
    const scorecard = cut.cues.find((cue) => cue.kind === "scorecard")!;
    const off = statuses.find((cue) => cue.kind === "status" && cue.status === "momentum" && !cue.on);
    expect(cut.cues.indexOf(off!)).toBeLessThan(cut.cues.indexOf(scorecard));
  });

  it("is pure: the same script always cuts the same way", () => {
    const full = buildScript([
      { kind: "title", round: 1 },
      { kind: "shot", spec: { id: "s1", shooter: "A", criterion: "problem", outcome: "hit", damage: 20 } },
      { kind: "shot", spec: { id: "s2", shooter: "B", criterion: "problem", outcome: "whiff", damage: 0 } },
      { kind: "scorecard", round: 1 },
    ]);
    expect(buildShowCut(full)).toEqual(buildShowCut(full));
  });
});

// ---------------------------------------------------------------------------
// The cut against a real directed script.
// ---------------------------------------------------------------------------

interface RoundSpec {
  a1: ReturnType<typeof makeShot>[];
  b1: ReturnType<typeof makeShot>[];
  a2: ReturnType<typeof makeShot>[];
  b2: ReturnType<typeof makeShot>[];
  scores: Record<CriterionId, { A: number; B: number }>;
  verdicts: { shotId: string; verdict: "landed" | "partial" | "glancing" | "parried" | "whiff"; impact: 0 | 1 | 2 | 3; note: string }[];
}

function directed(specs: readonly RoundSpec[]): BroadcastScript {
  const preset = rubric();
  const rounds = specs.map((spec, index) => {
    const round = (index + 1) as RoundNumber;
    return resolveRound({
      round,
      rubric: preset,
      ab: judgeCall("AB", round, spec.scores, { shots: spec.verdicts, callId: `s${round}-AB` }),
      ba: judgeCall("BA", round, spec.scores, { shots: spec.verdicts, callId: `s${round}-BA` }),
      shots: { A: [...spec.a1, ...spec.a2], B: [...spec.b1, ...spec.b2] },
      factChecks: [],
    });
  });
  const result: ResolvedMatch = resolveMatch({ rubric: preset, rounds });
  return direct(logFrom(rounds, result, eventsFor(specs)), DIRECTOR_VERSION, "presentation");
}

function logFrom(rounds: readonly ReturnType<typeof resolveRound>[], result: ResolvedMatch, extra: ComputeLog["events"]): ComputeLog {
  const corners = assignCorners("showcut-seed");
  let seq = 1;
  const events: MatchEvent[] = [
    { type: "match.locked", matchId: "m1", seq: seq++, stepKey: "lock", at, matchSeed: "showcut-seed", buildHash: "abc123", corners },
  ];
  for (const resolution of rounds) {
    events.push({ type: "round.resolved", matchId: "m1", seq: seq++, stepKey: `r${resolution.round}/resolved`, at, resolution });
  }
  events.push({ type: "match.resolved", matchId: "m1", seq: seq++, stepKey: "resolve", at, resolution: result.resolution });
  for (const event of extra) events.push({ ...event, seq: seq++ });
  return {
    matchId: "m1",
    events,
    rubric: rubric(),
    fighters: {
      A: { name: "PermitPilot", seed: 1, tier: "A", spriteSeed: "pp", category: "proptech" },
      B: { name: "Fogcast", seed: 8, tier: "B", spriteSeed: "fg", category: "climate" },
    },
  };
}

function eventsFor(specs: readonly RoundSpec[]): MatchEvent[] {
  const events: MatchEvent[] = [];
  specs.forEach((spec, index) => {
    const round = (index + 1) as RoundNumber;
    events.push(volleyEvent(round, "pitch_strike", "A", spec.a1));
    events.push(volleyEvent(round, "pitch_strike", "B", spec.b1));
    events.push(volleyEvent(round, "counter", "A", spec.a2));
    events.push(volleyEvent(round, "counter", "B", spec.b2));
  });
  return events;
}

function volleyEvent(round: RoundNumber, kind: "pitch_strike" | "counter", fighter: Slot, shots: ReturnType<typeof makeShot>[]): MatchEvent {
  return {
    type: "volley.submitted",
    matchId: "m1",
    seq: 1,
    stepKey: `r${round}/${kind}/${fighter}`,
    at,
    callId: "call",
    volley: { matchId: "m1", round, kind, fighter, shots, wordCount: 20, truncated: false, refused: false },
  };
}

const KO_SPECS: RoundSpec[] = [
  {
    a1: [makeShot({ id: "r1.v1.A.s1", type: "pitch", criterion: "problem", claim: "Contractors wait months for a permit." })],
    b1: [makeShot({ id: "r1.v1.B.s1", type: "attack", criterion: "problem", claim: "The marine layer empties patios." })],
    a2: [],
    b2: [],
    scores: withScore(scorecard(5), "problem", { A: 9, B: 2 }),
    verdicts: [
      { shotId: "r1.v1.A.s1", verdict: "landed", impact: 3, note: "The backlog is dated and named." },
      { shotId: "r1.v1.B.s1", verdict: "whiff", impact: 0, note: "The patio pain is real but smaller." },
    ],
  },
  {
    a1: [
      makeShot({ id: "r2.v1.A.s1", type: "attack", criterion: "moat", claim: "Permit history compounds." }),
      makeShot({ id: "r2.v1.A.s2", type: "pitch", criterion: "moat", claim: "Every filing trains the next chase." }),
    ],
    b1: [makeShot({ id: "r2.v1.B.s1", type: "attack", criterion: "moat", claim: "Playbooks walk out the door." })],
    a2: [],
    b2: [
      makeShot({
        id: "r2.v2.B.s1",
        type: "defense",
        criterion: "moat",
        respondsTo: "r2.v1.A.s1",
        headline: "History exports",
        claim: "Venues can take the ledger anywhere.",
      }),
    ],
    scores: withScore(scorecard(5), "moat", { A: 9, B: 2 }),
    verdicts: [
      { shotId: "r2.v1.A.s1", verdict: "parried", impact: 2, note: "The export answer lands." },
      { shotId: "r2.v1.A.s2", verdict: "landed", impact: 2, note: "Compounding is argued, not shown." },
      { shotId: "r2.v1.B.s1", verdict: "whiff", impact: 0, note: "No leak was documented." },
      { shotId: "r2.v2.B.s1", verdict: "landed", impact: 2, note: "The defense works; the ledger does travel." },
    ],
  },
  {
    a1: [
      makeShot({ id: "r3.v1.A.s1", type: "pitch", criterion: "gtm", claim: "Expediters already charge for the chase." }),
      makeShot({ id: "r3.v1.A.s2", type: "pitch", criterion: "gtm", claim: "The channel is the shops, not the city." }),
    ],
    b1: [
      makeShot({ id: "r3.v1.B.s1", type: "attack", criterion: "gtm", claim: "Desks buy at glacial speed." }),
      makeShot({ id: "r3.v1.B.s2", type: "attack", criterion: "gtm", claim: "Procurement takes years." }),
    ],
    a2: [],
    b2: [],
    scores: withScore(scorecard(5), "gtm", { A: 9, B: 2 }),
    verdicts: [
      { shotId: "r3.v1.A.s1", verdict: "landed", impact: 3, note: "A paying channel is named." },
      { shotId: "r3.v1.A.s2", verdict: "landed", impact: 2, note: "The buyer is concrete." },
      { shotId: "r3.v1.B.s1", verdict: "whiff", impact: 0, note: "Expediters are the buyer." },
      { shotId: "r3.v1.B.s2", verdict: "whiff", impact: 0, note: "Asserted without a cycle time." },
    ],
  },
];

describe("buildShowCut on a directed script", () => {
  it("carries the debate copy from the shot and the judge verdict", () => {
    const script = directed(KO_SPECS);
    const attack = shotCues(script).find((cue) => cue.shotId === "r2.v1.A.s1")!;
    expect(attack.claim).toBe("Permit history compounds.");
    expect(attack.judgeNote).toBe("The export answer lands.");
    expect(attack.parry).toMatchObject({
      defenseShotId: "r2.v2.B.s1",
      headline: "History exports",
      claim: "Venues can take the ledger anywhere.",
      judgeNote: "The defense works; the ledger does travel.",
    });
  });

  it("cuts a directed K.O. without losing damage or airing a shot after the bell", () => {
    const full = directed(KO_SPECS);
    const cut = buildShowCut(full);

    expect(() => broadcastScriptSchema.parse(cut)).not.toThrow();
    expect(finalHp(cut)).toEqual(finalHp(full));
    expect(finalHp(cut).B).toBe(0);

    let down = false;
    for (const cue of cut.cues) {
      if (cue.kind === "shot") {
        if (down) expect(cue.damage, `${cue.shotId} airs after the K.O.`).toBeGreaterThan(0);
      }
      if (cue.kind === "shot" || cue.kind === "hammer") {
        if (cue.hpAfter.A === 0 || cue.hpAfter.B === 0) down = true;
      }
    }

    const kept = shotCues(cut);
    expect(kept.map((cue) => cue.turn)).toEqual(kept.map((_, index) => index + 1));
    expect(kept.length).toBeLessThan(shotCues(full).length);
    expect(cut.durationMs).toBeLessThan(full.durationMs);
    for (const cue of kept) {
      expect(cue.claim, cue.shotId).toBeTruthy();
      expect(cue.judgeNote, cue.shotId).toBeTruthy();
    }
  });
});
