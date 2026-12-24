/**
 * Match route entry. Three phases on one route: tale of the tape (betting and
 * the bell), the fight (arena screen registry), and the result. Unknown ids
 * and unplayed feeders keep their own styled states.
 *
 * A bracket slot with no result computes live through OpenCode Go once its bets
 * are locked. A slot that already holds an imported result plays back on the
 * second bell. Either way nothing is revealed before the match is complete.
 */

import { useEffect, useRef, useState, type ReactElement } from "react";
import { Link, useParams } from "react-router-dom";

import type { OrgChart } from "@sf-fight-club/schemas";

import { useAppState } from "../styles/app-state.js";
import { useAppStore } from "../data/index.js";
import {
  headcountOf,
  isAvailable,
  resultOf,
  selectArena,
  selectFighterCard,
  selectMatchView,
  selectOrgChartBefore,
  selectOrgCharts,
  selectSeasonRecord,
  selectSharkRecord,
  titleOf,
  type MatchView,
} from "../data/store.js";
import { bundleMatchSchema } from "../data/demo-bundle.js";
import { readApi } from "../data/api.js";
import { castOf, type Tournament } from "../data/hn-tournament.js";
import { FighterCardDialog } from "../app/fighter-card-dialog.js";
import { MatchPreFight, MatchResult, type MatchSide } from "../app/match-view.js";
import { ArenaScreen } from "../app/screens.js";
import { panelResponseSchema } from "../investors/contracts.js";
import { Button, Panel } from "../styles/components.js";

const ROUND_LABELS = ["Quarterfinal", "Semifinal", "Final"] as const;

function roundLabelOf(roundIndex: number): string {
  return ROUND_LABELS[roundIndex] ?? `Round ${roundIndex + 1}`;
}

function sideOf({
  tournament,
  chart,
  entrantId,
  slot,
  corner,
}: {
  tournament: Tournament;
  chart: OrgChart;
  entrantId: string;
  slot: "A" | "B";
  corner: "left" | "right";
}): MatchSide | null {
  const entrant = tournament.entrants.find((entry) => entry.id === entrantId);
  const profile = tournament.profiles[entrantId];
  const seeded = tournament.bracket.entrants.find((entry) => entry.id === entrantId);
  if (!entrant || !profile || !seeded) return null;
  const cast = castOf(entrantId);
  return {
    entrantId,
    name: entrant.name,
    seed: seeded.seed,
    tier: entrant.tier,
    spriteSeed: entrant.spriteSeed,
    category: entrant.category,
    clout: entrant.cloutScore,
    cloutTier: entrant.cloutTier,
    oneLiner: entrant.oneLiner,
    customer: cast?.brief.customer ?? "Undisclosed customers",
    useCase: cast?.brief.solution ?? entrant.oneLiner,
    title: titleOf(chart, entrantId),
    headcount: headcountOf(chart, entrantId),
    founders: profile.founders.map((founder) => founder.name),
    corner,
  };
}

function StatusPage({
  kicker,
  title,
  body,
}: {
  kicker: string;
  title: string;
  body: string;
}): ReactElement {
  return (
    <section className="sfc-match" data-theme="night" aria-label="Match">
      <div className="sfc-page sfc-match__inner">
        <p className="sfc-kicker">{kicker}</p>
        <Panel title={title} stripe>
          <p>{body}</p>
          <p>
            <Link to="/tower">Back to the Tower</Link>
          </p>
        </Panel>
      </div>
    </section>
  );
}

