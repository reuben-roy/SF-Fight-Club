import { useEffect, useMemo, useRef, useState } from "react";
import { Board, type Picture } from "./Board.js";
import { lineup } from "./episodes.js";
import "./studio.css";

type Message = { kind: "picture"; value: Picture } | { kind: "offline" | "ready" }
  | { kind: "playback"; time: number; playing: boolean };
const channel = (token: string) => new BroadcastChannel("sf-night-screen-" + token);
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
  const port = useRef<BroadcastChannel | null>(null);
  useEffect(() => {
    if (!("BroadcastChannel" in window)) return;
    const bus = channel(token);
    port.current = bus;
    bus.onmessage = (event: MessageEvent<Message>) => {
      if (event.data.kind === "ready" && frame.current) bus.postMessage({ kind: "picture", value: frame.current });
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
    if (!video) return;
    function sync() { port.current?.postMessage({ kind: "playback", time: video!.currentTime, playing: !video!.paused }); }
    const events = ["timeupdate","seeked","play","pause","ended"];
    for (const name of events) video.addEventListener(name,sync);
    return () => { for (const name of events) video.removeEventListener(name,sync); };
  }, [video]);
  function open() {
    if (!port.current) { warn(true); return; }
    if (!display.current || display.current.closed) {
      display.current = window.open("/studio/screen#" + token, "sfDisplay" + token, "popup,width=1280,height=720");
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
  useEffect(() => {
    const token = location.hash.slice(1);
    if (!token || !("BroadcastChannel" in window)) return;
    const bus = channel(token);
    bus.onmessage = ({ data }: MessageEvent<Message>) => {
      if (data.kind === "offline") show(null);
      if (data.kind === "picture") show(data.value);
      if (data.kind === "playback") {
        const film = screen.current?.querySelector("video");
        if (!film) return;
        if (Math.abs(film.currentTime - data.time) > .25) film.currentTime = data.time;
        if (data.playing && film.paused) void film.play().catch(() => {});
        if (!data.playing) film.pause();
      }
    };
    bus.postMessage({ kind: "ready" });
    return () => bus.close();
  }, []);
  const episode = episodes.find((e) => e.id === picture?.id);
  return <main ref={screen} className="fn fn-screen" data-reduced={picture?.reduced} onDoubleClick={() => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void screen.current?.requestFullscreen?.().catch(() => {});
  }}>
    {picture && episode ? <Board picture={picture} episode={episode}/> :
      <div className="fn-standby"><img src="/media/studio/title.webp" alt="SF Fight Club"/><span>Stand by　/　Double click for full screen</span></div>}
  </main>;
}
