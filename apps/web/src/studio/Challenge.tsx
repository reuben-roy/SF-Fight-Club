import { signedGap } from "@sf-fight-club/engine";
import type { CriterionId } from "@sf-fight-club/schemas";
import { testVerdict, type CallComparison } from "./audit.js";
import { gradeName, rubricQuestions } from "./ballots.js";
import { corner, criteria, outcomeText, type Episode } from "./format.js";

export function Discussion({ episode, row }: { episode: Episode; row: CallComparison }) {
  const { names } = episode;
  const { votes, official, AB, BA, criterion, matched, total } = row;
  return <div className="fn-verdict fn-example">
    <p className="fn-over">Panel scorecards　/　{criteria[criterion]}　/　{row.weight}% weight</p>
    <h2>{matched === total ? "In agreement" : "Make the case"}</h2>
    <p className="fn-logline">{rubricQuestions[criterion]}</p>
    <div className="fn-order">
      <div><small>Panel · {total} {total === 1 ? "vote" : "votes"}</small>
        <b>{names[0]} {votes.A}　{names[1]} {votes.B}　Even {votes.tie}</b></div>
      <div><small>Blind judge</small><b>{gradeName(official,names)}</b></div>
    </div>
    <div className="fn-crowd">{names[0]} first · {gradeName(AB,names)}　/　{names[1]} first · {gradeName(BA,names)}</div>
  </div>;
}

export function DiscussionDesk({ episode, rows, selected, select, test, review }: {
  episode: Episode; rows: CallComparison[]; selected: CallComparison;
  select: (row?: CallComparison) => void; test: (id: CriterionId) => void; review: (id: CriterionId) => void;
}) {
  const passed = rows.reduce((sum,row) => sum + row.matched,0);
  const total = rows.reduce((sum,row) => sum + row.total,0);
  return <>
    <h3>Compare the calls</h3>
    <p>{passed} of {total} panel marks matched the blind judge. An even call is a vote. Blank answers are skipped.</p>
    <div className="fn-ballots">{rows.map((row) => (
      <button key={row.criterion} aria-pressed={row.criterion === selected.criterion} onClick={() => select(row)}>
        <b>{criteria[row.criterion]}</b><small>{row.different ? row.different + (row.different === 1 ? " differs" : " differ") : "All agree"}</small>
      </button>
    ))}</div>
    <p>{selected.AB !== selected.BA ? "The judge’s two passes differ. " : ""}What evidence would settle this?</p>
    <button className="fn-text" onClick={() => review(selected.criterion)}>Review the evidence for {criteria[selected.criterion].toLowerCase()} →</button>
    {episode.record.thresholds && <button className="fn-dark" onClick={() => test(selected.criterion)}>
      Call {criteria[selected.criterion].toLowerCase()} even
    </button>}
    <button className="fn-text" onClick={() => select()}>Return to verdict</button>
  </>;
}

export function Experiment({ episode, even }: { episode: Episode; even: CriterionId[] }) {
  const result = testVerdict(episode.record,even);
  if (!result) return null;
  const { gap, leader } = result;
  const { names, record } = episode;
  const stays = leader && record.resolution.winner === leader;
  return <div className="fn-verdict fn-example">
    <p className="fn-over">What if?　/　{!leader ? "Tiebreak needed" : stays ? "Lead holds" : "Lead changes"}</p>
    <h2 data-side={leader}>{leader ? names[corner(leader)] : "Sudden death"}</h2>
    <p className="fn-margin">{outcomeText(gap.final,names)} <span>· {result.stability} across orders</span></p>
    <div className="fn-order">
      <div><small>Recorded gap</small><b>{outcomeText(record.resolution.delta,names)}</b></div>
      <div><small>Hypothetical gap</small><b>{outcomeText(gap.final,names)}</b></div>
    </div>
    <p>{even.length ? "Called even　" + even.map((id) => criteria[id]).join(" · ") : "Choose a criterion to call even."}</p>
    <div className="fn-crowd">Discussion only　/　Official result and points unchanged</div>
  </div>;
}

export function Challenge({ episode, even, change }: {
  episode: Episode; even: CriterionId[]; change: (selected?: CriterionId[]) => void;
}) {
  const result = testVerdict(episode.record,even);
  if (!result) return null;
  const { names, record } = episode;
  return <>
    <h3>Would the lead hold?</h3>
    <p>Let a guest call one or more criteria even. This removes each selected gap in both orders. Penalties stay fixed.</p>
    <div className="fn-ballots">
      {record.film.rounds.flatMap((r) => r.criteria).map(({criterion,weight,scores}) => {
        const advantage = signedGap(weight,scores.A.final,scores.B.final);
        return <button key={criterion} aria-pressed={even.includes(criterion)}
          onClick={() => change(even.includes(criterion) ? even.filter((id) => id !== criterion) : [...even,criterion])}>
          <b>{criteria[criterion]}</b><small>{even.includes(criterion) ? "Called even ✓" : outcomeText(advantage,names)}</small>
        </button>;
      })}
    </div>
    <small>{names[0]} first　{outcomeText(result.gap.AB,names)}<br/>{names[1]} first　{outcomeText(result.gap.BA,names)}</small>
    <button className="fn-dark" onClick={() => change()}>Return to verdict</button>
  </>;
}
