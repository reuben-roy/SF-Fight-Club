/**
 * Measure the blank placard in a generated clip.
 *
 * The pre-vis track is the plan; H3 follows it but does not land on it exactly.
 * This module finds the bright, flat, low-saturation placard in a decoded frame
 * and returns its normalized bounding box and rotation, so the web app can
 * composite text where the card really is.
 *
 * Pure: takes an RGB24 frame, returns numbers. No I/O.
 */

export interface CardDetection {
  /** Top-left of the bounding box, normalized 0..1. */
  x: number;
  y: number;
  /** Normalized size of the bounding box. */
  width: number;
  height: number;
  /** Clockwise rotation of the card's long axis, in degrees. */
  rotateDeg: number;
  /** Fraction of the oriented bounding box that is card-coloured. A solid card is near 1. */
  fill: number;
}

export interface DetectOptions {
  /** Minimum channel value for a card pixel. */
  minBrightness?: number;
  /** Maximum channel spread for a card pixel (keeps coloured ropes and lights out). */
  maxSpread?: number;
  /** Minimum fraction of the frame the card must cover. */
  minArea?: number;
  /** Minimum fill ratio for the detection to count. */
  minFill?: number;
}

const DEFAULTS = {
  minBrightness: 165,
  maxSpread: 46,
  minArea: 0.012,
  minFill: 0.72,
} as const;

/**
 * Brightness floors tried in order, strictest first. A dimly lit card (H3 can
 * render the placard well below pure white) still gets measured, while a
 * brightly lit clip keeps the strict threshold that rejects shirts and ropes.
 */
const BRIGHTNESS_LADDER = [165, 150, 140, 130] as const;

/** How far below the seed brightness a card may shade before it stops growing. */
const HYSTERESIS_DROP = 50;

/**
 * Find the largest solid bright quadrilateral-ish region.
 * Returns null when nothing plausible is present (glare, occlusion, no card).
 */
export function detectCard(frame: Uint8Array, width: number, height: number, options: DetectOptions = {}): CardDetection | null {
  if (options.minBrightness !== undefined) {
    return detectAtBrightness(frame, width, height, options.minBrightness, options);
  }
  for (const minBrightness of BRIGHTNESS_LADDER) {
    const detection = detectAtBrightness(frame, width, height, minBrightness, options);
    if (detection) return detection;
  }
  return null;
}

function detectAtBrightness(
  frame: Uint8Array,
  width: number,
  height: number,
  minBrightness: number,
  options: DetectOptions,
): CardDetection | null {
  const maxSpread = options.maxSpread ?? DEFAULTS.maxSpread;
  const minArea = options.minArea ?? DEFAULTS.minArea;
  const minFill = options.minFill ?? DEFAULTS.minFill;
  const weakFloor = Math.max(40, minBrightness - HYSTERESIS_DROP);

  // Two masks: a strict "seed" mask and a looser "grow" mask. A real card is
  // seeded by bright pixels and then grown into its own shaded edges, so a
  // gradient across the placard does not truncate the measured box.
  const mask = new Uint8Array(width * height);
  const strong = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < mask.length; i += 1, p += 3) {
    const r = frame[p]!;
    const g = frame[p + 1]!;
    const b = frame[p + 2]!;
    const lo = Math.min(r, g, b);
    const hi = Math.max(r, g, b);
    if (hi - lo > maxSpread) continue;
    if (lo >= weakFloor) mask[i] = 1;
    if (lo >= minBrightness) strong[i] = 1;
  }

  const labels = new Int32Array(width * height);
  const stack: number[] = [];
  let best: { label: number; count: number; strongCount: number } | null = null;
  let nextLabel = 0;

  for (let start = 0; start < mask.length; start += 1) {
    if (mask[start] !== 1 || labels[start] !== 0) continue;
    nextLabel += 1;
    let count = 0;
    let strongCount = 0;
    stack.push(start);
    labels[start] = nextLabel;
    while (stack.length > 0) {
      const index = stack.pop()!;
      count += 1;
      if (strong[index] === 1) strongCount += 1;
      const x = index % width;
      const y = (index - x) / width;
      if (x > 0) {
        const left = index - 1;
        if (mask[left] === 1 && labels[left] === 0) {
          labels[left] = nextLabel;
          stack.push(left);
        }
      }
      if (x < width - 1) {
        const right = index + 1;
        if (mask[right] === 1 && labels[right] === 0) {
          labels[right] = nextLabel;
          stack.push(right);
        }
      }
      if (y > 0) {
        const up = index - width;
        if (mask[up] === 1 && labels[up] === 0) {
          labels[up] = nextLabel;
          stack.push(up);
        }
      }
      if (y < height - 1) {
        const down = index + width;
        if (mask[down] === 1 && labels[down] === 0) {
          labels[down] = nextLabel;
          stack.push(down);
        }
      }
    }
    // Only regions seeded by bright pixels can be the card.
    if (strongCount / count < 0.25) continue;
    if (!best || count > best.count) best = { label: nextLabel, count, strongCount };
  }

  if (!best) return null;
  if (best.count / (width * height) < minArea) return null;

  // Bounding box and second moments of the winning component.
  let minX = width;
  let maxX = -1;
  let minY = height;
  let maxY = -1;
  let sumX = 0;
  let sumY = 0;
  for (let index = 0; index < labels.length; index += 1) {
    if (labels[index] !== best.label) continue;
    const x = index % width;
    const y = (index - x) / width;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    sumX += x;
    sumY += y;
  }
  const meanX = sumX / best.count;
  const meanY = sumY / best.count;

  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (let index = 0; index < labels.length; index += 1) {
    if (labels[index] !== best.label) continue;
    const x = index % width;
    const y = (index - x) / width;
    const dx = x - meanX;
    const dy = y - meanY;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
  }

  // Principal axis: the long side of a landscape card.
  const theta = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  let rotateDeg = (theta * 180) / Math.PI;
  if (rotateDeg > 90) rotateDeg -= 180;
  if (rotateDeg < -90) rotateDeg += 180;

  // Plausibility is measured against the oriented box, so a tilted card is not
  // rejected just because its axis-aligned bounding box has empty corners.
  const ux = Math.cos(theta);
  const uy = Math.sin(theta);
  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;
  for (let index = 0; index < labels.length; index += 1) {
    if (labels[index] !== best.label) continue;
    const x = index % width;
    const y = (index - x) / width;
    const u = x * ux + y * uy;
    const v = -x * uy + y * ux;
    if (u < minU) minU = u;
    if (u > maxU) maxU = u;
    if (v < minV) minV = v;
    if (v > maxV) maxV = v;
  }
  const orientedArea = (maxU - minU + 1) * (maxV - minV + 1);
  const fill = best.count / orientedArea;
  if (fill < minFill) return null;

  const boxWidth = maxX - minX + 1;
  const boxHeight = maxY - minY + 1;

  return {
    x: minX / width,
    y: minY / height,
    width: boxWidth / width,
    height: boxHeight / height,
    rotateDeg: Math.round(rotateDeg * 100) / 100,
    fill: Math.round(fill * 1000) / 1000,
  };
}

/** Maximum normalized centre/size drift between two detections. */
export function detectionDrift(a: CardDetection, b: CardDetection): number {
  const centre = Math.hypot(a.x + a.width / 2 - (b.x + b.width / 2), a.y + a.height / 2 - (b.y + b.height / 2));
  const size = Math.max(Math.abs(a.width - b.width), Math.abs(a.height - b.height));
  return Math.max(centre, size);
}
