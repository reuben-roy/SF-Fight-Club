import { randomBytes } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { networkInterfaces } from "node:os";
import { gzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { z } from "zod";
import {
  assessment, ballot, exhibit, opinion, panel, points, prompt, publicCall, scorecard, seatName, side, stage, type Scorecard,
  type Assessment, type Exhibit, type Opinion, type Review,
  type Ballot, type FloorQuestion, type HostView, type Member, type Phase, type PhoneView, type Prompt, type Room, type Stage,
} from "../src/studio/ballots.js";

const token = () => randomBytes(20).toString("hex");
const voteStage = z.enum(["opening","final"]);
const bout = z.int().nonnegative().default(0);
const command = { key: z.string(), bout };
const phoneAction = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("read") }),
  z.strictObject({ type: z.literal("vote"), bout, stage: voteStage, vote: ballot }),
  z.strictObject({ type: z.literal("rate"), bout, choice: opinion }),
  z.strictObject({ type: z.literal("ask"), bout, text: z.string().trim().min(1).max(220) }),
  z.strictObject({ type: z.literal("upvote"), bout, id: z.string().max(64) }),
]);
const control = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("create"), prompt, address: z.string() }),
  z.strictObject({ type: z.literal("read"), ...command }),
  z.strictObject({ type: z.literal("next"), ...command, prompt }),
  z.strictObject({ type: z.literal("advance"), ...command, stage, winner: side.optional(), grades: scorecard.optional() }),
  z.strictObject({ type: z.literal("cast"), ...command, name: seatName, stage: voteStage, vote: ballot }),
  z.strictObject({ type: z.literal("exhibit"), ...command, item: exhibit }),
  z.strictObject({ type: z.literal("rate"), ...command, name: seatName, choice: opinion }),
  z.strictObject({ type: z.literal("compare"), ...command, model: assessment }),
  z.strictObject({ type: z.literal("moderate"), ...command, id: z.string(), allow: z.boolean() }),
  z.strictObject({ type: z.literal("close"), ...command }),
]);
type Question = Omit<FloorQuestion, "votes"> & { owner: string; likes: Set<string> };

