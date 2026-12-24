import type { Slot } from "@sf-fight-club/schemas";

import { buildCrew, drawCrew, type CrewMember } from "../art/crew.js";
import { buildMascot, drawMascot, type Mascot, type MascotState } from "../art/mascot.js";
import { drawBattleBackdrop, STAGE_HEIGHT, STAGE_WIDTH, type TimeOfDay } from "../art/stage.js";
import type { ArenaEffects } from "./effects.js";
import { spotForSlot, type BattleSpot } from "./effects.js";
import type { ArenaState, ArenaTimeline } from "./timeline.js";
import { foregroundSlot, other } from "./timeline.js";
import type { ArenaFighter, CrewMember as CrewInfo } from "./types.js";

export interface PlacedCrew {
  info: CrewInfo;
  member: CrewMember;
  acquired: boolean;
}

export interface ArenaAssets {
  mascots: Record<Slot, Mascot>;
  crew: Record<Slot, readonly PlacedCrew[]>;
  crowd: Record<Slot, readonly CrowdFigure[]>;
}

export interface CrowdFigure {
  member: CrewMember;
  x: number;
  y: number;
  phase: number;
}

export function buildArenaAssets(fighters: Record<Slot, ArenaFighter>): ArenaAssets {
  return {
    mascots: {
      A: buildMascot({ spriteSeed: fighters.A.spriteSeed, category: fighters.A.category }),
      B: buildMascot({ spriteSeed: fighters.B.spriteSeed, category: fighters.B.category }),
    },
    crew: { A: placeCrew(fighters.A), B: placeCrew(fighters.B) },
    crowd: { A: buildCrowd("A", fighters.A.clout), B: buildCrowd("B", fighters.B.clout) },
  };
}

/** Own founders stand closest to the fighter; people won stand further along the bench. */
function placeCrew(fighter: ArenaFighter): PlacedCrew[] {
  const own = fighter.crew.filter((member) => member.from === fighter.entrantId);
  const acquired = fighter.crew.filter((member) => member.from !== fighter.entrantId);
  return [
    ...own.map((info) => ({ info, member: buildCrew(info.handle), acquired: false })),
    ...acquired.map((info) => ({ info, member: buildCrew(info.handle), acquired: true })),
  ];
}

/** Clout sets crowd size and nothing else. The crowd watches from the far pier strip. */
function buildCrowd(slot: Slot, clout: number): CrowdFigure[] {
  const count = Math.max(6, Math.min(12, 5 + Math.round((clout / 100) * 7)));
  const figures: CrowdFigure[] = [];
  const startX = slot === "A" ? 84 : 196;
  for (let index = 0; index < count; index += 1) {
    figures.push({
      member: buildCrew(`crowd-${slot}-${index}`),
      x: startX + index * 17,
      y: 160 + (index % 2) * 2,
      phase: index * 0.9 + (slot === "A" ? 0 : 1.7),
    });
  }
  return figures;
}

interface Camera {
  focusX: number;
  focusY: number;
  zoom: number;
}

interface TurnPose {
  actor: Slot;
  target: Slot;
  phase: ArenaState["turn"] extends null ? never : NonNullable<ArenaState["turn"]>["phase"];
  progress: number;
}

export interface SlotLayout extends BattleSpot {
  view: "front" | "rear";
}

function smoothstep(progress: number): number {
  const clamped = Math.max(0, Math.min(1, progress));
  return clamped * clamped * (3 - 2 * clamped);
}

/**
 * Where each fighter stands this frame. The shooter is always the big
 * foreground fighter seen from behind; during turn_start they glide there
 * from the previous turn's staging.
 */
