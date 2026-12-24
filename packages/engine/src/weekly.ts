/**
 * The weekly draw. One logged random draw over a collected cast, shared by the
 * app and by any recorder, so a recorded season lands on exactly the bracket
 * the app shows. There is no weigh-in: every entrant enters level, which is
 * what keeps both sides of a weekly card at the same opening line.
 */

import { seedBracket, type Bracket, type BracketEntrant } from "./bracket.js";
import { EngineError } from "./errors.js";

/** Every weekly entrant enters level: no weigh-in, so the house opens both sides at 2.00x. */
export const WEEKLY_WEIGHIN_TOTAL = 50;

export interface WeeklyDraw {
  /** The logged seed. Re-running with it reproduces the bracket. */
  seed: string;
  entrants: BracketEntrant[];
  bracket: Bracket;
}

/**
 * Draw this week's bracket from entrant ids and a week key (the collection
 * date, `YYYY-MM-DD`). Ids must be in the collected order: the draw is
 * reproducible from the seed and that order.
 */
export function weeklyDraw(entrantIds: readonly string[], weekKey: string): WeeklyDraw {
  const key = weekKey.trim();
  if (key.length === 0) throw new EngineError("missing_seed", "the weekly draw needs a week key");
  const seed = `hn-weekly-${key}`;
  const entrants = entrantIds.map((id) => ({ id, weighinTotal: WEEKLY_WEIGHIN_TOTAL }));
  return { seed, entrants, bracket: seedBracket(entrants, { mode: "random", seed }) };
}
