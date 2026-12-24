import type { CriterionId } from "@sf-fight-club/schemas";

import type { DemoPlan, DemoScore, DemoShot, DemoTapeInput } from "./builder.js";
import { buildDemoTape } from "./builder.js";

type Scores = Record<CriterionId, DemoScore>;

function p(
  criterion: CriterionId,
  headline: string,
  claim: string,
  extra?: Partial<DemoShot>,
): DemoShot {
  return { type: "pitch", criterion, headline, claim, verdict: "landed", impact: 2, ...note(extra, headline) };
}

function a(
  criterion: CriterionId,
  headline: string,
  claim: string,
  extra?: Partial<DemoShot>,
): DemoShot {
  return { type: "attack", criterion, headline, claim, verdict: "landed", impact: 2, ...note(extra, headline) };
}

function d(
  criterion: CriterionId,
  headline: string,
  claim: string,
  respondsTo: string,
  extra?: Partial<DemoShot>,
): DemoShot {
  return {
    type: "defense",
    criterion,
    headline,
    claim,
    respondsTo,
    verdict: "parried",
    impact: 1,
    ...note(extra, headline),
  };
}

/** Every demo shot carries a grounded judge note. A stub here would air as debate copy. */
function note(extra: Partial<DemoShot> | undefined, headline: string): { note: string } & Partial<DemoShot> {
  const text = extra?.note;
  if (!text) throw new Error(`demo shot "${headline}" needs a grounded judge note`);
  return { ...extra, note: text };
}

function rounds(
  r1: DemoTapeInput["plans"][1],
  r2: DemoTapeInput["plans"][1],
  r3: DemoTapeInput["plans"][1],
): DemoTapeInput["plans"] {
  return { 1: r1, 2: r2, 3: r3 };
}

/** Quarterfinal 2: TabClear (A, seed 4) over PaperRoute (B, seed 5). DECISION, unanimous. */
export function tabVsPaperTape(): ReturnType<typeof buildDemoTape> {
  const scores: Scores = {
    problem: { A: 7, B: 5 },
    market: { A: 6, B: 5 },
    wtp: { A: 7, B: 5 },
    differentiation: { A: 6, B: 6 },
    moat: { A: 6, B: 5 },
    timing: { A: 5, B: 6 },
    gtm: { A: 7, B: 5 },
    feasibility: { A: 5, B: 6 },
    scale: { A: 6, B: 5 },
  };
  return buildDemoTape({
    plans: rounds(
      {
        A: {
          v1: [
            p("problem", "Walkout tabs bleed bars dry", "Bars lose full tabs nightly and burn staff hours closing them out.", { note: "E3 puts a nightly tab loss next to the staff hours it costs.", evidence: ["E3"], impact: 3 }),
            a("market", "Dispatch fights over one zip code", "Three apps already split the same few commercial strips.", { note: "Three apps on one strip is a real ceiling, though the count is unsourced.", estimate: true, verdict: "partial" }),
            a("problem", "Tabs walk out nightly", "Unsettled tabs leave with the crowd.", { estimate: true, verdict: "whiff", impact: 0, note: "Restates the opener." }),
          ],
          v2: [
            d("problem", "Cold fries are a luxury problem", "A lukewarm order stings; an unpaid hundred-dollar tab kills.", "r1.v1.B.s1", { verdict: "landed", note: "TabClear swats the sympathy play aside." }),
            p("wtp", "Bars already pay processors", "The register statement proves the budget TabClear redirects.", { note: "E15 shows the processor line already exists, so the budget is proven.", evidence: ["E15"] }),
          ],
        },
        B: {
          v1: [
            p("problem", "Cold fries kill repeat orders", "Late food is the complaint shops hear every single night.", { evidence: ["E4"], verdict: "glancing", impact: 1, note: "Real pain, smaller stakes." }),
            a("market", "One street is not a market", "A handful of bars cannot carry a venture outcome.", { estimate: true, verdict: "whiff", impact: 0, note: "No bottom-up math offered." }),
            a("wtp", "Tabs already have rails", "Card networks settle every bar tab.", { estimate: true, verdict: "whiff", impact: 0, note: "Rails exist; the pitch is the product." }),
          ],
          v2: [
            d("market", "Three strips run our routes", "The pilot already batches across three commercial corridors.", "r1.v1.A.s2", { note: "E18 shows three corridors already batching, so the one-zip-code jab misses.", evidence: ["E18"], verdict: "parried" }),
            a("wtp", "Bartenders will not push apps", "Staff ignore anything that slows a rush.", { estimate: true, verdict: "glancing", impact: 1, note: "Plausible friction, no evidence." }),
          ],
        },
      },
      {
        A: {
          v1: [
            p("differentiation", "One tap beats the card stack", "Splitting a group tab takes seconds, not a register queue.", { evidence: ["E16"], verdict: "glancing", impact: 1, note: "Better, but both sides improve on today." }),
            p("moat", "Ledger history locks venues in", "Years of tab data make switching registers painful.", { evidence: ["E16"], verdict: "glancing", impact: 1, note: "Plausible lock-in, thinly sourced." }),
            a("timing", "Subsidy lines favor incumbents", "Rebate paperwork rewards fleets already operating.", { estimate: true, verdict: "glancing", impact: 1, note: "True, but helps both sides." }),
          ],
          v2: [
            d("timing", "Subsidies do not sell software", "Cheap bikes help riders, not a dispatch app's moat.", "r2.v1.B.s1", { note: "Cheap bikes cut rider costs, not the dispatch moat the jab targets.", verdict: "parried" }),
            a("differentiation", "Riders already multi-app", "Batching loses when every courier runs three apps.", { estimate: true, verdict: "glancing", impact: 1, note: "True of the market, not of this product." }),
          ],
        },
        B: {
          v1: [
            p("timing", "E-bike subsidies just landed", "Fleet costs dropped this year, and shops already batch informally.", { note: "E17 dates the subsidy drop and shows shops already batching.", evidence: ["E17"] }),
            a("differentiation", "Tabs are a processor feature", "Registers will add settlement before startups scale.", { estimate: true, verdict: "whiff", impact: 0, note: "Assertion without a source." }),
            a("moat", "Switching takes an afternoon", "Export tools move ledger history in hours.", { estimate: true, verdict: "whiff", impact: 0, note: "No venue confirmed the export." }),
          ],
          v2: [
            d("differentiation", "Heat-aware batching is the product", "Nobody else routes around oven times and hills.", "r2.v1.A.s1", { verdict: "landed", note: "PaperRoute blocks the multi-app jab." }),
            a("moat", "Ledger data is portable", "Export laws let venues take history anywhere.", { estimate: true, verdict: "whiff", impact: 0, note: "No evidence for the lock-in break." }),
          ],
        },
      },
      {
        A: {
          v1: [
            p("gtm", "Launch with twenty register partners", "The pilot bars already settle tabs through the product.", { note: "E16 names twenty bars already settling, which is a channel and not a hope.", evidence: ["E16"], impact: 3 }),
            a("feasibility", "Bikes break, batteries die", "Hardware fleets miss SLAs every winter.", { estimate: true, verdict: "glancing", impact: 1, note: "Real risk, thinly argued." }),
            a("scale", "Groups split every bill", "Shared tabs multiply the counter.", { estimate: true, verdict: "glancing", impact: 1, note: "True of groups, thinly tied." }),
          ],
          v2: [
            d("gtm", "Riders still need recruiting", "Twenty bars mean nothing without couriers on corners.", "r3.v1.B.s2", { verdict: "landed", note: "PaperRoute checks the launch hype." }),
            p("scale", "Every checkout counter needs this", "Tabs, tables, and group bills exist in every city.", { evidence: ["E15"], verdict: "partial", impact: 2, note: "Credible expansion, lightly sourced." }),
          ],
        },
        B: {
          v1: [
            p("feasibility", "Phones and bikes ship today", "No permits, no hardware build, just an app and a fleet deal.", { note: "E18 shows the fleet already rolling, so nothing exotic has to be built.", evidence: ["E18"] }),
            a("gtm", "Registers gate every bar", "Two vendors own the counter and ignore startups.", { estimate: true, verdict: "glancing", impact: 1, note: "A real gate, asserted not shown." }),
            a("scale", "Counters belong to incumbents", "Register vendors will ship settlement themselves.", { estimate: true, verdict: "whiff", impact: 0, note: "Assertion without a source." }),
          ],
          v2: [
            d("feasibility", "Software breaks too", "Register outages kill Friday nights just as fast.", "r3.v1.A.s2", { evidence: ["E18"], verdict: "landed", note: "PaperRoute answers the hardware scare." }),
            a("scale", "Settlement caps at nightlife", "There is no second act past bars.", { estimate: true, verdict: "whiff", impact: 0, note: "Ignores the counter expansion." }),
          ],
        },
      },
    ),
    scoresAB: scores,
    scoresBA: scores,
    rationales: {
      problem: {
        comparison: "TabClear names a nightly loss with a sourced number; PaperRoute's pain is real but smaller.",
        A: "Hair on fire for a named persona with budget on the line. 7.",
        B: "Recurring irritation, not an existential cost. 5.",
      },
      market: {
        comparison: "TabClear sizes from registers outward; PaperRoute leans on one neighborhood.",
        A: "Credible expansion path past the first strip. 6.",
        B: "Niche geography, flat story. 5.",
      },
      wtp: {
        comparison: "One side redirects money already spent; the other splits new fees.",
        A: "Payer has precedent prices on the statement. 7.",
        B: "Payer exists but the split is unproven. 5.",
      },
      differentiation: {
        comparison: "Both meaningfully improve on today, neither ten-times the other.",
        A: "Better on one dimension customers care about. 6.",
        B: "Better on one dimension customers care about. 6.",
      },
      moat: {
        comparison: "Ledger history compounds; batching know-how travels with riders.",
        A: "One plausible moat that builds over time. 6.",
        B: "Head start only. 5.",
      },
      timing: {
        comparison: "Subsidies are a datable shift for fleets, not for settlement.",
        A: "A real change, but one everyone can use. 5.",
        B: "A specific cost shift with a visible window. 6.",
      },
      gtm: {
        comparison: "Named pilot bars beat an unnamed rider fleet.",
        A: "Named first customers and a cheap channel. 7.",
        B: "A channel named but unproven. 5.",
      },
      feasibility: {
        comparison: "An app plus a fleet is buildable, but winter SLAs are a named risk.",
        A: "Buildable with real risks. 5.",
        B: "Clear build path with off-the-shelf parts. 6.",
      },
      scale: {
        comparison: "Counters everywhere beat corridors somewhere.",
        A: "A path to $100M ARR through expansion. 6.",
        B: "Past the first corridors the story thins. 5.",
      },
    },
    roundSummaries: {
      1: "TabClear takes the market round on a sourced, expensive pain.",
      2: "A split moat round: ledger lock-in against subsidy timing.",
      3: "TabClear's register beachhead beats a fleet that still needs recruiting.",
    },
    report: {
      headline: "TabClear settles PaperRoute",
      whyTheyWon: [
        "Won problem, market, and willingness to pay with sourced numbers.",
        "Won go-to-market and venture scale on named pilot bars.",
        "PaperRoute's best rounds were not enough to close the gap.",
      ],
      turningPoint: { criterion: "gtm", text: "The twenty-bar pilot made distribution concrete." },
      loserTakeaways: ["Name the first riders, not just the first shops.", "Source the market size past one neighborhood."],
      announcer: "TabClear by decision. The receipts are on the board.",
    },
    scout: {
      A: "PaperRoute leans on one neighborhood and an unbuilt rider fleet.",
      B: "TabClear depends on register vendors who have ignored startups before.",
    },
  });
}