export function battleLayout(
  state: ArenaState,
  timeline: ArenaTimeline,
  reducedMotion: boolean,
): Record<Slot, SlotLayout> {
  const foreground = foregroundSlot(state, timeline);
  const settled = (slot: Slot): SlotLayout => {
    const spot = spotForSlot(slot, foreground);
    return { ...spot, view: spot.role === "foreground" ? "rear" : "front" };
  };
  const turn = state.turn;
  if (reducedMotion || !turn || turn.phase !== "turn_start") return { A: settled("A"), B: settled("B") };

  const previous = timeline.turns.find((entry) => entry.turn === turn.window.turn - 1);
  const previousForeground = previous?.cue.shooter;
  if (!previousForeground || previousForeground === foreground) {
    return { A: settled("A"), B: settled("B") };
  }
  const p = smoothstep(turn.phaseProgress);
  const arc = Math.sin(p * Math.PI);
  const blend = (slot: Slot): SlotLayout => {
    const from = spotForSlot(slot, previousForeground);
    const to = spotForSlot(slot, foreground);
    // Role, facing and view flip at the midpoint for both fighters: before
    // it each still stands in their old staging, after it in the new one.
    const arrived = p >= 0.5;
    const role = arrived ? to.role : from.role;
    // Perpendicular arc per glide direction, so the fighters pass each
    // other instead of coinciding at the midpoint.
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const len = Math.hypot(dx, dy) || 1;
    const sway = 44 * arc;
    return {
      x: lerp(from.x, to.x, p) + (-dy / len) * sway,
      y: lerp(from.y, to.y, p) + (dx / len) * sway,
      scale: lerp(from.scale, to.scale, p),
      facing: arrived ? to.facing : from.facing,
      role,
      view: role === "foreground" ? "rear" : "front",
    };
  };
  return { A: blend("A"), B: blend("B") };
}

export interface FighterSprite {
  image: HTMLImageElement;
  facing: 1 | -1;
  motion: "blueprint" | "stream";
}

export interface ArenaFrameInput {
  ctx: CanvasRenderingContext2D;
  timeline: ArenaTimeline;
  state: ArenaState;
  assets: ArenaAssets;
  effects: ArenaEffects;
  nowMs: number;
  reducedMotion: boolean;
  daylight?: boolean;
  sprites?: Partial<Record<Slot, FighterSprite>>;
}

export function drawArenaFrame(input: ArenaFrameInput): void {
  const { ctx, state, assets, effects } = input;
  const timeOfDay: TimeOfDay = input.daylight ? "day" : state.timeOfDay;
  const pose = turnPose(state);
  const layout = battleLayout(state, input.timeline, input.reducedMotion);

  ctx.save();
  const shake = input.reducedMotion ? { x: 0, y: 0 } : effects.shake();
  ctx.translate(shake.x, shake.y);
  const camera = cameraFor(state, layout, input.reducedMotion);
  ctx.translate(camera.focusX, camera.focusY);
  ctx.scale(camera.zoom, camera.zoom);
  ctx.translate(-camera.focusX, -camera.focusY);

  drawBattleBackdrop(ctx, {
    timeOfDay,
    fog: state.fog,
    timeMs: input.nowMs,
    reducedMotion: input.reducedMotion,
  });

  if (pose && !input.daylight) drawSpotlight(ctx, layout[pose.actor], timeOfDay);

  drawCrowd(ctx, input);
  drawCrews(ctx, input, pose, layout, "behind");

  for (const slot of ["A", "B"] as const) {
    const spot = layout[slot];
    const dim = pose !== null && pose.actor !== slot && !input.reducedMotion;
    ctx.save();
    if (dim && !input.sprites?.[slot]) ctx.globalAlpha = 0.62;
    const sprite = input.sprites?.[slot];
    if (sprite?.image.complete && sprite.image.naturalWidth > 0) {
      drawFighterSprite(ctx, sprite, slot, input, pose, spot);
    } else drawMascot(ctx, assets.mascots[slot], {
      x: spot.x,
      y: spot.y,
      facing: spot.facing,
      state: mascotStateAt({ slot, state: input.state, timeline: input.timeline, timeMs: input.state.timeMs }),
      timeMs: mascotClock({ slot, state: input.state }),
      corner: slot === "A" ? "left" : "right",
      scale: spot.scale,
      view: spot.view,
      reducedMotion: input.reducedMotion,
    });
    ctx.restore();
  }

  if (pose && !input.reducedMotion && !input.daylight) drawDim(ctx, pose.actor, layout);

  drawCrews(ctx, input, pose, layout, "front");

  effects.draw(ctx);
  ctx.restore();

  if (state.suddenDeath) drawFogEdge(ctx, input.nowMs, input.reducedMotion);
}

