import { useEffect, useMemo, useRef, useState } from "react";
import { Board, type Picture } from "./Board.js";
import { lineup } from "./episodes.js";
import { invitationKey, sessionKey } from "./session.js";
import "./studio.css";

type Playback = { kind: "playback"; time: number; playing: boolean; rate: number };
type Message = { kind: "picture"; value: Picture } | { kind: "offline" | "ready" } | Playback;
const channel = (token: string) => new BroadcastChannel("sf-night-screen-" + token);
function playback(video: HTMLVideoElement): Playback {
  return { kind: "playback", time: video.currentTime, playing: !video.paused && !video.ended, rate: video.playbackRate };
}
export function useScreen(picture: Picture | null, video: HTMLVideoElement | null) {
  const [token] = useState(() => {
    const key = "fight-night/display";
    const fresh = crypto.randomUUID();
    try {
      const saved = sessionStorage.getItem(key);
      if (saved) return saved;
      sessionStorage.setItem(key,fresh);
    } catch { /* A fresh screen can still connect. */ }
    return fresh;
  });
  const [error, warn] = useState(false);
  const display = useRef<Window | null>(null);
  const frame = useRef(picture);
  const player = useRef(video);
  const port = useRef<BroadcastChannel | null>(null);
  useEffect(() => {
    if (!("BroadcastChannel" in window)) return;
    const bus = channel(token);
    port.current = bus;
    bus.onmessage = (event: MessageEvent<Message>) => {
      if (event.data.kind !== "ready" || !frame.current) return;
      bus.postMessage({ kind: "picture", value: frame.current });
      if (frame.current.scene === "film" && player.current) bus.postMessage(playback(player.current));
    };
    const leave = () => bus.postMessage({ kind: "offline" });
    window.addEventListener("pagehide", leave);
    return () => { window.removeEventListener("pagehide",leave); leave(); bus.close(); port.current = null; };
  }, [token]);
  useEffect(() => {
    frame.current = picture;
    port.current?.postMessage(picture ? { kind: "picture", value: picture } : { kind: "offline" });
  }, [picture]);
  useEffect(() => {
    player.current = video;
    if (!video) return;
    const sync = () => port.current?.postMessage(playback(video));
    const events = ["timeupdate","seeked","play","pause","ended","ratechange"];
    sync();
    for (const name of events) video.addEventListener(name,sync);
    return () => { for (const name of events) video.removeEventListener(name,sync); };
  }, [video]);
  function open() {
    if (!port.current) { warn(true); return; }
    if (!display.current || display.current.closed) {
      const target = window.open("", "sfDisplay" + token, "popup,width=1280,height=720");
      if (target) {
        // New windows inherit a copy of the opener's tab storage. Remove private
        // room links and draft ballots before loading the audience application.
        target.opener = null;
        try {
          target.sessionStorage.removeItem(invitationKey);
          target.sessionStorage.removeItem(sessionKey);
        } catch { /* Storage is disabled. */ }
        target.location.replace("/studio/screen#" + token);
      }
      display.current = target;
    }
    display.current?.focus();
    warn(!display.current);
  }
  return { open, error };
}

export default function Screen() {
  const [picture, show] = useState<Picture | null>(null);
  const episodes = useMemo(lineup, []);
  const screen = useRef<HTMLDivElement>(null);
  const latest = useRef<Playback | null>(null);
  function sync() {
    const film = screen.current?.querySelector<HTMLVideoElement>("video.fn-film");
    const command = latest.current;
    if (!film || !command || film.readyState < 1) return;
    film.playbackRate = command.rate;
    if (!command.playing) film.pause();
    if (Math.abs(film.currentTime - command.time) > (command.playing ? .25 : .04)) film.currentTime = command.time;
    if (command.playing && film.paused) void film.play().catch(() => {});
  }
  useEffect(() => {
    const token = location.hash.slice(1);
    if (!token || !("BroadcastChannel" in window)) return;
    const bus = channel(token);
    bus.onmessage = ({ data }: MessageEvent<Message>) => {
      if (data.kind === "offline") { latest.current = null; show(null); }
      if (data.kind === "picture") {
        if (data.value.scene !== "film") latest.current = null;
        show(data.value);
      }
      if (data.kind === "playback") { latest.current = data; sync(); }
    };
    bus.postMessage({ kind: "ready" });
    return () => bus.close();
  }, []);
  const episode = episodes.find((e) => e.id === picture?.id);
  return <main ref={screen} className="fn fn-screen" data-reduced={picture?.reduced} onLoadedMetadataCapture={sync} onDoubleClick={() => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void screen.current?.requestFullscreen?.().catch(() => {});
  }}>
    {picture && episode ? <Board picture={picture} episode={episode}/> :
      <div className="fn-standby"><img src="/media/studio/title.webp" alt="SF Fight Club"/><span>Stand by　/　Double click for full screen</span></div>}
  </main>;
}
