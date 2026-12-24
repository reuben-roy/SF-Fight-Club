import { afterEach, describe, expect, it, vi } from "vitest";

import { demoBundleSchema } from "../src/data/demo-bundle.js";
import { DEMO_BUNDLE } from "../src/data/generated/demo.js";
import {
  initialAppState,
  loadPersistedState,
  resetRequested,
  selectSeasonRecord,
  savePersistedState,
  STORAGE_KEY,
} from "../src/data/store.js";
import { DEMO_RESULTS, TOURNAMENT } from "./tournament-fixture.js";

const bundle = DEMO_BUNDLE;
const matchId = "demo-r0s0";

describe("demo bundle drift", () => {
  it("parses the committed bundle through the zod schema", () => {
    expect(() => demoBundleSchema.parse(DEMO_BUNDLE)).not.toThrow();
  });

  it("holds the spec section 7 field", () => {
    expect(bundle.entrants.map((e) => e.id)).toEqual([
      "permitpilot",
      "dermalens",
      "flakehunter",
      "tabclear",
      "paperroute",
      "curbbot",
      "looproom",
      "fogcast",
    ]);
    expect(bundle.matches).toHaveLength(7);
    expect(bundle.buildHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("resolves the tournament exactly as specified", () => {
    const bySlot = new Map(bundle.matches.map((m) => [`r${m.roundIndex}s${m.slotIndex}`, m]));
    const winner = (slot: string): string => {
      const match = bySlot.get(slot);
      if (!match) throw new Error(`no match ${slot}`);
      return match.winnerId;
    };
    expect(winner("r0s0")).toBe("permitpilot");
    expect(winner("r0s1")).toBe("tabclear");
    expect(winner("r0s2")).toBe("dermalens");
    expect(winner("r0s3")).toBe("curbbot");
    expect(winner("r1s0")).toBe("permitpilot");
    expect(winner("r1s1")).toBe("curbbot");
    expect(winner("r2s0")).toBe("permitpilot");

    const resolution = (slot: string) => {
      const match = bySlot.get(slot);
      if (!match) throw new Error(`no match ${slot}`);
      return match.resolution;
    };
    expect(resolution("r0s0").outcome).toBe("KO");
    expect(resolution("r0s1").outcome).toBe("DECISION");
    expect(resolution("r0s1").decisionType).toBe("unanimous");
    expect(resolution("r0s2").outcome).toBe("KO");
    expect(resolution("r0s2").perfect).toBe(true);
    expect(resolution("r0s3").outcome).toBe("DECISION");
    expect(resolution("r0s3").decisionType).toBe("majority");
    expect(resolution("r1s0").outcome).toBe("KO");
    expect(resolution("r1s1").outcome).toBe("DECISION");
    expect(resolution("r1s1").decisionType).toBe("unanimous");
    expect(resolution("r2s0").outcome).toBe("SUDDEN_DEATH");
    expect(resolution("r2s0").decidedBy).toBe("sudden_death_judge");
  });
});

describe("persistence", () => {
  const store = new Map<string, string>();

  afterEach(() => {
    store.clear();
    vi.unstubAllGlobals();
  });

  function fakeWindow(): void {
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (key: string): string | null => store.get(key) ?? null,
        setItem: (key: string, value: string): void => {
          store.set(key, value);
        },
        removeItem: (key: string): void => {
          store.delete(key);
        },
      },
    });
  }

  it("round-trips state through localStorage", () => {
    fakeWindow();
    const state = {
      ...initialAppState(TOURNAMENT), wallet: 850, nextBetId: 3,
      hostPicks: { "demo-r0s0": { entrantId: "permitpilot", reason: "It saves contractors time." } },
    };
    savePersistedState(state);
    expect(store.has(STORAGE_KEY)).toBe(true);
    expect(loadPersistedState(TOURNAMENT)).toEqual(state);
  });

  it("round-trips an installed result and its settlement", () => {
    fakeWindow();
    const result = DEMO_RESULTS[matchId];
    if (!result) throw new Error("no recorded match");
    const state = {
      ...initialAppState(TOURNAMENT),
      statuses: { ...initialAppState(TOURNAMENT).statuses, [matchId]: "complete" as const },
      results: { [matchId]: result },
      bets: [{ id: "bet-1", matchId, entrantId: result.winnerId, stake: 100 }],
      // The settled payout of that stake, kept verbatim across the reload.
      payouts: { [matchId]: 117 },
      wallet: 900,
      completedOrder: [matchId],
      nextBetId: 2,
    };
    savePersistedState(state);
    expect(loadPersistedState(TOURNAMENT)).toEqual(state);
  });

  it("loads a store written before host picks and payouts existed", () => {
    fakeWindow();
    const result = DEMO_RESULTS[matchId];
    if (!result) throw new Error("no recorded match");
    const loser = result.winnerId === result.entrantA ? result.entrantB : result.entrantA;
    const fresh = initialAppState(TOURNAMENT);
    // A store written before host picks and payouts existed: those fields are absent.
    const legacy = {
      version: fresh.version,
      statuses: { ...fresh.statuses, [matchId]: "complete" },
      results: { [matchId]: result },
      bets: [{ id: "bet-1", matchId, entrantId: loser, stake: 100 }],
      wallet: fresh.wallet,
      completedOrder: [matchId],
      turnsSeen: fresh.turnsSeen,
      nextBetId: 2,
    };
    store.set(STORAGE_KEY, JSON.stringify(legacy));
    const loaded = loadPersistedState(TOURNAMENT);
    if (!loaded) throw new Error("legacy state did not load");
    expect(loaded.hostPicks).toEqual({});
    expect(loaded.wallet).toBe(1000);
    // A losing solo bet pays nothing: the settlement is re-derived from the result.
    expect(loaded.payouts[matchId]).toBe(0);
    expect(selectSeasonRecord(loaded)).toEqual({ wins: 0, losses: 1, netProfit: -100 });
  });

  it("drops a stored result the bracket does not resolve to", () => {
    fakeWindow();
    const result = DEMO_RESULTS[matchId];
    if (!result) throw new Error("no recorded match");
    const loser = result.winnerId === result.entrantA ? result.entrantB : result.entrantA;
    const fresh = initialAppState(TOURNAMENT);
    store.set(STORAGE_KEY, JSON.stringify({
      ...fresh,
      statuses: { ...fresh.statuses, [matchId]: "complete" },
      results: { [matchId]: { ...result, winnerId: loser } },
      completedOrder: [matchId],
    }));
    const loaded = loadPersistedState(TOURNAMENT);
    if (!loaded) throw new Error("tampered state did not load");
    expect(loaded.results).toEqual({});
    expect(loaded.statuses[matchId]).toBe("locked");
    expect(loaded.completedOrder).toEqual([]);
  });

  it("starts fresh on corrupt, foreign, or missing data", () => {
    fakeWindow();
    expect(loadPersistedState(TOURNAMENT)).toBeNull();
    store.set(STORAGE_KEY, "not json{");
    expect(loadPersistedState(TOURNAMENT)).toBeNull();
    store.set(STORAGE_KEY, JSON.stringify({ version: 2, nope: true }));
    expect(loadPersistedState(TOURNAMENT)).toBeNull();
    store.set(STORAGE_KEY, JSON.stringify({ ...initialAppState(TOURNAMENT), wallet: -5 }));
    expect(loadPersistedState(TOURNAMENT)).toBeNull();
  });

  it("starts fresh on a store from an older app version", () => {
    fakeWindow();
    store.set(STORAGE_KEY, JSON.stringify({ ...initialAppState(TOURNAMENT), version: 1 }));
    expect(loadPersistedState(TOURNAMENT)).toBeNull();
  });
});

describe("resetRequested", () => {
  it("detects ?reset=1", () => {
    expect(resetRequested("?reset=1")).toBe(true);
    expect(resetRequested("?foo=bar&reset=1")).toBe(true);
    expect(resetRequested("")).toBe(false);
    expect(resetRequested("?reset=0")).toBe(false);
    expect(resetRequested("?reset=10")).toBe(false);
  });
});
