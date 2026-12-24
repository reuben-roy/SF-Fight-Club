import replay from "./replay.json";

export const corners = ["Kanly", "Pryzmera"] as const;
export type Corner = (typeof corners)[number];
type Speaker = Corner | "Host" | "Investor" | "Judge";
type Shot = keyof typeof replay.quotes;
type Scene = "face" | "drawing" | "kanji" | "pick" | "desk" | "fight" | "score" | "decision" | "win" | "save";
export interface Beat {
  scene: Scene;
  speaker: Speaker;
  label: string;
  line: string;
  cue: string;
  round?: 1 | 2 | 3;
  shot?: Shot;
  question?: string;
  ask?: "kanly" | "pryzmera";
}
export const episode: Beat[] = [
  {
    scene: "face",
    speaker: "Host",
    label: "Quarterfinal 04",
    line: "I’m about to put a hundred play dollars on a PDF reader. Before you laugh, let me show you the PDF.",
    cue: "Show the PDF",
  },
  {
    scene: "drawing",
    speaker: "Pryzmera",
    label: "The $60 reader",
    line: "Imagine a contractor calling from the site. Is that opening wide enough? You pinch to zoom. The screen freezes. He’s still on the phone.",
    cue: "Zoom in",
  },
  {
    scene: "drawing",
    speaker: "Pryzmera",
    label: "Detail 07",
    line: "I put the drawing on your graphics card. Pan it. Check the dimension. Get him off the phone. That’s the job I want.",
    cue: "Meet Kanly",
  },
  {
    scene: "kanji",
    speaker: "Kanly",
    label: "One tree",
    line: "Let me teach you some Japanese before he hangs up. This character means tree. What do you think three of them mean?",
    cue: "Three trees",
  },
  {
    scene: "kanji",
    speaker: "Kanly",
    label: "Forest",
    line: "Forest. You just learned a character by taking it apart. I do this for free. No account. And I skip the ones you know.",
    cue: "Pick a side",
  },
  {
    scene: "pick",
    speaker: "Host",
    label: "Your prediction",
    line: "One wants a place in your workday. The other wants five minutes every morning. Which one wins the business case?",
    cue: "Lock call",
  },
  {
    scene: "desk",
    speaker: "Investor",
    label: "The skeptic",
    line: "I heard a price. I didn’t hear a sale. If you’re backing the rhino, ask how many people actually paid.",
    cue: "Round one",
    question: "How many customers paid $60? What’s the evidence?",
  },
  {
    scene: "fight",
    round: 1,
    speaker: "Pryzmera",
    label: "Who pays?",
    shot: "r1.v1.B.s4",
    line: "No account, no subscription, no bill. I get why learners like you. Who’s your customer?",
    cue: "Counter",
  },
  {
    scene: "fight",
    round: 1,
    speaker: "Kanly",
    label: "Small target",
    shot: "r1.v1.A.s3",
    line: "You’re counting engineers. Now take out everyone who doesn’t use Windows. Then everyone who doesn’t open enormous drawings. Who’s left?",
    cue: "Score the round",
  },
  {
    scene: "score",
    round: 1,
    speaker: "Judge",
    label: "Market",
    line: "Both solve a real problem. Pryzmera can point to a buyer and a product they already buy. That’s enough to take the round. Sales are still unproven.",
    cue: "Round two",
  },
  {
    scene: "fight",
    round: 2,
    speaker: "Pryzmera",
    label: "Speed test",
    shot: "r2.v1.B.s1",
    line: "On a massive drawing, opening the file is only half the job. My maker claims over a thousand times faster rendering. Try keeping up.",
    cue: "Challenge the test",
    question: "A thousand times faster than what? Can you prove that independently?",
  },
  {
    scene: "fight",
    round: 2,
    speaker: "Kanly",
    label: "Now mark it up",
    ask: "pryzmera",
    shot: "r2.v1.A.s2",
    line: "Great. The drawing’s open. Circle the mistake, measure the wall and send your changes back to the crew. Do I need my old software for that?",
    cue: "Take the mic",
    question: "Can you show that your viewer replaces an engineer’s markup tools?",
  },
  {
    scene: "desk",
    round: 2,
    speaker: "Host",
    label: "The second bill",
    line: "That one hurts. If I still have to pay for the old software, you’ve got to sell me a second tool. What’s the smallest team that would buy both?",
    cue: "Hear the counter",
  },
  {
    scene: "fight",
    round: 2,
    speaker: "Pryzmera",
    label: "Open invitation",
    shot: "r2.v1.B.s3",
    line: "Your code is open. Your learners don’t even need an account. What stops a rival copying the lesson and taking the learner?",
    cue: "Score the round",
  },
  {
    scene: "score",
    round: 2,
    speaker: "Judge",
    label: "Moat",
    line: "Kanly landed a good objection. The judges still gave the edge to five years of graphics engineering over a teaching method with free rivals.",
    cue: "Final round",
  },
  {
    scene: "fight",
    round: 3,
    speaker: "Kanly",
    label: "No friction",
    shot: "r3.v1.A.s3",
    line: "Post one lesson in a study group. Everyone can try it before they finish reading the post. That’s how I’d find my first thousand learners.",
    cue: "Pryzmera answers",
  },
  {
    scene: "fight",
    round: 3,
    speaker: "Pryzmera",
    label: "Land and expand",
    shot: "r3.v1.B.s3",
    line: "Start with one engineer. Sell seats to the rest of the firm. Then take the same engine into mapping and medical imaging.",
    cue: "Call the bluff",
  },
  {
    scene: "fight",
    round: 3,
    speaker: "Kanly",
    label: "Prove it",
    shot: "r3.v2.A.s3",
    line: "I see a PDF viewer. Show me a hospital using it. Two more industries on a slide don’t make two more markets.",
    cue: "Last word",
  },
  {
    scene: "fight",
    round: 3,
    speaker: "Pryzmera",
    label: "The missing payer",
    shot: "r3.v2.B.s3",
    line: "Fine. Forget the hospital. I can sell one more seat to a team. You get a thousand more students. Where does the first dollar come from?",
    cue: "Final call",
  },
  {
    scene: "decision",
    speaker: "Host",
    label: "Before the bell",
    line: "I like the tutor more than I did at the start. I still can’t name the payer. Would you change your call?",
    cue: "Reveal verdict",
  },
  {
    scene: "win",
    round: 3,
    speaker: "Judge",
    label: "Round three",
    line: "Pryzmera wins by knockout. Kanly was easier to get into people’s hands. The missing payer cost it the fight.",
    cue: "Save the loser",
  },
  {
    scene: "save",
    speaker: "Host",
    label: "Save the loser",
    line: "You’re running Kanly on Monday. You’ve got thirty seconds. Keep it free for learners. Who do you charge instead?",
    cue: "My rescue plan",
  },
  {
    scene: "save",
    speaker: "Host",
    label: "Sell to teachers",
    line: "I’d ask five Japanese teachers to try one class exercise. Give them a list of the characters their class struggled with. Will one pay for that report next week?",
    cue: "One last test",
  },
  {
    scene: "desk",
    speaker: "Investor",
    label: "Next time",
    line: "Bring me the teacher who bought the second report. Then we’ll talk. And next round, I want to see that second seat from Pryzmera.",
    cue: "Replay",
  },
];
