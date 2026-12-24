import { useState, type FormEvent, type ReactElement } from "react";
import { sharkRebuttalResponseSchema, type InvestorEvaluation, type InvestorPersona } from "@sf-fight-club/schemas";

import { readApi } from "../data/api.js";
import { useAppStore } from "../data/index.js";
import type { MatchView } from "../data/store.js";
import { Button, Stamp } from "../styles/components.js";
import type { MatchSide } from "../app/match-view.js";
import { panelResponseSchema, type DebateTurn, type PanelInput } from "./contracts.js";

const spotlights = ["Domain Specialist", "Highest % Conviction", "Sharpest Dissenter"];
const stanceLabels = { held_firm: "HELD FIRM", doubled_down: "DOUBLED DOWN", conceded_point: "CONCEDED POINT" };
const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const millions = (value: number) => `$${(value / 1_000_000).toFixed(2)}M`;
const percent = (value: number) => `${Number(value.toFixed(1))}%`;

function SharkCard({ label, persona, evaluation, turns, names, active, challenge }: {
  label: string;
  persona: InvestorPersona;
  evaluation: InvestorEvaluation;
  turns: DebateTurn[];
  names: { A: string; B: string };
  active: boolean;
  challenge: (argument: string, evaluation: InvestorEvaluation) => Promise<void>;
}): ReactElement {
  const [argument, setArgument] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const last = turns.at(-1);
  const conviction = last?.response.updatedConvictionPct ?? evaluation.convictionPct;

  async function onChallenge(event: FormEvent) {
    event.preventDefault();
    const point = argument.trim();
    if (!active || !point || busy) return;
    setBusy(true);
    setError("");
    try {
      await challenge(point, { ...evaluation, convictionPct: conviction });
      setArgument("");
    } catch (error) {
      setError(error instanceof Error ? error.message : "The shark could not reply.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="phase2-panel" aria-label={label}>
      <p className="sfc-kicker">{label}</p>
      <h3>{persona.fundName}</h3>
      <p>{persona.name} · {persona.domain}</p>
      <p><strong>{percent(conviction)} of budget</strong> · {dollars.format(evaluation.checkSizeUsd)} committed to {names[evaluation.pick]}</p>
      <p>{evaluation.oneLineThesis}</p>
      <p><strong>Red flag</strong> · {evaluation.redFlag}</p>
      <p><strong>Pushback to {names.A}</strong> · {evaluation.pushbackToA}</p>
      <p><strong>Pushback to {names.B}</strong> · {evaluation.pushbackToB}</p>
      {active ? <form onSubmit={(event) => void onChallenge(event)}>
        <label>Challenge Shark
          <input value={argument} onChange={(event) => setArgument(event.target.value)} maxLength={800} />
        </label>
        <Button size="sm" type="submit" disabled={busy || !argument.trim()}>{busy ? "Waiting for shark…" : "Challenge Shark"}</Button>
      </form> : null}
      {error ? <p role="alert">{error}</p> : null}
      {turns.length > 0 ? <ol className="phase2-thread" aria-label={`${persona.fundName} reply thread`} aria-live="polite">
        {turns.map(({ argument, response }, index) => <li key={index}>
          <p><strong>Host</strong> · {argument}</p>
          <Stamp tone="sun">{stanceLabels[response.stance]}</Stamp>
          <p>{response.reply}</p>
          <p>Updated conviction · <strong>{percent(response.updatedConvictionPct)} of budget</strong></p>
          {response.citedPoint ? <p><strong>Cited point</strong> · {response.citedPoint}</p> : null}
        </li>)}
      </ol> : null}
    </article>
  );
}

export function InvestorFloor({ view, a, b, onPlaceBet }: {
  view: MatchView; a: MatchSide; b: MatchSide;
  onPlaceBet: (entrantId: string, stake: number) => void;
}): ReactElement | null {
  const { state, dispatch, hnCast } = useAppStore();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [hostReply, setHostReply] = useState("");
  const debate = state.debates[view.matchId];
  const floor = debate?.floor;
  // Every match on the card is a real HN entrant, so a slot with no result yet can run live sharks.
  const liveHn = !view.hasResult;
  const canAct = view.canBet && !pending;
  const hostPick = view.hostPick?.entrantId === a.entrantId ? "A" : view.hostPick ? "B" : undefined;

  if (!view.canBet && !floor) return null;

  const castA = hnCast.entrants.find((entry) => entry.id === view.aId);
  const castB = hnCast.entrants.find((entry) => entry.id === view.bId);
  const briefFor = (side: MatchSide, cast: typeof castA) => cast ? {
    name: cast.name, brief: cast.brief, dossierSummary: cast.dossierSummary,
  } : {
    name: side.name, dossierSummary: side.oneLiner,
    brief: { title: side.name, oneLiner: side.oneLiner, problem: side.useCase,
      customer: side.customer, solution: side.useCase, businessModel: "Unspecified", whyNow: "Unspecified",
      category: side.category, strippedContent: [] },
  };
  const pair = {
    matchId: view.matchId, fighters: { A: briefFor(a, castA), B: briefFor(b, castB) },
    evidence: [...(castA?.evidence ?? []), ...(castB?.evidence ?? [])],
  };

  async function reveal(mode: PanelInput["mode"]) {
    if (!canAct || !hostPick) return;
    setPending(true);
    setError("");
    try {
      const panel = await readApi("/api/investor-panel", panelResponseSchema, { ...pair, mode, hostPick: floor?.openingPick ?? hostPick, enableTools: mode === "live" });
      dispatch({ type: "reveal_floor", matchId: view.matchId, panel, openingPick: hostPick });
    } catch (error) {
      setError(error instanceof Error ? error.message : "The Investor Floor is unavailable.");
    } finally {
      setPending(false);
    }
  }

  async function challenge(argument: string, evaluation: InvestorEvaluation) {
    if (!floor) return;
    const response = await readApi("/api/shark-rebuttal", sharkRebuttalResponseSchema, {
      fighters: pair.fighters, evidence: pair.evidence, evaluation,
      mode: hnCast.liveApiAvailable && (liveHn || floor.mode === "live") ? "live" : "demo",
      request: { matchId: view.matchId, investorId: evaluation.investorId, hostArgument: argument, hostPick },
    });
    if (response.investorId !== evaluation.investorId) throw new Error("The reply came from a different shark.");
    dispatch({ type: "record_rebuttal", matchId: view.matchId, summary: floor.summary, turn: { argument, response } });
  }

  const summary = floor?.summary;
  const names = { A: a.name, B: b.name };
  return (
    <section className="phase2-panel phase2-floor" aria-label="Investor Floor">
      <h2>Investor Floor</h2>
      {view.canBet ? <div className="phase2-actions">
        {!floor ? <Button disabled={!canAct || !hostPick} onClick={() => void reveal("demo")}>Reveal Investor Floor</Button> : null}
        {hnCast.liveApiAvailable && floor?.mode !== "live"
          ? <Button disabled={!canAct || !hostPick} onClick={() => void reveal("live")}>Run Live Sharks (OpenCode Go)</Button> : null}
      </div> : null}
      {!hostPick && view.canBet ? <p>Make your blind opening pick in the bet slip to reveal the floor.</p> : null}
      {pending ? <p role="status">Waiting for the Investor Floor…</p> : null}
      {error ? <p role="alert">{error}</p> : null}
      {summary && floor ? <>
        <h3>Market Floor</h3>
        <p>{floor.mode === "live" ? "OpenCode Go panel" : "Simulated panel"}{floor.openingPick ? ` · Opening pick: ${names[floor.openingPick]}` : ""}</p>
        <dl className="phase2-market">
          <div><dt>{a.name}</dt><dd>{summary.votesA} votes · {millions(summary.capitalDeployedA)} · {percent(summary.avgConvictionPctA)} average budget</dd></div>
          <div><dt>{b.name}</dt><dd>{summary.votesB} votes · {millions(summary.capitalDeployedB)} · {percent(summary.avgConvictionPctB)} average budget</dd></div>
        </dl>
        <div className="phase2-capital" role="meter" aria-label={`${a.name} capital share`}
          aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(100 * summary.capitalShareA)}>
          <span style={{ width: percent(summary.capitalShareA * 100) }} />
        </div>
        <div className="phase2-sharks" aria-label="Spotlight Sharks">
          {summary.spotlightIds.map((id, index) => {
            const persona = floor.roster.find((fund) => fund.id === id);
            const evaluation = summary.evaluations.find((item) => item.investorId === id);
            return persona && evaluation ? <SharkCard key={id} label={spotlights[index] ?? "Spotlight Shark"}
              persona={persona} evaluation={evaluation} names={names} active={canAct}
              turns={debate?.turns.filter((turn) => turn.response.investorId === id) ?? []} challenge={challenge} /> : null;
          })}
        </div>
        <details>
          <summary>All {summary.totalInvestors} Funds</summary>
          <ul>
            {summary.evaluations.map((item) => <li key={item.investorId}>
              {floor.roster.find((fund) => fund.id === item.investorId)?.fundName ?? item.investorId} · {names[item.pick]} · {percent(item.convictionPct)} of budget · {dollars.format(item.checkSizeUsd)}
            </li>)}
          </ul>
        </details>
        {view.canBet && view.hostPick ? <div className="phase2-actions">
          <Button size="sm" onClick={() => setHostReply("Host call held.")}>Hold My Call</Button>
          <Button size="sm" disabled={view.wallet < 100} onClick={() => {
            if (!view.hostPick) return;
            onPlaceBet(view.hostPick.entrantId, 100);
            setHostReply("Added S$100 to your call.");
          }}>Double Down</Button>
          <Button size="sm" onClick={() => {
            dispatch({ type: "flip_host_call", matchId: view.matchId });
            setHostReply("Commentary call flipped. Existing wagers still stand.");
          }}>Flip Commentary Call</Button>
        </div> : null}
        {debate?.foldedToSharks ? <Stamp tone="red">FOLDED TO SHARKS</Stamp> : null}
        {hostReply ? <p role="status">{hostReply}</p> : null}
      </> : null}
    </section>
  );
}
