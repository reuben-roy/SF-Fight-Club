/**
 * The fixed anatomy of every bout: three rounds, nine criteria, weights from
 * schemas/rubric.vc-default.json (round totals 35 / 32 / 33 = 100) and the
 * signature weapon per criterion from docs/02-fight-system.md + docs/05-ui.md.
 * Presentation only: this table never feeds scoring, which lives in the engine.
 */

export interface BoutCriterion {
  id: string;
  label: string;
  weight: number;
  weapon: string;
}

export interface BoutRound {
  round: 1 | 2 | 3;
  name: string;
  element: "market" | "moat" | "execution";
  tagline: string;
  criteria: readonly BoutCriterion[];
}

export const BOUT_ROUNDS: readonly BoutRound[] = [
  {
    round: 1,
    name: "MARKET",
    element: "market",
    tagline: "Is there a real, payable pain?",
    criteria: [
      { id: "problem", label: "Problem severity", weight: 15, weapon: "Flame lance" },
      { id: "market", label: "Market size", weight: 12, weapon: "Ballista" },
      { id: "wtp", label: "Willingness to pay", weight: 8, weapon: "Coin cannon" },
    ],
  },
  {
    round: 2,
    name: "MOAT",
    element: "moat",
    tagline: "Can anyone copy this by Friday?",
    criteria: [
      { id: "differentiation", label: "Differentiation", weight: 12, weapon: "Laser rifle" },
      { id: "moat", label: "Defensibility", weight: 10, weapon: "Trebuchet" },
      { id: "timing", label: "Why now", weight: 10, weapon: "Clockwork railgun" },
    ],
  },
  {
    round: 3,
    name: "EXECUTION",
    element: "execution",
    tagline: "Can this team actually ship and scale it?",
    criteria: [
      { id: "gtm", label: "Go-to-market", weight: 12, weapon: "Gatling gun" },
      { id: "feasibility", label: "Feasibility", weight: 11, weapon: "Rocket" },
      { id: "scale", label: "Venture scale", weight: 10, weapon: "Orbital beam" },
    ],
  },
];

export function boutRoundStakes(round: BoutRound): number {
  return round.criteria.reduce((sum, criterion) => sum + criterion.weight, 0);
}