export class Floor {
  readonly audience = token();
  readonly seats: string[] = [];
  private members = new Map<string, Member>();
  private questions = new Map<string, Question>();
  private connected = new Set<string>();
  private submissions = new Map<string, number>();
  private stage: Stage = "waiting";
  private winner?: "A" | "B";
  private grades?: Scorecard;
  private readonly host = token();
  private exhibit?: Exhibit;
  private model?: Assessment;
  private opinions = new Map<string, Opinion>();
  private bout = 0;
  private counted = new Set<string>();
  private night = new Map<string, NonNullable<PhoneView["night"]>>();
  constructor(private info: Prompt) {
    for (const person of panel(info)) {
      const id = person.role === "host" ? this.host : token();
      if (person.role === "guest") this.seats.push(id);
      this.members.set(id, person);
    }
  }
  checkBout(expected: number) {
    if (expected !== this.bout) throw new Error("The room has moved to another fight.");
  }
  next(expected: number, info: Prompt) {
    if (expected === this.bout - 1 && this.stage === "waiting" && JSON.stringify(info) === JSON.stringify(this.info)) return;
    this.checkBout(expected);
    if (this.stage !== "wrap" || info.host !== this.info.host ||
        info.guests.length !== this.info.guests.length || info.guests.some((g,i) => g !== this.info.guests[i]))
      throw new Error("Finish this fight first and keep the same panel.");
    for (const [id,{ name,role }] of this.members) this.members.set(id,{ name,role });
    this.questions.clear();
    this.submissions.clear();
    this.opinions.clear();
    this.connected.clear();
    this.winner = this.grades = this.model = this.exhibit = undefined;
    this.info = info;
    this.stage = "waiting";
    this.bout++;
  }
  join(code: string, name: string) {
    if (code !== this.audience || this.members.size >= 150 || this.stage === "wrap") throw new Error("Room closed or full.");
    name = seatName.parse(name);
    if ([...this.members.values()].some((person) => person.name.toLowerCase() === name.toLowerCase())) {
      throw new Error("That name is taken. Add a surname or a number.");
    }
    const id = token();
    this.members.set(id, { name, role: "audience" });
    return id;
  }
  cast(name: string, phase: Phase, vote: Ballot) {
    const person = [...this.members.values()].find((p) => p.role !== "audience" && p.name === name);
    if (!person || this.stage !== phase || person[phase]) throw new Error("This vote is closed or already locked.");
    if (phase !== "final" && vote.card) throw new Error("Only final ballots accept scorecards.");
    if (phase !== "final" && vote.prediction) throw new Error("Predictions open on the final call.");
    person[phase] = ballot.parse(vote);
  }
  present(item: Exhibit) {
    if (this.stage !== "floor" || this.exhibit) throw new Error("Only one source check per debate.");
    this.exhibit = exhibit.parse(item);
  }
  rate(name: string, choice: Opinion, phone = false) {
    if (this.stage !== "floor" || !this.exhibit || this.model || this.opinions.has(name))
      throw new Error("This source check is closed or already answered.");
    const person = [...this.members.values()].find((p) => p.name === name);
    if (!person || (!phone && person.role === "audience")) throw new Error("Invalid seat.");
    this.opinions.set(name, opinion.parse(choice));
  }
  compare(result: Assessment) {
    if (this.stage !== "floor" || !this.exhibit) throw new Error("No current source check.");
    this.model ??= assessment.parse(result);
  }
  private review(): Review | undefined {
    if (!this.exhibit) return undefined;
    const panel = [...this.members.values()].filter((p) => p.role !== "audience" && this.opinions.has(p.name)).map((p) => p.name);
    const list = [...this.opinions];
    return {
      item: this.exhibit, count: list.length, panel,
      result: this.model && {
        model: this.model,
        judges: list.filter(([name]) => panel.includes(name)).map(([,answer]) => answer).sort(),
        audience: list.filter(([name]) => !panel.includes(name)).map(([,answer]) => answer).sort(),
      },
    };
  }
  advance(next: Stage, winner?: "A" | "B", grades?: Scorecard) {
    const order: readonly Stage[] = stage.options;
    const change = order.indexOf(next) - order.indexOf(this.stage);
    if (next !== "verdict" && (winner || grades)) throw new Error("Keep the verdict sealed until its cue.");
    if (change === 0) return;
    if (change !== 1) throw new Error("Wrong phase.");
    if (next === "final" && this.exhibit && !this.model) throw new Error("Finish the source check first.");
    const phase = this.stage;
    if ((phase === "opening" || phase === "final") &&
        [...this.members.values()].some((p) => p.role !== "audience" && !p[phase])) {
      throw new Error("Record a vote or an explicit pass for each panel seat.");
    }
    if (next === "verdict") {
      if (!winner) throw new Error("Missing verdict.");
      this.grades = grades && scorecard.parse(grades);
      this.winner = winner;
      const fight = JSON.stringify([this.info.title, ...this.info.fighters]);
      if (!this.counted.has(fight)) {
        this.counted.add(fight);
        const host = points(this.members.get(this.host)?.final, winner);
        for (const [id,person] of this.members) {
          if (person.role === "host" || !person.final) continue;
          const previous = this.night.get(id) ?? { played: 0, mine: 0, host: 0 };
          this.night.set(id, { played: previous.played + 1, mine: previous.mine + points(person.final,winner), host: previous.host + host });
        }
      }
    }
    this.stage = next;
  }
  moderate(id: string, allow: boolean) {
    const question = this.questions.get(id);
    if (question && allow) question.approved = true;
    else this.questions.delete(id);
  }
  private visibleQuestions() {
    return [...this.questions.values()].sort((a,b) => b.likes.size - a.likes.size)
      .map(({ likes, owner, ...q }) => ({ ...q, votes: likes.size }));
  }
  read(): HostView {
    const reveal = ["panel", "verdict", "rescue", "wrap"].includes(this.stage);
    const members = [...this.members.values()];
    const crowd = members.filter((p) => p.role === "audience");
    return {
      review: this.review(),
      stage: this.stage, questions: this.visibleQuestions(),
      members: members.map(({ name, role, opening, final }) =>
        reveal ? { name, role, opening, final } : { name, role }),
      seats: [...this.members].filter(([,p]) => p.role !== "audience").map(([id,p]) => ({
        name: p.name, connected: this.connected.has(id), opening: !!p.opening, final: !!p.final,
      })),
      voted: { opening: crowd.filter((p) => p.opening).length, final: crowd.filter((p) => p.final).length },
    };
  }
  phone(id: string, input: unknown): PhoneView {
    const me = this.members.get(id);
    if (!me || me.role === "host") throw new Error("Invalid seat.");
    const action = phoneAction.parse(input);
    if (action.type !== "read") this.checkBout(action.bout);
    this.connected.add(id);
    if (action.type === "vote") {
      if (this.stage !== action.stage || me[action.stage]) throw new Error("Voting is closed or your call is already locked.");
      if (action.vote.card && (me.role === "audience" || action.stage !== "final"))
        throw new Error("Only final panel ballots accept scorecards.");
      if (action.vote.prediction && action.stage !== "final") throw new Error("Predictions open on the final call.");
      me[action.stage] = action.vote;
    } else if (action.type === "rate") {
      this.rate(me.name, action.choice, true);
    } else if (action.type === "ask") {
      if (this.stage !== "floor" && this.stage !== "rescue") throw new Error("Questions are closed.");
      const rescue = this.stage === "rescue";
      const counter = id + ":" + this.stage;
      const count = this.submissions.get(counter) ?? 0;
      if (count >= 2) throw new Error("Two submissions per segment.");
      this.submissions.set(counter, count + 1);
      const key = token();
      this.questions.set(key, { owner: id, text: action.text, id: key, approved: false, rescue, name: me.name, likes: new Set() });
    } else if (action.type === "upvote") {
      const q = this.questions.get(action.id);
      if (!q?.approved || q.owner === id || this.stage !== (q.rescue ? "rescue" : "floor"))
        throw new Error("Voting unavailable.");
      q.likes.add(id);
    }
    const hostCall = this.winner ? this.members.get(this.host)?.final : undefined;
    return {
      bout: this.bout, night: this.night.get(id),
      check: this.stage === "floor" && this.exhibit
        ? { item: this.exhibit, mine: this.opinions.get(me.name), result: this.review()?.result } : undefined,
      prompt: this.info, stage: this.stage, me: { ...me }, winner: this.winner,
      grades: this.winner && me.final?.card ? this.grades : undefined,
      hostCall: publicCall(hostCall),
      questions: this.visibleQuestions().flatMap((q) => {
        const entry = this.questions.get(q.id)!;
        const mine = entry.owner === id;
        return q.approved || mine ? [{ ...q, mine, liked: entry.likes.has(id) }] : [];
      }),
    };
  }
}

