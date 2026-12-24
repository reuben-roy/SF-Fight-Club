import { signedGap } from "@sf-fight-club/engine";
import type { CriterionId } from "@sf-fight-club/schemas";
import { testVerdict } from "./audit.js";
import { corner, criteria, outcomeText, type Episode } from "./format.js";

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