export default function MatchEntry(): ReactElement {
  const { tournament, state, dispatch, hnCast } = useAppStore();
  const { sound } = useAppState();
  const { matchId } = useParams();
  const view = matchId ? selectMatchView(state, tournament, matchId) : null;
  const [cardId, setCardId] = useState<string | null>(null);
  const [replayId, setReplayId] = useState<string | null>(null);
  const [computeError, setComputeError] = useState<{ id: string; message: string } | null>(null);
  const [computing, setComputing] = useState<string[]>([]);
  const [progress, setProgress] = useState<Record<string, string>>({});
  const inFlight = useRef(new Set<string>());

  // A full bout is dozens of provider calls: poll the server so the wait shows real progress.
  useEffect(() => {
    if (computing.length === 0) return;
    let active = true;
    const poll = async () => {
      for (const id of computing) {
        try {
          const response = await fetch(`/api/run-live-bout?matchId=${encodeURIComponent(id)}`);
          if (!response.ok || !active) continue;
          const data = (await response.json()) as { calls?: number; lastStep?: string; elapsedMs?: number };
          if (!active) return;
          const minutes = Math.floor((data.elapsedMs ?? 0) / 60_000);
          const seconds = Math.floor(((data.elapsedMs ?? 0) % 60_000) / 1000);
          setProgress((current) => ({
            ...current,
            [id]: data.calls
              ? `Call ${data.calls} · ${data.lastStep || "starting"} · ${minutes}m ${String(seconds).padStart(2, "0")}s elapsed.`
              : "Starting the agents…",
          }));
        } catch {
          // A dropped poll is not a failed bout; the next one retries.
        }
      }
    };
    void poll();
    const timer = setInterval(() => void poll(), 2000);
    return () => { active = false; clearInterval(timer); };
  }, [computing]);

  async function computeBout(match: MatchView) {
    if (!hnCast.liveApiAvailable || match.status !== "locked" || match.hasResult) return;
    if (!match.aId || !match.bId || inFlight.current.has(match.matchId)) return;
    inFlight.current.add(match.matchId);
    setComputing((ids) => [...ids, match.matchId]);
    setComputeError(null);
    try {
      const result = await readApi("/api/run-live-bout", bundleMatchSchema, {
        matchId: match.matchId, a: match.aId, b: match.bId, status: "locked",
        roundIndex: match.roundIndex, slotIndex: tournament.slots.find((slot) => slot.matchId === match.matchId)?.slotIndex ?? 0,
      });
      dispatch({ type: "install_result", matchId: match.matchId, result });
    } catch (error) {
      setComputeError({ id: match.matchId, message: error instanceof Error ? error.message : "Could not compute this bout." });
    } finally {
      inFlight.current.delete(match.matchId);
      setComputing((ids) => ids.filter((id) => id !== match.matchId));
    }
  }

  // Betting opens on arrival: one obvious step, no hidden second click.
  useEffect(() => {
    if (view && view.status === "scheduled" && view.available) {
      dispatch({ type: "open_betting", matchId: view.matchId });
    }
  }, [view?.status, view?.available, view?.matchId, dispatch, view]);

  if (!view) {
    return <StatusPage kicker="Match" title="No such fight" body="That match id is not on this card." />;
  }

  if (!view.available) {
    return (
      <StatusPage
        kicker="Match"
        title="Not yet"
        body="This fight is not on the card until its feeders complete."
      />
    );
  }

  const card = cardId ? selectFighterCard(state, tournament, cardId) : null;
  const roundLabel = roundLabelOf(view.roundIndex);
  const { chart } = selectOrgCharts(state, tournament);
  const result = resultOf(state, view.matchId);
  const corners = result?.corners ?? { left: "A" as const, right: "B" as const };
  const a = view.aId ? sideOf({ tournament, chart, entrantId: view.aId, slot: "A", corner: corners.left === "A" ? "left" : "right" }) : null;
  const b = view.bId ? sideOf({ tournament, chart, entrantId: view.bId, slot: "B", corner: corners.right === "B" ? "right" : "left" }) : null;

  if (view.status === "scheduled" || view.status === "betting_open" || view.status === "locked") {
    if (!a || !b) {
      return <StatusPage kicker="Match" title="Not yet" body="This fight has no corner assigned yet." />;
    }
    const needsCompute = view.status === "locked" && !view.hasResult;
    return (
      <>
        <MatchPreFight
          key={view.matchId}
          view={view}
          a={a}
          b={b}
          roundLabel={roundLabel}
          onOpenCard={setCardId}
          compute={needsCompute ? {
            available: hnCast.liveApiAvailable,
            pending: computing.includes(view.matchId),
            error: computeError?.id === view.matchId ? computeError.message : "",
            ...(progress[view.matchId] ? { progress: progress[view.matchId] } : {}),
          } : undefined}
          onOpenBetting={() => dispatch({ type: "open_betting", matchId: view.matchId })}
          onRingBell={() => {
            sound.play("bell");
            if (needsCompute) void computeBout(view);
            else dispatch({ type: "ring_bell", matchId: view.matchId });
          }}
          onPick={(entrantId, reason) => dispatch({ type: "set_host_pick", matchId: view.matchId, entrantId, reason })}
          onPlaceBet={(entrantId, stake) =>
            dispatch({ type: "place_bet", matchId: view.matchId, entrantId, stake })
          }
        />
        {card ? <FighterCardDialog card={card} onClose={() => setCardId(null)} /> : null}
      </>
    );
  }

  if (view.status === "live" || (view.status === "complete" && replayId === view.matchId)) {
    const live = view.status === "live";
    const arena = selectArena(state, tournament, view.matchId);
    const castA = hnCast.entrants.find((entrant) => entrant.id === view.aId);
    const castB = hnCast.entrants.find((entrant) => entrant.id === view.bId);
    return (
      <section className="sfc-match" data-theme="night" aria-label="Match">
        <div className="sfc-match__livebar">
          <p className="sfc-kicker">{roundLabel} · {live ? "Live" : "Replay"}</p>
          <div className="sfc-match__liveactions">
            <Button variant="hot" size="sm" onClick={() => {
              if (live) dispatch({ type: "finish", matchId: view.matchId });
              else setReplayId(null);
            }}>{live ? "Skip to result" : "Back to result"}</Button>
            <Link className="sfc-btn sfc-btn--ghost sfc-btn--sm" to="/tower">
              Back to the Tower
            </Link>
          </div>
        </div>
        {arena.props ? (
          <ArenaScreen
            key={view.matchId}
            {...arena.props}
            live={live}
            initialBroadcast
            livePanelAvailable={hnCast.liveApiAvailable}
            loadRoundPanel={castA && castB ? (number, claims, mode) => readApi(
              "/api/investor-panel",
              panelResponseSchema,
              {
                matchId: view.matchId,
                fighters: {
                  A: { name: castA.name, brief: castA.brief, dossierSummary: castA.dossierSummary },
                  B: { name: castB.name, brief: castB.brief, dossierSummary: castB.dossierSummary },
                },
                evidence: [...castA.evidence, ...castB.evidence],
                round: { number, claims },
                mode,
              },
            ) : undefined}
            hostPick={view.hostPick ? {
              name: view.hostPick.entrantId === view.aId ? view.aName ?? "" : view.bName ?? "",
              reason: view.hostPick.reason,
            } : null}
            hostStakes={[
              { name: view.aName, amount: view.odds?.stakesA ?? 0 },
              { name: view.bName, amount: view.odds?.stakesB ?? 0 },
            ].flatMap(({ name, amount }) => name && amount > 0 ? [{ name, amount }] : [])}
            onTurn={(turn) => dispatch({ type: "mark_turn", matchId: view.matchId, turn })}
            onComplete={live ? () => dispatch({ type: "finish", matchId: view.matchId }) : undefined}
          />
        ) : null}
      </section>
    );
  }

  return <CompleteMatch view={view} cardId={cardId} setCardId={setCardId} roundLabel={roundLabel} onReplay={() => setReplayId(view.matchId)} />;
}

