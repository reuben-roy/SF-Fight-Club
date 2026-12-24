import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { QRCodeSVG } from "qrcode.react";
import { type Room, type Prompt, type HostView, prompt, signed } from "./ballots.js";
import { type Episode } from "./format.js";
import { assets, Opening } from "./Board.js";
import { Poster } from "./Poster.js";
import type { Preview } from "./Screen.js";
import { modes, standings, type Result, type Mode } from "./session.js";
import { failure, networks } from "./useFloor.js";
import { transcript } from "./trailer.js";

export function Mark() {
  return <Link to="/" className="fn-mark" aria-label="SF Fight Club home"><b>SF</b> Fight Club</Link>;
}
export function Pop({ title, onClose, children, wide = false }: {
  title: string; onClose: () => void; children: ReactNode; wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return <dialog aria-label={title} ref={ref} className={"fn-pop" + (wide ? " is-wide" : "")}
    onCancel={(e) => { e.preventDefault(); onClose(); }}
    onClick={(e) => { if (e.target === ref.current) onClose(); }}>
    <div><header><span className="fn-over">{title}</span><button aria-label="Close" onClick={onClose}>Close ×</button></header>{children}</div>
  </dialog>;
}

export function Invite({ session, view, close, disconnect, info }: {
  session: Room; view: HostView | null; info: Prompt; close: () => void; disconnect: () => void;
}) {
  const [seat, select] = useState(-1);
  const [copied, copy] = useState("");
  const link = seat === -1 ? session.audienceLink : session.guestLinks[seat]!;
  const field = useRef<HTMLInputElement>(null);
  async function share() {
    try { await navigator.clipboard.writeText(link); copy(link); }
    catch { field.current?.select(); copy("selected"); }
  }
  return <Pop title="Invite phones" onClose={close}>
    <h2>{seat === -1 ? "The crowd" : info.guests[seat]}</h2>
    <p>Guests get one private seat each. The audience link lets everyone else play Beat the Host.</p>
    <div className="fn-tabs">
      {["Audience", ...info.guests].map((name,i) => <button key={i} aria-pressed={seat === i - 1}
        onClick={() => { select(i - 1); copy(""); }}>{name} {i > 0 && view?.seats[i]?.connected ? "✓" : ""}</button>)}
    </div>
    <div className="fn-phone-share">
      <QRCodeSVG value={link} size={182} marginSize={3}/>
      <div><b>{seat === -1 ? "Safe for the big screen" : "Private · one guest only"}</b>
        <p>{new URL(link).hostname === "127.0.0.1" ? "Rehearsal on this computer only. Open the link in a separate browser tab." :
          "Connect to the same trusted Wi-Fi and scan this code. Links expire when you close the room or after four hours."}</p>
        <input readOnly aria-label="Invitation link" ref={field} value={link} onFocus={(e) => e.target.select()}/>
        <button className="fn-dark" onClick={() => void share()}>{copied === link ? "Copied ✓" : copied ? "Selected · copy now" : "Copy invitation"}</button>
      </div>
    </div>
    <button className="fn-text" onClick={disconnect}>Close phone room</button>
  </Pop>;
}

function Participation({ data }: { data: Result[] }) {
  const recorded = data.flatMap(({name,id,engagement}) => engagement ? [{name,id,...engagement}] : []);
  if (!recorded.length) return null;
  const first = recorded.reduce((sum,f) => sum + f.opening,0);
  const both = recorded.reduce((sum,f) => sum + f.returned,0);
  const changes = recorded.reduce((sum,f) => sum + f.panelSwitches,0);
  const total = recorded.reduce((sum,f) => sum + f.panelCalls,0);
  const votes = recorded.reduce((sum,f) => sum + f.sourceVotes,0);
  const matches = recorded.reduce((sum,f) => sum + f.sourceMatches,0);
  const majority = { matched:"Picked the winner", opposed:"Backed the runner-up", pass:"Passed", split:"Split" };
  return <section className="fn-season">
    <b>Through the verdict</b>
    <dl>
      {first > 0 && <div><dt>Opening audience ballots with a final call</dt><dd>{both} of {first} · {Math.round(100*both/first)}%</dd></div>}
      <div><dt>Panel seats that changed picks</dt><dd>{changes} of {total}</dd></div>
      {votes > 0 && <div><dt>Source votes that matched the AI</dt><dd>{matches} of {votes}</dd></div>}
    </dl>
    {recorded.map((f) => <details key={f.id}>
      <summary>{f.name}</summary>
      <dl>
        <div><dt>Panel majority</dt><dd>{majority[f.panelVerdict]}</dd></div>
        {!!f.panelPredictions && <div><dt>Expected the AI to pick the other side</dt><dd>{f.differentPredictions} of {f.panelPredictions}</dd></div>}
        {(f.opening > 0 || f.final > 0) && <>
          <div><dt>Audience · first / final / both</dt><dd>{f.opening} / {f.final} / {f.returned}</dd></div>
          <div><dt>Audience switches</dt><dd>{f.switched} of {f.returned}</dd></div>
        </>}
        <div><dt>Approved questions</dt><dd>{f.questions}</dd></div>
        <div><dt>Arguments inspected by host</dt><dd>{f.inspections}</dd></div>
        {f.sourceVotes > 0 && <div><dt>Agreed on the source</dt><dd>{f.sourceMatches} of {f.sourceVotes}</dd></div>}
      </dl>
    </details>)}
    <small>Each seat counts once per fight. A pass is a ballot. Agreement measures shared judgment, and a returning vote only tells us who voted twice.</small>
  </section>;
}

export function History({ data, onClose, onClear }: { data: Result[]; onClose: () => void; onClear: () => void }) {
  const [confirm, ask] = useState(false);
  return <Pop title="Season record" onClose={onClose}>
    <h2>Who reads the ring?</h2>
    <p>Only the first verdict per match on this browser counts. Each prediction wins or loses its confidence points. A pass earns zero.</p>
    {data.length === 0 ? <p>Host a fight to put your name on the board.</p> :
      <><ol className="fn-standings">{standings(data).map((r) => <li key={r.name}>
        <b>{r.name}</b><span>{r.bouts} {r.bouts === 1 ? "fight" : "fights"}</span><strong>{signed(r.points)} pts</strong>
      </li>)}</ol>
      <Participation data={data}/>
      {confirm ? <button className="fn-dark" onClick={onClear}>Confirm clearing local scores</button> :
        <button className="fn-text" onClick={() => ask(true)}>Clear local scores</button>}</>}
  </Pop>;
}

function Trailer({ film, muted, close, project }: {
  film: Preview["film"]; muted: boolean; close: () => void; project: (value: Preview | null) => void;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const player = ref.current!;
    project({ film, player });
    void player.play().catch(() => {});
    return () => { player.pause(); project(null); };
  }, [film,project]);
  const opening = film === "opening";
  return <Pop title={opening ? "Opening film · 12 seconds" : "The first dollar · 60 seconds"} onClose={close} wide>
    {opening ? <Opening video={ref} muted={muted}/> :
      <video ref={ref} className="fn-film" aria-label="The first dollar trailer" src={assets + "preview.mp4"}
        muted={muted} playsInline controls poster={assets + "bay.webp"}/>}
    <small>{opening ? "At sunset, the camera follows the bridge into a rooftop ring. The sign lights up. Two ideas, one winner." :
      "Kanly vs Device. A preview of the first fight, with adapted dialogue and captions. The verdict stays a surprise."}</small>
    {!opening && <details className="fn-transcript">
      <summary>Read the trailer transcript</summary>
      {transcript.map(({speaker,words},i) => <p key={i}><b>{speaker}</b>　{words}</p>)}
      <small>Who gets your check? A bell rings over the title. SF Fight Club. Two ideas, one winner.</small>
    </details>}
  </Pop>;
}

