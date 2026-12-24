import type { EntrantProfile, OrgTitle } from "@sf-fight-club/schemas";

import type { TowerEntrant } from "../tower/types.js";

export interface FighterCardProps {
  entrant: TowerEntrant;
  profile: EntrantProfile;
  title: OrgTitle;
  headcount: number;
  seed: number;
  tier: string;
  /** Hash of the frozen fighter build, or null before the API has served it. */
  buildHash: string | null;
}
