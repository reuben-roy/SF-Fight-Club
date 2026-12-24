/**
 * Home: the landing page, Mistral paper-editorial style. Ink headline on
 * cream paper with the sunset stripe block, the framed pixel skyline, tonight's
 * card wired to the live store, how a bout is scored, the five house rules
 * from docs/01-product.md, and the eight-entrant field. Every fighter card
 * opens from the field.
 */

import { useState, type ReactElement } from "react";
import { Link } from "react-router-dom";

import type { FighterCardProps } from "../cards/types.js";
import { Button, Stamp } from "../styles/components.js";
import { useAppStore } from "../data/index.js";
import { selectFighterCard, selectMatchView } from "../data/store.js";
import { BOUT_ROUNDS, boutRoundStakes } from "./bout-anatomy.js";
import { FighterCardDialog } from "./fighter-card-dialog.js";
import { MascotFigure, HeroStage } from "./visuals.js";

const HOUSE_RULES = [
  "Every fighter is the same agent. Only the idea fights.",
  "No source, no damage. Claims without evidence hit softer. Made-up evidence blows up in your own hands.",
  "Every hit has a receipt.",
  "Nobody sees the result before the bell. Bets lock before the match is computed.",
  "The judges never see seeds, odds, names of submitters, or who the crowd likes.",
] as const;

const ROUND_LABELS = ["Quarterfinal", "Semifinal", "Final"] as const;

const STATUS_TEXT: Record<string, string> = {
  scheduled: "Scheduled",
  betting_open: "Betting open",
  locked: "Bets locked",
  live: "Live",
  complete: "Final",
};