/** Quarterfinal 3: Dermalens (A, seed 2) over LoopRoom (B, seed 7). KO, PERFECT. */
export function dermaVsLoopTape(): ReturnType<typeof buildDemoTape> {
  const scores: Scores = {
    problem: { A: 8, B: 4 },
    market: { A: 7, B: 4 },
    wtp: { A: 7, B: 5 },
    differentiation: { A: 7, B: 5 },
    moat: { A: 6, B: 5 },
    timing: { A: 7, B: 4 },
    gtm: { A: 8, B: 4 },
    feasibility: { A: 7, B: 5 },
    scale: { A: 7, B: 4 },
  };
  return buildDemoTape({
    plans: rounds(
      {
        A: {
          v1: [
            p("problem", "Urgent lesions wait months unseen", "Waitlists pass two months while urgent cases sit in queue.", { note: "E5 puts a two-month wait on urgent cases, which is harm and not annoyance.", evidence: ["E5"], impact: 3 }),
            a("market", "Voice rooms monetize like a hobby", "Freemium moderation tools have no payer with budget.", { note: "No payer with budget is named, so the room market stays a hobby claim.", estimate: true, verdict: "partial" }),
            a("wtp", "Triage bills per screen", "Urgency ranking fits existing billing codes.", { estimate: true, verdict: "glancing", impact: 1, note: "Billing fit asserted, not shown." }),
          ],
          v2: [
            d("problem", "Muted threads are not triage", "A mute button never escalated a single lesion.", "r1.v1.B.s1", { verdict: "landed", note: "Dermalens swats the thread talk aside." }),
            p("wtp", "Clinics already pay per screen", "The pilot priced per-screen above included volume.", { note: "E19 shows per-screen pricing already cleared in the pilot.", evidence: ["E19"] }),
          ],
        },
        B: {
          v1: [
            p("problem", "Threads never reach decisions", "Neighbors stall for days in text.", { evidence: ["E6"], verdict: "whiff", impact: 0, note: "Annoyance, not a cost." }),
            a("market", "Skin AI is a crowded shelf", "Every camera app claims triage now.", { estimate: true, verdict: "whiff", impact: 0, note: "No competitor named." }),
            a("market", "Clinics buy no software", "Waiting rooms run on paper and habit.", { estimate: true, verdict: "whiff", impact: 0, note: "No buyer interviewed." }),
          ],
          v2: [
            d("problem", "Anxiety is still suffering", "Health scares in threads deserve better.", "r1.v1.A.s1", { evidence: ["E6"], verdict: "glancing", impact: 0, note: "Fair point, smaller stakes." }),
            a("wtp", "Clinics will not pay startups", "Procurement takes years.", { estimate: true, verdict: "whiff", impact: 0, note: "Contradicted by the pilot." }),
          ],
        },
      },
      {
        A: {
          v1: [
            p("differentiation", "Triage ranks, chat only scrolls", "Urgency ranking is the product, not a feature.", { note: "E19 backs urgency ranking as the product rather than a chat add-on.", evidence: ["E19"] }),
            a("moat", "Clinic data compounds", "Every screened photo sharpens the next rank.", { note: "Compounding is plausible, but no screened-photo count backs it.", estimate: true, verdict: "partial" }),
            a("moat", "Rank data compounds", "Each resolved case sharpens the next rank.", { estimate: true, verdict: "glancing", impact: 1, note: "Compounding asserted, not measured." }),
          ],
          v2: [
            d("differentiation", "Voice notes decide nothing", "Notes pile up without urgency or ownership.", "r2.v1.B.s1", { verdict: "landed", note: "Dermalens mutes the voice-note defense." }),
            p("timing", "Cameras crossed the bar", "Phone detail now meets screening standards.", { note: "E20 dates the camera threshold that makes screening possible now.", evidence: ["E20"] }),
          ],
        },
        B: {
          v1: [
            p("timing", "Voice notes already won", "Neighbors default to voice.", { evidence: ["E22"], verdict: "whiff", impact: 0, note: "A habit, not a window." }),
            a("differentiation", "Triage is a phone feature", "Apple will ship this in an update.", { estimate: true, verdict: "whiff", impact: 0, note: "Platform claim with no evidence." }),
            a("differentiation", "Sorting is not triage", "A ranked list is not a clinical decision.", { estimate: true, verdict: "whiff", impact: 0, note: "Concedes the ranking works." }),
          ],
          v2: [
            d("differentiation", "Ranking can be copied", "Anyone can sort a queue.", "r2.v1.A.s1", { evidence: ["E21"], verdict: "glancing", impact: 0, note: "True and beside the point." }),
            p("timing", "Evenings belong to voice", "The pilot drew steady regulars.", { evidence: ["E21"], verdict: "glancing", impact: 0, note: "Small base, honestly reported." }),
          ],
        },
      },
      {
        A: {
          v1: [
            p("gtm", "Three clinics already screen", "The pilot cut review time per referral in half.", { note: "E19 names three clinics and a halved review time per referral.", evidence: ["E19"], impact: 3 }),
            a("scale", "Rooms cap at neighborhoods", "No payer, no expansion, no acquirer.", { note: "With no payer named, the room story stops at the neighborhood.", estimate: true, verdict: "partial" }),
            a("feasibility", "Pilot cleared the board", "Ethics review passed on first submission.", { estimate: true, verdict: "glancing", impact: 1, note: "One board, not every board." }),
          ],
          v2: [
            d("gtm", "Regulars are not distribution", "A steady crowd of thirty is not a channel.", "r3.v1.B.s1", { verdict: "landed", note: "Dermalens dismisses the regulars claim." }),
            p("scale", "Every clinic has a queue", "Queues exist in every city with dermatology deserts.", { note: "E5 shows the queue repeats, though the desert map stays thin.", evidence: ["E5"], verdict: "partial" }),
          ],
        },
        B: {
          v1: [
            p("feasibility", "Rooms ship in a weekend", "Voice plus polls is off-the-shelf.", { evidence: ["E21"], verdict: "glancing", impact: 0, note: "Easy to build, easy to copy." }),
            a("gtm", "Clinics buy nothing fast", "Pilots die in procurement.", { estimate: true, verdict: "whiff", impact: 0, note: "The pilot already cleared it." }),
            a("feasibility", "Regulators slow everything", "Clinical claims invite a long review.", { estimate: true, verdict: "whiff", impact: 0, note: "Fear without a filing." }),
          ],
          v2: [
            d("feasibility", "Approval takes years", "Clinical validation will stall the rollout.", "r3.v1.A.s1", { evidence: ["E21"], verdict: "glancing", impact: 0, note: "A real risk, overstated." }),
            a("scale", "Triage caps at skin", "One body part is not a platform.", { estimate: true, verdict: "whiff", impact: 0, note: "Ignores the referral path." }),
          ],
        },
      },
    ),
    scoresAB: scores,
    scoresBA: scores,
    rationales: {
      problem: {
        comparison: "A clinical queue with harm against a chat annoyance.",
        A: "Hair on fire for a named persona with mandated need. 8.",
        B: "Real but occasional and low stakes. 4.",
      },
      market: {
        comparison: "Clinics with budgets against rooms without a payer.",
        A: "A meeting-ready market with a bottom-up path. 7.",
        B: "Niche and flat, sized by hope. 4.",
      },
      wtp: {
        comparison: "Per-screen pricing in a pilot against freemium hope.",
        A: "Payer has budget and precedent prices. 7.",
        B: "A payer exists but price sensitivity rules. 5.",
      },
      differentiation: {
        comparison: "Urgency ranking against another room app.",
        A: "Ten times better on ranking for an underserved segment. 7.",
        B: "Nicer, not different. 5.",
      },
      moat: {
        comparison: "Screening data compounds; room habits do not.",
        A: "One plausible moat that builds over time. 6.",
        B: "Head start only. 5.",
      },
      timing: {
        comparison: "Camera capability is datable; voice habits are background.",
        A: "A specific enabling shift with a window. 7.",
        B: "A vague trend everyone cites. 4.",
      },
      gtm: {
        comparison: "Three screening clinics against thirty regulars.",
        A: "Named first customers and a short cycle. 8.",
        B: "No channel beyond regulars. 4.",
      },
      feasibility: {
        comparison: "A shipped pilot against a weekend build nobody defends.",
        A: "Clear build path with mitigations. 7.",
        B: "Buildable, but copyable in a weekend. 5.",
      },
      scale: {
        comparison: "Every queue in every desert city against every block chat.",
        A: "A credible $1B outcome with expansion paths. 7.",
        B: "Hard to see past the neighborhood. 4.",
      },
    },
    roundSummaries: {
      1: "Dermalens sweeps the market round on harm and budgets.",
      2: "Compounding data beats a habit everyone already has.",
      3: "A shipped pilot ends it; the rooms never find a channel.",
    },
    report: {
      headline: "Dermalens blanks LoopRoom",
      whyTheyWon: [
        "Won every criterion, most of them by three points or more.",
        "Took no damage at all: a perfect defensive record.",
        "The pilot receipts answered every procurement objection.",
      ],
      turningPoint: { criterion: "gtm", text: "Three screening clinics ended the distribution debate." },
      loserTakeaways: ["Name a payer with a budget.", "Bring one number that is not about vibes."],
      announcer: "Dermalens by knockout. A perfect card, and it showed.",
    },
    scout: {
      A: "LoopRoom has no payer and no channel beyond regulars.",
      B: "Dermalens leans on one pilot; test the validation timeline.",
    },
  });
}

