import { describe, expect, it } from "vitest";

import { SOUND_LABELS, SOUND_NAMES, createSoundKit } from "../src/art/sound.js";

describe("createSoundKit", () => {
  it("lists the bell, fact-check and verdict in the sound palette", () => {
    expect(SOUND_NAMES).toEqual(expect.arrayContaining(["bell", "factcheck", "verdict"]));
    expect(Object.keys(SOUND_LABELS).sort()).toEqual([...SOUND_NAMES].sort());
  });

  it("never throws without Web Audio", () => {
    const kit = createSoundKit();
    expect(kit.isMuted()).toBe(true);
    kit.setMuted(false);
    for (const name of SOUND_NAMES) {
      expect(() => kit.play(name)).not.toThrow();
    }
    kit.setMuted(true);
    kit.play("ko");
    kit.dispose();
  });
});
