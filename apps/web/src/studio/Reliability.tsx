import baseline from "../../../../evals/reports/judge-summary.json";
import retest from "../../../../evals/reports/retest-summary.json";
import { orderChanges } from "./audit.js";
import { gradeName } from "./ballots.js";
import { criteria, type Episode } from "./format.js";

export function Reliability({ episode }: { episode: Episode }) {
  const { record, names } = episode;
  const changes = orderChanges(record);
  const total = record.film.rounds.reduce((n,r) => n+r.criteria.length,0);
  return <section className="fn-reliability">
    <h3>How reliable are the scores?</h3>
    <p>With the startups shown in reverse order, the same side led or both tied on <b>{total-changes.length} of {total}</b> criteria.
      Each pass is a fresh model call. Both the order and the model’s own variation can affect scores.</p>
    {changes.length > 0 && <>
      <div className="fn-row fn-over"><span>Where calls changed</span><span>{names[0]} first</span><span>{names[1]} first</span></div>
      {changes.map(({criterion,AB,BA}) => <div key={criterion} className="fn-row">
        <span>{criteria[criterion]}</span><b>{gradeName(AB,names)}</b><b>{gradeName(BA,names)}</b>
      </div>)}
    </>}
    {record.research && <details>
      <summary>How we tested the judges　＋</summary>
      <p className="fn-over">Recorded {baseline.recorded.slice(0,10)}　/　{baseline.responses+retest.responses} responses</p>
      <p>We created pairs of fictional businesses in {baseline.marketCount} markets. For each pair, only one piece of evidence changed.</p>
      <p><b>{baseline.target} of {baseline.pairs}</b> stronger versions won the target criterion in both orders.
        Across all scored criteria the direction matched {baseline.consistent} of {baseline.total} times, including {baseline.tied} ties in both orders.</p>
      <p>The checker caught {baseline.swapped} of {baseline.numbers} altered figures and accepted {baseline.controls} of {baseline.numbers} matching figures.</p>
      <p className={baseline.gatesPassed ? "" : "fn-flag"}><b>{baseline.gatesPassed ? "Initial checks passed." : "Some tests failed."}</b> The judge flagged {baseline.flagged} of {baseline.perturbations} direct
        instructions in source text. The score gap stayed within half a point only {baseline.robust} of {baseline.perturbations} times.</p>
      <p>In a follow-up on one market, identical clean prompts stayed within half a point {retest.repeat.stable} of {retest.repeat.comparisons} times.
        Filtering instructions before judging gave {retest.guarded.stable} of {retest.guarded.comparisons}. We saw no improvement in precision.</p>
      <p>Read the sources and the size of disagreements. These tests cannot tell us how often the judge would agree with investors or pick a successful company.</p>
      <p className="fn-meta">Tested judge · {baseline.judge}<br/>Checker · {baseline.utility}</p>
    </details>}
  </section>;
}
