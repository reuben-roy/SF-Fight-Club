import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { chromium } from "@playwright/test";
import { renderToStaticMarkup } from "react-dom/server";
import type { CSSProperties, ReactNode } from "react";
import { Product } from "../../src/studio/Product.js";
import recording from "../../src/studio/episodes/habit.json";
import { captions } from "../../src/studio/trailer.js";

const root = fileURLToPath(new URL("../../../../", import.meta.url));
const work = resolve(root,".tmp/studio");
const boards = process.argv.includes("--boards");
const dir = resolve(work,boards ? "boards" : "trailer");
const paper = recording.film.evidence.find((e) => e.id === "E_device_2")!;
const phrase = "Ableton Live set export";
if (!paper.snippet.includes(phrase) || !recording.film.shots.find((s) => s.id === "r2.v2.A.s2")?.evidence.includes(paper.id))
  throw new Error("The exit argument needs a matching reference.");

const num = (f: number) => String(f).padStart(4,"0");
const half = (x: number) => Math.max(0,Math.min(1,x));
const ease = (x: number) => 1 - Math.pow(1 - half(x),3);
const slide = (f: number, delay = 0, duration = 11): CSSProperties => {
  const p = ease((f-delay+1)/duration);
  return { transform: "translateY(" + (1-p)*105 + "px)", opacity:p };
};
function plate(name: string, frame: number) {
  const folder = name === "frames" ? name : "inserts/" + name;
  const nearest = frame < 26 ? 3 : frame < 74 ? 51 : 96;
  const draft = boards && name !== "frames" && !existsSync(resolve(work,folder,"shot-" + num(frame) + ".png"));
  const file = draft ? "lookdev/" + name + "/shot-" + num(nearest) + ".png" : folder + "/shot-" + num(frame) + ".png";
  return <img className="camera" src={"../" + file} alt=""/>;
}
function head(f: number, kicker: string, title: string, line: string, compact = false) {
  return <div className={"hero" + (compact ? " tight" : "")}>
    <div style={slide(f)}><span className="mono kicker">{kicker}</span></div>
    <h1 style={slide(f,1)}>{title}</h1>
    <h1 style={slide(f,3)}>{line}</h1>
  </div>;
}
const big = (f: number, kicker: string, top: string, bottom = "") =>
  <div className="big">
    <div className="mono" style={slide(f)}>{kicker}</div>
    <h1 style={slide(f,1)}>{top}</h1>
    {bottom && <h1 style={{ ...slide(f,3), color:"var(--accent)" }}>{bottom}</h1>}
  </div>;
const tag = (text:string,f:number) => <div style={{ opacity:ease(f/7), transform:"translateX(" + (-400*(1-ease(f/10))) + "px)" }} className="layer"><div className="strip">{text}</div></div>;

function tracks(f: number) {
  return <div className="save-stack">
    {["SONGS","EDITS","MIX"].map((text,i) => {
      const delay = [0,23,54][i]!;
      const p = ease((f-delay)/12);
      return <div className="track" key={text} style={{opacity:p,background:["#a0deff","#ffd686","#ff8966"][i],
        transform:"translateX(" + ((1-p)*650+Math.cos(f/35+i)*15) + "px)"}}>
        {text}
        <svg viewBox="0 0 460 120">{Array.from({length:74},(_,n) => {
          const level = 6 + 92*Math.abs(Math.sin(i*6+n*.093)*Math.cos(.17*n+.7*i+.007*f));
          return <rect key={n} width="3.8" height={level} x={6.2*n} y={60-level/2} fill="#171524"/>;
        })}</svg>
      </div>;
    })}
  </div>;
}
function exhibit(f: number) {
  const [first,last] = paper.snippet.split(phrase);
  const style = {
    transform: "rotate(" + (-2.9+f*.013) + "deg) translateX(" + 600*(1-ease(f/15)) + "px)",
    opacity: ease(f/12), "--mark":100*ease((f-58)/33) + "%",
  } as CSSProperties;
  return <article className="source" style={style}>
    <div className="mono">Exhibit　/　Product site　/　{paper.retrievedAt.slice(0,10)}</div>
    <p>{first}<mark>{phrase}</mark>{last}</p>
    <div className="mono url">{new URL(paper.url).hostname}　/　{paper.id}</div>
  </article>;
}