/** Quarterfinal 4: CurbBot (B, seed 6) over FlakeHunter (A, seed 3). DECISION, majority. */
export function flakeVsCurbTape(): ReturnType<typeof buildDemoTape> {
  const scoresAB: Scores = {
    problem: { A: 5, B: 6 },
    market: { A: 5, B: 6 },
    wtp: { A: 5, B: 5 },
    differentiation: { A: 5, B: 6 },
    moat: { A: 5, B: 5 },
    timing: { A: 6, B: 6 },
    gtm: { A: 5, B: 6 },
    feasibility: { A: 6, B: 6 },
    scale: { A: 6, B: 6 },
  };
  const scoresBA: Scores = {
    problem: { A: 6, B: 6 },
    market: { A: 5, B: 5 },
    wtp: { A: 6, B: 5 },
    differentiation: { A: 6, B: 6 },
    moat: { A: 6, B: 5 },
    timing: { A: 6, B: 7 },
    gtm: { A: 5, B: 6 },
    feasibility: { A: 6, B: 6 },
    scale: { A: 6, B: 7 },
  };
  return buildDemoTape({
    plans: rounds(
      {
        A: {
          v1: [
            p("problem", "Red builds teach teams apathy", "Most developers admit merging past red they assumed were flakes.", { evidence: ["E23"], verdict: "glancing", impact: 1, note: "Real pain, softer than lawsuits." }),
            a("market", "Curb budgets need councils", "One election can freeze every survey contract.", { estimate: true, verdict: "glancing", impact: 1, note: "True of budgets, thinly tied." }),
            a("wtp", "Retries burn real money", "Failed runs bill by the minute.", { estimate: true, verdict: "whiff", impact: 0, note: "Plausible, unmeasured." }),
          ],
          v2: [
            d("problem", "Decrees do not buy software", "A court order is not a purchase order.", "r1.v1.B.s1", { note: "A decree sets a deadline, not a budget line, so the jab lands.", verdict: "parried" }),
            p("wtp", "CI minutes already burn cash", "Retries eat a visible slice of CI spend today.", { note: "E7 shows retry minutes already billed, so the spend is visible.", evidence: ["E7"] }),
          ],
        },
        B: {
          v1: [
            p("problem", "Missing ramps bring lawsuits", "Settlements price each missing audit far above a survey.", { note: "E26 prices settlements far above a survey, which makes the pain expensive.", evidence: ["E26"], impact: 3 }),
            a("market", "CI tools crowd the shelf", "Flake detection ships inside every platform now.", { evidence: ["E25"], verdict: "partial", impact: 2, note: "Crowded shelf, sourced." }),
            a("problem", "Decrees name dollar amounts", "Noncompliance fines scale per missing ramp.", { estimate: true, verdict: "glancing", impact: 1, note: "Fines exist; amounts vary." }),
          ],
          v2: [
            d("market", "Surveys are not shelfware", "No platform photographs a curb.", "r1.v1.A.s2", { evidence: ["E25"], verdict: "landed", note: "CurbBot blocks the shelfware jab." }),
            a("wtp", "Seats do not save minutes", "Per-seat pricing ignores the actual savings.", { estimate: true, verdict: "glancing", impact: 1, note: "Fair pricing question." }),
          ],
        },
      },
      {
        A: {
          v1: [
            p("differentiation", "Quarantine is the product", "Isolation plus repro data beats another dashboard.", { evidence: ["E24"], verdict: "glancing", impact: 1, note: "Better, not ten times." }),
            a("moat", "Robots rust, software compounds", "Every quarantine rule improves every customer.", { note: "Software compounding is argued, but no rule reuse is shown.", estimate: true, verdict: "partial" }),
            a("timing", "Flakes block every release", "Red builds gate Friday deploys.", { estimate: true, verdict: "glancing", impact: 1, note: "True of cadence, not of buying." }),
          ],
          v2: [
            d("differentiation", "A photo is not ten times", "Clipboards with cameras already exist.", "r2.v1.B.s1", { note: "Cameras on clipboards already exist, so the photo claim is not ten times.", verdict: "parried" }),
            p("moat", "Quarantine rules travel", "One team's flake pattern saves the next team.", { note: "E24 shows one team's flake pattern repeating in the next team.", evidence: ["E24"] }),
          ],
        },
        B: {
          v1: [
            a("differentiation", "Robot survey is ten times", "A route grades in hours what crews take weeks to walk.", { evidence: ["E25"], verdict: "partial", impact: 2, note: "Sourced speed gap." }),
            p("timing", "Decree deadlines are binding", "Courts set dates; cities must inventory now.", { note: "E8 dates the inventory deadline, which is a window and not a trend.", evidence: ["E8"] }),
            a("moat", "Mile maps compound", "Each surveyed block sharpens the next estimate.", { estimate: true, verdict: "whiff", impact: 0, note: "Compounding asserted, not measured." }),
          ],
          v2: [
            d("moat", "Rules are copyable configs", "Quarantine playbooks leak with every job hop.", "r2.v1.A.s2", { verdict: "landed", note: "CurbBot answers the compounding claim." }),
            a("timing", "CI waste is eternal", "Flakes pained teams a decade ago too.", { estimate: true, verdict: "glancing", impact: 1, note: "Weakens the why-now." }),
          ],
        },
      },
      {
        A: {
          v1: [
            p("gtm", "Land in the CI config", "One config line quarantines the whole suite.", { evidence: ["E7"], verdict: "glancing", impact: 1, note: "Neat entry, crowded channel." }),
            a("feasibility", "Sidewalks fight robots", "Rain, vandals, and permits stall every route.", { estimate: true, verdict: "glancing", impact: 1, note: "Real friction, asserted." }),
            a("scale", "Monorepos multiply flakes", "One repo can bleed a thousand suites.", { estimate: true, verdict: "whiff", impact: 0, note: "Scales the pain, not the budget." }),
          ],
          v2: [
            d("gtm", "Mile contracts crawl too", "Public procurement is slower than any config review.", "r3.v1.B.s1", { note: "Procurement is slow on both sides, so the config-speed jab is answered.", verdict: "parried" }),
            p("scale", "Every suite flakes eventually", "The pattern repeats in every large repo.", { evidence: ["E23"], verdict: "glancing", impact: 1, note: "True, capped by seat math." }),
          ],
        },
        B: {
          v1: [
            p("gtm", "Sell the mile, keep the monitor", "Survey contracts convert to annual monitoring.", { note: "E26 shows survey contracts converting into recurring monitoring.", evidence: ["E26"], impact: 3 }),
            a("feasibility", "Quarantine needs no science", "Detection is statistics, not research.", { estimate: true, verdict: "glancing", impact: 1, note: "Concedes buildability." }),
            a("scale", "Counties copy the decree", "Each ruling cites the last survey.", { estimate: true, verdict: "glancing", impact: 1, note: "Precedent helps, slowly." }),
          ],
          v2: [
            d("feasibility", "Routes already roll", "The robot photographs real blocks today.", "r3.v1.A.s2", { evidence: ["E25"], verdict: "landed", note: "CurbBot proves the routes run." }),
            p("scale", "Every sidewalk in America", "Decrees stack city by city into a national map.", { evidence: ["E26"], verdict: "partial", impact: 2, note: "Expansion with a payer attached." }),
          ],
        },
      },
    ),
    scoresAB,
    scoresBA,
    rationales: {
      problem: {
        comparison: "One order sees lawsuits dwarf apathy; the other calls both mid-tier pains.",
        A: "Recurring pain for a definable group. 5.",
        B: "Mandated need with buyers facing penalties. 6.",
      },
      market: {
        comparison: "A crowded shelf against a budgeted mandate; orders disagree on the gap.",
        A: "Niche tooling spend, flat. 5.",
        B: "Per-mile budgets with deadlines attached. 6.",
      },
      wtp: {
        comparison: "Both redirect money already spent; neither dominates.",
        A: "Plausible margins on saved compute. 5.",
        B: "Plausible margins on survey spend. 5.",
      },
      differentiation: {
        comparison: "A robot route against a config line; both beat today modestly.",
        A: "Meaningfully better on one dimension. 5.",
        B: "Ten times faster on the survey dimension. 6.",
      },
      moat: {
        comparison: "Both claim compounding; neither convinces fully.",
        A: "One plausible moat over time. 5.",
        B: "Head start with physical routes. 5.",
      },
      timing: {
        comparison: "Binding deadlines beat eternal waste.",
        A: "A real change everyone can use. 6.",
        B: "A datable window that is already open. 6.",
      },
      gtm: {
        comparison: "Mile contracts with monitoring beat a config line in a crowd.",
        A: "A plausible channel, crowded. 5.",
        B: "A named buyer with a renewal path. 6.",
      },
      feasibility: {
        comparison: "Both ship; sidewalks and suites each add friction.",
        A: "Buildable with real risks. 6.",
        B: "Buildable with real risks. 6.",
      },
      scale: {
        comparison: "A national sidewalk map edges out seat-math caps.",
        A: "A path to $100M ARR through expansion. 6.",
        B: "Several expansion paths with the same payer. 6.",
      },
    },
    roundSummaries: {
      1: "CurbBot edges the market round; one order calls it close.",
      2: "Robot speed against quarantine rules, nearly even.",
      3: "The monitoring renewal tips a tight execution round.",
    },
    report: {
      headline: "CurbBot upsets FlakeHunter",
      whyTheyWon: [
        "Won problem, market, and differentiation on mandated money.",
        "Won go-to-market on contracts that renew into monitoring.",
        "FlakeHunter kept every round close but never led one.",
      ],
      turningPoint: { criterion: "gtm", text: "The monitoring renewal turned a contract into a stream." },
      loserTakeaways: ["Price against saved CI minutes, not seats.", "Name the buyer who signs this quarter."],
      announcer: "CurbBot by majority decision. The lower seed takes it.",
    },
    scout: {
      A: "CurbBot needs council budgets that elections can freeze.",
      B: "FlakeHunter sells into a shelf every platform already stocks.",
    },
  });
}

