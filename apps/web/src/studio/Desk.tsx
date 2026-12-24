import { useState } from "react";
import { castOf } from "../data/hn-tournament.js";
import { type Member, type HostView, type Ballot, type Phase, type FloorQuestion, callName, gradeName, points, signed } from "./ballots.js";
import { CRITERION_IDS } from "@sf-fight-club/schemas/common";
import { CallForm } from "./CallForm.js";
import { type Review, type Opinion } from "./ballots.js";
import { Question, Rating, Comparison } from "./EvidenceVote.js";
import { beatOf, corner, criteria, opposite, stepOf, type Episode } from "./format.js";
import { type Take, recap } from "./session.js";

export function Booth({ take, view, phase, cast, busy }: {
  take: Take; view: HostView | null; phase: Phase; cast: (name: string, vote: Ballot) => Promise<boolean>; busy: boolean;
}) {
  const [chosen, choose] = useState("");
  const seats = take.people.filter((p) => p.role !== "audience");
  const status = (p: Member) => view?.seats.find((seat) => seat.name === p.name);
  const sealed = (p: Member) => take.room ? status(p)?.[phase] : !!p[phase];
  const done = seats.filter(sealed).length;
  const person = seats.find((p) => !sealed(p) && p.name === chosen);
  const solo = seats.length === 1 && !take.room;
  const active = solo && done === 0 ? seats[0] : person;
  if (take.scene !== take.furthest) return <p>Calls are sealed. Return to the current cue to continue.</p>;
  if (active) return <>
    {!solo && <button className="fn-text" onClick={() => choose("")}>← All seats</button>}
    <CallForm key={active.name} info={take.info} name={active.name} phase={phase} busy={busy}
      onLock={(vote) => void cast(active.name, vote).then((ok) => { if (ok) choose(""); })}/>
  </>;
  return <>
    <h3>{done === seats.length ? "All calls locked" : "Take your seats"}</h3>
    <p>{done === seats.length ? "The calls stay sealed until the panel reveal." :
      "Pass the device or vote by phone. Select a name to record a call here. An absent guest can pass."}</p>
    <div className="fn-ballots">
      {seats.map((p) => <button key={p.name} disabled={sealed(p) || busy} onClick={() => choose(p.name)}>
        <b>{p.name}</b><small>{sealed(p) ? "Locked ✓" : status(p)?.connected ? "Phone · vote here" : "Vote here →"}</small>
      </button>)}
    </div>
    {view && <small>Audience　{view.voted[phase]} of {view.members.filter((m) => m.role === "audience").length} voted.
      Advancing closes the audience ballot.</small>}
  </>;
}

export function CheckDesk({ take, review, rate, compare, dismiss, busy }: {
  take: Take; review: Review; rate: (name: string, choice: Opinion) => void; compare: () => void; dismiss: () => void; busy: boolean;
}) {
  const [seat, choose] = useState("");
  const seats = [take.info.host,...take.info.guests].filter((name) => !review.panel.includes(name));
  const solo = !take.info.guests.length && !take.room;
  const active = solo ? seats[0] : seats.find((name) => name === seat);
  return <>
    <h3>Check the evidence</h3>
    <div className="fn-review-copy"><Question item={review.item}/></div>
    {review.result ? <>
      <div className="fn-review-copy"><Comparison data={review.result}/></div>
      <p>Ask which part of the claim still needs proof. What would settle it?</p>
      <button className="fn-dark" onClick={dismiss}>Return to questions</button>
    </> : <>
      {active ? <div>
        {!solo && <button className="fn-text" onClick={() => choose("")}>← All seats</button>}
        <strong>Voting as {active}</strong>
        <Rating busy={busy} rate={(choice) => { rate(active,choice); choose(""); }}/>
      </div> : <div className="fn-ballots">{seats.map((name) =>
        <button key={name} disabled={busy} onClick={() => choose(name)}>Rate as {name}</button>)}</div>}
      <small>{review.count} {review.count === 1 ? "response" : "responses"} locked. Voting is optional. Revealing closes the poll.</small>
      <button className="fn-dark" disabled={busy} onClick={compare}>Reveal source check</button>
    </>}
  </>;
}