function compose(n: number) {
  let bg:ReactNode, title:ReactNode, extra: ReactNode;
  let label = "The first dollar　/　01";
  const red = n < 52 || (n >= 300 && n < 534) || (n >= 948 && n < 1158);
  const ink = n >= 104 && n < 300 || n >= 1158 ? "var(--gold)" : red ? "var(--red)" : "var(--blue)";
  if (n < 104) {
    const f = n % 52;
    bg = <>{plate("frames",red ? n+1 : 68+f)}<div className="veil"/></>;
    title = red ? head(f,"Kanly　/　01","Japanese","lessons.") : head(f,"Device　/　02","A recording","studio.");
  } else if (n < 144) {
    bg = <>{plate("frames",186+Math.floor((n-104)*23/40))}<div className="veil"/></>;
    title = big(n-104,"Two startups","Both free.");
  } else if (n < 204) {
    bg = plate("frames",130+Math.floor((n-144)*56/60));
  } else if (n < 300) {
    bg = plate("dollar",n-203);
    title = tag("The first dollar",n-204);
  } else if (n < 396 || n >= 534 && n < 630) {
    const f = n - (red ? 300 : 534);
    label = "Illustration　/　Adapted pitch";
    bg = plate(red ? "kanly" : "device",f+1);
    title = tag(red ? "Kanly" : "Device",f);
  } else if (n < 744) {
    const f = n - (red ? 396 : 630);
    label = "Illustration　/　Adapted pitch";
    title = red ? f < 75 ? head(f,"Kanly　/　01","Break it","down.",true)
      : head(f-75,"Kanly　/　01","Bring it","back.",true)
      : f < 66 ? head(f,"Device　/　02","Mix it.","Export it.",true)
      : head(f-66,"Device　/　02","No monthly","fee.",true);
    extra = <div className="game" style={{...slide(f),"--pop":ease((f-69)/18),"--seek":Math.min(374,f*3.5)+"px"} as CSSProperties}>
      <div style={{ transform:"rotateY(" + (-21 + f*.14) + "deg) rotateZ(-3deg)" }}><Product id={red ? "kanly" : "device"}/></div></div>;
  } else if (n < 948) {
    const f=n-744;
    label = "Device　/　Adapted argument";
    if (f<48) title=big(f,"Round 02　/　Moat","The exit test.");
    else if (f<147) {
      title=head(f-48,"Device　/　Blue","What you","build.",true);
      extra=tracks(f-48);
    } else title=big(f-147,"Device　/　Blue","Leaving gets","expensive.");
  } else if (n < 1158) {
    const f=n-948;
    label="Kanly　/　Adapted reply";
    if (f < 146) {
      title=head(f,"Kanly　/　Red","You built","an exit.",true);
      extra=exhibit(f);
    } else title=big(f-146,"Kanly　/　Red","How hard is it","to leave?");
  } else if (n < 1206) {
    title=big(n-1158,"Play money　/　Beat the host","Your call.");
  } else if (n < 1302) {
    label="Illustration　/　The first dollar";
    bg=plate("duel",n-1205);
    title=<div className="huge versus" style={slide(n-1206)}><span>Kanly</span>vs<span>Device</span></div>;
  } else if (n < 1360) {
    bg=<>{plate("frames",68+(n-1302))}<div className="veil"/></>;
    title=big(n-1302,"Judge with friends","Who gets","your check?");
  } else bg=plate("frames",209+(n-1360));
  const transition = [52,104,300,534,744,948,1158,1302].find((c) => n >= c-4 && n < c+4);
  const caption = captions.find(({start,end}) => start <= n/24 && n/24 < end);
  const style = { "--accent":ink,"--drift": n%82+"px" } as CSSProperties;
  return <main style={style}>
    {bg || <div className="grid"/>}{n<1360 && <><div className="wash"/>{title}{extra}
      <div className="brand"><b>SF</b>Fight Club</div><div className="mono stamp">{label}</div>
      <div className="caption">{caption?.text}</div>
      {transition && <div className="band" style={{left:(n-transition)*32-4+"%"}}/>}
    </>}
  </main>;
}

mkdirSync(dir,{recursive:true});
const style = readFileSync(new URL("./film.css",import.meta.url),"utf8");
const font = pathToFileURL(resolve(root,"apps/web/public/media/show/barlow-condensed-latin-800-italic.woff2")).href;
const html=resolve(dir,"stage.html");
writeFileSync(html,`<!DOCTYPE html><meta charset="utf-8"><style>@font-face{font-family:Barlow;font-style:italic;font-weight:800;src:url("${font}")} ${style}</style><body></body>`);
const stills = [23,84,127,186,282,359,439,508,610,662,717,768,877,921,1040,1108,1182,1268,1332,1415];
const all = Array.from({length:1440},(_,i)=>i);
const spec=process.argv.indexOf("--frames");
const [from,to] = spec === -1 ? [0,1439] : process.argv[spec+1]!.split(":").map(Number);
const list = boards ? stills : all.slice(from,to!+1);
const browser = await chromium.launch({ headless:true });
try {
  const page=await browser.newPage({viewport:{width:1920,height:1080}});
  await page.goto(pathToFileURL(html).href);
  for(const n of list) {
    const file = resolve(dir,"frame-"+num(n)+".jpg");
    if(!boards && existsSync(file)) continue;
    const markup=renderToStaticMarkup(compose(n));
    await page.evaluate(async (markup) => {
      document.body.innerHTML=markup;
      await Promise.all([document.fonts.ready,...[...document.images].map((i)=>i.decode())]);
      if(!document.fonts.check("italic 800 180px Barlow")) throw new Error("Missing title type");
      const caption=document.querySelector(".caption");
      if(caption && caption.clientWidth>1830) throw new Error("Unsafe caption width");
    }, markup);
    await page.screenshot({ path:file, type:"jpeg", quality:96 });
    if(n%96===0 || boards) console.log("Composited",n);
  }
} finally { await browser.close(); }
