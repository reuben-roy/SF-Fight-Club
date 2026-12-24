import type { FilmShot } from "../data/demo-bundle.js";
import type { CriterionId } from "@sf-fight-club/schemas";
import { useState } from "react";
import { caseFile, coverage, needsReview, traceResearch } from "./audit.js";
import { rubricQuestions } from "./ballots.js";
import { criteria, corner, score, type Episode } from "./format.js";
import { Reliability } from "./Reliability.js";

export function SourceFile({ episode, shot, revealed, sealed, selected, select }: {
  episode: Episode; shot: FilmShot; revealed: boolean; sealed?: string; selected?: string; select: (id: string) => void;
}) {
  const record = episode.record;
  const check = shot.factCheck;
  return <article className="fn-receipt">
    <p className="fn-over">{episode.names[corner(shot.fighter)]}　/　{criteria[shot.criterion]}　/　{shot.id}</p>
    <h3>{shot.headline}</h3>
    {record.research?.fragments.includes(shot.id) &&
      <strong className="fn-flag">The word limit cut this argument short. Only the recorded fragment reached the judges.</strong>}
    <p>{shot.claim}</p>
    <span className="fn-over">{shot.estimate ? "Fighter estimate" : "Fighter claim"}　·　{shot.evidence.length} citation{shot.evidence.length === 1 ? "" : "s"}</span>
    {(!check || check.fabricated || check.numberContradicted) && <strong className="fn-flag">
      {check?.numberContradicted ? "A cited figure was contradicted." : check?.fabricated ? "The check identified a citation problem." : "No recorded check."}
    </strong>}
    {shot.evidence.length === 0 && <p>No source attached. Treat this as an argument to test.</p>}
    {shot.evidence.map((id) => {
      const source = record.film.evidence.find((e) => e.id === id);
      if (!source) return <p key={id}>{id} · This reference is missing.</p>;
      const fact = check?.perEvidence.find((f) => f.evidenceId === id);
      const link = /^https?:\/\//i.test(source.url) ? source.url : null;
      return <section key={id}>
        <div className="fn-over">{source.foundBy.kind === "scouting" ? "Scout" : "Launch file"}　/　{record.origins[id] || "Source"}　/　{id}</div>
        <h4>{link ? <a href={link} target="_blank" rel="noreferrer">{source.title} ↗</a> : source.title}</h4>
        <p>{source.snippet}</p>
        <small>Saved {source.retrievedAt.slice(0,10)} · Static excerpt</small>
        {shot.evidence.length > 1 && <button className="fn-text" onClick={() => select(id)} aria-pressed={selected === id}>
          {selected === id ? "On stage · " + id : "Show " + id + " on stage"}
        </button>}
        {id === sealed ? <p className="fn-check">The source check opens during cross-examination.</p> : <p className="fn-check" data-support={fact?.verdict}>
          <b>AI check · {fact?.verdict ?? "unchecked"}</b> {fact?.note}
        </p>}
      </section>;
    })}
    {revealed && shot.verdict && <section><b>Judge · {shot.verdict.verdict}</b><p>{shot.verdict.note}</p></section>}
  </article>;
}