/** Semifinal 1: PermitPilot (A, seed 1) over TabClear (B, seed 4). KO; B leads round 1. */
export function permitVsTabTape(): ReturnType<typeof buildDemoTape> {
  const scores: Scores = {
    problem: { A: 6, B: 8 },
    market: { A: 6, B: 7 },
    wtp: { A: 6, B: 7 },
    differentiation: { A: 8, B: 5 },
    moat: { A: 7, B: 5 },
    timing: { A: 7, B: 6 },
    gtm: { A: 8, B: 5 },
    feasibility: { A: 6, B: 5 },
    scale: { A: 8, B: 4 },
  };
  return buildDemoTape({
    plans: rounds(
      {
        A: {
          v1: [
            p("problem", "Permits stall real builds", "Contractors wait months while crews sit idle.", { evidence: ["E1"], verdict: "glancing", impact: 1, note: "True, but tonight's pain is louder." }),
            a("market", "Bars are one street", "Nightlife cannot carry a venture outcome.", { estimate: true, verdict: "whiff", impact: 0, note: "Dismisses a real market." }),
            a("wtp", "Stalled crews bill anyway", "Idle contractors charge for waiting weeks.", { estimate: true, verdict: "glancing", impact: 1, note: "Waiting has a price." }),
          ],
          v2: [
            d("problem", "Walkouts still get paid", "Most tabs settle; stalled builds kill projects.", "r1.v1.B.s1", { evidence: ["E1"], verdict: "glancing", impact: 0, note: "Answered, not rebutted." }),
            p("wtp", "Contractors pay expediters", "Chase fees prove the budget exists.", { evidence: ["E11"], verdict: "glancing", impact: 1, note: "Budget shown, urgency lost." }),
          ],
        },
        B: {
          v1: [
            p("problem", "Friday night pays tonight", "Walkouts and slow closes bleed cash every weekend.", { note: "E3 prices the weekend loss, and it lands tonight.", evidence: ["E3"] }),
            a("market", "Permits are one city", "A single desk is a narrow beachhead.", { evidence: ["E15"], verdict: "partial", impact: 2, note: "Narrow today, sourced." }),
            a("wtp", "Tabs pay for themselves", "Tonight's revenue funds the product.", { estimate: true, verdict: "glancing", impact: 1, note: "Tonight pays; tomorrow is thin." }),
          ],
          v2: [
            d("market", "Registers are everywhere", "Every city has bars with the same rush.", "r1.v1.A.s2", { evidence: ["E16"], verdict: "landed", note: "TabClear's reach answers the one-street jab." }),
            p("wtp", "Processors proved the cut", "Bars already surrender a cut of every tab.", { note: "E15 shows the cut already taken on every tab, so the payer is proven.", evidence: ["E15"] }),
          ],
        },
      },
      {
        A: {
          v1: [
            p("differentiation", "We file, then we chase", "The product does the follow-up, not just the form.", { note: "E11 shows the follow-up chase is the product, not the form.", evidence: ["E11"], impact: 3 }),
            a("moat", "Permit history compounds", "Every filing trains the next chase.", { note: "Filing history could compound, but no filing volume is offered.", estimate: true, verdict: "partial" }),
            a("timing", "Hiring freeze opens desks", "Unfilled reviewer posts stall every queue.", { estimate: true, verdict: "glancing", impact: 1, note: "Empty chairs, full inboxes." }),
          ],
          v2: [
            d("differentiation", "Settlement is a feature", "Registers add tabs before startups scale.", "r2.v1.B.s1", { verdict: "landed", note: "PermitPilot blocks the feature framing." }),
            p("timing", "Desks are empty now", "Reviewer shortages open the window this year.", { note: "E12 dates the reviewer shortage that opens this year's window.", evidence: ["E12"] }),
          ],
        },
        B: {
          v1: [
            p("differentiation", "Settlement at the table", "Nobody splits a group tab in seconds today.", { evidence: ["E16"], verdict: "glancing", impact: 1, note: "Better, not ten times." }),
            a("moat", "Chase playbooks leak", "Expediters carry the know-how door to door.", { estimate: true, verdict: "whiff", impact: 0, note: "Asserts away the data moat." }),
            a("timing", "Nightlife never closes", "Weekends refill the demand curve.", { estimate: true, verdict: "whiff", impact: 0, note: "Demand is not a window." }),
          ],
          v2: [
            d("moat", "Ledger exports exist", "Venues can take history anywhere.", "r2.v1.A.s2", { estimate: true, verdict: "glancing", impact: 0, note: "Heard, not proven." }),
            a("timing", "Shortages always existed", "Desks were slow a decade ago.", { estimate: true, verdict: "whiff", impact: 0, note: "Ignores the staffing memo." }),
          ],
        },
      },
      {
        A: {
          v1: [
            p("gtm", "Sell where fees already flow", "Sell to the shops that already charge for permits.", { note: "E11 shows expediters already charging for the same chase.", evidence: ["E11"], impact: 3 }),
            p("scale", "Every city has a desk", "The backlog is not unique to San Francisco.", { evidence: ["E12"], verdict: "partial", impact: 2, note: "Expansion with receipts." }),
            a("feasibility", "Paperwork needs no hardware", "Forms and follow-ups ship as software.", { estimate: true, verdict: "glancing", impact: 1, note: "Software margins, paper cuts." }),
          ],
          v2: [
            d("gtm", "Registers gatekeep bars", "Two vendors own the counter.", "r3.v1.B.s2", { estimate: true, verdict: "landed", note: "PermitPilot answers the glacial-pace jab." }),
            a("feasibility", "Hardware needs no permits", "Software files; robots wait on routes.", { estimate: true, verdict: "partial", impact: 2, note: "Build path is clearer." }),
          ],
        },
        B: {
          v1: [
            p("feasibility", "Settlement ships now", "Tabs settle through live registers today.", { evidence: ["E16"], verdict: "glancing", impact: 1, note: "Shipped, but capped." }),
            a("gtm", "Desks sell to nobody", "Governments buy software at glacial pace.", { estimate: true, verdict: "whiff", impact: 0, note: "Expediters are the buyer." }),
            a("scale", "Counters cap the city", "Settlement ends where nightlife ends.", { estimate: true, verdict: "whiff", impact: 0, note: "Ignores every other desk." }),
          ],
          v2: [
            d("feasibility", "Filings get rejected", "One bad packet burns weeks.", "r3.v1.A.s1", { evidence: ["E16"], verdict: "glancing", impact: 0, note: "A risk, not a verdict." }),
            a("scale", "Permits cap at housing", "One desk, one city, one ceiling.", { estimate: true, verdict: "whiff", impact: 0, note: "Ignores every other desk." }),
          ],
        },
      },
    ),
    scoresAB: scores,
    scoresBA: scores,
    rationales: {
      problem: {
        comparison: "Tonight's bleeding cash beats this quarter's stalled builds.",
        A: "Recurring pain for a definable group. 6.",
        B: "Hair on fire with nightly losses. 8.",
      },
      market: {
        comparison: "Bars everywhere today against desks everywhere tomorrow.",
        A: "Credible path, narrower today. 6.",
        B: "Broad nightlife spend with growth. 7.",
      },
      wtp: {
        comparison: "A cut of every tab tonight beats chase fees someday.",
        A: "Clear payer with an analog. 6.",
        B: "Payer has budget and precedent prices. 7.",
      },
      differentiation: {
        comparison: "Doing the follow-up is ten times the form.",
        A: "Ten times better on the chase dimension. 8.",
        B: "Meaningfully better on one dimension. 5.",
      },
      moat: {
        comparison: "Filing history compounds; ledger exports travel.",
        A: "A compounding moat with a path to it. 7.",
        B: "One plausible moat at best. 5.",
      },
      timing: {
        comparison: "Empty desks now against eternal nightlife.",
        A: "A specific staffing shift with a window. 7.",
        B: "A real change everyone can use. 6.",
      },
      gtm: {
        comparison: "Expediters who already charge beat registers that gatekeep.",
        A: "Named first customers and a cheap channel. 8.",
        B: "A plausible channel with a gate. 5.",
      },
      feasibility: {
        comparison: "Both ship; filings risk rejection, registers risk vendors.",
        A: "Clear build path with mitigations. 6.",
        B: "Buildable with real risks. 5.",
      },
      scale: {
        comparison: "Every desk in every city dwarfs every bar tab.",
        A: "A credible $1B outcome with expansion. 8.",
        B: "Past nightlife the story thins. 4.",
      },
    },
    roundSummaries: {
      1: "TabClear stuns the favorite and leads after round 1.",
      2: "PermitPilot answers with the chase and the compounding file.",
      3: "Every desk in every city closes the show.",
    },
    report: {
      headline: "PermitPilot rallies past TabClear",
      whyTheyWon: [
        "Lost round 1, then swept moat and execution by wide margins.",
        "Won differentiation and scale by a combined seven points.",
        "The expediter channel answered every distribution doubt.",
      ],
      turningPoint: { criterion: "differentiation", text: "Doing the follow-up turned the fight in round 2." },
      loserTakeaways: ["Answer the data moat, not the form.", "Bring a second act past nightlife."],
      announcer: "PermitPilot by knockout, after trailing early. What a rally.",
    },
    scout: {
      A: "TabClear leans on register vendors and one street of bars.",
      B: "PermitPilot sells patience to contractors who need speed.",
    },
  });
}

