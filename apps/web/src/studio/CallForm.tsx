import { useState } from "react";
import { CRITERIA_BY_ROUND, type CriterionId, type RoundNumber } from "@sf-fight-club/schemas/common";
import { callName, focusAreas, focusOf, gradeName, rubricQuestions, sizes, type Ballot, type Phase, type Prompt, type Scorecard } from "./ballots.js";
import "./call.css";

export function CallForm({ info, phase, name, opening, busy, onLock }: {
  info: Prompt;
  phase: Phase;
  name: string;
  opening?: Ballot;
  busy: boolean;
  onLock: (vote: Ballot) => void;
}) {
  const [pick, select] = useState<Ballot["pick"]>();
  const [forecast, predict] = useState<Ballot["prediction"]>();
  const [confidence, size] = useState<Ballot["confidence"]>(1);
  const [reason, explain] = useState("");
  const [card, mark] = useState<Scorecard>({});
  const [focus, selectFocus] = useState(() => focusOf(info,name));
  const count = Object.keys(card).length;
  function update(id: CriterionId, value: "A" | "B" | "tie") {
    const next = { ...card };
    if (next[id] === value) delete next[id];
    else next[id] = value;
    mark(next);
  }
  return (
    <form className="sfc-call" onSubmit={(event) => {
      event.preventDefault();
      if (pick && !busy) onLock({ pick, confidence: pick === "pass" ? 1 : confidence, reason: reason.trim(),
        ...(phase === "final" && pick !== "pass" ? { prediction: forecast ?? pick } : {}),
        ...(count && phase === "final" && focus >= 0 ? { card } : {}) });
    }}>
      <div className="call-person">{name}<small>{phase === "opening" ? "First impression" : "Final call"}</small></div>
      {opening && <p>You opened with <b>{callName(opening.pick, info.fighters)}</b>. Stay, switch or pass.</p>}
      <fieldset disabled={busy}>
        <legend>Who gets your check?</legend>
        <div className="call-options">
          {(["A", "B", "pass"] as const).map((side) => (
            <button type="button" key={side} aria-pressed={pick === side} data-corner={side} onClick={() => select(side)}>
              {callName(side, info.fighters)}
            </button>
          ))}
        </div>
      </fieldset>
      {pick !== "pass" && <fieldset disabled={busy}>
        <legend>How sure are you?</legend>
        <div className="call-options">
          {([1, 2, 3] as const).map((amount) => (
            <button type="button" key={amount} aria-pressed={confidence === amount} onClick={() => size(amount)}>
              {sizes[amount - 1]} <small>±{amount} pt{amount === 1 ? "" : "s"}{phase === "opening" ? " at final" : ""}</small>
            </button>
          ))}
        </div>
      </fieldset>}
      {phase === "final" && pick && pick !== "pass" && <fieldset disabled={busy}>
        <legend>Who will the AI pick?</legend>
        <div className="call-options call-forecast">
          {(["A", "B"] as const).map((side) => <button key={side} type="button"
            aria-label={"Predict " + callName(side, info.fighters)} aria-pressed={(forecast ?? pick) === side}
            data-corner={side} onClick={() => predict(side)}>{callName(side, info.fighters)}</button>)}
        </div>
        <p className="call-hint">Only this prediction scores points. Your check can go to the other side.</p>
      </fieldset>}
      <label>{phase === "opening" ? "What could change your mind?" : "What settled it for you?"}
        <input value={reason} maxLength={160} onChange={(e) => explain(e.target.value)} placeholder="Optional · one line for the panel" />
      </label>
      {phase === "final" && focus >= 0 && <details className="call-card">
        <summary>Judge a round · {count ? count + " marked" : "Optional"}</summary>
        <p>Who made the stronger case? Tap again to clear. Skip anything you can’t judge. These calls go to the host and earn no points.</p>
        <div className="call-options">{focusAreas.map((area,i) => (
          <button key={area} type="button" aria-pressed={focus === i} onClick={() => selectFocus(i)}>{area}</button>
        ))}</div>
        {CRITERIA_BY_ROUND[(focus+1) as RoundNumber].map((id) => (
          <fieldset key={id} disabled={busy}>
            <legend>{rubricQuestions[id]}</legend>
            <div className="call-options">
              {(["A","B","tie"] as const).map((choice) => (
                <button key={choice} type="button" aria-pressed={card[id] === choice}
                  aria-label={rubricQuestions[id] + " " + gradeName(choice,info.fighters)}
                  data-corner={choice} onClick={() => update(id,choice)}>{gradeName(choice,info.fighters)}</button>
              ))}
            </div>
          </fieldset>
        ))}
      </details>}
      <button className="call-lock" type="submit" disabled={!pick || busy}>
        {busy ? "Saving…" : phase === "opening" ? "Lock first impression" : "Lock final call"} →
      </button>
      <p>Play money only. {phase === "opening" ? "The first vote earns no points." :
        "A correct prediction wins points. A miss loses them. A pass scores 0."} {focus >= 0 && "Panel picks can go on air. Notes stay with the host."}</p>
    </form>
  );
}
