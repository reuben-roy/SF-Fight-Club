import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useAppState } from "../styles/app-state.js";
import { corners, episode, type Corner } from "./episode.js";
import { Stage } from "./Stage.js";
import replay from "./replay.json";
import { Interview } from "./Interview.js";
import "./show.css";

type AudioMode = "Silent" | "Full cast" | "I’ll host";
export default function Show() {
  const { sound, muted, setMuted } = useAppState();
  const [mode, setMode] = useState<AudioMode>("Silent");
  const [available, setAvailable] = useState(false);
  const [index, setIndex] = useState(0);
  const [pick, setPick] = useState<Corner>();
  const [opening, setOpening] = useState<Corner>();
  const [take, newTake] = useState(0);
  const [speaking, setSpeaking] = useState(false);
  const audio = useRef<HTMLAudioElement>(null);
  const evidence = useRef<HTMLDialogElement>(null);
  const beat = episode[index]!;
  const choosing = beat.scene === "pick" || beat.scene === "decision";
  const canAdvance = !choosing || Boolean(pick);
  const voice = mode !== "Silent" && (mode === "Full cast" || beat.speaker !== "Host");
  const shot = beat.shot && replay.quotes[beat.shot];
  const focus = beat.ask ?? (beat.speaker === "Kanly" ? "kanly" : "pryzmera");
  const originalPick = opening && index > episode.findIndex((b) => b.scene === "pick");
  const afterBell = index >= episode.findIndex((b) => b.scene === "win");

  useEffect(() => {
    const ctrl = new AbortController();
    void fetch("/api/hn-cast", { signal: ctrl.signal })
      .then((r) => r.json())
      .then((data) => setAvailable(data.liveApiAvailable === true))
      .catch(() => {});
    return () => ctrl.abort();
  }, []);

  useEffect(() => {
    const player = audio.current!;
    player.pause();
    player.currentTime = 0;
    if (voice) void player.play().catch(() => setSpeaking(false));
    return () => player.pause();
  }, [index, voice]);

  function advance() {
    if (!canAdvance) return;
    if (beat.scene === "pick") setOpening(pick);
    if (index === episode.length - 1) {
      newTake((n) => n + 1);
      setOpening(undefined);
      setPick(undefined);
    }
    if (mode !== "Silent")
      sound.play(beat.scene === "decision" ? "promotion" : beat.scene === "fight" ? "hit" : "select");
    setIndex((index + 1) % episode.length);
  }
  function back() {
    if (!index) return;
    if (beat.scene === "win" || beat.scene === "decision") setPick(opening);
    setIndex(index - 1);
  }
  useEffect(() => {
    function keydown(e: KeyboardEvent) {
      if (
        e.target instanceof HTMLSelectElement ||
        e.repeat ||
        e.altKey ||
        e.metaKey ||
        e.ctrlKey ||
        document.querySelector("dialog[open]")
      )
        return;
      if (e.key === "ArrowRight" || (e.code === "Space" && !(e.target instanceof HTMLButtonElement))) {
        e.preventDefault();
        advance();
      }
      if (e.key === "ArrowLeft") back();
    }
    window.addEventListener("keydown", keydown);
    return () => window.removeEventListener("keydown", keydown);
  });

  return (
    <main className="show" data-scene={beat.scene} data-speaker={beat.speaker}>
      <header>
        <Link to="/">▰ SF FIGHT CLUB</Link>
        <span>QF 04　/　EDITED REPLAY</span>
        <div className="show-sound">
          <audio
            ref={audio}
            src={"/media/show/voices/" + index + ".mp3"}
            onPlay={() => setSpeaking(true)}
            onPause={() => setSpeaking(false)}
          />
          {voice && (
            <button
              aria-label={speaking ? "Pause voice" : "Play voice"}
              onClick={() => {
                const player = audio.current!;
                if (player.paused) void player.play();
                else player.pause();
              }}
            >
              {speaking ? "Ⅱ" : "▶"}
            </button>
          )}
          <select
            aria-label="Voice mode"
            value={mode}
            onChange={(e) => {
              const m = e.target.value as AudioMode;
              if (muted && m !== "Silent") setMuted(false);
              setMode(m);
            }}
          >
            <option value="Silent">Voices off</option>
            <option>Full cast</option>
            <option>I’ll host</option>
          </select>
        </div>
      </header>
      <Stage index={index} beat={beat} pick={pick} />
      <section className="mic">
        <div aria-live="polite" key={index}>
          <div className="byline">
            {beat.speaker === "Investor" ? "Investor · scripted" : beat.speaker}　/　{beat.label}
            {shot && (
              <button
                className="proof"
                onClick={() => {
                  audio.current?.pause();
                  evidence.current?.showModal();
                }}
              >
                View original ↗
              </button>
            )}
          </div>
          <p>{beat.line}</p>
        </div>
        {choosing && (
          <div className="call">
            {corners.map((name) => (
              <button key={name} aria-pressed={pick === name} onClick={() => setPick(name)}>
                {name}
              </button>
            ))}
          </div>
        )}
      </section>
      <footer>
        <button disabled={!index} onClick={back}>
          ← Back
        </button>
        <span>
          {originalPick ? "Your pick · " + (afterBell ? pick : opening) : "Exhibition"}　/　{index + 1} of{" "}
          {episode.length}
        </span>
        <Interview
          key={take}
          ids={["kanly", "pryzmera"]}
          initial={focus}
          suggested={beat.question}
          aired={beat.line}
          available={available}
          onOpen={() => audio.current?.pause()}
        />
        <button className="advance" disabled={!canAdvance} onClick={advance}>
          {beat.cue} →
        </button>
      </footer>
      <dialog ref={evidence} className="interview" aria-label="Recorded exchange">
        <div className="interview-top">
          <strong>ORIGINAL FIGHT　/　{beat.shot}</strong>
          <button onClick={() => evidence.current?.close()}>Close ×</button>
        </div>
        <blockquote>{shot?.claim}</blockquote>
        <h2>Judge’s note</h2>
        <p>{shot?.note}</p>
      </dialog>
    </main>
  );
}