function drawFighterSprite(
  ctx: CanvasRenderingContext2D,
  sprite: FighterSprite,
  slot: Slot,
  input: ArenaFrameInput,
  pose: TurnPose | null,
  spot: SlotLayout,
): void {
  const { image } = sprite;
  const progress = pose?.progress ?? 0;
  const swing = input.reducedMotion ? 0 : Math.sin(progress * Math.PI);
  const attacking = pose?.actor === slot && pose.phase === "attack";
  const guarding = pose?.target === slot && pose.phase === "impact";
  const recoil = guarding && input.state.lastImpact?.target === slot && input.state.lastImpact.damage > 0;
  const stream = sprite.motion === "stream";
  const offset = attacking ? swing * (stream ? 46 : 32) : recoil ? -swing * 12 : 0;
  const lift =
    attacking && stream
      ? swing * 23
      : attacking
        ? swing * (spot.role === "foreground" ? -16 : 10)
        : 0;
  const bob = input.reducedMotion ? 0 : Math.sin(input.nowMs / 320) * 1.2;
  const height = spot.scale * 46;
  const scale = height / image.naturalHeight;
  const width = image.naturalWidth * scale;
  ctx.translate(spot.x + spot.facing * offset, spot.y + bob + lift);
  ctx.scale(spot.facing * sprite.facing, 1);
  ctx.imageSmoothingEnabled = true;
  if (attacking && stream && swing > 0) {
    ctx.save();
    ctx.globalAlpha *= 0.24;
    ctx.drawImage(image, -width / 2 - sprite.facing * 21 * swing, -height + 8 * swing, width, height);
    ctx.restore();
  }
  if ((attacking || guarding) && !stream && swing > 0) {
    ctx.save();
    ctx.strokeStyle = "#facc77";
    ctx.globalAlpha *= 0.8 * swing;
    ctx.lineWidth = 1.2;
    ctx.translate(width * 0.25, -height * 0.57);
    ctx.strokeRect(-18, -28, 44, 49);
    ctx.strokeRect(-12, -22, 30, 35);
    ctx.strokeRect(2, -22, 16, 18);
    ctx.restore();
  }
  ctx.drawImage(image, -width / 2, -height, width, height);
}

function turnPose(state: ArenaState): TurnPose | null {
  if (!state.turn) return null;
  const actor = state.turn.window.cue.shooter;
  return {
    actor,
    target: other(actor),
    phase: state.turn.phase,
    progress: state.turn.phaseProgress,
  };
}

