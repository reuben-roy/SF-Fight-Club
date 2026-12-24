import { useEffect, useRef, useState } from "react";
import { assets } from "./Board.js";
import type { Episode } from "./format.js";

type Billing = Pick<Episode, "title" | "issue" | "names" | "briefs"> & { ids: [string, string] };

async function still(name: string) {
  const image = new Image();
  image.src = assets + name + ".webp";
  await image.decode();
  return image;
}

async function print(canvas: HTMLCanvasElement, billing: Billing) {
  const [sky, first, second] = await Promise.all([
    still("bay"), still("print-" + billing.ids[0]), still("print-" + billing.ids[1]),
    document.fonts.load("italic 800 126px 'Fight Condensed'"),
  ]);
  const c = canvas.getContext("2d");
  if (!c) throw new Error("Canvas unavailable");
  const paper = "#fff1da", red = "#ff7247", blue = "#85d3ff", ink = "#15121e";
  const font = (size: number) => "italic 800 " + size + "px 'Fight Condensed', sans-serif";
  const small = "bold 24px ui-monospace, monospace";
  function text(line: string, x: number, y: number, style: string, color: string, width: number, align: CanvasTextAlign = "left") {
    c!.font = style;
    c!.textAlign = align;
    c!.fillStyle = color;
    c!.fillText(line, x, y, width);
  }
  c.fillStyle = ink;
  c.fillRect(0, 0, 1080, 1350);
  c.drawImage(sky, 0, 0, 1080, 608);
  const shade = c.createLinearGradient(0, 0, 0, 608);
  shade.addColorStop(0, "#110d1a00");
  shade.addColorStop(.33, "#110d1a19");
  shade.addColorStop(.62, "#110d1ad6");
  shade.addColorStop(1, ink);
  c.fillStyle = shade;
  c.fillRect(0, 0, 1080, 608);
  c.save();
  c.translate(53, 38);
  c.transform(1, 0, -.15, 1, 0, 0);
  c.fillStyle = ink;
  c.fillRect(0, 0, 256, 64);
  c.fillStyle = red;
  c.fillRect(0, 0, 64, 64);
  c.restore();
  text("SF", 78, 87, font(47), ink, 50, "center");
  text("FIGHT CLUB", 125, 87, font(47), paper, 161);
  text("TWO IDEAS    /    ONE WINNER", 540, 335, small, paper, 830, "center");
  text(billing.title.toUpperCase(), 535, 463, font(151), paper, 975, "center");
  [first, second].forEach((image,i) => {
    const x = i === 0 ? 48 : 555;
    const accent = i === 0 ? red : blue;
    c.drawImage(image, x, 517, 477, 268);
    c.fillStyle = accent;
    c.fillRect(x, 783, 477, 7);
    text(billing.names[i]!.toUpperCase(), x + 2, 870, font(85), accent, 475);
    let line = "", y = 919;
    const body = "500 30px system-ui, sans-serif";
    c.font = body;
    for (const word of billing.briefs[i]!.split(" ")) {
      const fit = line ? line + " " + word : word;
      if (c.measureText(fit).width > 465) {
        text(line, x, y, body, paper, 470);
        y += 38;
        line = word;
      } else line = fit;
    }
    text(line, x, y, body, paper, 470);
  });
  c.fillStyle = ink;
  c.beginPath();
  c.arc(540, 651, 53, 0, Math.PI * 2);
  c.fill();
  text("VS", 537, 672, font(60), paper, 70, "center");
  c.fillStyle = paper;
  c.fillRect(0, 1061, 1080, 289);
  text("YOU BE THE JUDGE", 48, 1121, small, "#a33717", 480);
  text("SF  /  FIGHT NIGHT", 1032, 1121, small, ink, 430, "right");
  const split = billing.issue.indexOf(". ") + 1;
  text(billing.issue.slice(0, split).toUpperCase(), 45, 1212, font(87), ink, 976);
  text(billing.issue.slice(split).trim().toUpperCase(), 45, 1295, font(87), ink, 976);
}

export function Poster(props: Billing) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [state, set] = useState<"pending" | "done" | "failed">("pending");
  useEffect(() => {
    let active = true;
    void print(canvas.current!,props).then(() => { if (active) set("done"); },() => { if (active) set("failed"); });
    return () => { active = false; };
  },[props.title, props.issue, props.names, props.briefs, props.ids]);
  function save() {
    canvas.current?.toBlob((png) => {
      if (!png) { set("failed"); return; }
      const link = document.createElement("a");
      link.download = "SF Fight Club - " + props.title + ".png";
      link.href = URL.createObjectURL(png);
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    });
  }
  return <>
    {state === "failed" ? <p role="alert">Couldn’t load the artwork. Close this window and try again.</p> :
      <canvas ref={canvas} width="1080" height="1350" role="img" className="fn-print"
        aria-label={props.title + ". " + props.names.join(" versus ") + ". " + props.issue}/>}
    <small>Just the matchup. Private invitations, guest names and results stay off the poster.</small>
    <button className="fn-dark" disabled={state !== "done"} onClick={save}>
      {state === "pending" ? "Preparing artwork…" : "Download PNG · 1080 × 1350"}
    </button>
  </>;
}