export function Mic({ questions, rescue, picked, promote, moderate, busy }: {
  questions: FloorQuestion[]; rescue: boolean; picked?: string; promote: (q?: FloorQuestion) => void;
  moderate: (id: string, allow: boolean) => void; busy: boolean;
}) {
  const items = questions.filter((q) => rescue === q.rescue);
  return <div className="fn-queue"><div className="fn-over">From the floor　/　{items.length}</div>
    {items.length === 0 && <small>{rescue ? "Audience pivots will appear here." : "Questions from phones appear here for review."}</small>}
    {items.map((q) => <article key={q.id}>
      <b>{q.name} · {q.approved ? q.votes + " votes" : "Private"}</b>
      <p>{q.text}</p>
      <div className="fn-tabs">
        {!q.approved ? <button disabled={busy} onClick={() => moderate(q.id,true)}>Approve</button> :
          <button onClick={() => promote(picked === q.id ? undefined : q)}>{picked === q.id ? "Off air" : "On air"}</button>}
        <button disabled={busy} onClick={() => moderate(q.id,false)}>Dismiss</button>
      </div>
    </article>)}
  </div>;
}

export function PromptCard({ episode, take, guest, rotate, suggested }: {
  episode: Episode; take: Take; guest: string; rotate: () => void; suggested: string;
}) {
  const { scene, info } = take;
  const beat = beatOf(episode,scene);
  const entry = beat.side ? castOf(episode.record.ids[corner(beat.side)]) : null;
  const topic = beat.chapter?.question ?? suggested;
  if (scene === "film") return <><h3>Roll the film</h3><p>Set the audience screen to full screen with a double click. Sound comes from this host window.</p>
    <small>The opening goes straight into the story. Skip or pause at any time.</small></>;
  if (scene === "hook") return <><h3>{episode.issue}</h3>
    <p>Give everyone a moment to pick a favorite. The first ballot opens after both pitches.</p>
    <p className="fn-names">{episode.names.join("　vs　")}</p>
    <small>{episode.audio ? "Exhibition from a completed fight. The pitches and dialogue are adapted for the show." : "Replay of a completed fight on this browser."}</small></>;
  return <>
    <div className="fn-titleline"><span className="fn-over">{beat.chapter && !beat.reply ? "Listen for" : "Ask"}　/　{guest}</span>
      {info.guests.length > 0 && <button className="fn-text" onClick={rotate}>Next seat ↻</button>}</div>
    <h3>{topic}</h3>
    {beat.chapter && !beat.reply && <p>{info.guests.length ? "Let the other side answer, then bring in " + guest + "." :
      "Hear the reply before deciding which side made the stronger case."}</p>}
    {entry && !beat.turn && <><p>{entry.brief.oneLiner}</p>
      <a target="_blank" rel="noreferrer" href={entry.productUrl}>Open {entry.name} ↗</a></>}
    {scene === "questions" && <p>{info.guests.length ? "Put a question on screen or give " + guest + " the floor." :
      "Ask either fighter a follow-up."} Only you can send a question to the agent.</p>}
  </>;
}

export function HumanCalls({ people, episode, reveal, spotlight, giveFloor }: {
  people: Member[]; episode: Episode; reveal: boolean; spotlight?: string; giveFloor?: (name?: string) => void;
}) {
  return <div className="fn-human">
    {people.filter((p) => p.role !== "audience").map((p) => (
      <div key={p.name}>
        <b>{p.name}　{reveal ? signed(points(p.final,episode.record.resolution.winner)) + " pts" : ""}</b>
        <small>{p.opening && callName(p.opening.pick,episode.names)} → {p.final && callName(p.final.pick,episode.names)}</small>
        {p.final?.prediction && p.final.prediction !== p.final.pick &&
          <strong>Expects the AI to pick {callName(p.final.prediction,episode.names)}</strong>}
        {p.opening?.reason && <p>First　{p.opening.reason}</p>}
        {p.final?.reason && <p>Final　{p.final.reason}</p>}
        {p.final?.card && <details><summary>Round marks</summary>
          {CRITERION_IDS.map((id) => {
            const grade = p.final?.card?.[id];
            return grade && <small key={id}>{criteria[id]} · {gradeName(grade,episode.names)}</small>;
          })}
        </details>}
        {giveFloor && <button className="fn-text" aria-pressed={p.name === spotlight}
          onClick={() => giveFloor(p.name === spotlight ? undefined : p.name)}>
          {p.name === spotlight ? "Back to panel" : "Give " + p.name + " the floor"}
        </button>}
      </div>
    ))}
  </div>;
}