function cameraFor(
  state: ArenaState,
  layout: Record<Slot, SlotLayout>,
  reducedMotion: boolean,
): Camera {
  const rest: Camera = { focusX: 240, focusY: 150, zoom: 1 };
  if (reducedMotion) return rest;
  const focusYFor = (spot: SlotLayout): number => Math.max(100, Math.min(190, spot.y - 46));
  if (state.turn) {
    const actor = state.turn.window.cue.shooter;
    const target = other(actor);
    const actorSpot = layout[actor];
    const targetSpot = layout[target];
    switch (state.turn.phase) {
      case "turn_start":
      case "menu":
        return rest;
      case "callout":
        return {
          focusX: lerp(240, actorSpot.x, Math.min(1, state.turn.phaseProgress * 2)),
          focusY: lerp(150, focusYFor(actorSpot), Math.min(1, state.turn.phaseProgress * 2)),
          zoom: lerp(1, 1.05, Math.min(1, state.turn.phaseProgress * 2)),
        };
      case "attack": {
        const ease = state.turn.phaseProgress * state.turn.phaseProgress;
        return {
          focusX: lerp(actorSpot.x, targetSpot.x, ease),
          focusY: lerp(focusYFor(actorSpot), focusYFor(targetSpot), ease),
          zoom: 1.07,
        };
      }
      case "impact":
        return { focusX: targetSpot.x, focusY: focusYFor(targetSpot), zoom: 1.13 };
      case "verdict":
        return {
          focusX: lerp(targetSpot.x, 240, state.turn.phaseProgress * 0.8),
          focusY: lerp(focusYFor(targetSpot), 150, state.turn.phaseProgress * 0.8),
          zoom: 1.05,
        };
      default: {
        const _exhaustive: never = state.turn.phase;
        return _exhaustive;
      }
    }
  }
  if (state.finisherCue) {
    const spot = layout[state.finisherCue.loser];
    return { focusX: spot.x, focusY: focusYFor(spot), zoom: 1.14 };
  }
  if (state.winnerCue) {
    const spot = layout[state.winnerCue.winner];
    return { focusX: spot.x, focusY: focusYFor(spot), zoom: 1.06 };
  }
  if (state.suddenDeath) return { focusX: 240, focusY: 148, zoom: 1.04 };
  return rest;
}

function lerp(from: number, to: number, amount: number): number {
  return from + (to - from) * amount;
}

