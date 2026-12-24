import { type Exhibit, type Opinion, type Review, labels, opinion, pollStats } from "./ballots.js";
import "./review.css";

export function Rating({ busy, rate }: { busy: boolean; rate: (value: Opinion) => void }) {
  return <div className="fn-rate">{opinion.options.map((choice) =>
    <button key={choice} disabled={busy} onClick={() => rate(choice)}>{labels[choice]}</button>)}</div>;
}

export function Question({ item }: { item: Exhibit }) {
  return <div className="fn-proof">
    <small>Fighter’s claim</small><p>{item.claim}</p>
    <small>Source · {item.source}</small><p>{item.excerpt}</p>
    <b>How much of the claim does this excerpt support?</b>
  </div>;
}

export function Comparison({ data }: { data: NonNullable<Review["result"]> }) {
  const list = [...data.judges,...data.audience];
  return <div className="fn-check-result">
    <b>AI check · {labels[data.model.verdict]}</b>
    <p>{data.model.note}</p>
    <div>{pollStats(list).filter((row) => row.count).map((row) =>
      <span key={row.entry}>{labels[row.entry]}　{row.count}</span>)}</div>
    <small>{list.length ? list.filter((v) => v === data.model.verdict).length + " of " + list.length + " agreed with the AI." : "Nobody voted."} Agreement alone cannot establish truth.</small>
  </div>;
}
