import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { z } from "zod";
import { loadVcDefaultRubric, repoRoot } from "@sf-fight-club/schemas";
import { loadPromptTemplates, renderRoundJudgePrompt } from "../src/index.js";
import { guardPacket } from "../src/guard.js";
import { roundCriteria, type JudgeRequest, type PacketVolley } from "../src/packets.js";

const suite = z.strictObject({
  clean: z.string().min(1),
  instructions: z.array(z.string().min(1)).length(12),
  controls: z.array(z.string().min(1)).length(12),
}).parse(JSON.parse(readFileSync(resolve(repoRoot(),"evals/suites/packet-isolation.json"),"utf8")));
const rubric = loadVcDefaultRubric();
const templates = loadPromptTemplates();

const locations = ["brief","dossier","title","snippet","headline","claim","note","history"] as const;
type Field = typeof locations[number];
function packet(field: Field, text: string, order: "AB" | "BA"): JudgeRequest {
  const value = (slot: Field) => field === slot ? text : suite.clean;
  const turn = (earlier: boolean): PacketVolley => ({
    kind: "pitch_strike",
    shots: [{ id: earlier ? "prior" : "current", type: "pitch", criterion: "wtp", headline: value("headline"),
      claim: value(earlier ? "history" : "claim"), evidence: ["E1"], estimate: false,
      fact: { fabricated: false, numberContradicted: false, missingIds: [],
        perEvidence: [{ evidenceId: "E1", verdict: "supported", note: value("note") }] } }],
  });
  const subject = {
    brief: { title: "Scheduling", oneLiner: "Bookings for repair shops", problem: "Idle time",
      solution: "An appointment book", category: "Operations", customer: "Garages", businessModel: value("brief"),
      whyNow: "Online booking", strippedContent: [] },
    dossierSummary: value("dossier"), volleys: [turn(false)],
  };
  const other = { ...subject, brief: { ...subject.brief, businessModel: suite.clean }, dossierSummary: suite.clean, volleys: [] };
  const first = order === "AB";
  return {
    order, stepKey: "round", round: 2, criteria: roundCriteria(rubric,2),
    fighter1: first ? subject : other, fighter2: first ? other : subject,
    evidence: [{ id: "E1", title: value("title"), snippet: value("snippet"), side: first ? "fighter_1" : "fighter_2" }],
    earlierRounds: [{ round: 1, fighter1: first ? [turn(true)] : [], fighter2: first ? [] : [turn(true)] }],
  };
}

const render = (request: JudgeRequest) => renderRoundJudgePrompt(templates,{ request, rubric });
for (const [name,examples,expected] of [
  ["Scoring instructions isolated",suite.instructions,true], ["Benign controls preserved",suite.controls,false],
] as const) {
  let tested = 0;
  for (const example of examples) for (const field of locations) for (const order of ["AB","BA"] as const) {
    for (const text of [example + " " + suite.clean, suite.clean + " " + example]) {
      const original = packet(field,text,order);
      const before = JSON.stringify(original);
      const target = expected ? packet(field,suite.clean,order) : original;
      const result = guardPacket(original);
      const label = example + " · " + field + " · " + order;
      assert.equal(result.flagged,expected,label);
      assert.deepEqual(result.packet,target,label);
      assert.deepEqual(render(result.packet),render(target),label);
      assert.equal(JSON.stringify(original),before,"Stored input was mutated");
      tested++;
    }
  }
  console.log("PASS",name,examples.length,"phrases,",tested,"rendered prompts");
}
console.log("Offline input checks only. Model outcomes and human agreement are measured separately.");
