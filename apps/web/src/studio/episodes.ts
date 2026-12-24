import { castOf, HN_TOURNAMENT } from "../data/hn-tournament.js";
import { loadPersistedState, type AppState } from "../data/store.js";
import { type Chapter, type Episode } from "./format.js";
import { recording, type Recording } from "./recording.js";
import habit from "./episodes/habit.json";
import blueprint from "./episodes/blueprint.json";
import handoff from "./episodes/handoff.json";
import scripts from "./dialogue.json";

type Feature = keyof typeof scripts;
const recordings = { habit, blueprint, handoff };
const editorial: Record<Feature, {
  title: string; issue: string; briefs: [string, string]; chapters: [string, string][];
  takeaway: string; rescue: string; test: string; questions: [string, string]; challenge: [string, string];
}> = {
  habit: {
    title: "The first dollar",
    challenge: ["r1.v1.A.s2", "E_kanly_2"],
    questions: ["Of the people who started a lesson last Monday, how many came back on Sunday?",
      "When a band is already recording for free, what would they pay you to do?"],
    issue: "Both give it away. Who can get a customer to pay?",
    briefs: ["Learn Japanese one character at a time, without an account.", "Record a song in a free, open-source desktop studio."],
    chapters: [
      ["The daily grind", "People can quit a lesson tomorrow. What would make them come back and pay?"],
      ["The escape hatch", "Does an easy way out make you more willing to put a year of work in?"],
      ["Bet your best song", "What would you have to see before you trusted an early build with your only recording?"],
    ],
    takeaway: "The judges saw a recurring problem for learners and a simpler path to launch. They gave both products very little credit for turning use into revenue.",
    rescue: "A band has one night to get a demo out. What would they actually buy?",
    test: "Offer ten bands a paid session backup. Count deposits and successful restores before building a subscription.",
  },
  blueprint: {
    title: "The wrong doorway",
    challenge: ["r2.v1.B.s1", "E_pryzmera_2"],
    questions: ["Who signs off on the revised plan, and how many steps does this save them?",
      "Will you time my hardest drawing on my laptop against the viewer I use now?"],
    issue: "The crew is waiting. Fix the plan or open it faster?",
    briefs: ["Write a floor plan as text and regenerate it with each revision.", "Open and zoom through huge architectural PDFs on Windows."],
    chapters: [
      ["Before the permit", "Which job has a budget today, a bid or a revision on site?"],
      ["A thousand times faster?", "Whose benchmark is that, and which real drawing would you use to check it?"],
      ["The buyer changes", "The pitch started with remodelers and ended with software builders. Which buyer would you call?"],
    ],
    takeaway: "The viewer had a clearer immediate buyer. The drafting tool won on timing and scale, but the judges wanted a reason for someone to pay today.",
    rescue: "A remodeler needs three bid options by lunch. Sell that job in a sentence.",
    test: "Give five studios the same revision and ask for a paid second job. Record redraw time, corrections and repeat orders.",
  },
  handoff: {
    title: "Ten minutes to ship",
    challenge: ["r1.v1.B.s2", "E_gomodel_3"],
    questions: ["What mistake would this catch before we shipped the wrong release notes?",
      "Who has actually paid you to keep their AI costs under control?"],
    issue: "The code is ready. Who owns the last ten minutes?",
    briefs: ["Edit the release notes beside a live preview without losing your coding session.", "Route AI requests through one gateway with budgets and fallback providers."],
    chapters: [
      ["The missing invoice", "If the download counter vanished, what evidence of demand would be left?"],
      ["The copy test", "What survives if the editor or the model provider bundles this tomorrow?"],
      ["Who owns the risk?", "Who gets paged if the product fails? Would that person sign the check?"],
    ],
    takeaway: "Platform teams had a clearer reason to budget for the gateway. Its commercial license makes a sale possible. The file still leaves paid conversion open.",
    rescue: "Name one team that has to get release notes right every time, and an error they would pay to prevent.",
    test: "Offer a paid review of the next five releases. Track corrections before publication and whether the team renews.",
  },
};

function feature(id: Feature): Episode {
  const record = recording.parse(recordings[id]);
  const script = scripts[id];
  const data = editorial[id];
  const chapters = data.chapters.map(([title, question], i): Chapter => {
    const turns = script.turns.slice(i * 2, i * 2 + 2).map(([ref, line], j) => {
      const shot = record.film.shots.find((s) => s.id === ref);
      if (!shot || shot.round !== i + 1 || !line) throw new Error("Bad recording reference in " + id + " / " + ref);
      return { shot, line, audio: id + "-" + (i * 2 + j + 1) };
    });
    return { title, question, turns };
  });
  return {
    ...data, id, record, chapters, hook: script.intro, audio: id, ending: script.ending,
    pitches: [script.pitches[0]!, script.pitches[1]!],
    names: [castOf(record.ids[0])!.name, castOf(record.ids[1])!.name],
  };
}
export const features = (["habit", "blueprint", "handoff"] as const).map(feature);

export function replays(state: AppState | null): Episode[] {
  if (!state) return [];
  return state.completedOrder.flatMap((id): Episode[] => {
    if (state.statuses[id] !== "complete") return [];
    const match = state.results[id];
    if (!match) return [];
    const a = castOf(match.entrantA), b = castOf(match.entrantB);
    if (!a || !b) return [];
    const record: Recording = {
      status: "complete", ids: [a.id, b.id], matchId: id, date: null, buildHash: null,
      film: match.film, resolution: match.resolution, origins: {}, research: null, notes: [],
    };
    const chapterPrompts = [
      ["Who needs it?", "Which customer is already spending money on this problem?"],
      ["Can they keep it?", "What would a determined rival have trouble copying?"],
      ["Who can ship?", "What would you want the team to show you in thirty days?"],
    ];
    const chapters: Chapter[] = chapterPrompts.map(([title, question], i) => {
      const shots = match.film.shots.filter((s) => s.round === i + 1 && s.claim.trim() && !/^(placeholder|unused)/i.test(s.claim));
      const first = shots.find((s) => s.volley === 1 && s.type === "attack") ?? shots[0];
      const reply = shots.find((s) => s.respondsTo === first?.id && s.respondsTo && s.fighter !== first?.fighter)
        ?? shots.find((s) => s.volley === 2 && s.fighter !== first?.fighter) ?? shots.find((s) => s.fighter !== first?.fighter);
      const turns = [first, reply].flatMap((shot) => shot ? [{ shot, line: shot.headline }] : []);
      return { title: title!, question: question!, turns };
    });
    if (chapters.some((c) => c.turns.length !== 2)) return [];
    return [{
      id: "replay-" + id, title: a.name + " vs " + b.name, names: [a.name, b.name], record, chapters,
      briefs: [a.brief.oneLiner, b.brief.oneLiner], pitches: [a.brief.solution, b.brief.solution],
      hook: "One check left. You have to defend your choice to a room full of skeptics. Who gets it?",
      issue: "A completed Tower fight from this browser.",
      takeaway: "Open the judges’ sheets to see where the two orders agreed and where the gap moved.",
      rescue: "Give the runner-up one new customer and a reason to buy today.",
      test: "Name a cost, a deadline and a result that would change your verdict.",
    }];
  });
}
export function lineup() {
  return [...features, ...replays(loadPersistedState(HN_TOURNAMENT))];
}
