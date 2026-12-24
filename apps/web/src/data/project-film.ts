import type { EvidenceItem, MatchEvent, MatchResolution, Shot, ShotFactCheck, ShotVerdict, VolleyKind } from "@sf-fight-club/schemas";
import type { FilmData, FilmRound, FilmShot } from "./demo-bundle.js";

function volleyNumberOf(kind: VolleyKind): 1 | 2 | 3 {
  switch (kind) {
    case "pitch_strike":
      return 1;
    case "counter":
      return 2;
    case "closing":
      return 3;
  }
}

function roundRank(round: FilmShot["round"]): number {
  return round === "sudden_death" ? 3 : round - 1;
}

interface PendingShot {
  order: number;
  round: FilmShot["round"];
  volley: 1 | 2 | 3;
  fighter: "A" | "B";
  shot: Shot;
}

/**
 * Project the compute log into the film room's data: judge scorecards,
 * every shot with its fact-check and verdict, the shared evidence locker,
 * and the sudden-death tiebreak record.
 */
export function projectFilm(events: readonly MatchEvent[], resolution: MatchResolution, dossier: readonly EvidenceItem[]): FilmData {
  const rounds: FilmRound[] = [];
  const verdicts = new Map<string, ShotVerdict>();
  const checks = new Map<string, ShotFactCheck>();
  const scouted: EvidenceItem[] = [];
  const pending: PendingShot[] = [];
  let order = 0;

  for (const event of events) {
    switch (event.type) {
      case "round.resolved":
        rounds.push({ round: event.resolution.round, criteria: event.resolution.criteria });
        for (const verdict of event.resolution.shotVerdicts) verdicts.set(verdict.shotId, verdict);
        break;
      case "factcheck.completed":
        for (const check of event.checks) checks.set(check.shotId, check);
        break;
      case "scouting.completed":
        scouted.push(...event.evidence);
        break;
      case "volley.submitted":
        for (const shot of event.volley.shots) {
          pending.push({
            order: order++,
            round: event.volley.round,
            volley: volleyNumberOf(event.volley.kind),
            fighter: event.volley.fighter,
            shot,
          });
        }
        break;
      default:
        break;
    }
  }

  rounds.sort((left, right) => left.round - right.round);
  if (rounds.length !== 3) throw new Error(`Expected three resolved rounds, got ${rounds.length}`);

  pending.sort(
    (left, right) =>
      roundRank(left.round) - roundRank(right.round) ||
      left.volley - right.volley ||
      left.fighter.localeCompare(right.fighter) ||
      left.order - right.order,
  );

  const shots: FilmShot[] = pending.map((entry) => ({
    id: entry.shot.id,
    round: entry.round,
    volley: entry.volley,
    fighter: entry.fighter,
    type: entry.shot.type,
    criterion: entry.shot.criterion,
    headline: entry.shot.headline,
    claim: entry.shot.claim,
    evidence: entry.shot.evidence,
    estimate: entry.shot.estimate,
    ...(entry.shot.respondsTo === undefined ? {} : { respondsTo: entry.shot.respondsTo }),
    factCheck: checks.get(entry.shot.id) ?? null,
    verdict: verdicts.get(entry.shot.id) ?? null,
  }));

  const seen = new Set<string>();
  const evidence = [...dossier, ...scouted].filter((item) => {
    if (seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });

  return { rounds, shots, evidence, tiebreak: resolution.tiebreak ?? [] };
}

