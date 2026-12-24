/**
 * Stage 1 — deterministic pre-vis motion.
 *
 * Pure: no I/O, no clock, no LLM, no randomness except from the passed-in seed.
 * Renders an animated boxing-ring camera move with an adult presenter walking in
 * while holding a solid, high-contrast, completely blank placard, and exports the
 * placard's normalized 2D track so the web app can composite sharp HTML text on it.
 *
 * Stage 2 (h3.ts) sends the rendered clip to MiniMax-H3 as a motion reference.
 */

import type { CardTrack, CardTrackKeyframe, FinisherOutcome, RoundCardId } from "./manifest.js";

export const STAGE_WIDTH = 1280;
export const STAGE_HEIGHT = 720;

export type PrevisVariant = RoundCardId | FinisherOutcome;

export interface PrevisSpec {
  variant: PrevisVariant;
  width: number;
  height: number;
  fps: number;
  durationMs: number;
  seed: number;
  /** Interval between exported card keyframes. */
  keyframeIntervalMs?: number;
}

export interface PrevisClip {
  spec: PrevisSpec;
  frameCount: number;
  cardTrack: CardTrack;
}

type Rgb = readonly [number, number, number];
interface Pt {
  x: number;
  y: number;
}

// ---------------------------------------------------------------------------
// Deterministic PRNG (seeded, no Math.random)
// ---------------------------------------------------------------------------

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------------------
// Easing
// ---------------------------------------------------------------------------

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const lerp = (a: number, b: number, k: number): number => a + (b - a) * k;
const easeInOut = (k: number): number => {
  const t = clamp01(k);
  return t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
};
const easeOutBack = (k: number): number => {
  const t = clamp01(k);
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2;
};
const segment = (tMs: number, from: number, to: number): number => clamp01((tMs - from) / (to - from));

// ---------------------------------------------------------------------------
// Rasterizer
// ---------------------------------------------------------------------------

class Surface {
  readonly data: Uint8Array;

  constructor(
    readonly width: number,
    readonly height: number,
  ) {
    this.data = new Uint8Array(width * height * 3);
  }

  blend(x: number, y: number, color: Rgb, alpha: number): void {
    const xi = Math.round(x);
    const yi = Math.round(y);
    if (xi < 0 || yi < 0 || xi >= this.width || yi >= this.height || alpha <= 0) return;
    const i = (yi * this.width + xi) * 3;
    const a = alpha > 1 ? 1 : alpha;
    const d = this.data;
    d[i] = Math.round(d[i]! * (1 - a) + color[0] * a);
    d[i + 1] = Math.round(d[i + 1]! * (1 - a) + color[1] * a);
    d[i + 2] = Math.round(d[i + 2]! * (1 - a) + color[2] * a);
  }

  /** Convex polygon fill via scanline; `additive` brightens instead of blending. */
  fillConvex(points: readonly Pt[], color: Rgb, alpha = 1, additive = false): void {
    if (points.length < 3) return;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const p of points) {
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
    const y0 = Math.max(0, Math.floor(minY));
    const y1 = Math.min(this.height - 1, Math.ceil(maxY));
    for (let y = y0; y <= y1; y += 1) {
      const sy = y + 0.5;
      let minX = Infinity;
      let maxX = -Infinity;
      for (let i = 0; i < points.length; i += 1) {
        const a = points[i]!;
        const b = points[(i + 1) % points.length]!;
        if (a.y === b.y) continue;
        const lo = Math.min(a.y, b.y);
        const hi = Math.max(a.y, b.y);
        if (sy < lo || sy > hi) continue;
        const k = (sy - a.y) / (b.y - a.y);
        const x = a.x + (b.x - a.x) * k;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
      }
      if (minX === Infinity || maxX === -Infinity) continue;
      const xa = Math.max(0, Math.round(minX));
      const xb = Math.min(this.width - 1, Math.round(maxX));
      for (let x = xa; x <= xb; x += 1) {
        if (additive) {
          const i = (y * this.width + x) * 3;
          const d = this.data;
          d[i] = Math.min(255, d[i]! + color[0] * alpha);
          d[i + 1] = Math.min(255, d[i + 1]! + color[1] * alpha);
          d[i + 2] = Math.min(255, d[i + 2]! + color[2] * alpha);
        } else {
          this.blend(x, y, color, alpha);
        }
      }
    }
  }