export function Lobby({ choices, episode, select, host, guests, setHost, setGuests, mode, setMode, session, view,
  invite, create, launch, history, screen, busy, error, lost, reduced, project }: {
  project: (value: Preview | null) => void;
  choices: Episode[]; episode: Episode; select: (e: Episode) => void;
  host: string; guests: string[]; setHost: (name: string) => void; setGuests: (names: string[]) => void;
  mode: Mode; setMode: (mode: Mode) => void; session?: Room; view: HostView | null;
  invite: () => void; create: (info: Prompt, ip: string) => void; launch: (info: Prompt, film: boolean) => void;
  history: () => void; screen: () => void; busy: boolean; error: string; lost: string; reduced: boolean;
}) {
  const [joining, showNetwork] = useState(false);
  const [addresses, setAddresses] = useState<string[]>([]);
  const [address, bind] = useState("");
  const [problem, report] = useState("");
  const [preview, show] = useState<"trailer" | "opening" | "poster" | null>(null);
  const info = prompt.safeParse({ title: episode.title, fighters: episode.names, briefs: episode.briefs, host, guests });
  const locked = busy || !!session;
  const joined = view?.seats.filter((s) => s.connected).length ?? 0;
  const audience = view?.members.filter((m) => m.role === "audience").length ?? 0;
  const nextGuest = useRef<HTMLInputElement>(null);
  const focusGuest = useRef(false);
  useEffect(() => { if (focusGuest.current) { nextGuest.current?.focus(); focusGuest.current = false; } }, [guests.length]);
  useEffect(() => { if (session) showNetwork(false); }, [session]);
  async function inviteOptions() {
    if (session) { invite(); return; }
    showNetwork(!joining);
    if (joining || addresses.length) return;
    try {
      const list = await networks();
      setAddresses(list);
      bind(list.find((s) => s !== "127.0.0.1") ?? list[0] ?? "");
    } catch (e) { report("Phone seats need the local dev server. You can still host on one screen. " + failure(e)); }
  }
  return <>
    <header className="fn-nav"><Mark/><span className="fn-over">Host studio</span>
      <div className="fn-links"><Link to="/show">Pilot</Link><Link to="/tower">Tower</Link>
        <button onClick={history}>Season record</button><button onClick={screen}>Audience screen ↗</button></div>
    </header>
    <div className="fn-lobby">
      <div className="fn-bill">
        <div className="fn-poster">
          <img src={assets + "title.webp"} alt="SF Fight Club. Two ideas. One winner."/>
          <div className="fn-trailers">
            <button onClick={() => show("trailer")}><span>▶</span>Trailer　1:00</button>
            <button onClick={() => show("opening")}><span>▶</span>Opening　0:12</button>
          </div>
        </div>
        <div className="fn-bill-title"><h1>Tonight’s card</h1><span className="fn-over">{choices.length} fights　/　Choose one</span></div>
        <div className="fn-choices">
          {choices.map((e,i) => <button key={e.id} disabled={locked} aria-pressed={e.id === episode.id} onClick={() => select(e)}>
            <span className="fn-index">{String(i+1).padStart(2,"0")}</span>
            <span><strong>{e.title}</strong><small>{e.names[0]} <i>vs</i> {e.names[1]}{!e.audio ? " · Tower replay" : ""}</small></span>
            <span aria-hidden="true">{e.id === episode.id ? "✓" : "↗"}</span>
          </button>)}
        </div>
        <p className="fn-byline">Real startup launches. Recorded agent debates. Adapted dialogue and illustrated demos. The panel and crowd judge independently.</p>
        {episode.audio && <button className="fn-print-link" onClick={() => show("poster")}>Matchup poster · {episode.names.join(" vs ")} ↓</button>}
      </div>
      <aside className="fn-ticket">
        <div className="fn-stub"><span className="fn-over">Fight night　/　{episode.audio ? "Exhibition" : "Tower replay"}</span><span className="fn-perf" aria-hidden="true"/></div>
        <h2>{episode.title}</h2><p className="fn-issue">{episode.issue}</p>
        <div className="fn-perforation" />
        <div className="fn-titleline"><b>Your panel</b>
          <button className="fn-text" disabled={locked || guests.length >= 6} onClick={() => {
            focusGuest.current = true; setGuests([...guests, ""]);
          }}>+ Add guest</button>
        </div>
        <div className="fn-seats">
          <label>Host<input maxLength={26} value={host} disabled={locked} placeholder="Your name"
            onChange={(e) => setHost(e.target.value)} /></label>
          {guests.map((value,i) => <div key={i}>
            <label>Guest {i + 1}<input ref={i === guests.length - 1 ? nextGuest : undefined} maxLength={26}
              disabled={locked} placeholder="Guest name" value={value}
              onChange={(e) => setGuests(guests.map((v,n) => n === i ? e.target.value : v))}/></label>
            <button type="button" aria-label={"Remove guest " + (i + 1)} disabled={locked}
              onClick={() => setGuests(guests.filter((_,n) => n !== i))}>×</button>
          </div>)}
        </div>
        {!info.success && <p role="alert">Enter a different name for each seat.</p>}
        <div className="fn-connect"><small>{session ? joined + "/" + guests.length + " guests joined · " + audience + " in crowd" : "Solo or up to 6 guests"}</small>
          <button disabled={busy} className="fn-text" onClick={() => void inviteOptions()}>{session ? "Show invitations" : joining ? "Cancel" : "Invite phones"}</button></div>
        {joining && !session && <div className="fn-network">
          {problem ? <p role="alert">{problem}</p> : <>
            <label>Guest network<select value={address} onChange={(e) => bind(e.target.value)}>
              {addresses.map((ip) => <option key={ip} value={ip}>{ip === "127.0.0.1" ? "This computer only" : "Private Wi-Fi / LAN · " + ip}</option>)}
            </select></label>
            <small>{address === "127.0.0.1" ? "Rehearse in other tabs on this computer." :
              "Use trusted Wi-Fi only. This opens a temporary, unencrypted voting page. Anyone with an invitation can use that seat."}</small>
            <button className="fn-dark" disabled={busy || !address || !info.success} onClick={() => info.success && create(info.data, address)}>Open phone room</button>
          </>}
        </div>}
        {lost && <p role="alert">{lost} Use Show invitations to close the room.</p>}
        <div className="fn-titleline"><b>Sound</b></div>
        <div className="fn-audio-select">{modes.map((item) => <button key={item} aria-pressed={mode === item}
          onClick={() => setMode(item)}>{item}</button>)}</div>
        <small>{mode === "Silent" ? "Captions and host cues. All playback muted." : !episode.audio ? "Tower replay with captions and recorded voting cues." :
          mode === "Full cast" ? "Opening score, announcer and both fighters." : "You introduce the fight. Both fighters speak."}</small>
        <div className="fn-start">
          {error && <p role="alert">{error}</p>}
          <button className="fn-hot" disabled={busy || !info.success || !!lost} onClick={() => info.success && launch(info.data,!reduced)}>
            {reduced ? "Start with the story" : "Roll opening"} <span>→</span>
          </button>
          <button className="fn-text" disabled={busy || !info.success || !!lost} onClick={() => info.success && launch(info.data,reduced)}>
            {reduced ? "Play with the 12s opening" : "Skip film and start with the story"}
          </button>
        </div>
      </aside>
    </div>
    {preview === "poster" ? <Pop title="Matchup poster" onClose={() => show(null)}>
      <Poster title={episode.title} issue={episode.issue} names={episode.names} briefs={episode.briefs} ids={episode.record.ids}/>
    </Pop> : preview && <Trailer film={preview} muted={mode === "Silent"} project={project} close={() => show(null)}/>}
  </>;
}