/** Warm cone on the actor, so the dimmed side reads as shadow rather than haze. */
function drawSpotlight(ctx: CanvasRenderingContext2D, spot: SlotLayout, timeOfDay: TimeOfDay): void {
  const x = spot.x;
  const spread = spot.role === "foreground" ? 120 : 84;
  const poolY = Math.min(spot.y, STAGE_HEIGHT - 6);
  const poolRx = spot.role === "foreground" ? 128 : 72;
  const night = timeOfDay === "night";
  const edge = "rgba(255, 246, 214, 0)";
  const rim = night ? "rgba(255, 219, 110, 0.10)" : "rgba(255, 246, 214, 0.12)";
  const core = night ? "rgba(255, 219, 110, 0.26)" : "rgba(255, 246, 214, 0.3)";
  const cone = ctx.createLinearGradient(x - spread, 0, x + spread, 0);
  cone.addColorStop(0, edge);
  cone.addColorStop(0.28, rim);
  cone.addColorStop(0.5, core);
  cone.addColorStop(0.72, rim);
  cone.addColorStop(1, edge);
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(x - 24, 0);
  ctx.lineTo(x + 24, 0);
  ctx.lineTo(x + spread, poolY);
  ctx.lineTo(x - spread, poolY);
  ctx.closePath();
  ctx.fillStyle = cone;
  ctx.fill();
  const pool = ctx.createRadialGradient(x, poolY, 2, x, poolY, poolRx);
  pool.addColorStop(0, night ? "rgba(255, 226, 150, 0.34)" : "rgba(255, 240, 196, 0.36)");
  pool.addColorStop(1, "rgba(255, 240, 196, 0)");
  ctx.fillStyle = pool;
  ctx.beginPath();
  ctx.ellipse(x, poolY, poolRx, poolRx * 0.2, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawCrowd(ctx: CanvasRenderingContext2D, input: ArenaFrameInput): void {
  const { state } = input;
  const jumping = state.turn && state.turn.phase === "impact" && state.turn.window.cue.outcome === "crit";
  ctx.save();
  ctx.globalAlpha = state.timeOfDay === "night" ? 1 : 0.9;
  for (const slot of ["A", "B"] as const) {
    for (const figure of input.assets.crowd[slot]) {
      const bob = Math.sin(input.nowMs / 240 + figure.phase) > 0.55 ? -1 : 0;
      const jump = jumping ? -6 : 0;
      drawCrew(ctx, figure.member, {
        x: figure.x,
        y: figure.y + bob + jump,
        facing: slot === "A" ? 1 : -1,
        state: jumping ? "cheer" : "idle",
        timeMs: input.nowMs + figure.phase * 300,
        scale: 1.15,
        silhouette: true,
      });
    }
  }
  ctx.restore();
}

type CrewPass = "behind" | "front";

interface CrewBench {
  x: number;
  y: number;
  scale: number;
}

/** Where a crew member stands for the fighter's current staging. */
function crewBench(spot: SlotLayout, index: number, count: number): CrewBench {
  if (spot.role === "foreground") return { x: spot.x + 116 + index * 16, y: spot.y - 32, scale: 2.2 };
  return { x: spot.x + (index - (count - 1) / 2) * 13, y: spot.y - 8, scale: 1.15 };
}

function drawCrews(
  ctx: CanvasRenderingContext2D,
  input: ArenaFrameInput,
  pose: TurnPose | null,
  layout: Record<Slot, SlotLayout>,
  pass: CrewPass,
): void {
  const { state } = input;
  const winner = state.winnerCue;
  for (const slot of ["A", "B"] as const) {
    const crewState = crewStateFor(slot, state, pose);
    const entries = input.assets.crew[slot];
    const spot = layout[slot];
    entries.forEach((entry, index) => {
      const home = crewBench(spot, index, entries.length);
      let pos = home;
      let facing = spot.facing;
      let walking = false;
      if (winner && winner.winner !== slot) {
        const elapsed = state.timeMs - winner.t;
        const span = Math.max(1, input.timeline.durationMs - winner.t);
        const progress = smoothstep((elapsed - 600) / (span * 0.55));
        if (progress > 0) {
          walking = true;
          const winnerSlot = winner.winner;
          const winnerOwn = input.assets.crew[winnerSlot].filter((member) => !member.acquired).length;
          const target = crewBench(layout[winnerSlot], winnerOwn + index, entries.length);
          pos = { x: lerp(home.x, target.x, progress), y: lerp(home.y, target.y, progress), scale: lerp(home.scale, target.scale, progress) };
          facing = 1;
        }
      }
      if (pass === "behind" ? walking : !walking) return;
      drawCrew(ctx, entry.member, {
        x: pos.x,
        y: pos.y,
        facing,
        state: walking ? "walk" : crewState,
        timeMs: input.nowMs,
        scale: pos.scale,
      });
    });
  }
}

function crewStateFor(slot: Slot, state: ArenaState, pose: TurnPose | null): "idle" | "cheer" | "flinch" {
  if (!pose) return "idle";
  if (pose.phase !== "impact" && pose.phase !== "verdict") return "idle";
  if (!state.turn) return "idle";
  const outcome = state.turn.window.cue.outcome;
  if (pose.actor === slot) {
    if (outcome === "backfire") return "flinch";
    if (outcome === "hit" || outcome === "crit" || outcome === "partial" || outcome === "parried") return "cheer";
    return "idle";
  }
  if (outcome === "crit" || outcome === "hit") return "flinch";
  return "idle";
}

function mascotClock(input: { slot: Slot; state: ArenaState }): number {
  const finisher = input.state.finisherCue;
  if (finisher && finisher.loser === input.slot) return Math.max(0, input.state.timeMs - finisher.t);
  return input.state.timeMs;
}

function mascotStateAt(input: {
  slot: Slot;
  state: ArenaState;
  timeline: ArenaTimeline;
  timeMs: number;
}): MascotState {
  const { slot, state } = input;
  const hp = state.hp[slot];
  const base = hp <= 0 ? "ko" : hp <= 25 ? "critical" : hp <= 50 ? "staggered" : "idle";

  const winner = state.winnerCue;
  if (winner) {
    if (winner.winner === slot) return "victory";
    const finisher = state.finisherCue;
    if (finisher && finisher.loser === slot) return finisher.style === "ko" ? "ko" : "staggered";
    return base;
  }

  const finisher = state.finisherCue;
  if (finisher) {
    if (finisher.loser === slot) return finisher.style === "ko" ? "ko" : "staggered";
    return "victory";
  }

  const outcome = state.outcomeCue;
  if (outcome) {
    if (outcome.outcome === "KO" && slot === loserOf(state)) return "hurt";
    if (outcome.outcome === "DECISION") return base;
  }

  const beat = state.beat;
  if (beat?.kind === "hammer" && beat.target === slot && state.timeMs - beat.t > 700) return "hurt";

  const turn = state.turn;
  if (turn) {
    const cue = turn.window.cue;
    const isActor = cue.shooter === slot;
    if (isActor) {
      switch (turn.phase) {
        case "turn_start":
        case "menu":
          return base;
        case "callout":
          return turn.phaseProgress > 0.35 ? "windup" : base;
        case "attack":
          return cue.outcome === "whiff" ? "lunge" : "lunge";
        case "impact":
          return cue.outcome === "backfire" ? "hurt" : base;
        case "verdict":
          return base;
        default: {
          const _exhaustive: never = turn.phase;
          return _exhaustive;
        }
      }
    }
    if (turn.phase === "impact" || turn.phase === "verdict") {
      switch (cue.outcome) {
        case "parried":
        case "glancing":
          return "guard";
        case "hit":
        case "crit":
        case "partial":
          return turn.phase === "impact" ? "hurt" : base;
        case "whiff":
        case "backfire":
          return base;
        default: {
          const _exhaustive: never = cue.outcome;
          return _exhaustive;
        }
      }
    }
    return base;
  }

  return base;
}

function loserOf(state: ArenaState): Slot {
  const winner = state.winnerCue;
  if (winner) return other(winner.winner);
  const finisher = state.finisherCue;
  if (finisher) return finisher.loser;
  return state.hp.A <= state.hp.B ? "A" : "B";
}

/** Heavy fog settles over the deck in sudden death. */
function drawDim(ctx: CanvasRenderingContext2D, actor: Slot, layout: Record<Slot, SlotLayout>): void {
  const onLeft = layout[actor].x >= STAGE_WIDTH / 2;
  const edge = onLeft ? 0 : STAGE_WIDTH;
  const centre = STAGE_WIDTH / 2;
  const gradient = ctx.createLinearGradient(edge, 0, centre, 0);
  gradient.addColorStop(0, "rgba(12, 12, 22, 0.42)");
  gradient.addColorStop(1, "rgba(12, 12, 22, 0)");
  ctx.save();
  ctx.fillStyle = gradient;
  ctx.fillRect(Math.min(edge, centre), 0, Math.abs(centre - edge), STAGE_HEIGHT);
  ctx.restore();
}

function drawFogEdge(ctx: CanvasRenderingContext2D, nowMs: number, reducedMotion: boolean): void {
  const time = reducedMotion ? 0 : nowMs;
  const layers = [
    { y: STAGE_HEIGHT - 22, alpha: 0.3, drift: 34, rx: 74, ry: 15 },
    { y: STAGE_HEIGHT - 12, alpha: 0.24, drift: 22, rx: 96, ry: 13 },
    { y: STAGE_HEIGHT - 2, alpha: 0.16, drift: 15, rx: 120, ry: 11 },
  ];
  ctx.save();
  for (const layer of layers) {
    for (let index = 0; index < 4; index += 1) {
      const span = STAGE_WIDTH + layer.rx * 2;
      const x = ((time / layer.drift + index * 131) % span) - layer.rx;
      const y = layer.y + Math.sin(time / 1700 + index * 1.3) * 3;
      const gradient = ctx.createRadialGradient(x, y, 0, x, y, layer.rx);
      gradient.addColorStop(0, `rgba(214, 224, 236, ${layer.alpha})`);
      gradient.addColorStop(0.55, `rgba(196, 208, 222, ${layer.alpha * 0.6})`);
      gradient.addColorStop(1, "rgba(196, 208, 222, 0)");
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(1, layer.ry / layer.rx);
      ctx.translate(-x, -y);
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.arc(x, y, layer.rx, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }
  ctx.restore();
}

export { chestOf } from "./effects.js";
