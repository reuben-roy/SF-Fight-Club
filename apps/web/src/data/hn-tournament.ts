/**
 * This week's Hacker News tournament: the real collected cast, a logged bracket
 * draw over it, and the public fighter-card profiles projected from the same
 * collected data. Nothing here is authored for the app, and the canned demo
 * bundle never reaches a screen: every entrant is a real Show HN launch.
 */

import { WEEKLY_WEIGHIN_TOTAL, weeklyDraw, type Bracket, type BracketSide } from "@sf-fight-club/engine";
import { entrantProfileSchema, type EntrantProfile } from "@sf-fight-club/schemas";

import { HN_CAST, type CastEntrant } from "./hn-bouts.js";

export interface TournamentEntrant {
  id: string;
  name: string;
  category: string;
  oneLiner: string;
  /** Weigh-in prior for the odds. The HN cast has no weigh-in, so every side is level. */
  weighinTotal: number;
  tier: string;
  spriteSeed: string;
  cloutScore: number;
  cloutTier: "S" | "A" | "B" | "C";
}

export interface TournamentSlot {
  matchId: string;
  roundIndex: number;
  slotIndex: number;
  a: BracketSide;
  b: BracketSide;
  bye: boolean;
}

export interface Tournament {
  /** The logged bracket draw seed. Re-running with it reproduces the bracket. */
  seed: string;
  /**
   * Hash of the one frozen fighter build every entrant runs. The API serves it;
   * a card rendered before the API answers shows no build hash at all.
   */
  buildHash: string | null;
  bracket: Bracket;
  entrants: readonly TournamentEntrant[];
  profiles: Readonly<Record<string, EntrantProfile>>;
  slots: readonly TournamentSlot[];
}

/** Every HN entrant enters level: no weigh-in, so the house opens both sides at 2.00x. */
export const HN_WEIGHIN_TOTAL = WEEKLY_WEIGHIN_TOTAL;

export function slotMatchId(roundIndex: number, slotIndex: number): string {
  return `hn-r${roundIndex}s${slotIndex}`;
}

/** Bracket seed for an entrant, or null when the id is not in this week's draw. */
export function bracketSeedOf(tournament: Tournament, entrantId: string): number | null {
  return tournament.bracket.entrants.find((entrant) => entrant.id === entrantId)?.seed ?? null;
}

/**
 * Public card data for one collected entrant. Profiles are presentation only:
 * they never enter a fighter or judge prompt.
 */
function profileOf(entrant: CastEntrant, retrievedAt: string): EntrantProfile {
  return entrantProfileSchema.parse({
    entrantId: entrant.id,
    company: { name: entrant.name, url: entrant.productUrl, tagline: entrant.brief.oneLiner },
    founders: [{ name: entrant.founderHandle, hnUser: entrant.founderHandle }],
    posts: [
      {
        source: "hn",
        url: entrant.hnUrl,
        title: entrant.name,
        text: entrant.brief.oneLiner.slice(0, 1000),
        postedAt: entrant.postedAt,
        metrics: { points: entrant.hnPoints, comments: entrant.hnComments },
      },
    ],
    clout: { score: entrant.cloutScore, tier: entrant.cloutTier, x: 0, hn: entrant.cloutScore },
    sources: [{ source: "hn", url: entrant.hnUrl, retrievedAt }],
  });
}

export function buildTournament(input: {
  seed: string;
  buildHash?: string | null;
  bracket: Bracket;
  entrants: readonly TournamentEntrant[];
  profiles: Readonly<Record<string, EntrantProfile>>;
  matchId: (roundIndex: number, slotIndex: number) => string;
}): Tournament {
  return {
    seed: input.seed,
    buildHash: input.buildHash ?? null,
    bracket: input.bracket,
    entrants: input.entrants,
    profiles: input.profiles,
    slots: input.bracket.matches.map((match) => ({
      matchId: input.matchId(match.roundIndex, match.slotIndex),
      roundIndex: match.roundIndex,
      slotIndex: match.slotIndex,
      a: match.a,
      b: match.b,
      bye: match.bye,
    })),
  };
}

/**
 * The weekly tournament. Seeding is the shared logged weekly draw over the
 * collected cast: clout is presentation only and never seeds, and there is no
 * weigh-in. The season recorder uses the same draw, so a recorded season lands
 * on this bracket.
 */
export function tournamentFromCast(cast: typeof HN_CAST = HN_CAST): Tournament {
  const entrants: TournamentEntrant[] = cast.entrants.map((entry) => ({
    id: entry.id,
    name: entry.name,
    category: entry.category,
    oneLiner: entry.brief.oneLiner,
    weighinTotal: HN_WEIGHIN_TOTAL,
    tier: entry.cloutTier,
    spriteSeed: entry.spriteSeed,
    cloutScore: entry.cloutScore,
    cloutTier: entry.cloutTier,
  }));
  const draw = weeklyDraw(entrants.map(({ id }) => id), cast.collectedAt.slice(0, 10));
  return buildTournament({
    seed: draw.seed,
    bracket: draw.bracket,
    entrants,
    profiles: Object.fromEntries(cast.entrants.map((entry) => [entry.id, profileOf(entry, cast.collectedAt)])),
    matchId: slotMatchId,
  });
}

export const HN_TOURNAMENT: Tournament = tournamentFromCast();

export function castOf(entrantId: string): CastEntrant | undefined {
  return HN_CAST.entrants.find((entry) => entry.id === entrantId);
}

export function slotOf(tournament: Tournament, matchId: string): TournamentSlot | null {
  return tournament.slots.find((slot) => slot.matchId === matchId) ?? null;
}
