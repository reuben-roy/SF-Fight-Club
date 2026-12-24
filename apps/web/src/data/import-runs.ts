/**
 * Places recorded runs (`run:bout` or `run:hn` exports) onto this week's
 * bracket. A run only lands on the slot whose matchup it actually is, so an
 * export from another week cannot overwrite the card.
 */

import type { BracketSide } from "@sf-fight-club/engine";

import { adaptRun, parseImportedRuns } from "./hn-bouts.js";
import { bracketSeedOf, type Tournament } from "./hn-tournament.js";
import type { ImportedEntry } from "./store.js";

const slotKey = (roundIndex: number, slotIndex: number): string => `r${roundIndex}s${slotIndex}`;

function resolve(side: BracketSide, winners: Map<string, string>): string | null {
  switch (side.kind) {
    case "fighter":
      return side.id;
    case "bye":
      return null;
    case "winner_of":
      return winners.get(slotKey(side.roundIndex, side.slotIndex)) ?? null;
  }
}

export function importRuns(raw: unknown, tournament: Tournament): ImportedEntry[] {
  const runs = parseImportedRuns(raw);
  const winners = new Map<string, string>();
  const entries: ImportedEntry[] = [];
  const ordered = [...runs].sort(
    (x, y) => (x.roundIndex ?? 0) - (y.roundIndex ?? 0) || (x.slotIndex ?? 0) - (y.slotIndex ?? 0),
  );
  for (const run of ordered) {
    const positioned = run.roundIndex !== null && run.slotIndex !== null;
    const slot = positioned
      ? tournament.slots.find((s) => s.roundIndex === run.roundIndex && s.slotIndex === run.slotIndex) ?? null
      : tournament.slots.find((s) => resolve(s.a, winners) === run.a.id && resolve(s.b, winners) === run.b.id) ?? null;
    if (!slot) {
      throw new Error(`${run.a.name} vs ${run.b.name} is not a matchup in this week's bracket.`);
    }
    const expected = { a: resolve(slot.a, winners), b: resolve(slot.b, winners) };
    if (expected.a !== run.a.id || expected.b !== run.b.id) {
      throw new Error(
        `${run.a.name} vs ${run.b.name} does not match the bracket slot it claims (${expected.a ?? "TBD"} vs ${expected.b ?? "TBD"}).`,
      );
    }
    const seedA = bracketSeedOf(tournament, run.a.id);
    const seedB = bracketSeedOf(tournament, run.b.id);
    // The bracket's seed is the canonical one: a run recorded before the weekly
    // draw existed can carry a different seed, and the card must not disagree
    // with the bracket it sits on.
    const result = adaptRun(
      {
        ...run.run,
        matchId: slot.matchId,
        script: { ...run.run.script, matchId: slot.matchId },
        fighters: {
          A: { ...run.run.fighters.A, seed: seedA ?? run.run.fighters.A.seed },
          B: { ...run.run.fighters.B, seed: seedB ?? run.run.fighters.B.seed },
        },
      },
      { a: run.a, b: run.b, roundIndex: slot.roundIndex, slotIndex: slot.slotIndex },
    );
    entries.push({
      matchId: slot.matchId,
      result,
      ...(run.investorFloor ? { floor: { ...run.investorFloor, matchId: slot.matchId } } : {}),
    });
    winners.set(slotKey(slot.roundIndex, slot.slotIndex), result.winnerId);
  }
  return entries;
}
