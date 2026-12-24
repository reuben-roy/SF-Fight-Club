# SF Fight Club

Startup ideas enter the ring. One gets the belt.

A single-elimination tournament where startup ideas fight each other through identical AI agents (`deepseek-v4.1-flash` and `muse-ember-1.1` via OpenCode Go). Every idea gets a fighter with the same model, prompt, tools and budgets, so the only thing that differs is the idea. Fighters research, then argue across three rounds (Market, Moat, Execution). A position-swapped judge panel scores both ideas on a nine-criterion rubric, and those scores drive the health bars. Ballistas fly, shields pop, somebody gets K.O.'d, and the winner climbs the Tower. Every hit links to a receipt: the argument, the judge's reasoning and the sources.

## Host Fight Night

Run `pnpm install` once, then `pnpm studio`. The [host desk](docs/10-studio.md) opens at `/studio`. On a Mac with dependencies installed, double-click [Host Fight Night.command](scripts/Host%20Fight%20Night.command). Leave the terminal open until the show ends.

Play [the one-minute trailer](apps/web/public/media/studio/preview.mp4) or [the opening film](apps/web/public/media/studio/opening.mp4). Pick one of three completed exhibitions. Run the cast, take the host's lines yourself or use captions. Host solo or add up to six guest judges. Invite phones on trusted Wi-Fi or pass a single device. The audience can challenge a source, ask questions and try to beat the host. Guests can back one startup and predict the AI will choose the other. The panel reveals its calls before the recorded AI verdict. All checks and predictions use play money.

Recordings, ballots and the scorebook work without a provider key. Phone rooms need the local development server. Fresh interviews and new live Tower fights also need the operator's OpenCode Go account. Keep the host server on loopback. The room opens a separate, temporary HTTP port only on the network you select.

For judge reliability and **failed** precision checks, see [the evaluation report](evals/README.md). Run `pnpm eval:check` to reproduce the published summaries offline.

## Host the pilot

Run `pnpm --filter @sf-fight-club/web dev` and open [the pilot](http://localhost:5173/show). **Host the pilot** on the home page goes to the same place. Select **Full cast** to hear all parts or **I’ll host** to speak the host lines yourself. Move one scene at a time with the buttons or the left and right arrow keys. Take as long as you like to discuss a point. The rescue timer counts down without advancing the show.

The Kanly–Pryzmera exhibition is an edited replay of a separate, completed rehearsal. It uses the recorded round HP and verdict, with adapted dialogue, a scripted investor and illustrative product scenes. **View original** opens the underlying fighter claim and judge note. The pilot’s prediction is separate from the tournament wallet. Its pre-recorded voices were synthesized locally with Kokoro. The regular Tower still runs its own matches and accepts play-money bets.

**Ask a fighter** is available in the studio, pilot and weekly arena. A question pauses playback. Choose a fighter, type a question and press Enter. The last three exchanges with that fighter supply follow-up context. Closing the dialog leaves playback paused until you resume. Interviews send the question, the aired line and recent exchanges to OpenCode Go, independently of scoring. The server checks the launch file, fetches an excerpt of the listed product site and searches Hacker News for mentions. A separate model call compares the answer with the cited excerpts. Expand each citation for the source, date and assessment. These checks can miss errors. Replies appear as text. No microphone is required.

Live interviews need `OPENCODE_GO_KEY` on the local development server. Static builds, preview mode and `SF_OFFLINE=1` keep the launch files available without live inference. Keep the development server local. It uses the operator’s provider account.

## Status

The local Vite and React app includes a weekly Show HN tournament, a film room and a host-led studio. `packages/intake/data/hn-weekly-cast.json` supplies the launch profiles. The stage dialogue is an adaptation of completed debates. The original claims, model assessments and source excerpts are available separately.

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
| [docs/10-studio.md](docs/10-studio.md) | Host playbook, evidence checks, phone rooms and Blender pipeline |
| [schemas/contracts.ts](schemas/contracts.ts) | Types for every LLM output, the compute log and the broadcast script. Plain TypeScript, no dependencies. |
| [schemas/rubric.vc-default.json](schemas/rubric.vc-default.json) | The default rubric, machine-readable |
| [packages/schemas](packages/schemas) | `@sf-fight-club/schemas`. Zod parsers for those contracts, plus committed strict JSON Schemas for LLM structured outputs. |
| [packages/engine](packages/engine) | `@sf-fight-club/engine`. Pure bracket, scoring, HP, tiebreak, and director. No I/O. |
| [packages/intake](packages/intake) | `@sf-fight-club/intake`. Entrant intake from HN, X and company sites into `EntrantProfile`, plus the founder-free `IdeaSubmission` draft. Committed demo profiles for the eight fictional entrants. Single-entrant mode takes `--avatar "<name>=<url>"` (repeatable) and `--no-portraits` to skip portraits. |
| [packages/orchestrator](packages/orchestrator) | `@sf-fight-club/orchestrator`. OpenCode Go matches, retrieval tools, evidence checks, judge packets and offline fixture replay. |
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

The weekly Tower starts with empty results. The completed pilot and studio exhibitions live separately. A bracket slot is empty until you compute it live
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
