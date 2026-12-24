import { useRef, useState } from "react";
import type { RoundNumber, Slot } from "@sf-fight-club/schemas";

import type { InvestorPanel } from "../investors/contracts.js";
import { Button } from "../styles/components.js";
import type { ArenaFighter, LoadRoundPanel } from "./types.js";

type DeskResult =
  | { status: "loading" }
  | { status: "failed"; message: string }
  | { status: "scored"; panel: InvestorPanel };

export function InvestorDesk({ round, claims, fighters, loadPanel, liveAvailable }: {
  round: RoundNumber | null;
  claims: Record<Slot, string[]>;
  fighters: Record<Slot, ArenaFighter>;
  loadPanel: LoadRoundPanel;
  liveAvailable: boolean;
}) {
  const [results, setResults] = useState<Partial<Record<RoundNumber, DeskResult>>>({});
  const inFlight = useRef(new Set<RoundNumber>());
  const current = round ? results[round] : undefined;

  async function score(mode: InvestorPanel["mode"]) {
    if (!round || inFlight.current.has(round)) return;
    inFlight.current.add(round);
    setResults((previous) => ({ ...previous, [round]: { status: "loading" } }));
    try {
      const panel = await loadPanel(round, claims, mode);
      setResults((previous) => ({ ...previous, [round]: { status: "scored", panel } }));
    } catch (error) {
      const message = error instanceof Error ? error.message : "The panel could not score this round.";
      setResults((previous) => ({ ...previous, [round]: { status: "failed", message } }));
    } finally {
      inFlight.current.delete(round);
    }
  }

  return (
    <section className="arena-investor-desk" aria-label="Investor desk">
      <h2>Investor desk</h2>
      {!round ? <p>Scorecards open at the round break.</p> : <p>Round {round} · Investor scores are advisory.</p>}
      {round && (!current || current.status === "failed") ? (
        <div className="arena-controls__group">
          <Button size="sm" onClick={() => void score("demo")}>Reveal simulated scores</Button>
          {liveAvailable ? <Button size="sm" onClick={() => void score("live")}>Run live investor panel</Button> : null}
        </div>
      ) : null}
      {current?.status === "loading" ? <p role="status">Investors are scoring round {round}…</p> : null}
      {current?.status === "failed" ? <p role="alert">{current.message}</p> : null}
      {current?.status === "scored" ? (
        <>
          <p>{current.panel.mode === "live" ? "Live" : "Simulated"} · {current.panel.summary.evaluations.length} investors · {fighters.A.name} / {fighters.B.name}</p>
          <ul className="arena-investor-scores">
            {current.panel.summary.evaluations.map((evaluation) => {
              const persona = current.panel.roster.find(({ id }) => id === evaluation.investorId);
              return (
                <li key={evaluation.investorId}>
                  <strong>{persona?.fundName ?? evaluation.investorId}</strong>
                  <span>{persona?.domain}</span>
                  <span>{evaluation.scoreA} / {evaluation.scoreB}</span>
                  <details><summary>Thesis</summary>{evaluation.oneLineThesis}</details>
                </li>
              );
            })}
          </ul>
        </>
      ) : null}
    </section>
  );
}
