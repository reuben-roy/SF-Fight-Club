import { useEffect, useRef, useState } from "react";
import { readApi } from "../data/api.js";
import { castOf } from "../data/hn-tournament.js";
import { replySchema, type Reply } from "./contracts.js";
import "./interview.css";

export interface Turn extends Reply {
  fighter: string;
  question: string;
  aired: string;
}
interface Props {
  ids: string[];
  aired: string;
  suggested?: string;
  initial?: string;
  available: boolean;
  onOpen?: () => void;
  prefill?: string;
  onAnswer?: () => void;
  onAir?: (turn: Turn) => void;
}

export function Interview({ ids, aired, suggested, initial, available, onOpen, prefill, onAnswer, onAir }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [selected, select] = useState("");
  const [question, write] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const choices = ids.flatMap((id) => castOf(id) ?? []);
  const fighter = choices.find((c) => c.id === selected) ?? choices[0];
  const history = turns.filter((t) => t.fighter === fighter?.id);
  const last = history.filter((t) => t.aired === aired).at(-1);
  const earlier = history.filter((t) => t !== last);

  useEffect(() => {
    if (dialog.current) dialog.current.scrollTop = 0;
  }, [last]);

  if (!fighter || choices.length !== 2) return null;
  async function ask() {
    if (!fighter || !available || pending || !question.trim()) return;
    const prompt = question.trim();
    setPending(true);
    setError("");
    try {
      const reply = await readApi("/api/ask-fighter", replySchema, {
        fighter: fighter.id,
        question: prompt,
        aired: aired.slice(0, 1200),
        previous: history.slice(-3).map(({ question, answer }) => ({ question, answer })),
      });
      onAnswer?.();
      setTurns((previous) => [...previous, { ...reply, fighter: fighter.id, question: prompt, aired }]);
      write("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "The fighter could not answer.");
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <button
        className="ask-fighter"
        onClick={() => {
          onOpen?.();
          if (!pending) {
            select(initial ?? ids[0]!);
            write(prefill ?? "");
            setError("");
          }
          dialog.current?.showModal();
        }}
      >
        Ask a fighter
      </button>
      <dialog className="interview" ref={dialog} aria-label="Ask a fighter">
        <div className="interview-top">
          <strong>RINGSIDE　/　Off the scorecard</strong>
          <button onClick={() => dialog.current?.close()}>Back to fight ×</button>
        </div>
        <div className="interview-tabs">
          {choices.map((c) => (
            <button
              key={c.id}
              aria-pressed={fighter.id === c.id}
              disabled={pending}
              onClick={() => {
                select(c.id);
                write(prefill ?? "");
                setError("");
              }}
            >
              {c.name}
            </button>
          ))}
        </div>
        {last && !pending ? (
          <article aria-live="polite">
            <p className="asked">{last.question}</p>
            <h2>
              {fighter.name}　·　{last.status}
            </h2>
            <p className="spoken">{last.answer}</p>
            {last.verification && <p className="checked">{last.verification === "checked"
              ? "A second agent checked the answer against the excerpts below."
              : last.verification === "uncited" ? "No excerpt was cited for this answer."
              : "The second agent could not verify this answer. Treat it as unconfirmed."}</p>}
            {onAir && last.status !== "Disputed" && <button onClick={() => { onAir(last); dialog.current?.close(); }}>Show answer on stage</button>}
            {last.status === "Disputed" && <p role="alert">A source contradicts this answer. Check the excerpt before asking a follow-up.</p>}
            <p className="checked">Checked　{last.activity.join("　/　")}</p>
            {last.sources.length > 1 && new Set(last.sources.map((s) => new URL(s.url).hostname)).size === 1 &&
              <p className="checked">These excerpts come from one site. Treat them as a single source.</p>}
            {last.sources.map((s) => (
              <details key={s.origin + s.url + s.title + s.snippet}>
                <summary>
                  {s.origin}　·　{new URL(s.url).hostname}{s.check && "　·　" + s.check.verdict}　↗
                </summary>
                <small>{s.kind}{s.retrievedAt && "　·　" + s.retrievedAt.slice(0,10)}</small>
                <p>{s.snippet}</p>
                {s.check && <p><b>Source check</b>　{s.check.note}</p>}
                <a href={s.url} target="_blank" rel="noreferrer">
                  {s.title} ↗
                </a>
              </details>
            ))}
          </article>
        ) : pending ? (
          <div role="status">
            <p className="asked">{question}</p>
            <p className="spoken">{fighter.name} is checking the evidence…</p>
          </div>
        ) : (
          <blockquote>{aired || fighter.brief.oneLiner}</blockquote>
        )}
        {available ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void ask();
            }}
          >
            <div className="suggestions">
              {[
                (fighter.id === initial && !last && suggested) || "What evidence do you have?",
                last ? "What would prove you wrong?" : "Who actually pays you?",
              ].map((q) => (
                <button key={q} type="button" disabled={pending} onClick={() => write(q)}>
                  {q}
                </button>
              ))}
            </div>
            <div className="interview-send">
              <input
                aria-label="Your question"
                value={question}
                onChange={(e) => write(e.target.value)}
                maxLength={500}
                disabled={pending}
                placeholder={last ? "Ask a follow-up…" : "Challenge the claim…"}
              />
              <button type="submit" disabled={!question.trim() || pending}>
                Ask {fighter.name} →
              </button>
            </div>
            {error && <p role="alert">{error}</p>}
            <small>Live AI answer via OpenCode Go. Check the sources before relying on it.</small>
          </form>
        ) : (
          <p>Live answers need the local dev server with OpenCode Go enabled. Read the launch file below.</p>
        )}
        {earlier.length > 0 && (
          <details>
            <summary>Previous questions ({earlier.length})</summary>
            {earlier.reverse().map((t, i) => (
              <p key={i}>
                <b>{t.question}</b>
                <br />
                {t.answer}
              </p>
            ))}
          </details>
        )}
        <details open={!available}>
          <summary>{fighter.name} launch file</summary>
          {fighter.evidence.map((e) => (
            <p key={e.id}>
              <a href={e.url} target="_blank" rel="noreferrer">
                {e.title} ↗
              </a>
              <br />
              {e.snippet}
            </p>
          ))}
        </details>
      </dialog>
    </>
  );
}