type Inspect = (shot: string, source?: string) => void;
function ScoutLog({ episode, inspect }: { episode: Episode; inspect: Inspect }) {
  const { record, names } = episode;
  const { rows,used,newPages,citations } = traceResearch(record);
  if (!rows.length) return null;
  return <section className="fn-scouts">
    <h3>What did the tools add?</h3>
    <p>Fighters cited <b>{used} of {rows.length}</b> kept excerpts in {citations} citation{citations === 1 ? "" : "s"}.
      {" "}{newPages} cited {newPages === 1 ? "page was" : "pages were"} outside the launch files.</p>
    <small>Page counts use the saved links. A fresh page can repeat an earlier claim. It may even come from the same author.</small>
    {rows.map(({item,slot,inDossier,citations}) => <details key={item.id}>
      <summary><b>{item.id}　{names[corner(slot)]} scout</b> · {citations.length ? "Cited " + citations.length + "×" : "Uncited"}
        <small>{record.origins[item.id]}　/　{inDossier ? "Page already in file" : "Additional page"}</small>
      </summary>
      <div>
        <p>{item.snippet}</p>
        <a target="_blank" rel="noreferrer" href={item.url}>{item.title} ↗</a>
        {citations.map((c) => <button className="fn-argument" key={c.id} onClick={() => inspect(c.id,item.id)}>
          <span className="fn-over">{c.id}　/　{c.verdict || "unchecked"}</span>{c.headline} ↗
        </button>)}
      </div>
    </details>)}
  </section>;
}

function CaseFile({ episode, criterion, inspect }: { episode: Episode; criterion: CriterionId; inspect: Inspect }) {
  const { names, record } = episode;
  const { sides, tagged } = caseFile(record, criterion);
  const marks = record.film.rounds.flatMap((round) => round.criteria).find((c) => c.criterion === criterion)!;
  return <>
    <h2>{criteria[criterion]} · {marks.weight}%</h2>
    <b>{rubricQuestions[criterion]}</b>
    <div className="fn-case">
      {sides.map(({ side, shots, pages, supported, fragments },i) => <section key={side}>
        <h3>{names[i]} · {score(marks.scores[side].final)} / 10</h3>
        {shots.length ? <>
          <small>{supported} of {shots.length} arguments have full support from at least one excerpt.
            {" "}Cited pages · {pages}{fragments ? "　/　Fragments · " + fragments : ""}</small>
          {shots.map((shot) => <button key={shot.id} className="fn-argument" onClick={() => inspect(shot.id)}>
            <span className="fn-over">{shot.id} / {record.research?.fragments.includes(shot.id) ? "Fragment" :
              needsReview(shot) ? "Check first" : "Source support"}</span>
            {shot.headline} ↗
          </button>)}
        </> : <p>No argument from this fighter was tagged for this criterion.</p>}
      </section>)}
    </div>
    <small>Tags come from the fighters. Judges could also use the briefs and the rest of the debate.
      {tagged > 0 && " The support count excludes fragments and disputed citations. Multiple pages may have the same author."}</small>
    <h3>How the judge scored each order</h3>
    <Passes episode={episode} criterion={criterion}/>
  </>;
}

function Passes({ episode, criterion }: { episode: Episode; criterion: CriterionId }) {
  const { record,names } = episode;
  const item = record.film.rounds.flatMap((r) => r.criteria).find((row) => row.criterion === criterion)!;
  return (["AB","BA"] as const).map((order) => {
    const note = record.notes.find((n) => n.criterion === criterion && n.order === order);
    return <div key={order} className="fn-pass">
      <b>{names[order === "AB" ? 0 : 1]} first　/　{names[0]} {item.scores.A[order]} · {names[1]} {item.scores.B[order]}</b>
      {note && <>
        {note.comparison ? <p>{note.comparison}</p> :
          <small>Comparison summary missing. Both original score explanations are available.</small>}
        <details open={!note.comparison}>
          <summary>Score explanations and caps</summary>
          {(["A","B"] as const).map((side,i) => <div key={side} className="fn-side-note">
            <b>{names[i]} · {note[side].score} / 10</b>
            <p>{note[side].rationale}</p>
            {note[side].caps.map((cap) => <small key={cap.id}>Cap · {cap.maxScore} / 10　{cap.when}</small>)}
          </div>)}
        </details>
      </>}
    </div>;
  });
}