export function addresses() {
  return [...new Set(["127.0.0.1", ...Object.values(networkInterfaces()).flatMap((list) =>
    list?.filter((item) => item.family === "IPv4" && !item.internal &&
      /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(item.address)).map((item) => item.address) ?? [])])];
}
const join = z.strictObject({ code: z.string(), name: seatName });
const content = '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>SF Fight Club · Ringside</title><link rel="stylesheet" href="/seat.css"><body><main id="seat"></main><script src="/seat.js"></script></body></html>';
export async function companion(entry = "src/studio/phone.tsx") {
  const bundle = await build({
    absWorkingDir: fileURLToPath(new URL("../", import.meta.url)),
    entryPoints: [entry], metafile: true,
    platform: "browser", format: "iife", target: "es2022", jsx: "automatic", bundle: true,
    minify: true, write: false, outdir: "seat", define: { "process.env.NODE_ENV": '"production"' },
  });
  const privateInput = Object.keys(bundle.metafile.inputs).find((path) => {
    if (/(^|\/)node_modules\//.test(path) && !path.includes("@sf-fight-club/")) return false;
    if (path === "../../packages/schemas/dist/common.js") return false;
    return !/^src\/studio\/(phone\.tsx|ballots\.ts|EvidenceVote\.tsx|CallForm\.tsx|[\w-]+\.css)$/.test(path);
  });
  if (privateInput || bundle.outputFiles.some((file) => /OPENCODE_GO_KEY|\/api\//.test(file.text)))
    throw new Error("Phone bundle contains a private import or host endpoint.");
  const assets: [string,string][] = [["/",content], ...bundle.outputFiles.map((f): [string,string] =>
    [f.path.endsWith(".js") ? "/seat.js" : "/seat.css", f.text])];
  return new Map(assets.map(([path,text]) => [path,{ text, gzip:gzipSync(text) }]));
}

type ReadBody = (request: IncomingMessage) => Promise<unknown>;
type Send = (response: ServerResponse, status: number, value: unknown) => void;

export function rooms(body: ReadBody, send: Send) {
  const sessions = new Map<string, { floor: Floor; stop: () => void }>();
  async function create(info: Prompt, address: string): Promise<Room> {
    if (!addresses().includes(address) || sessions.size >= 4) throw new Error("Select an available network or close a room.");
    const floor = new Floor(info);
    const assets = await companion();
    const key = token();
    let base = "";
    const server = createServer(async (req, res) => {
      res.setHeader("Content-Security-Policy", "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; object-src 'none'");
      res.setHeader("Referrer-Policy","no-referrer");
      res.setHeader("X-Content-Type-Options","nosniff");
      res.setHeader("Cache-Control","no-store");
      if (!base || "http://" + req.headers.host !== base) return send(res,403,{error:"Invalid host."});
      const asset = assets.get(req.url ?? "");
      if (asset && req.method === "GET") {
        const compress = req.headers["accept-encoding"]?.split(",").some((t) => t.trim() === "gzip");
        res.setHeader("Vary","Accept-Encoding");
        if (compress) res.setHeader("Content-Encoding","gzip");
        res.writeHead(200, { "Content-Type": (req.url === "/" ? "text/html" : req.url === "/seat.js" ? "text/javascript" : "text/css") + "; charset=utf-8" });
        res.end(compress ? asset.gzip : asset.text);
        return;
      }
      if (req.method !== "POST" || req.headers.origin !== base) return send(res,404,{error:"Unavailable."});
      try {
        if (req.url === "/join") {
          const {code,name} = join.parse(await body(req));
          return send(res,200,{ id:floor.join(code,name) });
        }
        if (req.url === "/seat") {
          const id = req.headers.authorization?.match(/^Bearer ([0-9a-f]{40})$/)?.[1] ?? "";
          return send(res,200,floor.phone(id,await body(req)));
        }
        return send(res,404,{error:"Unavailable."});
      } catch (e) {
        send(res,400,{error: e instanceof Error && !(e instanceof z.ZodError) ? e.message : "Invalid request."});
      }
    });
    await new Promise<void>((ok, fail) => {
      server.once("error",fail);
      server.listen(0, address, () => { server.removeListener("error",fail); ok(); });
    });
    const bound = server.address();
    if (!bound || typeof bound === "string") { server.close(); throw new Error("Could not open a companion port."); }
    base = "http://" + address + ":" + bound.port;
    function stop() {
      sessions.delete(key);
      clearTimeout(expiry);
      server.close();
      server.closeAllConnections();
    }
    const expiry = setTimeout(stop, 4*60*60*1000);
    expiry.unref();
    sessions.set(key,{floor,stop});
    return { key, bout: 0, guestLinks: floor.seats.map((id) => base + "/#seat=" + id), audienceLink: base + "/#join=" + floor.audience };
  }
  return {
    stop: () => { for (const room of sessions.values()) room.stop(); },
    async handle(raw: unknown) {
      const cmd = control.parse(raw);
      if (cmd.type === "create") return create(cmd.prompt, cmd.address);
      const room = sessions.get(cmd.key);
      if (!room) throw new Error("Room expired. Continue on this screen.");
      if (cmd.type === "next") room.floor.next(cmd.bout,cmd.prompt);
      else room.floor.checkBout(cmd.bout);
      if (cmd.type === "advance") room.floor.advance(cmd.stage,cmd.winner,cmd.grades);
      if (cmd.type === "cast") room.floor.cast(cmd.name,cmd.stage,cmd.vote);
      if (cmd.type === "exhibit") room.floor.present(cmd.item);
      if (cmd.type === "rate") room.floor.rate(cmd.name,cmd.choice);
      if (cmd.type === "compare") room.floor.compare(cmd.model);
      if (cmd.type === "moderate") room.floor.moderate(cmd.id,cmd.allow);
      if (cmd.type === "close") { room.stop(); return { closed:true }; }
      return room.floor.read();
    },
  };
}
