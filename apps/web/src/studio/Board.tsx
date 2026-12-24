import { useEffect, useRef, useState, type RefObject } from "react";
import { QRCodeSVG } from "qrcode.react";
import { type Ballot, type Member, type Side, callName, majority, points, questionForCall, signed, sizes, tally } from "./ballots.js";
import { type Episode, type Scene, beatOf, corner, criteria, leadingCriterion, opposite, outcomeText, rounds, score, stepOf, winnerLabel } from "./format.js";
import { Product } from "./Product.js";
import type { Review } from "./ballots.js";
import { Question, Comparison } from "./EvidenceVote.js";
import { Discussion, Experiment } from "./Challenge.js";
import type { CallComparison } from "./audit.js";
import type { CriterionId } from "@sf-fight-club/schemas";
import type { Take } from "./session.js";

export const assets = "/media/studio/";
type Group = ReturnType<typeof tally>;
export interface Picture {
  id: string;
  scene: Scene;
  host: string;
  seconds: number;
  currentGuest: string;
  holdPitch?: boolean;
  spotlight?: string;
  prompt?: string;
  by?: string;
  panel: Member[];
  audience?: Group;
  beatHost?: number;
  pivot?: string;
  qr?: string;
  locked: number;
  seats: number;
  reduced: boolean;
  check?: Pick<Review,"item" | "result">;
  even?: CriterionId[];
  discussion?: CallComparison;
  evidence?: { id: string; title: string; excerpt: string; check: string };
  answer?: { who: string; question: string; line: string; status: string };
}
export function pictureOf(episode: Episode, take: Take, extra: Pick<Picture, "seconds" | "locked" | "reduced" | "currentGuest">): Picture {
  const pickOnly = (vote?: Ballot) => vote && ({ pick: vote.pick, confidence: vote.confidence, reason: "" });
  const afterPanel = stepOf(take.scene) >= stepOf("panel");
  const afterVerdict = stepOf(take.scene) >= stepOf("verdict");
  const crowd = take.people.filter((p) => p.role === "audience");
  const result = episode.record.resolution.winner;
  const hostCall = take.people.find((p) => p.role === "host")?.final;
  const promoted = take.promoted?.approved && (take.scene === "questions" || take.scene === "rescue") ? take.promoted : undefined;
  return {
    id: episode.id, scene: take.scene, host: take.info.host, ...extra,
    panel: afterPanel ? take.people.filter((p) => p.role !== "audience").map((p) => ({
      name: p.name, role: p.role, opening: pickOnly(p.opening), final: pickOnly(p.final),
    })) : [],
    audience: afterPanel ? tally(crowd,"final") : undefined,
    beatHost: afterVerdict ? crowd.filter((m) => m.final && points(m.final,result) > points(hostCall,result)).length : undefined,
    prompt: promoted?.text, by: promoted?.name, seats: take.info.guests.length + 1,
    pivot: take.scene === "wrap" ? take.pivot : undefined,
    qr: (["hook","opening","questions","final","rescue"] as Scene[]).includes(take.scene) ? take.room?.audienceLink : undefined,
  };
}

export function Opening({ video, onEnd, muted, controlled = true }: {
  video: RefObject<HTMLVideoElement | null>; onEnd?: () => void; muted: boolean; controlled?: boolean;
}) {
  return <video ref={video} className="fn-film" aria-label="SF Fight Club opening film" poster={assets + "title.webp"}
    playsInline muted={muted} controls={controlled} preload="auto" onEnded={onEnd}>
    <source src={assets + "opening.mp4"} type="video/mp4"/>
    <source src={assets + "opening.webm"} type="video/webm"/>
    A camera flies past the bridge to a rooftop boxing ring at sunset. SF Fight Club. Two ideas, one winner.
  </video>;
}

export function VS({ episode, mini = false }: { episode: Episode; mini?: boolean }) {
  return <div className={"fn-versus" + (mini ? " is-mini" : "")}>
    <strong>{episode.names[0]}</strong><i>vs</i><strong>{episode.names[1]}</strong>
  </div>;
}

function Pitch({ id, motion, paused }: { id: string; motion: boolean; paused?: boolean }) {
  const player = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<"loading" | "active" | "done">("loading");
  const show = motion && state !== "done";
  useEffect(() => {
    const video = player.current;
    if (!video || !show) return;
    if (paused) { video.pause(); return; }
    let active = true;
    void video.play().catch(() => { if (active) setState("done"); });
    return () => { active = false; video.pause(); };
  }, [paused,show]);
  return <div className="fn-cutaway" data-hold={show}>
    <Product id={id}/>
    {show && <video ref={player} src={assets + "pitch-" + id + ".mp4"} aria-hidden muted playsInline
      data-ready={state === "active"} onPlaying={() => setState("active")} onEnded={() => setState("done")}
      onError={() => setState("done")}/>}
  </div>;
}

