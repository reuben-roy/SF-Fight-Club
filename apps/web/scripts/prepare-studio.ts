import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { scoringDossier, sourceKind } from "@sf-fight-club/orchestrator";
import { rubricSchema, type RoundJudgment } from "@sf-fight-club/schemas";
import { z } from "zod";
import { HN_CAST, runExportSchema } from "../src/data/hn-bouts.js";
import { projectFilm } from "../src/data/project-film.js";
import { recording } from "../src/studio/recording.js";

const [name, file] = process.argv.slice(2);
if (!name || !/^[a-z][a-z0-9-]{1,40}$/.test(name) || !file) throw new Error("Specify a slug and a complete run:bout export.");
const run = runExportSchema.extend({
  buildHash: z.string().min(1),
  rubric: rubricSchema,
  calls: z.array(z.object({
    id: z.string(), stepKey: z.string(), ok: z.boolean(), response: z.unknown(), request: z.object({
      research: z.object({ spent: z.number(), receipts: z.array(z.unknown()) }).optional(),
    }),
  })),
}).parse(JSON.parse(readFileSync(resolve(file), "utf8")));
const lock = run.events[0];
if (run.status !== "complete" || lock?.type !== "match.locked" || lock.buildHash !== run.buildHash ||
    run.script.matchId !== run.matchId || run.events.some((e) => e.matchId !== run.matchId)) {
  throw new Error("Only completed exhibitions with a matching build and log may be distributed.");
}
const sides = [run.fighters.A, run.fighters.B].map((fighter) => {
  const cast = HN_CAST.entrants.find((entry) => entry.name === fighter.name);
  if (!cast) throw new Error("Unknown cast member.");
  return cast;
});
const film = projectFilm(run.events, run.resolution, sides.flatMap((entry) => scoringDossier(entry).evidence));
const judges = run.events.filter((e) => e.type === "judge.completed");
const substantive = (line: string) => line.trim() && !/^(?:placeholder|unused|none|n\/?a|tbd)\b/i.test(line.trim());
function scored(criterion: string, side: RoundJudgment["criteria"][number]["fighter_1"], expected: number) {
  if (side.score !== expected || !substantive(side.rationale)) throw new Error("Incomplete or misassigned score for " + criterion);
  const caps = side.capsApplied.map((id) => {
    const cap = run.rubric.criteria.find((item) => item.id === criterion)?.caps.find((entry) => entry.id === id);
    if (!cap || side.score > cap.maxScore) throw new Error("Invalid recorded cap for " + criterion);
    return cap;
  });
  return { score: side.score, rationale:side.rationale, caps };
}
const scouts = run.calls.flatMap((c) => c.ok && c.request.research ? [c.request.research] : []);
if (scouts.length !== 2 || judges.length < 6) throw new Error("Missing scouts or judges.");
if (film.shots.some((s) => !s.claim.trim() || /\b(?:placeholder|unused|TBD)\b/i.test(s.claim))) throw new Error("Incomplete claim.");
const rawVolley = z.object({ shots: z.array(z.object({ claim: z.string() })) });
const fragments = run.events.flatMap((event) => {
  if (event.type !== "volley.submitted" || !event.volley.truncated || !event.volley.shots.length) return [];
  const original = rawVolley.parse(run.calls.find((c) => c.ok && c.id === event.callId)?.response);
  return event.volley.shots.flatMap((shot, i) => {
    const full = original.shots[i]!.claim.trim().split(/\s+/).join(" ");
    return full !== shot.claim && full.startsWith(shot.claim) && !/[.!?]["”')\]]*$/.test(shot.claim) ? [shot.id] : [];
  });
});
const episode = recording.parse({
  matchId: run.matchId, status: run.status, ids: sides.map((s) => s.id),
  film, resolution: run.resolution, date: lock.at, buildHash: lock.buildHash, thresholds: run.rubric.thresholds,
  notes: judges.flatMap((j) => j.judgment.criteria.map((c) => {
    if (j.order === "random") throw new Error("This cut requires both original ordered judgments.");
    const row = film.rounds.find((r) => r.round === j.round)?.criteria.find((r) => r.criterion === c.criterion);
    if (!row) throw new Error("Unknown round or criterion.");
    return {
      order: j.order, criterion: c.criterion, comparison: substantive(c.comparison) ? c.comparison : undefined,
      A: scored(c.criterion, j.order === "AB" ? c.fighter_1 : c.fighter_2, row.scores.A[j.order]),
      B: scored(c.criterion, j.order === "AB" ? c.fighter_2 : c.fighter_1, row.scores.B[j.order]),
    };
  })),
  origins: Object.fromEntries(film.evidence.map((item) => [item.id, sourceKind(item, sides.map((s) => s.productUrl))])),
  research: {
    fragments,
    attempts: scouts.reduce((sum, s) => sum + s.spent, 0),
    found: scouts.reduce((sum, s) => sum + s.receipts.length, 0),
    kept: film.evidence.filter((e) => e.foundBy.kind === "scouting").length,
    flags: judges.filter((j) => j.judgment.injectionSuspected).length,
    shortened: run.events.filter((e) => e.type === "volley.submitted" && e.volley.truncated).length,
  },
});
writeFileSync(new URL("../src/studio/episodes/" + name + ".json", import.meta.url), JSON.stringify(episode, null, 2) + "\n");
console.log(episode.matchId, episode.ids.join(" / "), film.shots.length, "arguments", episode.research);
