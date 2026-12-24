import { useCallback, useEffect, useRef, useState } from "react";
import type { CriterionId } from "@sf-fight-club/schemas";
import { z } from "zod";
import { HostCamera } from "../arena/HostDesk.js";
import { castOf } from "../data/hn-tournament.js";
import { Interview } from "../show/Interview.js";
import { useAppState } from "../styles/app-state.js";
import { type Ballot, type Prompt, type Room, type FloorQuestion, type Opinion, prompt, room } from "./ballots.js";
import { assets, Board, type Picture, pictureOf } from "./Board.js";
import { After, Booth, CheckDesk, Mic, PromptCard } from "./Desk.js";
import { Challenge, DiscussionDesk } from "./Challenge.js";
import { compareCards, recordedCard } from "./audit.js";
import { lineup } from "./episodes.js";
import { beatOf, checkFor, corner, sceneTitle, scenes, stageOf, stepOf, type Episode, type Scene } from "./format.js";
import { History, Invite, Lobby, Mark, Pop } from "./Lobby.js";
import { ScoreBook, SourceFile } from "./Receipt.js";
import { useScreen, type Preview } from "./Screen.js";
import { type Take, type Mode, recover, remember, start, castLocal, canMove, move, withResponse,
  keepResult, results, clearResults, resumeOnDevice, modes, invitationKey } from "./session.js";
import { closeRoom, createRoom, failure, useFloor } from "./useFloor.js";
import "./studio.css";

const waiting = z.object({ info: prompt, room, episode: z.string() });
function waitingRoom(choices: Episode[]) {
  try {
    const data = waiting.parse(JSON.parse(sessionStorage.getItem(invitationKey) || "null"));
    return choices.some((e) => e.id === data.episode) ? data : null;
  } catch { return null; }
}

type Dialog = "invite" | "history" | "end" | "disconnect" | "score" | "receipt" | null;
const action: Record<Scene, string> = {
  film: "Skip film", hook: "Meet the first startup", pitchA: "Hear the other pitch", pitchB: "Open first ballot",
  opening: "Lock the room", attack1: "Hear the reply", counter1: "Round 2 · Moat",
  attack2: "Hear the reply", counter2: "Round 3 · Execution", attack3: "Hear the reply",
  counter3: "Open the floor", questions: "Open final ballot", final: "Reveal panel", panel: "Reveal blind verdict",
  verdict: "Save the runner-up", rescue: "Wrap the show", wrap: "Choose another fight",
};