  fillEllipse(cx: number, cy: number, rx: number, ry: number, color: Rgb, alpha = 1, additive = false): void {
    const steps = 28;
    const pts: Pt[] = [];
    for (let i = 0; i < steps; i += 1) {
      const a = (i / steps) * Math.PI * 2;
      pts.push({ x: cx + Math.cos(a) * rx, y: cy + Math.sin(a) * ry });
    }
    this.fillConvex(pts, color, alpha, additive);
  }

  /** Vertical gradient backdrop. */
  fillVerticalGradient(top: Rgb, bottom: Rgb): void {
    const d = this.data;
    for (let y = 0; y < this.height; y += 1) {
      const k = y / Math.max(1, this.height - 1);
      const r = Math.round(lerp(top[0], bottom[0], k));
      const g = Math.round(lerp(top[1], bottom[1], k));
      const b = Math.round(lerp(top[2], bottom[2], k));
      for (let x = 0; x < this.width; x += 1) {
        const i = (y * this.width + x) * 3;
        d[i] = r;
        d[i + 1] = g;
        d[i + 2] = b;
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Camera
// ---------------------------------------------------------------------------

interface Camera {
  cx: number;
  cy: number;
  zoom: number;
  rollDeg: number;
  shakeX: number;
  shakeY: number;
}

function project(cam: Camera, spec: PrevisSpec, p: Pt): Pt {
  const base = spec.width / STAGE_WIDTH;
  const s = base * cam.zoom;
  const dx = (p.x - cam.cx) * s;
  const dy = (p.y - cam.cy) * s;
  const r = (cam.rollDeg * Math.PI) / 180;
  const cos = Math.cos(r);
  const sin = Math.sin(r);
  return {
    x: spec.width / 2 + dx * cos - dy * sin + cam.shakeX,
    y: spec.height / 2 + dx * sin + dy * cos + cam.shakeY,
  };
}

function projectAll(cam: Camera, spec: PrevisSpec, pts: readonly Pt[]): Pt[] {
  return pts.map((p) => project(cam, spec, p));
}

// ---------------------------------------------------------------------------
// Palette (televised ringside broadcast, dark arena, bright blank card)
// ---------------------------------------------------------------------------

const PALETTE = {
  skyTop: [10, 12, 22] as Rgb,
  skyBottom: [26, 22, 34] as Rgb,
  crowd: [18, 20, 30] as Rgb,
  crowdLight: [58, 54, 74] as Rgb,
  mat: [44, 52, 78] as Rgb,
  matEdge: [30, 36, 58] as Rgb,
  apron: [16, 18, 28] as Rgb,
  rope: [196, 40, 48] as Rgb,
  ropeAlt: [232, 232, 240] as Rgb,
  post: [120, 126, 150] as Rgb,
  spotlight: [255, 244, 214] as Rgb,
  suit: [24, 28, 44] as Rgb,
  shirt: [226, 228, 236] as Rgb,
  skin: [176, 128, 104] as Rgb,
  // Ring-card model: bare arms, midriff and legs in a two-piece, boots, dark hair.
  // Gold reads clearly against the dark arena, the red ropes and the off-white card.
  outfit: [232, 178, 60] as Rgb,
  boot: [26, 28, 40] as Rgb,
  hair: [40, 26, 22] as Rgb,
  card: [246, 241, 228] as Rgb,
  cardEdge: [14, 16, 24] as Rgb,
  red: [206, 52, 60] as Rgb,
  blue: [58, 110, 214] as Rgb,
  ref: [232, 232, 240] as Rgb,
};

// ---------------------------------------------------------------------------
// Scene primitives
// ---------------------------------------------------------------------------

function drawArena(surface: Surface, cam: Camera, spec: PrevisSpec, tMs: number, seed: number): void {
  surface.fillVerticalGradient(PALETTE.skyTop, PALETTE.skyBottom);

  // Crowd band behind the ropes.
  surface.fillConvex(
    projectAll(cam, spec, [
      { x: -200, y: 150 },
      { x: 1480, y: 150 },
      { x: 1480, y: 540 },
      { x: -200, y: 540 },
    ]),
    PALETTE.crowd,
  );

  // Deterministic crowd heads and camera flashes.
  const rand = mulberry32(seed);
  for (let i = 0; i < 70; i += 1) {
    const x = -150 + rand() * 1580;
    const y = 190 + rand() * 300;
    const r = 9 + rand() * 7;
    const p = project(cam, spec, { x, y });
    const s = (spec.width / STAGE_WIDTH) * cam.zoom;
    surface.fillEllipse(p.x, p.y, r * s, r * s, PALETTE.crowdLight, 0.55);
  }
  for (let i = 0; i < 8; i += 1) {
    const phase = rand() * 4000;
    const x = -100 + rand() * 1480;
    const y = 200 + rand() * 260;
    const on = ((tMs + phase) % 4000) < 90;
    if (!on) continue;
    const p = project(cam, spec, { x, y });
    const s = (spec.width / STAGE_WIDTH) * cam.zoom;
    surface.fillEllipse(p.x, p.y, 16 * s, 16 * s, PALETTE.spotlight, 0.5, true);
  }

  // Ring apron and mat.
  surface.fillConvex(
    projectAll(cam, spec, [
      { x: 20, y: 560 },
      { x: 1260, y: 560 },
      { x: 1400, y: 760 },
      { x: -120, y: 760 },
    ]),
    PALETTE.apron,
  );
  surface.fillConvex(
    projectAll(cam, spec, [
      { x: 150, y: 520 },
      { x: 1130, y: 520 },
      { x: 1250, y: 668 },
      { x: 30, y: 668 },
    ]),
    PALETTE.mat,
  );
  surface.fillConvex(
    projectAll(cam, spec, [
      { x: 30, y: 668 },
      { x: 1250, y: 668 },
      { x: 1250, y: 684 },
      { x: 30, y: 684 },
    ]),
    PALETTE.matEdge,
  );

  // Spotlight pool on the mat.
  const pool = project(cam, spec, { x: 640, y: 600 });
  const s = (spec.width / STAGE_WIDTH) * cam.zoom;
  surface.fillEllipse(pool.x, pool.y, 380 * s, 70 * s, PALETTE.spotlight, 0.16, true);
  surface.fillEllipse(pool.x, pool.y, 240 * s, 44 * s, PALETTE.spotlight, 0.14, true);

  // Posts and ropes.
  for (const x of [150, 1130]) {
    surface.fillConvex(
      projectAll(cam, spec, [
        { x: x - 9, y: 236 },
        { x: x + 9, y: 236 },
        { x: x + 9, y: 540 },
        { x: x - 9, y: 540 },
      ]),
      PALETTE.post,
    );
  }
  const ropeYs = [268, 338, 408];
  ropeYs.forEach((y, index) => {
    const color = index === 1 ? PALETTE.ropeAlt : PALETTE.rope;
    surface.fillConvex(
      projectAll(cam, spec, [
        { x: 150, y: y - 4 },
        { x: 1130, y: y - 4 },
        { x: 1130, y: y + 4 },
        { x: 150, y: y + 4 },
      ]),
      color,
      0.92,
    );
  });
}

interface FigureOpts {
  x: number;
  feetY: number;
  scale: number;
  stride: number;
  lean: number;
  bodyColor: Rgb;
  trimColor: Rgb;
  skinColor: Rgb;
  /** Rotation of the whole figure about its feet, for knockdowns. */
  rotateDeg?: number;
  /**
   * Outfit overrides for the ring-card model. Omitted, the figure wears
   * `bodyColor` head to toe with a `trimColor` strip (the suited default used by
   * the fighters and the referee).
   */
  legColor?: Rgb;
  topColor?: Rgb;
  midriffColor?: Rgb;
  bottomColor?: Rgb;
  bootColor?: Rgb;
  hairColor?: Rgb;
}

type Xf = (p: Pt) => Pt;

const identity: Xf = (p) => p;

function rotator(pivot: Pt, deg: number): Xf {
  if (deg === 0) return identity;
  const r = (deg * Math.PI) / 180;
  const cos = Math.cos(r);
  const sin = Math.sin(r);
  return (p) => {
    const dx = p.x - pivot.x;
    const dy = p.y - pivot.y;
    return { x: pivot.x + dx * cos - dy * sin, y: pivot.y + dx * sin + dy * cos };
  };
}

/** Adult figure, stage units. Returns the (transformed) shoulder anchor for held props. */
function drawFigure(surface: Surface, cam: Camera, spec: PrevisSpec, o: FigureOpts): Pt {
  const s = o.scale;
  const hipY = o.feetY - 150 * s;
  const shoulderY = hipY - 118 * s;
  const lean = o.lean * s;
  const xf = rotator({ x: o.x, y: o.feetY }, o.rotateDeg ?? 0);

  const dressed =
    o.legColor !== undefined || o.topColor !== undefined || o.midriffColor !== undefined ||
    o.bottomColor !== undefined || o.bootColor !== undefined || o.hairColor !== undefined;
  const legColor = o.legColor ?? o.bodyColor;
  const topColor = o.topColor ?? o.bodyColor;
  const midriffColor = o.midriffColor ?? o.bodyColor;
  const bottomColor = o.bottomColor ?? o.bodyColor;
  const legLength = o.feetY - hipY;

  // Legs (walk cycle from `stride` in -1..1).
  for (const side of [-1, 1]) {
    const swing = o.stride * side * 34 * s;
    const hipLeft = o.x - 15 * s + lean * 0.4;
    const hipRight = o.x + 15 * s + lean * 0.4;
    const footLeft = o.x - 13 * s + swing;
    const footRight = o.x + 13 * s + swing;
    surface.fillConvex(
      projectAll(cam, spec, [
        { x: hipLeft, y: hipY },
        { x: hipRight, y: hipY },
        { x: footRight, y: o.feetY },
        { x: footLeft, y: o.feetY },
      ].map(xf)),
      legColor,
    );
    if (!dressed) continue;
    // Shorts: the top of each leg, following the stride.
    const shortLen = 44 * s;
    const ks = shortLen / legLength;
    surface.fillConvex(
      projectAll(cam, spec, [
        { x: hipLeft, y: hipY },
        { x: hipRight, y: hipY },
        { x: lerp(hipRight, footRight, ks), y: hipY + shortLen },
        { x: lerp(hipLeft, footLeft, ks), y: hipY + shortLen },
      ].map(xf)),
      bottomColor,
    );
    // Boots: the bottom of each leg.
    if (o.bootColor) {
      const bootLen = 46 * s;
      const kb = bootLen / legLength;
      surface.fillConvex(
        projectAll(cam, spec, [
          { x: lerp(footLeft, hipLeft, kb), y: o.feetY - bootLen },
          { x: lerp(footRight, hipRight, kb), y: o.feetY - bootLen },
          { x: footRight, y: o.feetY },
          { x: footLeft, y: o.feetY },
        ].map(xf)),
        o.bootColor,
      );
    }
  }

  if (dressed) {
    // Two-piece: cropped top, bare midriff, waistband.
    const topBottom = shoulderY + 54 * s;
    const waistTop = hipY - 18 * s;
    surface.fillConvex(
      projectAll(cam, spec, [
        { x: o.x - 34 * s + lean, y: shoulderY },
        { x: o.x + 34 * s + lean, y: shoulderY },
        { x: o.x + 31 * s + lean * 0.7, y: topBottom },
        { x: o.x - 31 * s + lean * 0.7, y: topBottom },
      ].map(xf)),
      topColor,
    );
    surface.fillConvex(
      projectAll(cam, spec, [
        { x: o.x - 31 * s + lean * 0.7, y: topBottom },
        { x: o.x + 31 * s + lean * 0.7, y: topBottom },
        { x: o.x + 28 * s + lean * 0.4, y: waistTop },
        { x: o.x - 28 * s + lean * 0.4, y: waistTop },
      ].map(xf)),
      midriffColor,
    );
    surface.fillConvex(
      projectAll(cam, spec, [
        { x: o.x - 28 * s + lean * 0.4, y: waistTop },
        { x: o.x + 28 * s + lean * 0.4, y: waistTop },
        { x: o.x + 28 * s + lean * 0.4, y: hipY + 6 * s },
        { x: o.x - 28 * s + lean * 0.4, y: hipY + 6 * s },
      ].map(xf)),
      bottomColor,
    );
  } else {
    // Torso.
    surface.fillConvex(
      projectAll(cam, spec, [
        { x: o.x - 34 * s + lean, y: shoulderY },
        { x: o.x + 34 * s + lean, y: shoulderY },
        { x: o.x + 28 * s + lean * 0.4, y: hipY + 6 * s },
        { x: o.x - 28 * s + lean * 0.4, y: hipY + 6 * s },
      ].map(xf)),
      o.bodyColor,
    );
    // Shirt / trim strip.
    surface.fillConvex(
      projectAll(cam, spec, [
        { x: o.x - 9 * s + lean, y: shoulderY + 4 * s },
        { x: o.x + 9 * s + lean, y: shoulderY + 4 * s },
        { x: o.x + 7 * s + lean * 0.5, y: hipY - 20 * s },
        { x: o.x - 7 * s + lean * 0.5, y: hipY - 20 * s },
      ].map(xf)),
      o.trimColor,
    );
  }

  // Head.
  const headStage = { x: o.x + lean * 1.15, y: shoulderY - 34 * s };
  const head = project(cam, spec, xf(headStage));
  const px = (spec.width / STAGE_WIDTH) * cam.zoom;
  if (o.hairColor) {
    // Hair behind the head, plus a ponytail, so the silhouette reads as a woman
    // before H3 does its attribute transfer.
    surface.fillEllipse(head.x, head.y - 3 * s * px, 29 * s * px, 32 * s * px, o.hairColor);
    limb(
      surface, cam, spec,
      { x: headStage.x + 24 * s, y: headStage.y - 12 * s },
      { x: headStage.x + 42 * s, y: headStage.y + 34 * s },
      10, o.hairColor, xf,
    );
  }
  surface.fillEllipse(head.x, head.y, 25 * s * px, 29 * s * px, o.skinColor);

  return xf({ x: o.x + lean, y: shoulderY + 14 * s });
}

function limb(
  surface: Surface,
  cam: Camera,
  spec: PrevisSpec,
  from: Pt,
  to: Pt,
  thickness: number,
  color: Rgb,
  xf: Xf = identity,
): void {
  const a = xf(from);
  const b = xf(to);
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const nx = (-dy / len) * thickness;
  const ny = (dx / len) * thickness;
  surface.fillConvex(
    projectAll(cam, spec, [
      { x: a.x + nx, y: a.y + ny },
      { x: b.x + nx, y: b.y + ny },
      { x: b.x - nx, y: b.y - ny },
      { x: a.x - nx, y: a.y - ny },
    ]),
    color,
  );
}

// ---------------------------------------------------------------------------
// Round-card presenter motion
// ---------------------------------------------------------------------------

interface RoundCardMotion {
  camera: Camera;
  presenterX: number;
  feetY: number;
  stride: number;
  bob: number;
  card: { cx: number; cy: number; w: number; h: number; rotDeg: number };
}

/** Per-variant choreography: which side the presenter enters from and how the camera moves. */
const ROUND_CARD_CHOREO: Record<RoundCardId, { from: number; to: number; zoomFrom: number; zoomTo: number; roll: number }> = {
  "round-1": { from: -260, to: 520, zoomFrom: 1.0, zoomTo: 1.12, roll: 0 },
  "round-2": { from: 1540, to: 760, zoomFrom: 1.04, zoomTo: 1.16, roll: 0 },
  "round-3": { from: -260, to: 640, zoomFrom: 1.08, zoomTo: 1.2, roll: -1.5 },
  "sudden-death": { from: 1540, to: 640, zoomFrom: 1.12, zoomTo: 1.26, roll: 2 },
};

function roundCardMotion(variant: RoundCardId, tMs: number, durationMs: number): RoundCardMotion {
  const choreo = ROUND_CARD_CHOREO[variant];
  const walk = easeInOut(segment(tMs, 0, 1500));
  const settle = easeOutBack(segment(tMs, 1300, 2300));
  const hold = segment(tMs, 2300, durationMs);

  const presenterX = lerp(choreo.from, choreo.to, walk);
  const walking = walk < 1 ? Math.sin((tMs / 1000) * Math.PI * 2.4) : 0;
  const bob = walking * 6 + Math.sin((tMs / 1000) * Math.PI * 1.1) * 2;

  // Camera pans with the presenter, then pushes in on the card.
  const camX = lerp(640, presenterX * 0.55 + 640 * 0.45, 0.55);
  const zoom = lerp(choreo.zoomFrom, choreo.zoomTo, easeInOut(segment(tMs, 600, durationMs)));
  const roll = choreo.roll * (1 - settle);

  // Card: held overhead with both arms for the whole shot, the way a ring-card
  // model carries it. It never drops below her head: only a small sway while she
  // walks, settling level once she stops.
  const cardW = 320;
  const cardH = 180;
  const feetY = 640;
  // feet -> hip (150) -> shoulder (118) -> head centre (34) -> head top (29).
  const headTopY = feetY - 150 - 118 - 34 - 29;
  const cardCy = headTopY - 14 - cardH / 2 + bob;
  const cardCx = presenterX + walking * (choreo.from < 640 ? 6 : -6);
  const rotDeg = walking * (choreo.from < 640 ? -2.5 : 2.5);

  return {
    camera: { cx: camX, cy: 372, zoom, rollDeg: roll, shakeX: 0, shakeY: 0 },
    presenterX,
    feetY,
    stride: walking,
    bob,
    card: { cx: cardCx, cy: cardCy, w: cardW, h: cardH, rotDeg },
  };
}

function cardCorners(card: RoundCardMotion["card"]): Pt[] {
  const r = (card.rotDeg * Math.PI) / 180;
  const cos = Math.cos(r);
  const sin = Math.sin(r);
  const hw = card.w / 2;
  const hh = card.h / 2;
  const corners: [number, number][] = [
    [-hw, -hh],
    [hw, -hh],
    [hw, hh],
    [-hw, hh],
  ];
  return corners.map(([dx, dy]) => ({
    x: card.cx + dx * cos - dy * sin,
    y: card.cy + dx * sin + dy * cos,
  }));
}

/** Axis-aligned bbox + rotation of the projected card, normalized to 0..1. */
function cardKeyframe(cam: Camera, spec: PrevisSpec, card: RoundCardMotion["card"], tMs: number): CardTrackKeyframe {
  const pts = projectAll(cam, spec, cardCorners(card));
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  const clampUnit = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
  return {
    tMs: Math.round(tMs),
    x: clampUnit(minX / spec.width),
    y: clampUnit(minY / spec.height),
    width: clampUnit((maxX - minX) / spec.width),
    height: clampUnit((maxY - minY) / spec.height),
    rotateDeg: Math.round((card.rotDeg + cam.rollDeg) * 100) / 100,
  };
}

function drawRoundCardScene(surface: Surface, spec: PrevisSpec, tMs: number): CardTrackKeyframe {
  const variant = spec.variant as RoundCardId;
  const m = roundCardMotion(variant, tMs, spec.durationMs);
  drawArena(surface, m.camera, spec, tMs, spec.seed);

  const shoulder = drawFigure(surface, m.camera, spec, {
    x: m.presenterX,
    feetY: m.feetY,
    scale: 1,
    stride: m.stride,
    lean: m.stride * 10,
    bodyColor: PALETTE.outfit,
    trimColor: PALETTE.outfit,
    skinColor: PALETTE.skin,
    legColor: PALETTE.skin,
    topColor: PALETTE.outfit,
    midriffColor: PALETTE.skin,
    bottomColor: PALETTE.outfit,
    bootColor: PALETTE.boot,
    hairColor: PALETTE.hair,
  });

  // Both arms raised to the card's bottom corners, drawn behind the card.
  const corners = cardCorners(m.card);
  const bottomLeft = corners[3]!;
  const bottomRight = corners[2]!;
  limb(surface, m.camera, spec, { x: shoulder.x - 30, y: shoulder.y }, { x: bottomLeft.x + 14, y: bottomLeft.y - 10 }, 10, PALETTE.skin);
  limb(surface, m.camera, spec, { x: shoulder.x + 30, y: shoulder.y }, { x: bottomRight.x - 14, y: bottomRight.y - 10 }, 10, PALETTE.skin);

  // Blank placard: solid fill, dark edge, zero baked text.
  const border = 8;
  const outer = cardCorners({ ...m.card, w: m.card.w + border * 2, h: m.card.h + border * 2 });
  surface.fillConvex(projectAll(m.camera, spec, outer), PALETTE.cardEdge);
  surface.fillConvex(projectAll(m.camera, spec, corners), PALETTE.card);

  return cardKeyframe(m.camera, spec, m.card, tMs);
}

// ---------------------------------------------------------------------------
// Finisher pre-vis motion
// ---------------------------------------------------------------------------

function drawFinisherScene(surface: Surface, spec: PrevisSpec, tMs: number): void {
  const outcome = spec.variant as FinisherOutcome;
  const k = clamp01(tMs / spec.durationMs);
  const shakeAmp = outcome === "decision" ? 0 : (1 - k) * 10;
  const shakeX = Math.sin(tMs / 37) * shakeAmp;
  const shakeY = Math.cos(tMs / 29) * shakeAmp * 0.6;
  const zoom = outcome === "decision" ? lerp(1.05, 1.14, easeInOut(k)) : lerp(1.0, 1.14, easeInOut(k));
  const cam: Camera = { cx: 640, cy: 380, zoom, rollDeg: outcome === "sudden_death" ? lerp(-3, 0, k) : 0, shakeX, shakeY };

  drawArena(surface, cam, spec, tMs, spec.seed);

  const fall = easeInOut(segment(tMs, 900, 2100));
  const lunge = easeInOut(segment(tMs, 0, 700));

  const aX = lerp(430, 500, lunge);
  const bX = lerp(850, 760, lunge);

  // Fighter A (red corner) — winner in ko / sudden_death.
  drawFigure(surface, cam, spec, {
    x: aX,
    feetY: 640,
    scale: 0.98,
    stride: lunge > 0 && lunge < 1 ? 0.6 : 0,
    lean: 14,
    bodyColor: PALETTE.red,
    trimColor: PALETTE.shirt,
    skinColor: PALETTE.skin,
  });
  limb(surface, cam, spec, { x: aX + 26, y: 420 }, { x: aX + 96, y: 392 }, 10, PALETTE.red);

  if (outcome === "decision") {
    // Referee between the fighters raises the winner's hand.
    const raise = easeOutBack(segment(tMs, 1200, 2400));
    const refX = 640;
    const refShoulder = drawFigure(surface, cam, spec, {
      x: refX,
      feetY: 632,
      scale: 0.94,
      stride: 0,
      lean: 0,
      bodyColor: PALETTE.ref,
      trimColor: PALETTE.apron,
      skinColor: PALETTE.skin,
    });
    const handY = lerp(refShoulder.y + 60, refShoulder.y - 120, raise);
    limb(surface, cam, spec, { x: refShoulder.x - 30, y: refShoulder.y }, { x: aX + 40, y: handY }, 10, PALETTE.ref);
    drawFigure(surface, cam, spec, {
      x: bX,
      feetY: 640,
      scale: 0.98,
      stride: 0,
      lean: -4,
      bodyColor: PALETTE.blue,
      trimColor: PALETTE.shirt,
      skinColor: PALETTE.skin,
    });
    return;
  }

  // Knocked-down fighter B (blue corner): the whole body rotates onto the canvas.
  const downX = bX - fall * 20;
  const downY = lerp(640, 606, fall);
  const rotateDeg = fall * 86;
  const bXf = rotator({ x: downX, y: downY }, rotateDeg);
  const bShoulder = drawFigure(surface, cam, spec, {
    x: downX,
    feetY: downY,
    scale: 0.98,
    stride: 0,
    lean: 0,
    rotateDeg,
    bodyColor: PALETTE.blue,
    trimColor: PALETTE.shirt,
    skinColor: PALETTE.skin,
  });
  limb(
    surface,
    cam,
    spec,
    { x: downX, y: downY - 254 },
    { x: downX + 70, y: downY - 300 + 40 * fall },
    10,
    PALETTE.blue,
    bXf,
  );
  void bShoulder;

  if (outcome === "sudden_death") {
    // Strobe flash on the deciding blow.
    const flash = Math.max(0, 1 - Math.abs(tMs - 900) / 220);
    if (flash > 0) {
      const p = project(cam, spec, { x: 690, y: 420 });
      const px = (spec.width / STAGE_WIDTH) * cam.zoom;
      surface.fillEllipse(p.x, p.y, 520 * px, 320 * px, PALETTE.spotlight, 0.5 * flash, true);
    }
  }
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export function isRoundCardVariant(variant: PrevisVariant): variant is RoundCardId {
  return variant === "round-1" || variant === "round-2" || variant === "round-3" || variant === "sudden-death";
}

export function resolvePrevisSpec(variant: PrevisVariant, overrides: Partial<PrevisSpec> = {}): PrevisSpec {
  const seedBase = [...variant].reduce((acc, ch) => acc * 31 + ch.charCodeAt(0), 7) >>> 0;
  return {
    variant,
    width: 1280,
    height: 720,
    fps: 30,
    durationMs: 4000,
    seed: seedBase,
    keyframeIntervalMs: 100,
    ...overrides,
  };
}

export function previsFrameCount(spec: PrevisSpec): number {
  return Math.max(1, Math.round((spec.durationMs / 1000) * spec.fps));
}

/** Renders one RGB24 frame. Pure and deterministic for a given spec + tMs. */
export function renderPrevisFrame(spec: PrevisSpec, tMs: number): Uint8Array {
  const surface = new Surface(spec.width, spec.height);
  if (isRoundCardVariant(spec.variant)) {
    drawRoundCardScene(surface, spec, tMs);
  } else {
    drawFinisherScene(surface, spec, tMs);
  }
  return surface.data;
}

/**
 * Card track for a round-card pre-vis clip. Keyframes are sampled on a fixed
 * interval plus the final frame, so the track is stable across re-renders.
 */
export function previsCardTrack(spec: PrevisSpec): CardTrack {
  if (!isRoundCardVariant(spec.variant)) return [];
  const variant = spec.variant;
  const interval = spec.keyframeIntervalMs ?? 100;
  const times: number[] = [];
  for (let t = 0; t < spec.durationMs; t += interval) times.push(t);
  times.push(spec.durationMs);
  return times.map((tMs) => {
    const m = roundCardMotion(variant, tMs, spec.durationMs);
    return cardKeyframe(m.camera, spec, m.card, tMs);
  });
}

export function createPrevisClip(spec: PrevisSpec): PrevisClip {
  return { spec, frameCount: previsFrameCount(spec), cardTrack: previsCardTrack(spec) };
}
