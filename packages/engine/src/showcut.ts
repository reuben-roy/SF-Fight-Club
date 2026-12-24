import {
  broadcastScriptSchema,
  type BroadcastScript,
  type Cue,
  type FighterStatus,
  type RoundNumber,
  type Slot,
} from "@sf-fight-club/schemas";

import { EngineError } from "./errors.js";

/**
 * The show cut: the same match, cut for air.
 *
 * `direct` emits every turn the fighters wrote, including the ones that
 * changed nothing. On air those reads as dead air, and after a K.O. they read
 * as a bug. `buildShowCut` drops them and re-times what is left.
 *
 * Rules, in order of authority:
 *
 * 1. Nothing that moves a bar is ever dropped. Every damage-dealing shot, every
 *    hammer, and every structural cue (intro, round title, scorecard, outcome,
 *    sudden death, finisher, winner) survives. Display HP is therefore identical
 *    to the full script at every scorecard, every round end and the match end.
 * 2. No zero-damage shot airs once a fighter is already at 0 HP.
 * 3. Zero-damage whiffs and glancing blows are dropped. A zero-damage backfire
 *    stays, because a fact-check is a decisive event and it drives `exposed`.
 * 4. A zero-damage parry stays when it carries a real defense, capped at one per
 *    round once that round already has two or more damage-dealing shots.
 *
 * Statuses are re-derived from the kept turns with the director's own rules, so
 * a removed turn can never leave a momentum badge that nothing earned.
 *
 * Pure: no I/O, no clock, no randomness. Same script in, same cut out.
 */

/** A turn never drops under the 3600 ms the arena schedules its phases against. */
const SHOW_HOLD = {
  intro: 2000,
  title: 1500,
  shot: 3600,
  crit: 4600,
  backfire: 4400,
  hammer: 2200,
  scorecard: 4000,
  outcome: 2000,
  suddenDeath: 4000,
  finisher: 2000,
  winner: 2500,
} as const;

type ShotCue = Extract<Cue, { kind: "shot" }>;
type ImpactCue = ShotCue | Extract<Cue, { kind: "hammer" }>;

interface SideState {
  momentum: boolean;
  lastTurnDealt: boolean;
  tookDamageSince: boolean;
  exposed: boolean;
  lastStand: boolean;
}

function freshSide(): SideState {
  return { momentum: false, lastTurnDealt: false, tookDamageSince: false, exposed: false, lastStand: false };
}

function other(slot: Slot): Slot {
  return slot === "A" ? "B" : "A";
}

function isImpact(cue: Cue): cue is ImpactCue {
  return cue.kind === "shot" || cue.kind === "hammer";
}

/** A zero-damage shot only survives when it still says something. */
function keepsZeroDamageShot(cue: ShotCue): boolean {
  if (cue.outcome === "backfire") return true;
  return cue.outcome === "parried" && cue.parry !== undefined;
}

function selectCues(script: BroadcastScript): Cue[] {
  const candidates: Cue[] = [];
  let down = false;
  for (const cue of script.cues) {
    // Statuses are re-derived below, so the original ones never carry over.
    if (cue.kind === "status") continue;
    if (cue.kind === "shot" && cue.damage <= 0) {
      if (down) continue;
      if (!keepsZeroDamageShot(cue)) continue;
    }
    candidates.push(cue);
    if (isImpact(cue) && (cue.hpAfter.A === 0 || cue.hpAfter.B === 0)) down = true;
  }
  return capParries(candidates);
}

/** One explanatory parry per round, once the round is already decided by two or more hits. */
function capParries(cues: readonly Cue[]): Cue[] {
  const dealingByRound = new Map<RoundNumber, number>();
  let round: RoundNumber | null = null;
  for (const cue of cues) {
    if (cue.kind === "round_title") round = cue.round;
    if (cue.kind === "shot" && cue.damage > 0 && round !== null) {
      dealingByRound.set(round, (dealingByRound.get(round) ?? 0) + 1);
    }
  }

  const parryKept = new Set<RoundNumber>();
  const out: Cue[] = [];
  round = null;
  for (const cue of cues) {
    if (cue.kind === "round_title") round = cue.round;
    if (cue.kind === "shot" && cue.damage <= 0 && cue.outcome === "parried" && cue.parry !== undefined && round !== null) {
      if ((dealingByRound.get(round) ?? 0) >= 2) {
        if (parryKept.has(round)) continue;
        parryKept.add(round);
      }
    }
    out.push(cue);
  }
  return out;
}

function holdFor(cue: Cue): number {
  switch (cue.kind) {
    case "intro":
      return SHOW_HOLD.intro;
    case "round_title":
      return SHOW_HOLD.title;
    case "shot":
      if (cue.outcome === "crit") return SHOW_HOLD.crit;
      if (cue.outcome === "backfire") return SHOW_HOLD.backfire;
      return SHOW_HOLD.shot;
    case "hammer":
      return SHOW_HOLD.hammer;
    case "scorecard":
      return SHOW_HOLD.scorecard;
    case "outcome":
      return SHOW_HOLD.outcome;
    case "sudden_death":
      return SHOW_HOLD.suddenDeath;
    case "finisher":
      return SHOW_HOLD.finisher;
    case "winner":
      return SHOW_HOLD.winner;
    case "status":
      return 0;
    default: {
      const never: never = cue;
      return never;
    }
  }
}