function VoteLine({ vote, episode }: { vote: Ballot | undefined; episode: Episode }) {
  return vote ? <b data-side={vote.pick}>{callName(vote.pick, episode.names)}</b> : <b>—</b>;
}
function conclusion(total: Group, episode: Episode) {
  const pick = majority(total);
  return pick === "split" ? "Split panel" : pick === "pass" ? "No deal" : callName(pick,episode.names);
}
function Wall({ episode, picture }: { episode: Episode; picture: Picture }) {
  const { panel, audience } = picture;
  const speaker = panel.find((p) => p.name === picture.spotlight);
  if (speaker) return <div className="fn-spotlight" key={speaker.name}>
    <p className="fn-over">On the mic　/　{speaker.role === "guest" ? "Guest judge" : "Host"}</p>
    <h2 data-long={speaker.name.length > 16}>{speaker.name}</h2>
    <div className="fn-call-change"><VoteLine vote={speaker.opening} episode={episode}/> → <VoteLine vote={speaker.final} episode={episode}/>
      {speaker.final && speaker.final.pick !== "pass" && <span>{sizes[speaker.final.confidence - 1]} · Play money</span>}
    </div>
    <p className="fn-logline">{questionForCall(speaker,episode.names)}</p>
  </div>;
  const total = tally(panel, "final");
  return <div className="fn-wall">
    <div className="fn-over">{panel.length > 1 ? "The panel backs" : "The host’s call"} · {total.switched} changed</div>
    <h2>{conclusion(total,episode)}</h2>
    <div className="fn-scoreline">
      {episode.names.map((name,i) => <span key={name}>{name}　{total[i === 0 ? "A" : "B"]} · S${total.money[i === 0 ? "A" : "B"]}k</span>)}
      <span>Pass　{total.pass}</span>
    </div>
    <div className="fn-votes">
      <div className="fn-over"><span>Panel</span><span>First</span><span>Final</span><span>Check</span></div>
      {panel.map((person) => <div key={person.name}>
        <span>{person.name}</span>
        <VoteLine vote={person.opening} episode={episode}/>
        <VoteLine vote={person.final} episode={episode}/>
        <span>{person.final && person.final.pick !== "pass" ? sizes[person.final.confidence - 1] : "—"}</span>
      </div>)}
    </div>
    {audience && audience.total > 0 && <div className="fn-crowd">Audience　{episode.names[0]} {audience.A}　/　{episode.names[1]} {audience.B}　/　Pass {audience.pass}</div>}
  </div>;
}

function Decision({ episode, picture }: { episode: Episode; picture: Picture }) {
  const { resolution: result, research } = episode.record;
  const lead = leadingCriterion(episode.record);
  const { AB, BA } = result.deltaByOrder;
  const host = picture.panel.find((p) => p.role === "host");
  const scoreHost = points(host?.final, result.winner);
  const guests = picture.panel.filter((p) => p.role === "guest");
  const better = guests.filter((p) => points(p.final,result.winner) > scoreHost).length;
  const winners = [
    guests.length ? better + (better === 1 ? " guest" : " guests") : "",
    picture.audience?.total ? picture.beatHost + (picture.beatHost === 1 ? " viewer" : " viewers") : "",
  ].filter(Boolean);
  const disputed = result.stability !== "stable" || !!research?.flags;
  return <div className="fn-verdict">
    <p className="fn-over">{disputed ? "Review advised" : "Blind verdict"}　/　{winnerLabel(result)}</p>
    <h2 data-side={result.winner}>{episode.names[corner(result.winner)]}</h2>
    <p className="fn-margin">{score(Math.abs(result.delta))} <span>points apart　·　{result.stability} across orders</span></p>
    <div className="fn-order">
      <div><small>{episode.names[0]} shown first</small><b>{outcomeText(AB,episode.names)}</b></div>
      <div><small>{episode.names[1]} shown first</small><b>{outcomeText(BA,episode.names)}</b></div>
    </div>
    <p>Biggest weighted gap　<b>{criteria[lead.criterion]}</b>　{score(lead.scores.A.final)} / {score(lead.scores.B.final)}</p>
    <div className="fn-crowd">{picture.host} {signed(scoreHost)} pts{winners.length ? "　·　" + winners.join(" and ") + " beat the host" : ""}</div>
  </div>;
}