/** Semifinal 2: CurbBot (B, seed 6) over Dermalens (A, seed 2). DECISION, unanimous. */
export function dermaVsCurbTape(): ReturnType<typeof buildDemoTape> {
  const scores: Scores = {
    problem: { A: 6, B: 7 },
    market: { A: 5, B: 6 },
    wtp: { A: 6, B: 6 },
    differentiation: { A: 6, B: 7 },
    moat: { A: 6, B: 6 },
    timing: { A: 5, B: 7 },
    gtm: { A: 6, B: 7 },
    feasibility: { A: 7, B: 6 },
    scale: { A: 5, B: 6 },
  };
  return buildDemoTape({
    plans: rounds(
      {
        A: {
          v1: [
            p("problem", "Lesions wait months unseen", "Queues pass two months while urgent cases sit.", { evidence: ["E5"], verdict: "glancing", impact: 1, note: "Real harm, capped by triage limits." }),
            a("market", "Surveys need council votes", "Budgets freeze on election cycles.", { estimate: true, verdict: "whiff", impact: 0, note: "Decrees bind the budgets." }),
            a("wtp", "Waitlists ration care", "Two-month queues turn away the urgent.", { estimate: true, verdict: "whiff", impact: 0, note: "Harm without a payer." }),
          ],
          v2: [
            d("problem", "Decrees are not patients", "Courts do not feel pain.", "r1.v1.B.s1", { note: "A court order is not a patient, so the pain comparison holds.", verdict: "parried" }),
            p("wtp", "Screens already have prices", "Per-screen fees cleared the pilot.", { evidence: ["E19"], verdict: "glancing", impact: 1, note: "Priced, but capped." }),
          ],
        },
        B: {
          v1: [
            p("problem", "Settlements dwarf the survey", "Settlements dwarf every survey quote.", { note: "E26 prices settlements above every survey quote.", evidence: ["E26"], impact: 3 }),
            a("market", "Triage caps at dermatology", "One specialty cannot carry the multiple.", { evidence: ["E25"], verdict: "partial", impact: 2, note: "Sourced ceiling." }),
            a("wtp", "Fines fund the survey", "Penalty budgets dwarf pilot budgets.", { estimate: true, verdict: "glancing", impact: 1, note: "Mandates move money." }),
          ],
          v2: [
            d("market", "Decrees stack city by city", "Each settlement funds the next survey.", "r1.v1.A.s2", { evidence: ["E26"], verdict: "landed", note: "CurbBot answers the council-vote jab." }),
            a("wtp", "Pilots are not procurement", "Three clinics do not make a budget line.", { estimate: true, verdict: "glancing", impact: 1, note: "Fair, not fatal." }),
          ],
        },
      },
      {
        A: {
          v1: [
            p("differentiation", "Urgency ranking saves visits", "Ranking beats first-come queues.", { evidence: ["E19"], verdict: "glancing", impact: 1, note: "Better, not ten times." }),
            a("moat", "Routes are just driving", "Any fleet can photograph a curb.", { estimate: true, verdict: "glancing", impact: 1, note: "Underrates the grading data." }),
            a("timing", "Queues grow every winter", "Respiratory season swells the backlog.", { estimate: true, verdict: "glancing", impact: 1, note: "Seasonal, not structural." }),
          ],
          v2: [
            d("differentiation", "Photos are not grades", "A picture without a standard decides nothing.", "r2.v1.B.s1", { note: "A photo without a grading standard decides nothing, so the jab holds.", verdict: "parried" }),
            a("timing", "Decrees have no window", "Courts renew pressure forever.", { estimate: true, verdict: "whiff", impact: 0, note: "Deadlines are the window." }),
          ],
        },
        B: {
          v1: [
            p("differentiation", "Grades beat clipboards", "A scored ramp inventory never existed.", { note: "E25 shows no scored ramp inventory existed before.", evidence: ["E25"] }),
            p("timing", "Deadlines bind this year", "Inventory dates fall inside this budget cycle.", { note: "E8 puts the inventory dates inside this budget cycle.", evidence: ["E8"], impact: 3 }),
            a("moat", "Depot data compounds", "Every route refines the next bid.", { estimate: true, verdict: "whiff", impact: 0, note: "Compounding asserted again." }),
          ],
          v2: [
            d("moat", "Photos compound too", "Every graded mile trains the next grader.", "r2.v1.A.s2", { evidence: ["E25"], verdict: "landed", note: "CurbBot defends the grading data." }),
            a("moat", "Models copy triage fast", "Screening papers publish yearly.", { estimate: true, verdict: "glancing", impact: 1, note: "Papers are not products." }),
          ],
        },
      },
      {
        A: {
          v1: [
            p("scale", "Ninety percent skip screening", "A national backlog waits past the pilot.", { evidence: ["E9"], verdict: "landed", impact: 2, note: "No locker item supports ninety percent, so the backlog number fails the check." }),
            a("gtm", "Miles need mayors", "Robots wait on procurement calendars.", { estimate: true, verdict: "glancing", impact: 1, note: "Slow, but funded." }),
            a("feasibility", "Phones are the clinic", "Every pocket holds the screening device.", { estimate: true, verdict: "glancing", impact: 1, note: "Hardware is ready; workflow is not." }),
          ],
          v2: [
            d("gtm", "Monitors renew themselves", "Annual subscriptions beat re-bids.", "r3.v1.B.s1", { estimate: true, verdict: "glancing", impact: 0, note: "Concedes the renewal." }),
            p("feasibility", "Triage already screens", "Real clinics grade real photos today.", { note: "E19 shows real clinics already grading real photos.", evidence: ["E19"] }),
          ],
        },
        B: {
          v1: [
            p("gtm", "Surveys become monitoring", "Each mile converts to an annual subscription.", { note: "E26 shows each surveyed mile converting to an annual subscription.", evidence: ["E26"] }),
            a("scale", "Skin caps at one organ", "No payer funds the whole body.", { evidence: ["E8"], verdict: "partial", impact: 2, note: "Ceiling with a source." }),
            a("feasibility", "Clinics distrust vendors", "Pilots die in committee review.", { estimate: true, verdict: "whiff", impact: 0, note: "Fear without a filing." }),
          ],
          v2: [
            d("scale", "That backlog is not sourced", "No locker item counts the unscreened.", "r3.v1.A.s1", { verdict: "landed", note: "CurbBot calls out the unsourced backlog." }),
            a("feasibility", "Validation takes years", "Clinical proof slows every rollout.", { estimate: true, verdict: "glancing", impact: 1, note: "A tax, not a block." }),
          ],
        },
      },
    ),
    scoresAB: scores,
    scoresBA: scores,
    rationales: {
      problem: {
        comparison: "Lawsuits with penalties edge clinical queues.",
        A: "Recurring pain for a definable group. 6.",
        B: "Hair on fire with mandated spend. 7.",
      },
      market: {
        comparison: "Per-mile mandates beat a single specialty.",
        A: "Niche clinical spend, flat. 5.",
        B: "Budgeted surveys with growth. 6.",
      },
      wtp: {
        comparison: "Both redirect money already allocated.",
        A: "Plausible margins on screens. 6.",
        B: "Plausible margins on surveys. 6.",
      },
      differentiation: {
        comparison: "A first inventory beats a better queue.",
        A: "Meaningfully better on ranking. 6.",
        B: "Ten times faster than walking crews. 7.",
      },
      moat: {
        comparison: "Grading data and screening data both compound modestly.",
        A: "One plausible moat over time. 6.",
        B: "One plausible moat over time. 6.",
      },
      timing: {
        comparison: "This year's deadlines beat an eternal queue.",
        A: "A real change everyone can use. 5.",
        B: "A datable window already open. 7.",
      },
      gtm: {
        comparison: "Miles that renew beat clinics that pilot.",
        A: "A plausible channel, slow cycle. 6.",
        B: "A named buyer with renewals. 7.",
      },
      feasibility: {
        comparison: "Screening today beats routes in the rain.",
        A: "Clear build path, shipping now. 7.",
        B: "Buildable with weather risks. 6.",
      },
      scale: {
        comparison: "A national sidewalk map beats one specialty.",
        A: "Capped by the organ. 5.",
        B: "Several expansion paths, same payer. 6.",
      },
    },
    roundSummaries: {
      1: "CurbBot takes the market round on mandated money.",
      2: "Deadlines and first inventory keep the lead.",
      3: "A fabricated backlog number blows up in Dermalens' face.",
    },
    report: {
      headline: "CurbBot stuns Dermalens",
      whyTheyWon: [
        "Won problem, market, and timing on binding deadlines.",
        "Won go-to-market on surveys that renew into monitoring.",
        "Dermalens took a fabrication penalty on an unsourced backlog.",
      ],
      turningPoint: { criterion: "timing", text: "This year's inventory dates settled the urgency debate." },
      loserTakeaways: ["Cite a real source for the backlog.", "Answer the renewal, not just the pilot."],
      announcer: "CurbBot by unanimous decision. The decree deadlines held up.",
    },
    scout: {
      A: "CurbBot routes face weather, vandals, and procurement calendars.",
      B: "Dermalens leans on one pilot; press the validation timeline.",
    },
  });
}

