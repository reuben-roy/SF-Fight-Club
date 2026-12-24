/**
 * Tower route entry: the bracket over this week's real Hacker News cast, plus
 * the cast browser (briefs, evidence, HN links) and the recorded-run import.
 * The screen owns the org chart, bracket view, champion banner and confetti;
 * this entry supplies store props, the fighter-card dialog and the cast panel.
 */

import { useState, type ReactElement } from "react";
import { useNavigate } from "react-router-dom";

import { FighterCardDialog } from "../app/fighter-card-dialog.js";
import { useAppStore } from "../data/index.js";
import { importRuns } from "../data/import-runs.js";
import { selectFighterCard, selectTowerProps, reduceAppState } from "../data/store.js";
import { TowerScreen } from "../tower/TowerScreen.js";

export default function TowerEntry(): ReactElement {
  const { tournament, hnCast, state, dispatch } = useAppStore();
  const navigate = useNavigate();
  const [cardId, setCardId] = useState<string | null>(null);
  const [importError, setImportError] = useState("");
  const [imported, setImported] = useState("");

  const props = selectTowerProps(state, tournament, {
    onOpenMatch: (matchId) => navigate(`/match/${matchId}`),
    onOpenCard: (entrantId) => setCardId(entrantId),
  });
  const card = cardId ? selectFighterCard(state, tournament, cardId) : null;

  async function importFile(file: File) {
    setImportError("");
    setImported("");
    try {
      if (file.size > 32 * 1024 * 1024) throw new Error("Choose a JSON file smaller than 32 MB.");
      const entries = importRuns(JSON.parse(await file.text()), tournament);
      // Report what the store actually takes: a bout already on the card is skipped.
      const next = reduceAppState(state, { type: "import_results", entries }, tournament);
      const accepted = entries.filter((entry) => !state.results[entry.matchId] && next.results[entry.matchId]).length;
      dispatch({ type: "import_results", entries });
      setImported(accepted === 0
        ? "Nothing new to import: every bout in this file is already on the bracket."
        : `Imported ${accepted} ${accepted === 1 ? "bout" : "bouts"} onto the bracket. Ring the bell to play one.`);
    } catch (error) {
      setImportError(error instanceof SyntaxError ? "This file is not valid JSON." :
        error instanceof Error ? error.message : "Could not import this run.");
    }
  }

  return (
    <div className="sfc-tower-page">
      <TowerScreen {...props} />

      <div className="sfc-page">
        <section className="phase2-panel" aria-label="Import recorded bout">
          <h2>Import a recorded run</h2>
          <p>
            No live compute? Import a <code>run:bout</code> or <code>run:hn</code> export and it lands on the
            matching bracket slot, sealed until you ring the bell.
          </p>
          <label>
            Choose a run export
            <input type="file" accept=".json,application/json" onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) void importFile(file);
            }} />
          </label>
          {imported ? <p role="status">{imported}</p> : null}
          {importError ? <p role="alert">{importError}</p> : null}
        </section>

        <section aria-label="This week's cast">
          <div className="sfc-section-head">
            <h2>This week&apos;s cast</h2>
            <span className="sfc-kicker">Hacker News · {hnCast.sourceWindow}</span>
          </div>
          <div className="phase2-grid">
            {hnCast.entrants.map((entry) => (
              <article className="phase2-panel" key={entry.id}>
                <p className="sfc-kicker">{entry.category} · {entry.postedAt.slice(0, 10)}</p>
                <h3>{entry.name}</h3>
                <p>{entry.brief.oneLiner}</p>
                <p>Founder · {entry.founderHandle}</p>
                <p className="phase2-actions">
                  <a href={entry.hnUrl} target="_blank" rel="noreferrer" aria-label={`${entry.name} on Hacker News`}>HN · {entry.hnPoints} points · {entry.hnComments} comments</a>
                  <a href={entry.productUrl} target="_blank" rel="noreferrer">Product</a>
                </p>
                <details>
                  <summary>Brief and evidence</summary>
                  <dl>
                    <dt>Problem</dt><dd>{entry.brief.problem}</dd>
                    <dt>Customer</dt><dd>{entry.brief.customer}</dd>
                    <dt>Solution</dt><dd>{entry.brief.solution}</dd>
                    <dt>Business model</dt><dd>{entry.brief.businessModel}</dd>
                    <dt>Why now</dt><dd>{entry.brief.whyNow}</dd>
                  </dl>
                  <ul>
                    {entry.evidence.map((item) => (
                      <li key={item.id}><a href={item.url} target="_blank" rel="noreferrer">{item.title}</a><p>{item.snippet}</p></li>
                    ))}
                  </ul>
                </details>
              </article>
            ))}
          </div>
        </section>
      </div>

      {card ? <FighterCardDialog card={card} onClose={() => setCardId(null)} /> : null}
    </div>
  );
}