export function Board({ episode, picture, filmRef, onEnd, muted = true }: {
  episode: Episode; picture: Picture; filmRef?: RefObject<HTMLVideoElement | null>; onEnd?: () => void; muted?: boolean;
}) {
  const remote = useRef<HTMLVideoElement>(null);
  const { scene, qr, currentGuest, evidence, answer } = picture;
  const { chapter, side, line, turn, reply, index } = beatOf(episode, scene);
  const result = episode.record.resolution;
  const loser: Side = opposite(result.winner);
  const wrap = scene === "wrap";
  const vote = scene === "opening" || scene === "final";
  const ring = scene === "questions" || scene === "rescue";
  const curtain = scene === "hook" || wrap;
  if (scene === "film") return <div className="fn-board fn-cinema"><Opening video={filmRef ?? remote} muted={muted} controlled={!!filmRef} onEnd={onEnd}/></div>;
  const player = side ? corner(side) : 0;
  const topic = picture.prompt ?? (scene === "rescue" ? episode.rescue : "What would make you walk away?");
  return <section className="fn-board" data-scene={scene} data-backdrop={curtain ? "bay" : chapter ? "ring" : ring ? "floor" : "overhead"}
    data-speaker={side} aria-label="Fight Night stage">
    <div className="fn-bug"><b>SF</b><span>FIGHT CLUB</span></div>
    <div className="fn-broadcast-tag">{episode.audio ? "Exhibition" : "Tower replay"}　/　{episode.title}</div>
    <div key={scene} className="fn-picture">
      {curtain && <div className="fn-story">
        <p className="fn-over">{wrap ? "After the bell　/　" + episode.title : episode.audio ? "Tonight in San Francisco" : "From the Tower"}</p>
        <h2>{wrap ? episode.names[corner(result.winner)] + " wins" : episode.title}</h2>
        <VS episode={episode} mini />
        <p className="fn-logline">{wrap ? picture.pivot ? "Rematch pitch · " + picture.pivot : episode.takeaway : line}</p>
      </div>}
      {side && !turn && <div className="fn-demo">
        <div className="fn-product">
          <span className="fn-over">{side === "A" ? "First" : "Second"} pitch　/　Illustration</span>
          <Pitch id={episode.record.ids[player]} motion={!!episode.audio && !picture.reduced} paused={picture.holdPitch}/>
        </div>
        <div><p className="fn-over">In the {side === "A" ? "red" : "blue"} corner</p>
          <h2>{episode.names[player]}</h2><p>{line}</p></div>
      </div>}
      {vote && <div className="fn-play">
        <p className="fn-over">Beat {picture.host}　/　{scene === "opening" ? "First impressions" : "Last call"}</p>
        <h2>{scene === "opening" ? "Who gets your check?" : "Hold, switch or pass?"}</h2>
        <VS episode={episode}/>
        <p className="fn-logline">{line}</p>
        <div className="fn-crowd">{picture.locked} / {picture.seats} panel calls locked　·　Play money</div>
      </div>}
      {chapter && turn && side && <div className="fn-argument-stage">
        <p className="fn-over">Round 0{index + 1}　/　{rounds[index]}　/　{reply ? "Reply" : "Challenge"}</p>
        <h3>{chapter.title}</h3>
        <div className="fn-speaker"><b>{episode.names[player]}</b><span>{episode.audio ? "Adapted from the fight" : "Recorded headline"}</span></div>
        <blockquote>{line}</blockquote>
        <p className="fn-over">{turn.shot.estimate ? "Estimate" : "Fighter claim"}　/　{turn.shot.evidence.length} cited {turn.shot.evidence.length === 1 ? "excerpt" : "excerpts"}　/　{criteria[turn.shot.criterion]}</p>
      </div>}
      {ring && !picture.check && <div className="fn-mic">
        <p className="fn-over">{scene === "rescue" ? "Save " + episode.names[corner(loser)] : "Cross-examination"}　/　{picture.by ?? currentGuest}</p>
        {scene === "rescue" ? <h2 className="fn-clock" data-red={picture.seconds < 6}>00:{String(picture.seconds).padStart(2,"0")}</h2> : <h2>Take the mic.</h2>}
        <p className="fn-logline" data-long={topic.length > 115}>{topic}</p>
      </div>}
      {scene === "panel" && <Wall episode={episode} picture={picture}/>}
      {scene === "verdict" && (picture.even ? <Experiment episode={episode} even={picture.even}/> :
        picture.discussion ? <Discussion episode={episode} row={picture.discussion}/> : <Decision episode={episode} picture={picture}/>)}
    </div>
    {qr && !picture.check && <div className="fn-audience-code"><QRCodeSVG value={qr} size={120} marginSize={3}/><span>Join the crowd</span></div>}
    {picture.check && <div className="fn-loupe fn-source-poll">
      <p className="fn-over">Challenge the evidence　/　{picture.check.item.evidenceId}</p>
      <Question item={picture.check.item}/>
      {picture.check.result && <Comparison data={picture.check.result}/>}
    </div>}
    {evidence && <div className="fn-loupe">
      <p className="fn-over">Under review　/　{evidence.id}</p><h3>{evidence.title}</h3>
      <p>{evidence.excerpt}</p><small>AI source check · {evidence.check}</small>
    </div>}
    {answer && <div className="fn-loupe"><p className="fn-over">Off the scorecard　/　{answer.who}　/　{answer.status}</p>
      <h3>{answer.question}</h3><p>{answer.line}</p></div>}
  </section>;
}