/** Final: PermitPilot (A, seed 1) over CurbBot (B, seed 6). SUDDEN_DEATH, 3 to 1. */
export function finalTape(): ReturnType<typeof buildDemoTape> {
  const scores: Scores = {
    problem: { A: 7, B: 6 },
    market: { A: 5, B: 7 },
    wtp: { A: 8, B: 6 },
    differentiation: { A: 5, B: 8 },
    moat: { A: 7, B: 5 },
    timing: { A: 5, B: 7 },
    gtm: { A: 8, B: 6 },
    feasibility: { A: 6, B: 7 },
    scale: { A: 7, B: 5 },
  };
  return buildDemoTape({
    plans: rounds(
      {
        A: {
          v1: [
            p("problem", "Packets stall real builds", "Crews sit idle while packets crawl.", { note: "E1 shows crews idling behind a slow packet queue.", evidence: ["E1"], impact: 3 }),
            a("market", "Surveys need councils", "Budgets move at election speed.", { estimate: true, verdict: "glancing", impact: 1, note: "True and matched." }),
            a("wtp", "Chase fees fund the product", "Expediters already charge for the follow-up.", { estimate: true, verdict: "partial", impact: 1, note: "Charged today, priced opaquely." }),
          ],
          v2: [
            d("problem", "Pain is still pain", "Lawsuits and layoffs both bleed.", "r1.v1.B.s1", { verdict: "landed", note: "PermitPilot absorbs the access pain." }),
            p("wtp", "Chase fees prove budget", "Expediters cash the same check.", { evidence: ["E11"], verdict: "partial", impact: 2, note: "Priced, matched." }),
          ],
        },
        B: {
          v1: [
            p("problem", "Ramps block real people", "Broken access strands riders daily.", { evidence: ["E8"], verdict: "partial", impact: 2, note: "Sourced, matched." }),
            a("market", "Permits are one desk", "A single city starts narrow.", { evidence: ["E26"], verdict: "partial", impact: 2, note: "Narrow today, sourced." }),
            a("problem", "Fines price the pain", "Each missing ramp risks a settlement.", { estimate: true, verdict: "whiff", impact: 0, note: "Priced by courts, not buyers." }),
          ],
          v2: [
            d("market", "Desks repeat everywhere", "Every city queues the same forms.", "r1.v1.A.s2", { note: "E12 shows the same forms queueing in other cities.", evidence: ["E12"], verdict: "parried" }),
            p("wtp", "Miles already have prices", "Survey quotes sit in budgets.", { evidence: ["E25"], verdict: "partial", impact: 2, note: "Priced, matched." }),
          ],
        },
      },
      {
        A: {
          v1: [
            p("differentiation", "Chase is the product", "Follow-up beats another form.", { evidence: ["E11"], verdict: "partial", impact: 2, note: "Better, matched." }),
            a("moat", "Routes can be walked", "Crews already grade by hand.", { estimate: true, verdict: "glancing", impact: 1, note: "True and matched." }),
            a("timing", "Backlogs peak this year", "Retirement wave empties the desks.", { estimate: true, verdict: "glancing", impact: 1, note: "Dated, thinly sourced." }),
          ],
          v2: [
            d("differentiation", "Photos are table stakes", "Pictures alone decide nothing.", "r2.v1.B.s1", { note: "Pictures without a standard decide nothing, so the photo claim is answered.", verdict: "parried" }),
            p("timing", "Desks empty this year", "Shortages open the window now.", { evidence: ["E12"], verdict: "partial", impact: 2, note: "Dated, matched." }),
          ],
        },
        B: {
          v1: [
            p("differentiation", "Grades never existed", "No scored inventory came before.", { note: "E25 confirms no scored curb inventory came before.", evidence: ["E25"], impact: 3 }),
            a("moat", "Playbooks walk away", "Filing know-how travels with staff.", { estimate: true, verdict: "glancing", impact: 1, note: "True and matched." }),
            a("timing", "Decrees renew yearly", "Each deadline spawns the next audit.", { estimate: true, verdict: "glancing", impact: 1, note: "Renewed, not new." }),
          ],
          v2: [
            d("moat", "Miles train graders", "Each route sharpens the next.", "r2.v1.A.s2", { evidence: ["E25"], verdict: "landed", note: "CurbBot answers the walking-crews jab." }),
            p("timing", "Deadlines bind now", "Inventory dates hit this cycle.", { evidence: ["E8"], verdict: "partial", impact: 2, note: "Dated, matched." }),
          ],
        },
      },
      {
        A: {
          v1: [
            p("gtm", "Expediters sell it first", "The channel already charges today.", { note: "E11 shows the channel already charging for this work today.", evidence: ["E11"], impact: 3 }),
            a("scale", "Maps cap at sidewalks", "Concrete ends somewhere.", { estimate: true, verdict: "glancing", impact: 1, note: "True and matched." }),
            a("feasibility", "Forms ship as software", "No hardware stands between filing and done.", { estimate: true, verdict: "whiff", impact: 0, note: "Software, except the waiting." }),
          ],
          v2: [
            d("gtm", "Monitors still need mayors", "Renewals ride procurement too.", "r3.v1.B.s2", { estimate: true, verdict: "landed", note: "PermitPilot checks the slow-desk jab." }),
            p("scale", "Desks fill every city", "Housing backlogs repeat nationwide.", { evidence: ["E12"], verdict: "partial", impact: 2, note: "Broad, matched." }),
          ],
        },
        B: {
          v1: [
            p("feasibility", "Routes roll today", "The robot photographs real blocks.", { note: "E25 shows the robot already photographing real blocks.", evidence: ["E25"], impact: 3 }),
            a("gtm", "Desks buy slowly", "Governments deliberate for years.", { estimate: true, verdict: "glancing", impact: 1, note: "True and matched." }),
            a("scale", "Maps sell twice over", "Survey once, monitor forever.", { estimate: true, verdict: "glancing", impact: 1, note: "Renewal priced, delivery assumed." }),
          ],
          v2: [
            d("feasibility", "Packets get rejected", "One error burns weeks.", "r3.v1.A.s1", { note: "A rejected packet burns weeks, so the build risk is real.", estimate: true, verdict: "parried" }),
            a("scale", "Desks cap at housing", "One department, one ceiling.", { estimate: true, verdict: "glancing", impact: 1, note: "True and matched." }),
          ],
        },
      },
    ),
    scoresAB: scores,
    scoresBA: scores,
    rationales: {
      problem: {
        comparison: "A stalled build costs crews; a missing ramp costs settlements. The permit pain prices higher today.",
        A: "Crews idle for months with budget on the line. 7.",
        B: "Mandated access with real harm. 6.",
      },
      market: {
        comparison: "Per-mile mandates beat one city's desks.",
        A: "Credible path, narrower today. 5.",
        B: "Budgeted surveys with growth. 7.",
      },
      wtp: {
        comparison: "Chase fees today beat survey quotes tomorrow.",
        A: "Payer has budget and precedent prices. 8.",
        B: "Plausible margins on survey spend. 6.",
      },
      differentiation: {
        comparison: "A first inventory beats a better form.",
        A: "Meaningfully better on the chase. 5.",
        B: "Ten times faster than walking crews. 8.",
      },
      moat: {
        comparison: "Filing history compounds; grading data starts over each city.",
        A: "A compounding moat with a path to it. 7.",
        B: "One plausible moat at best. 5.",
      },
      timing: {
        comparison: "Binding inventory dates beat a demographic drift.",
        A: "A real shift, slow to convert. 5.",
        B: "A specific enabling shift with a window. 7.",
      },
      gtm: {
        comparison: "Expediters who charge today beat robots that need mayors.",
        A: "Named first customers and a cheap channel. 8.",
        B: "A plausible channel with a gate. 6.",
      },
      feasibility: {
        comparison: "Shipping robots beat shipping forms by a step.",
        A: "Buildable with real risks. 6.",
        B: "Clear build path with hardware live. 7.",
      },
      scale: {
        comparison: "Every desk in every city beats every curb.",
        A: "A path past the first market. 7.",
        B: "Several paths, one organ at a time. 5.",
      },
    },
    roundSummaries: {
      1: "PermitPilot takes the opener on priced chase fees against a narrower market.",
      2: "CurbBot answers with the first inventory and binding deadlines.",
      3: "PermitPilot retakes it on expediters and every-city desks. The judges need more.",
    },
    report: {
      headline: "PermitPilot takes the belt in sudden death",
      whyTheyWon: [
        "Won problem, willingness to pay, moat, go-to-market, and scale.",
        "Lost market, differentiation, timing, and feasibility by wider margins.",
        "Less than half a point separated the damage totals; the closings broke it.",
      ],
      turningPoint: { criterion: "gtm", text: "The expediter channel closed the gap in the final round." },
      loserTakeaways: ["Win one more criterion in the final round.", "Bring a sourced number for the backlog."],
      announcer: "Sudden death. PermitPilot takes the belt, three votes to one.",
    },
    scout: {
      A: "CurbBot leans on procurement calendars and fair weather.",
      B: "PermitPilot leans on expediter goodwill and staffing gaps.",
    },
    suddenDeath: {
      closings: {
        A: { headline: "Permits bleed money today", claim: "Contractors already pay for the chase, and every desk repeats the backlog." },
        B: { headline: "A map of every curb", claim: "Decrees stack city by city, and each mile renews into monitoring." },
      },
      votes: {
        AB1: { winner: "fighter_1", analysis: "The permit chase names a buyer paying today for the exact work.", decidingFactor: "Willingness to pay is concrete now." },
        BA1: { winner: "fighter_2", analysis: "The inventory deadline forces spend this cycle, not someday.", decidingFactor: "Timing pressure is sharper." },
        AB2: { winner: "fighter_1", analysis: "Expediters prove the channel where robots still need mayors.", decidingFactor: "Go-to-market is one step shorter." },
        BA2: { winner: "fighter_1", analysis: "A national map of desks beats a national map of curbs on payer count.", decidingFactor: "Scale reaches more buyers." },
      },
    },
  });
}