export function ScoreBook({ episode, inspect, focus, select }: {
  episode: Episode; inspect: Inspect; focus?: CriterionId; select: (criterion?: CriterionId) => void;
}) {
  const { record, names } = episode;
  const { research, resolution } = record;
  const [filter, choose] = useState("All");
  if (focus) return <div className="fn-scorebook">
    <button className="fn-text" onClick={() => select()}>← All scorecards</button>
    <CaseFile episode={episode} criterion={focus} inspect={inspect}/>
  </div>;
  const groups: Record<string, FilmShot[]> = {
    All: record.film.shots,
    "Check first": record.film.shots.filter(needsReview),
    Estimates: record.film.shots.filter((s) => s.estimate),
    Fragments: record.film.shots.filter((s) => research?.fragments.includes(s.id)),
  };
  const results = (["A","B"] as const).map((side) => coverage(record.film.shots,side));
  return <div className="fn-scorebook">
    <h2>How the judges got there</h2>
    <p>Two passes use the same rubric with the speaking order reversed. Each score is out of ten. Weights total 100. The gap includes backfire penalties. Ring health is scaled for the show.</p>
    <Reliability episode={episode}/>
    {research && <p>Scouts made {research.attempts} retrieval attempts, found {research.found} excerpts and kept {research.kept}.
      {" "}Volleys at the word limit　{research.shortened} · Incomplete arguments　{research.fragments.length} · Passes with instruction flags　{research.flags}</p>}
    <section>
      <h3>What did the sources establish?</h3>
      <div className="fn-row fn-over"><span>AI citation checks</span><span>{names[0]}</span><span>{names[1]}</span></div>
      {([["Full support","full"],["Partial support","partial"],["No support","unsupported"],["Contradicted","contradicted"],
        ["Missing references","missing"],["Uncited arguments","absent"]] as const).map(([heading,key]) =>
        <div className="fn-row" key={key}><span>{heading}</span>{results.map((r,i) => <b key={i}>{r[key]}</b>)}</div>)}
      <small>Each use of an excerpt counts separately. A company page can confirm what the company says. Independently verifying the claim takes more evidence.</small>
    </section>
    {research && <ScoutLog episode={episode} inspect={inspect}/>}
    {record.film.rounds.map((r) => <section key={r.round}>
      <h3>Round {r.round}</h3>
      <div className="fn-row fn-over"><span>Criterion</span><span>{names[0]}</span><span>{names[1]}</span></div>
      {r.criteria.map((item) => <details key={item.criterion}>
        <summary><div className="fn-row">
          <span>{criteria[item.criterion]} · {item.weight}% {item.unstable ? "△" : ""} <small>＋</small></span>
          <b>{score(item.scores.A.final)}</b><b>{score(item.scores.B.final)}</b>
        </div></summary>
        <Passes episode={episode} criterion={item.criterion}/>
        <button className="fn-text" onClick={() => select(item.criterion)}>Review the evidence for {criteria[item.criterion].toLowerCase()} →</button>
      </details>)}
    </section>)}
    {resolution.tiebreak?.map((row) => <p key={row.strategy}>Tiebreak · {row.strategy.replaceAll("_"," ")} · {row.result}</p>)}
    <h3>Every argument</h3>
    <div className="fn-tabs">{Object.entries(groups).map(([name,items]) => <button key={name} onClick={() => choose(name)}
      disabled={!items.length} aria-pressed={name === filter}>{name} · {items.length}</button>)}</div>
    {filter === "Check first" && <p>These arguments have a missing or contradictory reference, or no single excerpt marked as fully supportive.</p>}
    {groups[filter]!.map((shot) => <button className="fn-argument" key={shot.id} onClick={() => inspect(shot.id)}>
      <span className="fn-over">{shot.id} / {names[corner(shot.fighter)]}{research?.fragments.includes(shot.id) ? " / Fragment" : ""}</span> {shot.headline} ↗
    </button>)}
    <p className="fn-meta">Recording {record.matchId} · {record.date?.slice(0,10) ?? "Tower replay"}<br/>Build {record.buildHash ?? "unavailable in this replay"}</p>
  </div>;
}
