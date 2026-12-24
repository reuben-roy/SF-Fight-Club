import type { BroadcastScript, OrgTitle, RoundNumber, Slot } from "@sf-fight-club/schemas";

import type { InvestorPanel } from "../investors/contracts.js";

export type LoadRoundPanel = (round: RoundNumber, claims: Record<Slot, string[]>, mode: InvestorPanel["mode"]) => Promise<InvestorPanel>;

/** A person standing behind a mascot. `from` is the entrant they came in with. */
export interface CrewMember {
  handle: string;
  name: string;
  from: string;
}

export interface ArenaFighter {
  entrantId: string;
  name: string;
  seed: number;
  tier: string;
  spriteSeed: string;
  category: string;
  title: OrgTitle;
  clout: number;
  crew: CrewMember[];
}

export interface ArenaScreenProps {
  script: BroadcastScript;
  fighters: Record<Slot, ArenaFighter>;
  autoplay?: boolean;
  live?: boolean;
  initialBroadcast?: boolean;
  loadRoundPanel?: LoadRoundPanel;
  livePanelAvailable?: boolean;
  mediaStatus?: "scheduled" | "betting_open" | "locked" | "sealed" | "live" | "complete";
  resultHash?: string;
  hostPick?: { name: string; reason: string } | null;
  hostStakes?: readonly { name: string; amount: number }[];
  initialSpeed?: 1 | 2 | 4;
  /** Fires when a turn's impact has aired. */
  onTurn?: (turn: number) => void;
  /** Fires after the winner cue. */
  onComplete?: () => void;
}