export default function Studio() {
  const { reducedMotion, setReducedMotion } = useAppState();
  const [choices] = useState(lineup);
  const [take, save] = useState(() => recover(choices));
  const [waitingData, setWaiting] = useState(() => waitingRoom(choices));
  const [selected, select] = useState(() => choices.find((e) => e.id === (take?.episodeId ?? waitingData?.episode)) ?? choices[0]!);
  const episode = selected;
  const following = choices[(choices.indexOf(episode)+1)%choices.length]!;
  const session = take ? take.room : waitingData?.room;
  const [host, setHost] = useState(take?.info.host ?? waitingData?.info.host ?? "Host");
  const [guests, setGuests] = useState<string[]>(take?.info.guests ?? waitingData?.info.guests ?? []);
  const [mode, setMode] = useState<Mode>(take?.mode ?? "Full cast");
  const [dialog, pop] = useState<Dialog>(null);
  const [ledger, setLedger] = useState(results);
  const [available, live] = useState(false);
  const [problem, report] = useState("");
  const [storageIssue, storage] = useState(false);
  const [pending, wait] = useState(false);
  const [seconds, setSeconds] = useState(30);
  const [running, run] = useState(false);
  const [guestTurn, rotate] = useState(0);
  const [spotlight, giveFloor] = useState<string>();
  const [receipt, inspect] = useState("");
  const [citation, focusCitation] = useState<string>();
  const [fromScores, fromBook] = useState(false);
  const [focus, focusOn] = useState<CriterionId>();
  const [answer, project] = useState<Picture["answer"]>();
  const [even, callEven] = useState<Picture["even"]>();
  const [discussion, discuss] = useState<Picture["discussion"]>();
  const [auto, playThrough] = useState(false);
  const [speaking, playing] = useState(false);
  const [mutedMedia, unavailable] = useState(false);
  const audio = useRef<HTMLAudioElement>(null);
  const film = useRef<HTMLVideoElement>(null);
  const [filmNode, capture] = useState<HTMLVideoElement | null>(null);
  const moving = useRef(false);
  const floor = useFloor(session);
  const { view, send, lost } = floor;
  const busy = pending || floor.busy;
  const scene = take?.scene ?? "film";
  const stage = stageOf(scene);
  const here = stepOf(scene);
  const beat = beatOf(episode, scene);
  const voting = scene === "opening" || scene === "final";
  const locked = !voting || !take ? 0 : view ? view.seats.filter((p) => p[scene]).length : take.people.filter((p) => p[scene]).length;
  const guest = guests.length ? guests[(Math.max(beat.index,0) + guestTurn) % guests.length]! : host;
  const shot = episode.record.film.shots.find((s) => s.id === receipt);
  const chosen = citation && shot?.evidence.includes(citation) ? citation : shot?.evidence[0];
  const challenge = checkFor(episode);
  const review = view?.review ?? take?.review;
  const checking = scene === "questions" && !take?.checkDismissed && review;
  const sealed = !review?.result && take && stepOf(take.furthest) <= stepOf("questions") &&
    challenge && challenge.item.shotId === shot?.id ? challenge.item.evidenceId : undefined;
  const picture = take ? pictureOf(episode, take, { seconds, locked, reduced: reducedMotion, currentGuest: guest }) : null;
  const comparisons = take && scene === "verdict" ? compareCards(episode.record,take.people) : [];
  if (picture && scene === "verdict" && discussion) picture.discussion = discussion;
  if (picture && scene === "panel" && picture.panel.some((p) => p.name === spotlight)) picture.spotlight = spotlight;
  if (picture && scene === "verdict" && even) picture.even = even;
  if (picture && checking) picture.check = { item: checking.item, result: checking.result };
  else if (picture && answer) picture.answer = answer;
  if (picture && shot && dialog === "receipt") {
    const e = episode.record.film.evidence.find((e) => e.id === chosen);
    const check = shot.factCheck?.perEvidence.find((v) => v.evidenceId === e?.id);
    picture.evidence = {
      id: e?.id ?? shot.id, title: e?.title ?? shot.headline, excerpt: e?.snippet ?? shot.claim,
      check: sealed && sealed === e?.id ? "Sealed until cross-examination." :
        check ? check.verdict + ". " + check.note : "No check available.",
    };
  }
  const [preview, setPreview] = useState<Preview | null>(null);
  const display = useScreen(picture ?? {
    scene:"standby", id:episode.id, reduced:reducedMotion, audience:session?.audienceLink, film:preview?.film,
  }, take ? filmNode : preview?.player ?? null);
  const canNext = !!take && !busy && canMove(take,view) && !lost;
  const choice = beat.side ? episode.record.ids[corner(beat.side)] : episode.record.ids[0];
  const promptLine = take?.promoted?.text ?? beat.chapter?.question ?? (beat.side && episode.questions?.[corner(beat.side)]) ??
    "What would you have to prove to get a second meeting?";
  const soundClip = mode !== "Silent" && (mode === "Full cast" || !!beat.side) ? beat.audio : undefined;
  if (picture && (scene === "pitchA" || scene === "pitchB")) picture.holdPitch = !!dialog || (!!soundClip && !speaking && !mutedMedia);
  const started = !!take;

  useEffect(() => {
    const ctrl = new AbortController();
    void fetch("/api/hn-cast", { signal: ctrl.signal }).then((res) => res.json())
      .then((data) => live(data.liveApiAvailable === true)).catch(() => {});
    return () => ctrl.abort();
  }, []);
  useEffect(() => { storage(!remember(take)); }, [take]);
  useEffect(() => {
    try {
      if (waitingData) sessionStorage.setItem(invitationKey, JSON.stringify(waitingData));
      else sessionStorage.removeItem(invitationKey);
    } catch { storage(true); }
  }, [waitingData]);
  useEffect(() => {
    if (take?.scene === "verdict") setLedger(keepResult(episode,take));
  }, [take?.scene,episode]);
  useEffect(() => {
    if (!running || scene !== "rescue") return;
    const end = performance.now() + seconds * 1000;
    const handle = window.setInterval(() => {
      const remaining = Math.max(0,Math.ceil((end - performance.now())/1000));
      setSeconds(remaining);
      if (!remaining) run(false);
    },100);
    return () => window.clearInterval(handle);
  }, [running,scene]);
  useEffect(() => {
    capture(film.current);
    if (!started) return;
    const node = scene === "film" ? film.current : audio.current;
    unavailable(false); playing(false);
    if (!node || (scene !== "film" && !soundClip)) return;
    let active = true;
    const failed = () => { if (active) unavailable(true); };
    node.addEventListener("error", failed);
    void node.play().catch(failed);
    return () => { active = false; node.pause(); node.removeEventListener("error", failed); };
  }, [scene, started, soundClip]);
  useEffect(() => {
    if (view && take?.room && take.scene === "panel" && view.stage === "panel" && !take.people[0]?.final)
      save((t) => t && withResponse(t,view));
  }, [view, take?.room, take?.scene]);

  function pause() {
    audio.current?.pause(); film.current?.pause(); run(false);
  }
  function show(which: Dialog) {
    if (which) pause();
    pop(which);
  }
  function openReceipt(id: string, book = false, source?: string) {
    inspect(id); focusCitation(source); fromBook(book); project(undefined);
    save((t) => t && ({ ...t, receipts: [...new Set([...t.receipts,id])] }));
    show("receipt");
  }
  async function create(info: Prompt, ip: string) {
    wait(true); report("");
    try {
      const created = await createRoom(info,ip);
      setHost(info.host); setGuests(info.guests);
      setWaiting({ info, room: created, episode: episode.id }); show("invite");
    } catch (e) { report(failure(e)); }
    finally { wait(false); }
  }
  function launch(info: Prompt, film: boolean) {
    setHost(info.host); setGuests(info.guests); report("");
    save(start(episode,info,mode,session,film)); callEven(undefined); discuss(undefined);
    setWaiting(null); setSeconds(30); rotate(0); giveFloor(undefined); playThrough(false); project(undefined);
    window.scrollTo(0,0);
  }
  async function keepSeats() {
    if (take?.scene !== "wrap" || !session || busy) return;
    const info = prompt.parse({ ...take.info, title: following.title, fighters: following.names, briefs: following.briefs });
    const response = await send({ type: "next", prompt: info });
    if (!response) return;
    setWaiting({ info, room: { ...session, bout: session.bout + 1 }, episode: following.id });
    save(null); select(following); project(undefined); pause(); report("");
    window.scrollTo(0,0);
  }
  async function disconnect(end: boolean) {
    if (pending) return;
    report(""); wait(true);
    try {
      if (session) await closeRoom(session);
    } catch (e) {
      report("Could not confirm room closure. " + failure(e) + " The room expires automatically after four hours.");
    } finally {
      setWaiting(null);
      if (end) {
        save(null); project(undefined); pause();
        if (scene === "wrap") select(following);
      } else if (take) save(resumeOnDevice(take));
      pop(null); wait(false); window.scrollTo(0,0);
    }
  }
  const jump = useCallback(async (next: Scene) => {
    if (!take || moving.current || dialog || busy || next === take.scene) return;
    const fresh = stepOf(next) > stepOf(take.furthest);
    if (fresh && (!canNext || stepOf(next) !== stepOf(take.scene) + 1)) return;
    moving.current = true;
    pause();
    try {
      let nextTake = move(take, next, view, Date.now());
      const nextStage = stageOf(next);
      if (session && fresh && nextStage !== stageOf(take.furthest)) {
        const response = await send({ type: "advance", stage: nextStage,
          ...(nextStage === "verdict" ? { winner: episode.record.resolution.winner, grades: recordedCard(episode.record) } : {}) });
        if (!response) return;
        nextTake = withResponse(nextTake,response);
      }
      save(nextTake); project(undefined); callEven(undefined); discuss(undefined); giveFloor(undefined); report("");
      if (["opening", "questions", "final", "panel", "verdict", "rescue", "wrap"].includes(next)) playThrough(false);
      if (next === "rescue") setSeconds(30);
      window.scrollTo(0,0);
    } finally { moving.current = false; }
  }, [take, dialog, busy, canNext, session, view, send, episode]);
  function next() {
    if (scene === "wrap" && session) void keepSeats();
    else if (scene === "wrap") void disconnect(true);
    else if (canNext) void jump(scenes[here+1]!);
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (!started || e.repeat || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey ||
          document.querySelector("dialog[open]") || (e.target as HTMLElement)?.closest("input,textarea,select,[contenteditable],video")) return;
      if (e.key === "ArrowLeft" && here > 0) { e.preventDefault(); void jump(scenes[here-1]!); }
      if (e.key === "ArrowRight" && scene !== "wrap" && scene !== "panel" && canNext) {
        e.preventDefault(); void jump(scenes[here+1]!);
      }
    }
    document.addEventListener("keydown",key);
    return () => document.removeEventListener("keydown",key);
  }, [started,here,jump,scene,canNext]);

  async function cast(name: string, vote: Ballot) {
    if (!take || (scene !== "opening" && scene !== "final")) return false;
    if (session && !await send({ type: "cast", name, stage: scene, vote })) return false;
    save((t) => t && castLocal(t,name,scene,vote));
    return true;
  }
  function promote(q?: FloorQuestion) {
    pause(); project(undefined);
    save((t) => t && { ...t, promoted: q, pivot: q?.rescue ? q.text : t.pivot });
  }
  async function updateCheck(action: object) {
    const response = await send(action);
    if (response) save((t) => t && withResponse(t,response));
  }
  function present() {
    if (!challenge || !take || review) return;
    pause(); project(undefined);
    const { item } = challenge;
    if (session) void updateCheck({ type: "exhibit", item });
    else save({ ...take, review: { item, count: 0, panel: [] } });
  }
  function rate(name: string, choice: Opinion) {
    if (!review || !take || review.panel.includes(name) || review.result) return;
    if (session) void updateCheck({ type: "rate", name, choice });
    else save({ ...take, marks: [...take.marks,choice], review: {
      ...review, count: review.count + 1, panel: [...review.panel,name],
    } });
  }
  function compare() {
    if (!review || !take || !challenge || review.result) return;
    const { model } = challenge;
    if (session) void updateCheck({ type: "compare", model });
    else save({ ...take, review: { ...review, result: { model, judges: [...take.marks].sort(), audience: [] } }, marks: [] });
  }
  const history = () => show("history");
  const invite = () => show("invite");
  const displayedProblem = problem || (session && floor.error) || (display.error && "Allow a pop-up for the audience screen.");
  const onMic = scene === "questions" || scene === "rescue";
  const labels = ["The story","The pitches","First call","Market","Moat","Execution","Questions","Final call","Panel","Verdict","Rescue","Wrap"];
  const pointers: Scene[] = ["hook","pitchA","opening","attack1","attack2","attack3","questions","final","panel","verdict","rescue","wrap"];
  const activeTab = Math.max(0, pointers.filter((pointer) => here >= stepOf(pointer)).length-1);
  return <main className="fn" data-reduced={reducedMotion}>
    <div className="fn-inner">
      {storageIssue && <p className="fn-notice" role="alert">Session storage is unavailable. Keep this tab open.</p>}
      {!take || !picture ? <Lobby choices={choices} episode={episode} select={select} host={host} guests={guests} setHost={setHost}
        setGuests={setGuests} mode={mode} setMode={setMode} session={session} view={view} invite={invite}
        create={(info, ip) => void create(info,ip)} launch={launch} screen={display.open} history={history}
        project={setPreview} busy={busy} error={displayedProblem || ""} lost={lost} reduced={reducedMotion}/> : <>
        <header className="fn-nav fn-running"><Mark/><span className="fn-over">{episode.title}</span>
          <div className="fn-links">
            <button onClick={display.open}>Audience screen ↗</button>
            {session && <button onClick={invite}>Invite phones</button>}
            <select aria-label="Playback mode" value={mode} onChange={(e) => {
              const value = e.target.value as Mode;
              setMode(value); save({ ...take, mode: value });
            }}>{modes.map((m) => <option key={m}>{m}</option>)}</select>
            <button onClick={() => show("end")}>End show</button>
          </div>
        </header>
        {displayedProblem && <p role="alert" className="fn-notice">{displayedProblem}</p>}
        {lost && session && <p role="alert" className="fn-notice">{lost} <button onClick={() => show("disconnect")}>Continue on this device</button></p>}
        <nav className="fn-track" aria-label="Running order">
          {pointers.map((pointer,i) => <button key={pointer} aria-current={i === activeTab ? "step" : undefined}
            disabled={stepOf(pointer) > stepOf(take.furthest) || busy} onClick={() => void jump(pointer)}>{labels[i]}</button>)}
        </nav>
        <div className="fn-show">
          <div className="fn-set">
            <Board episode={episode} picture={picture} filmRef={film} onEnd={() => next()} muted={mode === "Silent"}/>
            <audio key={scene + mode} ref={audio} src={soundClip ? assets + soundClip + ".mp3" : undefined}
              onPlaying={() => { playing(true); unavailable(false); }} onPause={() => playing(false)}
              onEnded={() => { playing(false); if (auto && (scene === "hook" || beat.side)) next(); }}/>
            <div className="fn-transport">
              <button aria-label="Previous cue" disabled={here === 0 || busy} onClick={() => void jump(scenes[here-1]!)}>←</button>
              <div><small>{String(here+1).padStart(2,"0")} / {scenes.length}</small><b>{sceneTitle[scene]}</b></div>
              {soundClip && scene !== "film" && <button onClick={() => {
                const player = audio.current;
                if (!player) return;
                if (speaking) player.pause();
                else { if (player.ended) player.currentTime = 0; void player.play().catch(() => unavailable(true)); }
              }}>{speaking ? "Ⅱ Pause" : "▶ Play line"}</button>}
              <button className="fn-hot" disabled={!canNext} onClick={next}>{scene === "wrap" && session ? "Next fight · keep seats" : action[scene]} <span>→</span></button>
            </div>
            {mutedMedia && <p className="fn-notice">Playback paused or unavailable. Press play or follow the written lines.</p>}
            {beat.line && (scene === "panel" || (scene === "verdict" && !discussion && !even) || (scene === "wrap" && take.pivot)) &&
              <p className="fn-read"><b>{mode === "I’ll host" ? "Your line" : "Announcer"}</b>{beat.line}</p>}
            <div className="fn-toolrow">
              {beat.turn && <button onClick={() => openReceipt(beat.turn!.shot.id)}>Inspect claim ↗</button>}
              {!checking && (beat.side || scene === "questions") && <Interview ids={episode.record.ids} available={available}
                suggested={promptLine} prefill={take.promoted?.text} aired={beat.line || promptLine} initial={choice} onOpen={pause}
                onAnswer={() => save((t) => t && { ...t, interviews: t.interviews+1 })}
                onAir={(turn) => project({ who: castOf(turn.fighter)?.name ?? "Fighter", question: turn.question, line: turn.answer, status: turn.status })}/>}
              {answer && <button onClick={() => project(undefined)}>Hide answer</button>}
              {take.scene !== take.furthest && <button onClick={() => void jump(take.furthest)}>Return to current cue</button>}
              {(scene === "film" || scene === "hook" || beat.side) && episode.audio && mode !== "Silent" &&
                <button aria-pressed={auto} onClick={() => playThrough(!auto)}>Auto-play {auto ? "on" : "off"}</button>}
              <button aria-pressed={reducedMotion} onClick={() => setReducedMotion(!reducedMotion)}>Reduce motion {reducedMotion ? "on" : "off"}</button>
              <div className="fn-camera"><HostCamera/></div>
            </div>
          </div>
          <aside className="fn-ticket fn-desk" aria-label="Host controls">
            <div className="fn-stub"><span className="fn-over">Host desk　/　{host}</span><span className="fn-perf" aria-hidden="true"/></div>
            {scene === "verdict" && even ? <Challenge episode={episode} even={even} change={callEven}/> :
              scene === "verdict" && discussion ? <DiscussionDesk episode={episode} rows={comparisons}
                review={(id) => { focusOn(id); show("score"); }}
                selected={discussion} select={discuss} test={(id) => { discuss(undefined); callEven([id]); }}/> :
              checking ? <CheckDesk review={checking} take={take} rate={rate} compare={compare} busy={busy}
              dismiss={() => save({ ...take, checkDismissed: true })}/> :
              voting ? <Booth key={scene} take={take} phase={scene} view={view} cast={cast} busy={busy}/> :
              here >= stepOf("panel") ? <After episode={episode} take={take} seconds={seconds} running={running}
                compare={comparisons.length ? () => { pause(); discuss(comparisons[0]); } : undefined}
                spotlight={spotlight} giveFloor={(name) => { pause(); giveFloor(name); }}
                toggle={() => { audio.current?.pause(); run(!running); }} reset={() => { run(false); setSeconds(30); }}
                pivot={(text) => save({ ...take, pivot: text })} scores={() => show("score")} history={history} test={() => { pause(); callEven([]); }}/> :
                <PromptCard episode={episode} take={take} guest={guest} rotate={() => rotate(guestTurn+1)} suggested={promptLine}/>}
            {scene === "questions" && take.scene === take.furthest && challenge && !review &&
              <button className="fn-dark" disabled={busy || !!lost || (!!session && !view)} onClick={present}>Challenge the evidence</button>}
            {view && onMic && !checking && take.scene === take.furthest && <Mic questions={view.questions} rescue={scene === "rescue"}
              picked={take.promoted?.id} promote={promote} busy={busy} moderate={(id,allow) => {
                void send({ type: "moderate", id, allow }).then((response) => {
                  if (!allow && response && take.promoted?.id === id) promote();
                });
              }}/>}
            {view && stage === "floor" && !onMic && <small>{view.questions.filter((q) => !q.rescue).length} questions waiting for cross-examination.</small>}
            {session && scene === "wrap" && <>
              <div className="fn-perforation"/>
              <small>Up next · {following.title}. Keep the same links and points. Votes and questions reset.</small>
              <button className="fn-text" disabled={busy} onClick={() => show("end")}>End show and close phone room</button>
            </>}
          </aside>
        </div>
        <div className="fn-foot">Play money only　/　Audience and panel calls never change the recorded result.</div>
      </>}
      {dialog === "history" && <History data={ledger} onClose={() => show(null)} onClear={() => { clearResults(); setLedger([]); show(null); }}/>}
      {dialog === "invite" && session && <Invite session={session} view={view} info={take?.info ?? waitingData!.info}
        close={() => show(null)} disconnect={() => show("disconnect")}/>}
      {(dialog === "end" || dialog === "disconnect") && <Pop title="Host controls" onClose={() => show(null)}>
        <h2>{dialog === "end" ? "End this show?" : "Close phone room?"}</h2>
        <p>{dialog === "end" ? "This closes phone voting and clears the current take. Saved season scores stay on this browser." :
          "All invitation links stop working. Before the panel reveal, private phone calls must be entered again on this device. Unrevealed audience votes are lost."}</p>
        <button className="fn-dark" disabled={pending} onClick={() => void disconnect(dialog === "end")}>{dialog === "end" ? "End and return to setup" : "Close room and continue"}</button>
        <button className="fn-text" onClick={() => show(null)}>Cancel</button>
      </Pop>}
      {dialog === "receipt" && shot && take && <Pop title="Check the claim" onClose={() => show(fromScores ? "score" : null)}>
        <SourceFile episode={episode} shot={shot} sealed={sealed} selected={chosen} select={focusCitation}
          revealed={here >= stepOf("verdict")}/>
      </Pop>}
      {dialog === "score" && take && here >= stepOf("verdict") && <Pop key={focus ?? "all"} title="The scorecards" wide onClose={() => { focusOn(undefined); show(null); }}>
        <ScoreBook episode={episode} focus={focus} select={focusOn} inspect={(id,source) => openReceipt(id,true,source)}/>
      </Pop>}
    </div>
  </main>;
}
