import { useEffect, useRef, useState, type CSSProperties } from "react";
import { drawStage, type TimeOfDay } from "../art/stage.js";
import { useAppState } from "../styles/app-state.js";
import { corners, type Beat, type Corner } from "./episode.js";
import replay from "./replay.json";

function Skyline({ light }: { light: TimeOfDay }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { reducedMotion } = useAppState();
  useEffect(() => {
    const ctx = ref.current?.getContext("2d");
    if (!ctx) return;
    let frame = 0;
    function paint(time: number) {
      drawStage(ctx!, {
        timeOfDay: light,
        cameraX: Math.sin(time / 5500) * 8,
        cameraZoom: 1,
        timeMs: time,
        fog: false,
        reducedMotion,
      });
      if (!reducedMotion) frame = requestAnimationFrame(paint);
    }
    paint(0);
    return () => cancelAnimationFrame(frame);
  }, [light, reducedMotion]);
  return <canvas className="skyline" ref={ref} width="480" height="270" aria-hidden="true" />;
}

function Blueprints({ detail }: { detail: boolean }) {
  return (
    <div className="blueprints" data-detail={detail}>
      <svg viewBox="0 0 720 320" aria-label="Illustrative warehouse floor plan" role="img">
        <defs>
          <pattern id="bay" width="120" height="100" patternUnits="userSpaceOnUse">
            <path d="M2 2H118V98H2Z M2 65H42V98 M44 65H118 M20 2V50H100V2 M35 2V50 M50 2V50 M65 2V50 M80 2V50 M60 65V98 M67 65V98 M74 65V98 M81 65V98 M88 65V98 M95 65V98 M102 65V98 M109 65V98" />
            <circle cx="22" cy="80" r="10" />
            <path d="M0 0L120 100 M0 100L120 0" strokeDasharray="3 2" opacity=".35" />
          </pattern>
        </defs>
        <g fill="none" stroke="currentColor" strokeWidth=".85">
          <rect x="0" y="0" width="720" height="300" fill="url(#bay)" />
          <path d="M0 150H720 M360 0V300" strokeWidth="24" stroke="#113e8b" />
          <path d="M0 138H348V0 M372 0V138H720 M0 162H348V300 M372 300V162H720" strokeWidth="2" />
          <path d="M348 136V111m24 25V111m-24 13h24m-26 2 4-4m20 4 4-4" stroke="#ffe17e" />
        </g>
      </svg>
      <strong>{detail ? "↔  2.4 m" : "PLAN   /   A–07"}</strong>
      <small>Illustration　/　Warehouse floor</small>
    </div>
  );
}

function Clock() {
  const [left, setLeft] = useState(30);
  useEffect(() => {
    const end = Date.now() + 30000;
    const timer = window.setInterval(() => {
      const remaining = Math.max(0, Math.ceil((end - Date.now()) / 1000));
      setLeft(remaining);
      if (!remaining) clearInterval(timer);
    }, 200);
    return () => clearInterval(timer);
  }, []);
  return <span className="seconds">{left}s</span>;
}

export function Stage({ beat, pick, index }: { beat: Beat; pick?: Corner; index: number }) {
  const { scene, round, speaker, label } = beat;
  const light =
    scene === "win"
      ? "sunset"
      : scene === "save"
        ? "day"
        : round === 3
          ? "night"
          : round === 2
            ? "dusk"
            : "sunset";
  const winner = corners.find((name) => name.toLowerCase() === replay.winner);
  const score = scene === "score" || scene === "win";
  const hp = score && round ? replay.rounds[round - 1] : null;
  return (
    <section className="ring" aria-label="Fight stage">
      <Skyline light={light} />
      <div className="duel" key={index}>
        {corners.map((name) => (
          <div key={name} className={"sprite " + name} aria-label={name} role="img" />
        ))}
        {scene === "fight" && (
          <div className="clash" aria-hidden="true">
            <span className="rush" />
            {Array.from({ length: 13 }, (_, i) => (
              <i key={i} style={{ "--i": i } as CSSProperties} />
            ))}
          </div>
        )}
        {scene === "win" && (
          <div className="shower" aria-hidden="true">
            {Array.from({ length: 48 }, (_, i) => (
              <i
                key={i}
                style={{
                  left: ((i * 43) % 100) + "%",
                  animationDelay: ((i * 17) % 49) / 10 + "s",
                  background: ["#ffd45e", "#fff6dd", "#ff5619", "#46c6ff"][i % 4],
                }}
              />
            ))}
          </div>
        )}
        {scene === "drawing" ? (
          <Blueprints detail={label === "Detail 07"} />
        ) : scene === "kanji" ? (
          <div className="lesson">
            <span>{label === "Forest" ? "森" : "木"}</span>
            <small>{label}</small>
          </div>
        ) : scene === "fight" ? (
          <>
            <span className="round-no">ROUND 0{round}</span>
            <div className="shout">{label}</div>
          </>
        ) : scene === "score" ? (
          <div className="poster">
            {label}
            <br />
            <i>Round 0{round}</i>
          </div>
        ) : scene === "win" ? (
          <div className="poster">
            {winner}
            <br />
            <i>WINS BY {replay.outcome === "KO" ? "K.O." : replay.outcome}</i>
          </div>
        ) : scene === "save" ? (
          <div className="poster">
            {label}
            {label === "Save the loser" && <Clock />}
          </div>
        ) : scene === "desk" ? (
          <div className="poster">
            <i>{speaker === "Host" ? "Your take" : "Investor"}</i>
            <br />
            {label}
          </div>
        ) : scene === "decision" ? (
          <div className="poster">
            Stay or
            <br />
            switch?
          </div>
        ) : (
          <div className="poster">
            Kanly <i>vs</i>
            <br />
            Pryzmera
          </div>
        )}
        {hp && (
          <div className="score-bars">
            {corners.map((name, i) => {
              const value = i ? hp.B : hp.A;
              return (
                <div key={name}>
                  <span>
                    {name}　{value} HP
                  </span>
                  <div>
                    <i
                      style={
                        {
                          width: value + "%",
                          "--prior": (replay.rounds[(round ?? 1) - 2]?.[i ? "B" : "A"] ?? 100) + "%",
                        } as CSSProperties
                      }
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
        {scene === "win" && (
          <div className="result-strip">
            {pick === winner ? "You called it" : "Missed call"}　/　{winner} advances to the semifinal
          </div>
        )}
      </div>
    </section>
  );
}
