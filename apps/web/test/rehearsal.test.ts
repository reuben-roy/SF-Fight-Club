import { expect, it } from "vitest";
import { DEMO_MATCHES } from "../src/arena/fixtures/index.js";
import demo from "../src/arena/fixtures/demo.json";

it("keeps every argument, rebuttal and judge note in the arena rehearsal", () => {
  expect(DEMO_MATCHES.map((m) => m.script)).toEqual(demo.matches.map((m) => m.script));
  const shots = DEMO_MATCHES.flatMap((m) => m.script.cues.filter((c) => c.kind === "shot"));
  expect(shots.length).toBeGreaterThan(0);
  expect(shots.every((c) => c.claim && c.judgeNote)).toBe(true);
});
