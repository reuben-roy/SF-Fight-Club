# SF Fight Club

Startup ideas enter the ring. One gets the belt.

A single-elimination tournament where startup ideas fight each other through identical AI agents (`deepseek-v4.1-flash` and `muse-spark-1.3-contributor` via OpenCode Go). Every idea gets a fighter with the same model, prompt, tools and budgets, so the only thing that differs is the idea. Fighters research, then argue across three rounds (Market, Moat, Execution). A position-swapped judge panel scores both ideas on a nine-criterion rubric, and those scores drive the health bars. Ballistas fly, shields pop, somebody gets K.O.'d, and the winner climbs the Tower. Every hit links to a receipt: the argument, the judge's reasoning and the sources.

## Host the pilot

Run `pnpm --filter @sf-fight-club/web dev` and open [the pilot](http://localhost:5173/show). **Host the pilot** on the home page goes to the same place. Select **Full cast** to hear all parts or **I’ll host** to speak the host lines yourself. Move one scene at a time with the buttons or the left and right arrow keys. Take as long as you like to discuss a point. The rescue timer counts down without advancing the show.

The Kanly–Pryzmera exhibition is an edited replay of a separate, completed rehearsal. It uses the recorded round HP and verdict, with adapted dialogue, a scripted investor and illustrative product scenes. **View original** opens the underlying fighter claim and judge note. The pilot’s prediction is separate from the tournament wallet. Its pre-recorded voices were synthesized locally with Kokoro. The regular Tower still runs its own matches and accepts play-money bets.

**Ask a fighter** is available in both the pilot and weekly arena. A question pauses playback. Choose a fighter, type a question and press Enter. The last three exchanges with that fighter supply follow-up context. Closing the dialog leaves playback paused until you resume. Interviews send the question, the aired line and recent exchanges to OpenCode Go, independently of scoring. The tools can read the selected launch file, fetch an excerpt of the listed product site or search Hacker News for that product. Expand a citation to check what it supports. The evidence label is the model’s assessment. Replies appear as text. No microphone is required.

Live interviews need `OPENCODE_GO_KEY` on the local development server. Static builds, preview mode and `SF_OFFLINE=1` keep the launch files available without live inference. Keep the development server local. It uses the operator’s provider account.

## Status

Design and groundwork. Shared contracts live in `packages/schemas`. Fight math lives in `packages/engine`. `packages/intake` builds entrant profiles from public posts. `packages/orchestrator` runs the match pipeline against OpenCode Go or replays committed JSON fixtures, so the arena can be built without a live model API. `apps/web` is the Vite and React client: the shared art library, design tokens, the weekly Hacker News tournament (home, Tower, match, film room), play-money betting and the committed `Arena` / `Tower` / `FighterCard` screens are in place. Every entrant on screen is a real Show HN launch from `packages/intake/data/hn-weekly-cast.json`; a bracket slot holds a result only after a live compute or an imported recorded run.

## What's here

| Path | What it is |
|---|---|
| [docs/01-product.md](docs/01-product.md) | The idea, personas, core loop, fairness story, phases, open decisions |
| [docs/02-fight-system.md](docs/02-fight-system.md) | Match format, volleys, fact-checks, scores to HP math, outcomes, tiebreaks, broadcast |
| [docs/03-evals.md](docs/03-evals.md) | The rubric with anchors and caps, judge protocol, bias controls, the judge-the-judge harness |
| [docs/04-architecture.md](docs/04-architecture.md) | Stack, repo layout, compute log, orchestrator pipeline, data model, API, sealing |
| [docs/05-ui.md](docs/05-ui.md) | Design tokens, the Tower, the arena, weapons, choreography, film room |
| [docs/06-betting-and-vc.md](docs/06-betting-and-vc.md) | Play-money parimutuel betting, and the v2 VC panel |
| [docs/07-edge-cases.md](docs/07-edge-cases.md) | Edge-case register with decided, proposed and open items |
| [schemas/contracts.ts](schemas/contracts.ts) | Types for every LLM output, the compute log and the broadcast script. Plain TypeScript, no dependencies. |
| [schemas/rubric.vc-default.json](schemas/rubric.vc-default.json) | The default rubric, machine-readable |
| [packages/schemas](packages/schemas) | `@sf-fight-club/schemas`. Zod parsers for those contracts, plus committed strict JSON Schemas for LLM structured outputs. |
| [packages/engine](packages/engine) | `@sf-fight-club/engine`. Pure bracket, scoring, HP, tiebreak, and director. No I/O. |
| [packages/intake](packages/intake) | `@sf-fight-club/intake`. Entrant intake from HN, X and company sites into `EntrantProfile`, plus the founder-free `IdeaSubmission` draft. Committed demo profiles for the eight fictional entrants. Single-entrant mode takes `--avatar "<name>=<url>"` (repeatable) and `--no-portraits` to skip portraits. |
| [packages/orchestrator](packages/orchestrator) | `@sf-fight-club/orchestrator`. Fake orchestrator. Replays committed JSON fixtures through the match pipeline into a compute log and director script. Ships a canned eight-entrant demo tournament via `runDemoTournament`. |
| [apps/web](apps/web) | `@sf-fight-club/web`. Vite, React and TypeScript client. Procedural mascots, crew, skyline and weapon effects live in `src/art`; the gallery is at `/dev/art`. |
| [packages/portrait](packages/portrait) | `@sf-fight-club/portrait`. Profile photo to 24x24 pixel portrait: pure pipeline, pure-JS JPEG/PNG decoders at the edge. |
| [prompts/](prompts/) | Prompt templates for every agent role |
| [prototype/arena.html](prototype/arena.html) | Standalone visual prototype of the arena and the Tower. Open it in a browser. |

## Workspace

pnpm workspaces. From the repo root:

```bash
pnpm install
pnpm test
pnpm build
```

`pnpm test` typechecks every package and runs its unit tests. `pnpm --filter @sf-fight-club/schemas generate` rewrites the committed JSON Schema in `packages/schemas/generated`.

To run the web app:

```bash
pnpm --filter @sf-fight-club/web dev      # http://localhost:5173
pnpm --filter @sf-fight-club/web build
pnpm --filter @sf-fight-club/web screenshots        # art gallery and stage PNGs
pnpm --filter @sf-fight-club/web screenshots:pages  # home, match, result, film, tower
```

Open `/dev/art` in the dev server for the art gallery. `screenshots` builds the app, starts the preview server and writes the gallery and stage PNGs to `apps/web/screenshots/art`. `screenshots:pages` drives a full tournament and writes the page review PNGs to `apps/web/screenshots/pages`.

The app ships no results. A bracket slot is empty until you compute it live
(`OPENCODE_GO_KEY` in `.env`, then "Compute Live OpenCode Go Bout" once bets are
locked) or import a recorded `run:bout` / `run:hn` export from the Tower. An
imported bout is already computed, so its card is locked and the result stays
sealed until you ring the bell. The bracket is one logged weekly draw
(`weeklyDraw` in `packages/engine`) shared by the app and the season recorder,
so a recorded season lands on the card the app shows. The canned demo
tournament is test data only:

```bash
pnpm --filter @sf-fight-club/web demo:data  # rebuild src/data/generated/demo.ts (test fixture)
pnpm --filter @sf-fight-club/web test       # vitest: store, odds, sealing, drift
pnpm --filter @sf-fight-club/web e2e        # playwright: bracket, betting, compute, import
```

`demo:data` runs `runDemoTournament` plus the eight demo intake profiles into
`apps/web/src/data/generated/demo.ts`, which only `apps/web/test` reads. The
drift test (`apps/web/test/persistence.test.ts`) fails if the regenerated bundle
no longer matches the section 7 results in [docs/09-battle-revamp.md](docs/09-battle-revamp.md).

## The one idea to keep in your head

The health bars are the evaluation. The final HP gap equals the gap in weighted rubric scores, scaled for drama. Animation never decides anything.
