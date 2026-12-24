import { z } from "zod";
import { broadcastScriptSchema, orgTitleSchema } from "@sf-fight-club/schemas";

import demoJson from "./demo.json";

const fighter = z.object({
  entrantId: z.string(),
  name: z.string(),
  seed: z.number(),
  tier: z.string(),
  spriteSeed: z.string(),
  category: z.string(),
  title: orgTitleSchema,
  clout: z.number(),
  crew: z.array(z.object({ handle: z.string(), name: z.string(), from: z.string() })),
});
const match = z.object({
  matchId: z.string(),
  roundIndex: z.number(),
  slotIndex: z.number(),
  label: z.string(),
  winner: z.enum(["A", "B"]),
  outcome: z.enum(["KO", "DECISION", "SUDDEN_DEATH", "BYE", "WALKOVER"]),
  fighters: z.object({ A: fighter, B: fighter }),
  script: broadcastScriptSchema,
});
export type DemoMatch = z.infer<typeof match>;

const library = z
  .object({
    buildHash: z.string(),
    at: z.string(),
    matches: z.array(match).min(1),
  })
  .parse(demoJson);

export const DEMO_BUILD_HASH = library.buildHash;
export const DEMO_AT = library.at;
export const DEMO_MATCHES: readonly DemoMatch[] = library.matches;

export function demoMatchById(matchId: string): DemoMatch | null {
  return DEMO_MATCHES.find((match) => match.matchId === matchId) ?? null;
}
