import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { CRITERION_IDS } from "@sf-fight-club/schemas/common";
import { callName, focusAreas, focusOf, gradeName, points, questionForCall, rubricQuestions, signed, type PhoneView } from "./ballots.js";
import { Comparison, Question, Rating } from "./EvidenceVote.js";
import { CallForm } from "./CallForm.js";
import "./phone.css";

const params = new URLSearchParams(location.hash.slice(1));
const invitation = params.get("join");
const storageKey = "ringside:" + invitation;

function mySeat() {
  if (params.get("seat")) return params.get("seat");
  try { return invitation ? localStorage.getItem(storageKey) : null; }
  catch { return null; }
}

async function post<T>(path: string, data: object, id?: string): Promise<T> {
  const result = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(id && { Authorization: "Bearer " + id }) },
    body: JSON.stringify(data),
    signal: AbortSignal.timeout(8000),
  });
  const json = await result.json();
  if (!result.ok) throw new Error(json.error || "Unable to reach the studio.");
  return json;
}

const labels = {
  waiting: "You're in", opening: "First impressions", floor: "Take the mic", final: "Last call",
  panel: "Panel reveal", verdict: "The decision", rescue: "Save the runner-up", wrap: "That's the bell",
};

function Phone() {
  const [id, enter] = useState(mySeat);
  const [name, typeName] = useState("");
  const [view, show] = useState<PhoneView>();
  const [busy, setBusy] = useState(false);
  const [offline, reconnect] = useState(false);
  const [error, warn] = useState("");
  const [draft, write] = useState("");
  const revision = useRef(0);
  useEffect(() => {
    if (!id) return;
    let ok = true;
    let timer: number;
    async function pull() {
      const version = revision.current;
      try {
        const fresh = await post<PhoneView>("/seat", { type: "read" }, id!);
        if (ok && version === revision.current) { show(fresh); reconnect(false); }
      } catch { if (ok) reconnect(true); }
      if (ok) timer = window.setTimeout(pull, document.hidden ? 4500 : 1300);
    }
    void pull();
    return () => { ok = false; clearTimeout(timer); };
  }, [id]);
  useEffect(() => { write(""); warn(""); }, [view?.stage,view?.bout]);

  async function act(action?: object) {
    if (busy) return;
    warn(""); setBusy(true);
    revision.current++;
    try {
      if (!id) {
        const joined = await post<{ id: string }>("/join", { code: invitation, name: name.trim() });
        try { localStorage.setItem(storageKey, joined.id); } catch { /* This tab can still vote. */ }
        enter(joined.id);
      } else {
        show(await post<PhoneView>("/seat", { ...action, bout:view?.bout }, id));
        if (action && "text" in action) write("");
        reconnect(false);
      }
    } catch (e) {
      warn(e instanceof Error ? e.message : "The studio didn't get that. Try again.");
    } finally { revision.current++; setBusy(false); }
  }

  const phase = view?.stage === "opening" || view?.stage === "final" ? view.stage : null;
  const rescue = view?.stage === "rescue";
  const vote = view && phase && view.me[phase];
  const myPoints = view?.winner ? points(view.me.final, view.winner) : 0;
  const hostPoints = view?.winner ? points(view.hostCall, view.winner) : 0;
  return (
    <>
      <header><b>SF FIGHT CLUB</b><span>RINGSIDE</span></header>
      {offline && <aside role="alert">Lost contact. Stay on the host’s Wi-Fi. If the room is still open, we’ll reconnect.</aside>}
      {error && <aside role="alert">{error}</aside>}
      {!id ? invitation ? (
        <form className="paper join" onSubmit={(e) => { e.preventDefault(); void act(); }}>
          <div className="mono">Audience seat</div><h1>Beat the host.</h1>
          <p>Make your own call, question the pitches and see who read the judges best.</p>
          <label>Display name<input maxLength={26} autoComplete="off" value={name} onChange={(e) => typeName(e.target.value)} /></label>
          <button disabled={!name.trim() || busy}>Take my seat →</button>
          <small>Choose a nickname. The host sees your votes at the panel reveal. Approved questions appear with your name.</small>
        </form>
      ) : <p>Open your invitation from the host.</p> : !view ? <p>Finding your seat…</p> : (
        <>
          <div className="mono">{view.me.role} / {view.me.name}</div>
          <h1>{labels[view.stage]}</h1>
          <section className="bill">
            {view.prompt.fighters.map((name,i) => <div key={name}>
              <b>{name}</b><p>{view.prompt.briefs[i]}</p>
            </div>)}
          </section>
          {view.check && <section className="paper">
            <div className="mono">Check the evidence</div>
            <Question item={view.check.item}/>
            {view.check.result ? <Comparison data={view.check.result}/> : view.check.mine ?
              <p>Read locked. Wait for the comparison.</p> :
              <Rating busy={busy || offline} rate={(choice) => void act({ type: "rate", choice })}/>}
          </section>}
          {view.stage === "waiting" && <>
            <p>Watch <b>{view.prompt.title}</b> on the big screen. Your ballot opens after the introductions.</p>
            {view.me.role === "guest" && <p>Your guest round　<b>{focusAreas[focusOf(view.prompt,view.me.name)]}</b>. At the final call you can judge this round or any other.</p>}
          </>}
          {phase && (vote ? (
            <section className="paper">
              <div className="mono">Locked · {phase}</div><h2>{callName(vote.pick, view.prompt.fighters)}</h2>
              {vote.prediction && <p>Your AI prediction　<b>{callName(vote.prediction,view.prompt.fighters)}</b></p>}
              <p>{vote.reason || "Watch the stage for the next cue."}</p>
            </section>
          ) : <section className="paper"><CallForm key={view.bout + phase} phase={phase} name={view.me.name} info={view.prompt}
            opening={view.me.opening} busy={busy || offline} onLock={(vote) => void act({ type: "vote", stage: phase, vote })} /></section>)}
          {view.stage === "panel" && (view.me.role === "guest" ?
            <section className="paper">
              <div className="mono">If the host calls on you</div>
              <h2>{questionForCall(view.me,view.prompt.fighters)}</h2>
              {view.me.final?.reason && <p>Your note　{view.me.final.reason}</p>}
            </section> : <p>The panel is showing its cards. Watch the stage for the judges’ decision.</p>)}
          {view.winner && <section className="paper">
            <div className="mono">Blind verdict</div><h2>{callName(view.winner, view.prompt.fighters)} wins</h2>
            {view.me.final && view.hostCall ? <>
              {view.me.final.prediction && <p>You backed {callName(view.me.final.pick,view.prompt.fighters)}.
                {" "}You predicted {callName(view.me.final.prediction,view.prompt.fighters)}.</p>}
              <p>You {signed(myPoints)} pts　 /　 {view.prompt.host} {signed(hostPoints)} pts</p>
              <b>{myPoints > hostPoints ? "You beat the host!" : myPoints === hostPoints ? "A dead heat." : "The host takes this one."}</b>
            </> : <p>You sat out the final call.</p>}
            {view.grades && <div className="marks">
              <h2>Your scorecard</h2>
              {CRITERION_IDS.map((id) => {
                const yours = view.me.final?.card?.[id];
                const ai = view.grades?.[id];
                if (!yours || !ai) return null;
                return <article key={id}>
                  <b>{rubricQuestions[id]}</b>
                  <p>You · {gradeName(yours,view.prompt.fighters)}　/　AI · {gradeName(ai,view.prompt.fighters)}</p>
                </article>;
              })}
            </div>}
          </section>}
          {(view.stage === "floor" || rescue) && <section>
            <form onSubmit={(e) => { e.preventDefault(); void act({ type: "ask", text: draft }); }}>
              <label>{rescue ? "Pitch one change that could turn this around." : "What would you ask either founder?"}
                <textarea maxLength={220} rows={3} value={draft} onChange={(e) => write(e.target.value)} />
              </label>
              <button disabled={busy || offline || !draft.trim()}>{rescue ? "Pitch a pivot" : "Send to host"} →</button>
              <small>The host approves submissions before they appear. Two per person.</small>
            </form>
            {view.questions.filter((item) => item.rescue === rescue).map((item) => (
              <article key={item.id}>
                <div className="mono">{item.name}　/　{!item.approved ? "In review" : item.votes + " votes"}</div>
                <p>{item.text}</p>
                {item.approved && !item.mine && <button disabled={busy || offline || item.liked}
                  onClick={() => void act({ type: "upvote", id: item.id })}>{item.liked ? "Voted ✓" : "↑ Upvote"}</button>}
              </article>
            ))}
          </section>}
          {view.night && (view.bout > 0 || view.stage === "wrap") && <section className="paper">
            <div className="mono">Tonight · {view.night.played} {view.night.played === 1 ? "fight" : "fights"}</div>
            <h2>You {signed(view.night.mine)}　/　{view.prompt.host} {signed(view.night.host)}</h2>
            <small>Points for the first showing of each matchup where you made a final call.</small>
          </section>}
          {view.stage === "wrap" && <p>Stay here if your host keeps the room open for another fight.</p>}
          <footer>Play money only · Your call never alters the blind verdict.</footer>
        </>
      )}
    </>
  );
}
createRoot(document.getElementById("seat")!).render(<Phone />);