function download(episode: Episode, take: Take) {
  const link = document.createElement("a");
  link.download = "fight-night-" + episode.id.replace(/[^\w-]/g, "") + ".json";
  const url = URL.createObjectURL(new Blob([JSON.stringify(recap(episode,take), null, 2)], { type: "application/json" }));
  link.href = url; link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function After({ episode, take, running, seconds, toggle, reset, pivot, scores, history, test, spotlight, giveFloor, compare }: {
  episode: Episode; take: Take; running: boolean; seconds: number; toggle: () => void; reset: () => void;
  spotlight?: string; giveFloor: (name?: string) => void;
  compare?: () => void;
  pivot: (text: string) => void; scores: () => void; history: () => void; test: () => void;
}) {
  const { scene, people } = take;
  const loser = episode.names[corner(opposite(episode.record.resolution.winner))];
  if (scene === "panel") return <><h3>Who switched?</h3>
    <p>{take.info.guests.length ? "Give someone the mic. Their picks and a follow-up go on screen. Ask who expects the judges to disagree." :
      "Defend your final call before you open the scorecards."} Each seat gets one vote. Check size only changes prediction points.</p>
    <HumanCalls people={people} episode={episode} reveal={false} spotlight={spotlight}
      giveFloor={take.info.guests.length ? giveFloor : undefined}/></>;
  if (scene === "verdict") return <><h3>Why this decision?</h3><p>{episode.takeaway}</p>
    <button className="fn-dark" onClick={scores}>Open scorecards</button>
    {compare && <button className="fn-dark" onClick={compare}>Compare panel and AI</button>}
    {episode.record.thresholds && <button className="fn-text" onClick={test}>Challenge the verdict</button>}
    <small>The same model scored both orders. Stability describes which side led. The exact gap can vary on a repeat. A win measures the case presented here.</small>
    <HumanCalls people={people} episode={episode} reveal/></>;
  if (scene === "rescue") return <><h3>One change for {loser}</h3><p>{episode.rescue}</p>
    <div className="fn-tabs"><button disabled={seconds <= 0 || take.scene !== take.furthest} onClick={toggle}>{running ? "Pause" : seconds === 30 ? "Start 30s" : "Resume"}</button>
      <button onClick={reset}>Reset</button></div>
    <label className="fn-pivot">Proposal for a rematch<textarea maxLength={260} rows={3} value={take.pivot}
      disabled={take.scene !== take.furthest} onChange={(e) => pivot(e.target.value)} placeholder="Name a buyer and a test." /></label>
    <button className="fn-text" disabled={take.scene !== take.furthest} onClick={() => pivot(episode.test)}>Use a suggested test</button>
    <small>Time never advances the show. You can finish without a proposal.</small></>;
  const summary = recap(episode,take);
  return <><h3>After the bell</h3>
    <p>Changed picks　{summary.changedPanelCalls}<br/>Arguments inspected　{take.receipts.length}<br/>Live replies　{take.interviews}</p>
    {summary.audience.joined > 0 && <p>{summary.audience.votedTwice} of {summary.audience.joined} audience seats voted twice. {summary.audience.beatHost} beat the host.</p>}
    <button className="fn-dark" onClick={() => download(episode,take)}>Download show notes ↓</button>
    <small>Includes named panel votes, scorecards, approved question text and aggregate audience counts. Keep it private.</small>
    <button className="fn-text" onClick={scores}>See all {episode.record.film.shots.length} arguments</button>
    <button className="fn-text" onClick={history}>Season record</button>
    {stepOf(take.furthest) >= stepOf("wrap") && <small>Only the first verdict per match counts on this browser.</small>}</>;
}