export default function HomeScreen(): ReactElement {
  const { tournament, hnCast, state, dispatch } = useAppStore();
  const [cardId, setCardId] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  const total = tournament.slots.length;
  const done = tournament.slots.filter((slot) => state.statuses[slot.matchId] === "complete").length;
  const lastRound = tournament.slots.reduce((max, slot) => Math.max(max, slot.roundIndex), 0);
  const final = tournament.slots.find((slot) => slot.roundIndex === lastRound && slot.slotIndex === 0);
  const finalResult = final ? state.results[final.matchId] : undefined;
  const championId = final && state.statuses[final.matchId] === "complete" ? finalResult?.winnerId ?? null : null;
  const champion = championId ? (tournament.entrants.find((e) => e.id === championId)?.name ?? championId) : null;
  const card: FighterCardProps | null = cardId ? selectFighterCard(state, tournament, cardId) : null;
  const seedOf = (entrantId: string): number =>
    tournament.bracket.entrants.find((entry) => entry.id === entrantId)?.seed ?? 0;

  const upcoming = tournament.slots
    .filter((slot) => state.statuses[slot.matchId] !== "complete")
    .sort((left, right) => left.roundIndex - right.roundIndex || left.slotIndex - right.slotIndex)
    .map((slot) => ({ slot, view: selectMatchView(state, tournament, slot.matchId) }))
    .filter((entry) => entry.view?.available && entry.view.aName && entry.view.bName)
    .slice(0, 4);

  return (
    <div className="sfc-home">
      <section className="sfc-hero" data-theme="night" aria-label="SF Fight Club">
        <HeroStage />
        <div className="sfc-page sfc-hero__inner">
          <p className="sfc-kicker">A tournament of identical agents</p>
          <h1 className="sfc-hero__title">
            SF
            <br />
            FIGHT CLUB
          </h1>
          <p className="sfc-hero__tagline">Startup ideas enter the ring. One gets the belt.</p>
          <div className="sfc-hero-actions">
            <Link className="sfc-btn sfc-hero__cta" to="/studio">Host Fight Night →</Link>
            <Link className="sfc-btn" to="/show">Host the pilot</Link>
            <Link className="sfc-btn" to="/tower">Enter the Tower</Link>
          </div>
        </div>
      </section>

      <div className="sfc-page sfc-home__body">
        <section aria-label="Tonight's card">
          <div className="sfc-section-head">
            <h2>Tonight&apos;s card</h2>
            <span className="sfc-kicker">Bet before the bell. Results stay sealed until the fight airs.</span>
          </div>
          {upcoming.length > 0 ? (
            <ul className="sfc-card-list">
              {upcoming.map(({ slot, view }) => (
                <li key={slot.matchId}>
                  <Link className="sfc-boutcard" to={`/match/${slot.matchId}`}>
                    <span className="sfc-boutcard__round">
                      {ROUND_LABELS[slot.roundIndex] ?? `Round ${slot.roundIndex + 1}`} ·{" "}
                      {STATUS_TEXT[view?.status ?? "scheduled"]}
                    </span>
                    <span className="sfc-boutcard__names">
                      {view?.aName} <em>vs</em> {view?.bName}
                    </span>
                    <span className="sfc-boutcard__meta">
                      {view?.odds
                        ? `${view.odds.oddsA.toFixed(2)}x · ${view.odds.oddsB.toFixed(2)}x from the house line`
                        : "Odds set at the weigh-in"}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="sfc-card-list__empty">
              No bout is on the card. Every fight is final — head to the Tower to see the finished bracket.
            </p>
          )}
        </section>

        <section aria-label="Tournament progress">
          <div className="sfc-section-head">
            <h2>The tournament</h2>
            <span className="sfc-kicker">Seven fights. One champion.</span>
          </div>
          <div className="sfc-progress">
            <div className="sfc-progress__cell">
              <p>
                Tournament: {done} of {total} fights complete
              </p>
              <span className="sfc-progress__pips" aria-hidden="true">
                {tournament.slots.map((slot) => (
                  <i key={slot.matchId} data-filled={state.statuses[slot.matchId] === "complete"} />
                ))}
              </span>
            </div>
            <div className="sfc-progress__cell">
              <p>Wallet: S${state.wallet}</p>
            </div>
            <div className="sfc-progress__cell">
              <p>Champion: {champion ?? "TBD"}</p>
            </div>
          </div>
        </section>

        <section aria-label="How a bout is scored">
          <div className="sfc-section-head">
            <h2>How a bout is scored</h2>
            <span className="sfc-kicker">100 rubric points · the HP gap is the score gap</span>
          </div>
          <div className="sfc-bout-anatomy__rounds">
            {BOUT_ROUNDS.map((round) => (
              <article className="sfc-bout-round" key={round.round} data-element={round.element}>
                <header>
                  <span className="sfc-bout-round__tag">ROUND {round.round}</span>
                  <h3>{round.name}</h3>
                  <span className="sfc-bout-round__stakes">{boutRoundStakes(round)} PTS</span>
                </header>
                <p className="sfc-bout-round__tagline">{round.tagline}</p>
                <ul>
                  {round.criteria.map((criterion) => (
                    <li key={criterion.id}>
                      <span>
                        {criterion.label}
                        <em>{criterion.weapon}</em>
                      </span>
                      <strong>{criterion.weight}</strong>
                    </li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
          <p className="sfc-home__scoring-note">
            Judges score both ideas blind, twice, in swapped order. Fabricated evidence backfires
            at −1.5 points. A gap of 10 or more is a K.O.; under 1.5 goes to sudden death.
          </p>
        </section>

        <section className="phase2-panel" aria-label="Hacker News Weekly">
          <h2>This week&apos;s cast</h2>
          <p>
            {tournament.entrants.map((entrant) => entrant.name).join(", ")}: real Show HN launches from{" "}
            {hnCast.sourceWindow}. The Tower holds the bracket, the briefs and the evidence.
          </p>
          <Link className="sfc-btn" to="/tower">Open the Tower</Link>
        </section>

        <section aria-label="House rules">
          <div className="sfc-section-head">
            <h2>House rules</h2>
            <span className="sfc-kicker">Five rules. No exceptions.</span>
          </div>
          <ol className="sfc-rules">
            {HOUSE_RULES.map((rule, index) => (
              <li className="sfc-rule" key={rule}>
                <span className="sfc-rule__num" aria-hidden="true">
                  {String(index + 1).padStart(2, "0")}
                </span>
                <p>{rule}</p>
              </li>
            ))}
          </ol>
        </section>

        <section aria-label="The field">
          <div className="sfc-section-head">
            <h2>The field</h2>
            <span className="sfc-kicker">Eight entrants. One frozen build.</span>
          </div>
          <ul className="sfc-field">
            {tournament.entrants.map((entrant) => (
              <li key={entrant.id}>
                <button
                  type="button"
                  className="sfc-fieldcard"
                  onClick={() => setCardId(entrant.id)}
                  aria-label={`Fighter card for ${entrant.name}`}
                >
                  <span className="sfc-fieldcard__top">
                    <MascotFigure
                      spriteSeed={entrant.spriteSeed}
                      category={entrant.category}
                      corner="left"
                      size={56}
                    />
                    <span className="sfc-fieldcard__seed">SEED {seedOf(entrant.id)}</span>
                  </span>
                  <span className="sfc-fieldcard__name">{entrant.name}</span>
                  <span className="sfc-fieldcard__line">{entrant.oneLiner}</span>
                  <span className="sfc-fieldcard__meta">
                    Tier {entrant.tier} · {entrant.category}
                  </span>
                  <span className="sfc-fieldcard__clout">
                    <span
                      className="sfc-fieldcard__clout-fill"
                      style={{ width: `${Math.max(0, Math.min(100, entrant.cloutScore))}%` }}
                      aria-hidden="true"
                    />
                  </span>
                  <span className="sfc-fieldcard__meta">Clout {entrant.cloutScore} · {entrant.cloutTier}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>

        <section className="sfc-restart" aria-label="Restart tournament">
          {confirming ? (
            <>
              <Stamp tone="red">Confirm</Stamp>
              <p>Restart the whole tournament? Every fight, bet and wallet resets.</p>
              <Button
                variant="hot"
                onClick={() => {
                  dispatch({ type: "reset" });
                  setConfirming(false);
                }}
              >
                Yes, restart
              </Button>
              <Button variant="ghost" onClick={() => setConfirming(false)}>
                Keep playing
              </Button>
            </>
          ) : (
            <>
              <Button onClick={() => setConfirming(true)}>Restart tournament</Button>
              <p>Play money only. Restarting clears the bracket, the bets and the wallet.</p>
            </>
          )}
        </section>
      </div>

      {card ? <FighterCardDialog card={card} onClose={() => setCardId(null)} /> : null}
    </div>
  );
}
