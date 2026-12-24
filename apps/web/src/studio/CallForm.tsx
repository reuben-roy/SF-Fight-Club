import { useState } from "react";
import { callName, sizes, type Ballot, type Phase, type Prompt } from "./ballots.js";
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
  const [confidence, size] = useState<Ballot["confidence"]>(1);
  const [reason, explain] = useState("");
  return (
    <form className="sfc-call" onSubmit={(event) => {
      event.preventDefault();
      if (pick && !busy) onLock({ pick, confidence: pick === "pass" ? 1 : confidence, reason: reason.trim() });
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
              {sizes[amount - 1]} <small>±{amount} pt{amount === 1 ? "" : "s"}</small>
            </button>
          ))}
        </div>
      </fieldset>}
      <label>{phase === "opening" ? "What could change your mind?" : "What settled it for you?"}
        <input value={reason} maxLength={160} onChange={(e) => explain(e.target.value)} placeholder="Optional · one line for the panel" />
      </label>
      <button className="call-lock" type="submit" disabled={!pick || busy}>
        {busy ? "Saving…" : phase === "opening" ? "Lock first impression" : "Lock final call"} →
      </button>
      <p>Play money only. Only the final call scores. Match the blind verdict to win points, miss it to lose them. A pass scores 0.</p>
    </form>
  );
}