function withTime(cue: Cue, t: number): Cue {
  switch (cue.kind) {
    case "shot":
      return { ...cue, t };
    case "hammer":
      return { ...cue, t };
    case "intro":
      return { ...cue, t };
    case "round_title":
      return { ...cue, t };
    case "scorecard":
      return { ...cue, t };
    case "outcome":
      return { ...cue, t };
    case "sudden_death":
      return { ...cue, t };
    case "finisher":
      return { ...cue, t };
    case "winner":
      return { ...cue, t };
    case "status":
      return { ...cue, t };
    default: {
      const never: never = cue;
      return never;
    }
  }
}

function damageTarget(cue: ImpactCue): Slot {
  if (cue.kind === "hammer") return cue.target;
  return cue.outcome === "backfire" ? cue.shooter : other(cue.shooter);
}

/** Replays the kept impacts so a cut that lost damage fails loudly instead of airing. */
function finalHp(cues: readonly Cue[]): { A: number; B: number } {
  const hp = { A: 100, B: 100 };
  for (const cue of cues) {
    if (!isImpact(cue)) continue;
    hp[damageTarget(cue)] -= cue.damage;
  }
  return hp;
}

function lastHpAfter(cues: readonly Cue[]): { A: number; B: number } | undefined {
  for (let index = cues.length - 1; index >= 0; index -= 1) {
    const cue = cues[index];
    if (cue !== undefined && isImpact(cue)) return { ...cue.hpAfter };
  }
  return undefined;
}

export function buildShowCut(script: BroadcastScript): BroadcastScript {
  const kept = selectCues(script);
  const expected = lastHpAfter(script.cues);
  const replayed = finalHp(kept);
  if (expected !== undefined && (replayed.A !== expected.A || replayed.B !== expected.B)) {
    throw new EngineError(
      "hp_drift",
      `show cut ends at ${replayed.A}-${replayed.B}, the full script ends at ${expected.A}-${expected.B}`,
    );
  }

  const out: Cue[] = [];
  const ids = new Set<string>();
  const state: Record<Slot, SideState> = { A: freshSide(), B: freshSide() };
  let t = 0;
  let turn = 0;
  let statusSeq = 0;

  const claimId = (id: string): void => {
    if (ids.has(id)) throw new EngineError("duplicate_cue", `duplicate cue id ${id}`);
    ids.add(id);
  };

  const emitStatus = (target: Slot, status: FighterStatus, on: boolean): void => {
    statusSeq += 1;
    let id = `status-${statusSeq}`;
    while (ids.has(id)) {
      statusSeq += 1;
      id = `status-${statusSeq}`;
    }
    claimId(id);
    out.push({ kind: "status", id, t, target, status, on });
  };

  const trackImpact = (cue: ImpactCue): void => {
    if (cue.kind === "shot") {
      const shooter = cue.shooter;
      const target = other(shooter);
      const backfire = cue.outcome === "backfire";
      const dealt = cue.damage > 0 && !backfire;
      const took = cue.damage > 0 && backfire;
      if (backfire && !state[shooter].exposed) {
        state[shooter].exposed = true;
        emitStatus(shooter, "exposed", true);
      }
      if (dealt) {
        state[target].tookDamageSince = true;
        if (state[target].momentum) {
          state[target].momentum = false;
          emitStatus(target, "momentum", false);
        }
        if (state[shooter].lastTurnDealt && !state[shooter].tookDamageSince && !state[shooter].momentum) {
          state[shooter].momentum = true;
          emitStatus(shooter, "momentum", true);
        }
        state[shooter].lastTurnDealt = true;
        state[shooter].tookDamageSince = false;
      } else {
        state[shooter].lastTurnDealt = false;
        if (took) {
          state[shooter].tookDamageSince = true;
          if (state[shooter].momentum) {
            state[shooter].momentum = false;
            emitStatus(shooter, "momentum", false);
          }
        }
      }
    } else if (cue.damage > 0) {
      state[cue.target].tookDamageSince = true;
      if (state[cue.target].momentum) {
        state[cue.target].momentum = false;
        emitStatus(cue.target, "momentum", false);
      }
    }
    for (const fighter of ["A", "B"] as const) {
      const hp = cue.hpAfter[fighter];
      if (!state[fighter].lastStand && hp <= 25 && hp > 0) {
        state[fighter].lastStand = true;
        emitStatus(fighter, "last_stand", true);
      }
    }
  };

  const endRound = (): void => {
    for (const fighter of ["A", "B"] as const) {
      if (state[fighter].momentum) {
        state[fighter].momentum = false;
        emitStatus(fighter, "momentum", false);
      }
      state[fighter].lastTurnDealt = false;
      state[fighter].tookDamageSince = false;
    }
  };

  for (const cue of kept) {
    if (cue.kind === "scorecard") endRound();
    const placed = withTime(cue, t);
    claimId(placed.id);
    if (placed.kind === "shot") {
      turn += 1;
      out.push({ ...placed, turn });
    } else {
      out.push(placed);
    }
    t += holdFor(placed);
    if (isImpact(placed)) trackImpact(placed);
  }

  const cut = { matchId: script.matchId, directorVersion: script.directorVersion, durationMs: t, cues: out };
  const parsed = broadcastScriptSchema.safeParse(cut);
  if (!parsed.success) {
    const message = parsed.error.issues.map((issue) => issue.message).join("; ");
    throw new EngineError("bad_script", message);
  }
  return parsed.data;
}
