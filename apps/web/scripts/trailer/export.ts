import { spawnSync } from "node:child_process";
import { mkdirSync, statSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { captions, cues, transcript } from "../../src/studio/trailer.js";

const root = fileURLToPath(new URL("../../../../", import.meta.url));
const work = resolve(root,".tmp/studio/trailer");
const publicDir = resolve(root,"apps/web/public/media/studio");
mkdirSync(work,{recursive:true});

function subtitles() {
  const time = (seconds: number) => new Date(Math.round(seconds*1000)).toISOString().slice(11,23).replace(".",",");
  const lines = captions.map(({start,end,speaker,text}) => ({
    start, end, line:(speaker ? speaker + "\n" : "") + text,
  }));
  lines.push({ start:54.25, end:56.6, line:"[On screen] Who gets your check?" });
  lines.push({ start:56.7, end:59.9, line:"[Bell rings]\nSF Fight Club" });
  const srt = lines.map(({start,end,line},i) => [i+1,time(start)+" --> "+time(end),line].join("\n")).join("\n\n");
  writeFileSync(resolve(work,"The first dollar.srt"),srt+"\n");
  const words = transcript.map(({speaker,words}) => speaker + "\n" + words);
  writeFileSync(resolve(work,"The first dollar.txt"),["SF FIGHT CLUB   /   THE FIRST DOLLAR",...words,"[On screen] Who gets your check?","[The bell rings.] SF Fight Club. Two ideas, one winner."].join("\n\n")+"\n");
}
subtitles();
if (process.argv.includes("--text-only")) process.exit(0);

function ffmpeg(...args: string[]) {
  const result=spawnSync("ffmpeg",["-nostdin","-hide_banner","-v","error","-y",...args],{cwd:root,stdio:"inherit"});
  if (result.status !== 0) throw new Error("Media processing stopped.");
}

// The music and performances are the original Sound takes. Leave the voice
// channel open through the line endings and bring up the music for the sting.
const sources = cues.flatMap(([clip]) => ["-i",resolve(publicDir,clip+".mp3")]);
const voiceMix = cues.map(([,start],i) =>
  "["+(i+1)+":a]aresample=48000,volume="+(i === 0 ? "1.25" : "1.16")+",adelay="+Math.round(start*1000)+":all=1[v"+i+"]");
const mix = [
  "[0:a]aresample=48000,volume='if(lt(t,53.35),0.53,min(1.22,0.53+(t-53.35)*0.9))':eval=frame[bed]",
  ...voiceMix,
  "[bed]"+cues.map((_,i) => "[v"+i+"]").join("")+"amix=inputs="+(cues.length+1)+
    ":duration=first:normalize=0,alimiter=limit=0.88:level=0:latency=1[out]",
].join(";");
ffmpeg("-i","packages/video/blender/trailer.flac",...sources,"-filter_complex",mix,"-map","[out]",
  "-c:a","pcm_s24le",resolve(work,"mix.wav"));
if (!process.argv.includes("--mix-only")) {
  for(let n=0;n<1440;n++){
    const file = resolve(work,"frame-"+String(n).padStart(4,"0")+".jpg");
    if (statSync(file).size < 1000) throw new Error("Missing frame "+n);
  }
  const frames = ["-framerate","24","-start_number","0","-i",resolve(work,"frame-%04d.jpg"),"-i",resolve(work,"mix.wav"),
    "-t","60","-pix_fmt","yuv420p","-c:v","libx264","-preset","medium","-c:a","aac","-movflags","+faststart"];
  ffmpeg(...frames,"-crf","16","-b:a","192k",resolve(work,"The first dollar.mp4"));
  ffmpeg(...frames,"-vf","scale=1280:720:flags=lanczos","-crf","21","-b:a","144k",resolve(publicDir,"preview.mp4"));
}
