import { describe, expect, it } from "vitest";

import { WEEKLY_WEIGHIN_TOTAL, weeklyDraw } from "../src/index.js";

const ids = ["alpha", "bravo", "charlie", "delta", "echo", "foxtrot", "golf", "hotel"];

describe("weekly draw", () => {
  it("is reproducible from the week key and the collected order", () => {
    const first = weeklyDraw(ids, "2026-12-04");
    const second = weeklyDraw(ids, "2026-12-04");
    expect(first.seed).toBe("hn-weekly-2026-12-04");
    expect(second.bracket).toEqual(first.bracket);
  });

  it("enters every entrant level, so both sides of a card open at the same line", () => {
    const draw = weeklyDraw(ids, "2026-12-04");
    expect(draw.entrants.every((entrant) => entrant.weighinTotal === WEEKLY_WEIGHIN_TOTAL)).toBe(true);
    expect(draw.bracket.seedingMode).toBe("random");
    expect(draw.bracket.seedingFallback).toBeNull();
    expect(draw.bracket.entrants.map((entrant) => entrant.seed).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it("draws a different card for a different week", () => {
    expect(weeklyDraw(ids, "2026-12-11").bracket.matches).not.toEqual(weeklyDraw(ids, "2026-12-04").bracket.matches);
  });

  it("refuses a draw with no week key", () => {
    expect(() => weeklyDraw(ids, "  ")).toThrow(/week key/);
  });
});