function CompleteMatch({
  view,
  cardId,
  setCardId,
  roundLabel,
  onReplay,
}: {
  view: MatchView;
  cardId: string | null;
  setCardId: (id: string | null) => void;
  roundLabel: string;
  onReplay: () => void;
}): ReactElement {
  const { tournament, state } = useAppStore();
  const { chart } = selectOrgCharts(state, tournament);
  const result = resultOf(state, view.matchId);
  const corners = result?.corners ?? { left: "A" as const, right: "B" as const };
  const a = view.aId ? sideOf({ tournament, chart, entrantId: view.aId, slot: "A", corner: corners.left === "A" ? "left" : "right" }) : null;
  const b = view.bId ? sideOf({ tournament, chart, entrantId: view.bId, slot: "B", corner: corners.right === "B" ? "right" : "left" }) : null;
  const card = cardId ? selectFighterCard(state, tournament, cardId) : null;

  if (!a || !b || !view.resolution || !view.winnerId) {
    return <StatusPage kicker="Match" title="No result" body="This fight has no sealed result yet." />;
  }

  const winner = view.winnerId === a.entrantId ? a : b;
  const loser = winner === a ? b : a;
  const before = selectOrgChartBefore(state, tournament, view.matchId);
  const oldTitle = titleOf(before, winner.entrantId);
  const newTitle = titleOf(chart, winner.entrantId);

  const next = tournament.slots
    .filter((slot) => state.statuses[slot.matchId] !== "complete" && isAvailable(state, tournament, slot.matchId))
    .sort((x, y) => x.roundIndex - y.roundIndex || x.slotIndex - y.slotIndex)[0];
  const nextView = next ? selectMatchView(state, tournament, next.matchId) : null;
  const nextMatch = next && nextView?.aName && nextView.bName ? {
    matchId: next.matchId,
    label: `${roundLabelOf(next.roundIndex)} · ${nextView.aName} vs ${nextView.bName}`,
  } : null;
  const totalStake = view.myBets.reduce((sum, bet) => sum + bet.stake, 0);

  return (
    <>
      <MatchResult
        view={view}
        winner={{ ...winner, title: newTitle, headcount: headcountOf(chart, winner.entrantId) }}
        loser={loser}
        oldTitle={oldTitle}
        newTitle={newTitle}
        settlement={{ totalStake, totalPayout: view.payout ?? 0, bets: view.myBets.length }}
        season={selectSeasonRecord(state)}
        sharkRecord={selectSharkRecord(state)}
        foldedToSharks={state.debates[view.matchId]?.foldedToSharks ?? false}
        onReplay={onReplay}
        nextMatch={nextMatch}
        roundLabel={roundLabel}
      />
      {card ? <FighterCardDialog card={card} onClose={() => setCardId(null)} /> : null}
    </>
  );
}
