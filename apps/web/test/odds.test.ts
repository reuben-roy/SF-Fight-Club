import { describe, expect, it } from "vitest";

import {
  CHIP_VALUES,
  computeFixedOdds,
  computePool,
  HOUSE_SEED_TOTAL,
  houseSplit,
  isValidStake,
  settleBets,
  settleHostBets,
  STARTING_WALLET,
  weighInPrior,
} from "../src/bets/odds.js";

describe("weighInPrior", () => {
  it("is a coin flip on equal weigh-ins", () => {
    expect(weighInPrior(70, 70)).toBeCloseTo(0.5, 10);
  });

  it("favors the heavier side", () => {
    expect(weighInPrior(78.5, 44)).toBeGreaterThan(0.9);
    expect(weighInPrior(44, 78.5)).toBeLessThan(0.1);
  });
});

describe("houseSplit", () => {
  it("seeds exactly S$500 split by the prior", () => {
    const split = houseSplit(78.5, 44);
    expect(split.a + split.b).toBe(HOUSE_SEED_TOTAL);
    expect(split.a).toBeGreaterThan(split.b);
    const even = houseSplit(70, 70);
    expect(even.a + even.b).toBe(HOUSE_SEED_TOTAL);
    expect(even.a).toBe(250);
  });

  it("clamps the prior so a heavy favorite still pays on a win", () => {
    expect(houseSplit(78.5, 44)).toEqual({ a: 425, b: 75 });
    expect(houseSplit(44, 78.5)).toEqual({ a: 75, b: 425 });
    const pool = computePool(100, 0, 78.5, 44);
    expect(pool.oddsA).toBeGreaterThan(1.1);
    expect(pool.oddsB).toBeLessThan(10);
  });
});

describe("computePool", () => {
  it("adds crowd stakes on top of the house seed", () => {
    const house = houseSplit(78.5, 44);
    const pool = computePool(100, 50, 78.5, 44);
    expect(pool.poolA).toBe(house.a + 100);
    expect(pool.poolB).toBe(house.b + 50);
    expect(pool.poolTotal).toBe(HOUSE_SEED_TOTAL + 150);
    expect(pool.oddsA).toBeCloseTo(pool.poolTotal / pool.poolA, 10);
    expect(pool.oddsB).toBeCloseTo(pool.poolTotal / pool.poolB, 10);
  });
});

describe("settleBets", () => {
  it("pays winners pro-rata with floor, losers nothing", () => {
    const bets = [
      { entrantId: "a", stake: 100 },
      { entrantId: "a", stake: 50 },
      { entrantId: "b", stake: 200 },
    ];
    const payouts = settleBets(bets, "a", "a", "b", 78.5, 44);
    const pool = computePool(150, 200, 78.5, 44);
    expect(payouts[0]).toBe(Math.floor((100 * pool.poolTotal) / pool.poolA));
    expect(payouts[1]).toBe(Math.floor((50 * pool.poolTotal) / pool.poolA));
    expect(payouts[2]).toBe(0);
    expect(payouts[0]).toBeGreaterThan(100);
  });

  it("refunds every bet when nobody backed the winner", () => {
    const bets = [
      { entrantId: "b", stake: 100 },
      { entrantId: "b", stake: 40 },
    ];
    expect(settleBets(bets, "a", "a", "b", 78.5, 44)).toEqual([100, 40]);
  });

  it("refunds nothing staked when no bets exist", () => {
    expect(settleBets([], "a", "a", "b", 78.5, 44)).toEqual([]);
  });
});

describe("isValidStake", () => {  it("accepts positive integers the wallet covers", () => {
    expect(isValidStake(10, STARTING_WALLET)).toBe(true);
    expect(isValidStake(1000, 1000)).toBe(true);
  });

  it("rejects zero, fractions, negatives, and over-wallet stakes", () => {
    expect(isValidStake(0, 1000)).toBe(false);
    expect(isValidStake(-10, 1000)).toBe(false);
    expect(isValidStake(10.5, 1000)).toBe(false);
    expect(isValidStake(1001, 1000)).toBe(false);
  });
});

describe("chips", () => {
  it("offers the documented denominations", () => {
    expect([...CHIP_VALUES]).toEqual([10, 50, 100, 500]);
  });
});

describe("computeFixedOdds", () => {
  it("prices each side from the house split alone", () => {
    const house = houseSplit(78.5, 44);
    expect(computeFixedOdds(78.5, 44)).toEqual({
      oddsA: HOUSE_SEED_TOTAL / house.a,
      oddsB: HOUSE_SEED_TOTAL / house.b,
    });
    expect(computeFixedOdds(70, 70)).toEqual({ oddsA: 2, oddsB: 2 });
  });

  it("keeps a heavy favorite paying and a long shot bounded", () => {
    const favorite = computeFixedOdds(78.5, 44);
    expect(favorite.oddsA).toBeGreaterThan(1.1);
    expect(favorite.oddsB).toBeLessThan(10);
    expect(computeFixedOdds(100, 0).oddsA).toBeCloseTo(HOUSE_SEED_TOTAL / 425, 10);
    expect(computeFixedOdds(100, 0).oddsB).toBeCloseTo(HOUSE_SEED_TOTAL / 75, 10);
  });

  it("does not shrink the host's own odds when the host stakes", () => {
    const before = computeFixedOdds(70, 62);
    // The host's stake never enters the price: the parimutuel pool would move, this does not.
    const after = computeFixedOdds(70, 62);
    expect(after).toEqual(before);
    const pool = computePool(500, 0, 70, 62);
    expect(pool.oddsA).toBeLessThan(before.oddsA);
  });
});

describe("settleHostBets", () => {
  it("pays winners floor(stake * fixed odds) and losers nothing", () => {
    const bets = [
      { entrantId: "a", stake: 100 },
      { entrantId: "b", stake: 200 },
    ];
    const { oddsA } = computeFixedOdds(78.5, 44);
    expect(settleHostBets(bets, "a", "a", "b", 78.5, 44)).toEqual([Math.floor(100 * oddsA), 0]);
    expect(settleHostBets(bets, "a", "a", "b", 78.5, 44)[0]).toBeGreaterThan(100);
  });

  it("takes a real loss on a wrong solo pick, never a refund", () => {
    const bets = [{ entrantId: "b", stake: 250 }];
    expect(settleHostBets(bets, "a", "a", "b", 78.5, 44)).toEqual([0]);
    // The crowd pool would refund this bet; solo mode does not.
    expect(settleBets(bets, "a", "a", "b", 78.5, 44)).toEqual([250]);
  });

  it("floors fractional payouts to whole Seed Bucks", () => {
    const bets = [{ entrantId: "b", stake: 7 }];
    const { oddsB } = computeFixedOdds(78.5, 44);
    const payout = settleHostBets(bets, "b", "a", "b", 78.5, 44)[0];
    expect(payout).toBe(Math.floor(7 * oddsB));
    expect(payout).toBe(46);
    expect(Number.isInteger(payout)).toBe(true);
    expect(payout).toBeLessThan(7 * oddsB);
  });

  it("pays nothing on an empty slip or an entrant that is not in the match", () => {
    expect(settleHostBets([], "a", "a", "b", 70, 70)).toEqual([]);
    expect(settleHostBets([{ entrantId: "c", stake: 100 }], "a", "a", "b", 70, 70)).toEqual([0]);
  });
});
