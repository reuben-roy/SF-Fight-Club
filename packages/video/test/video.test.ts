import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it, vi } from "vitest";

import {
  cardTrackSchema,
  finisherKey,
  MATCH_STATUSES,
  resolveDefaultFinisher,
  resolveRoundCard,
  resolveSealedFinisher,
  sampleCardTrack,
  videoManifestSchema,
  type CardTrack,
  type VideoManifest,
} from "../src/manifest.js";
import {
  createPrevisClip,
  isRoundCardVariant,
  previsCardTrack,
  previsFrameCount,
  renderPrevisFrame,
  resolvePrevisSpec,
} from "../src/previs.js";
import {
  buildFinisherPrompt,
  buildRoundCardPrompt,
  buildRoundCardRequest,
  buildV1Body,
  buildV2Body,
  createH3Client,
  H3Error,
  toConnectorArgs,
} from "../src/h3.js";
import {
  bespokeFinisherFileName,
  buildFinisherRequest,
  createSealedFinisher,
  finisherFallback,
  roundCardFallback,
} from "../src/finishers.js";
import { detectCard, detectionDrift } from "../src/measure.js";

const here = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(here, "../../..");
const MANIFEST_PATH = join(REPO_ROOT, "apps/web/public/media/h3/manifest.json");

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

function track(): CardTrack {
  return [
    { tMs: 0, x: 0, y: 0.3, width: 0.2, height: 0.2, rotateDeg: -8 },
    { tMs: 2000, x: 0.3, y: 0.35, width: 0.3, height: 0.25, rotateDeg: 0 },
    { tMs: 4000, x: 0.35, y: 0.36, width: 0.32, height: 0.27, rotateDeg: 0 },
  ];
}

function manifestFixture(): VideoManifest {
  return {
    version: 1,
    basePath: "/media/h3",
    generatedAt: "2026-12-04T18:00:00.000Z",
    roundCards: [
      {
        id: "round-1",
        src: "/media/h3/round-1.mp4",
        mode: "h3",
        durationMs: 4000,
        width: 1280,
        height: 720,
        cardTrack: track(),
        cardTrackSource: "previs",
        model: "MiniMax-H3",
      },
    ],
    finishers: {
      defaults: {
        ko: {
          outcome: "ko",
          src: "/media/h3/finisher-ko.mp4",
          mode: "h3",
          durationMs: 4000,
          width: 1280,
          height: 720,
        },
      },
      byMatchResult: {
        [finisherKey("m-1", "hash-abc")]: {
          matchId: "m-1",
          resultHash: "hash-abc",
          outcome: "ko",
          clip: {
            outcome: "ko",
            src: "/media/h3/finisher-m1-hashabc-ko.mp4",
            mode: "h3",
            durationMs: 4000,
            width: 1280,
            height: 720,
          },
        },
      },
    },
    fallbacks: {
      roundCard: roundCardFallback("no clip"),
      finisher: finisherFallback("no clip"),
    },
  };
}

type FetchMock = (url: string, init?: RequestInit) => Promise<Response>;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

// ---------------------------------------------------------------------------
// Manifest schema
// ---------------------------------------------------------------------------

describe("videoManifestSchema", () => {
  it("parses a valid manifest", () => {
    const parsed = videoManifestSchema.parse(manifestFixture());
    expect(parsed.roundCards).toHaveLength(1);
    expect(parsed.finishers.byMatchResult[finisherKey("m-1", "hash-abc")]?.outcome).toBe("ko");
  });

  it("rejects a clip src outside /media/h3/", () => {
    const manifest = manifestFixture();
    manifest.roundCards[0]!.src = "/media/other/round-1.mp4";
    expect(videoManifestSchema.safeParse(manifest).success).toBe(false);
  });

  it("rejects unknown fields", () => {
    const manifest = { ...manifestFixture(), surprise: true };
    expect(videoManifestSchema.safeParse(manifest).success).toBe(false);
  });

  it("rejects duplicate round card ids", () => {
    const manifest = manifestFixture();
    manifest.roundCards.push({ ...manifest.roundCards[0]! });
    const result = videoManifestSchema.safeParse(manifest);
    expect(result.success).toBe(false);
    expect(result.error?.issues.some((i) => i.message.includes("duplicate round card"))).toBe(true);
  });

  it("rejects a byMatchResult key that does not match its entry", () => {
    const manifest = manifestFixture();
    const entry = manifest.finishers.byMatchResult[finisherKey("m-1", "hash-abc")]!;
    manifest.finishers.byMatchResult = { "m-1:wrong-hash": entry };
    const result = videoManifestSchema.safeParse(manifest);
    expect(result.success).toBe(false);
    expect(result.error?.issues.some((i) => i.message.includes("byMatchResult key must be"))).toBe(true);
  });

  it("rejects a sealed entry whose clip outcome disagrees", () => {
    const manifest = manifestFixture();
    const key = finisherKey("m-1", "hash-abc");
    manifest.finishers.byMatchResult[key]!.clip.outcome = "decision";
    expect(videoManifestSchema.safeParse(manifest).success).toBe(false);
  });

  it("rejects a cardTrack that runs past the clip duration", () => {
    const manifest = manifestFixture();
    manifest.roundCards[0]!.durationMs = 1000;
    const result = videoManifestSchema.safeParse(manifest);
    expect(result.success).toBe(false);
    expect(result.error?.issues.some((i) => i.message.includes("cardTrack runs past"))).toBe(true);
  });

  it("accepts a manifest with no finisher defaults, keeping fallback metadata", () => {
    const manifest = manifestFixture();
    manifest.finishers.defaults = {};
    const parsed = videoManifestSchema.parse(manifest);
    expect(resolveDefaultFinisher(parsed, "decision")).toEqual({
      ok: false,
      fallback: parsed.fallbacks.finisher,
    });
  });
});

describe("cardTrackSchema", () => {
  it("requires the track to start at tMs 0", () => {
    const bad = track();
    bad[0]!.tMs = 50;
    expect(cardTrackSchema.safeParse(bad).success).toBe(false);
  });

  it("requires strictly increasing tMs", () => {
    const bad = track();
    bad[1]!.tMs = 0;
    expect(cardTrackSchema.safeParse(bad).success).toBe(false);
  });

  it("requires the settled keyframe to be inside the frame", () => {
    const bad = track();
    bad[2]!.x = 0.9;
    expect(cardTrackSchema.safeParse(bad).success).toBe(false);
  });

  it("rejects out-of-range normalized values", () => {
    const bad = track();
    bad[0]!.x = 1.4;
    expect(cardTrackSchema.safeParse(bad).success).toBe(false);
  });

  it("interpolates and clamps", () => {
    const t = track();
    expect(sampleCardTrack(t, -100)).toEqual(t[0]);
    expect(sampleCardTrack(t, 99999)).toEqual(t[2]);
    const mid = sampleCardTrack(t, 1000);
    expect(mid.x).toBeCloseTo(0.15, 5);
    expect(mid.rotateDeg).toBeCloseTo(-4, 5);
  });
});

// ---------------------------------------------------------------------------
// Sealed finisher gating
// ---------------------------------------------------------------------------

describe("resolveSealedFinisher", () => {
  const manifest = manifestFixture();

  it("returns null for every status except complete", () => {
    for (const status of MATCH_STATUSES) {
      if (status === "complete") continue;
      expect(resolveSealedFinisher(manifest, { matchId: "m-1", resultHash: "hash-abc", status })).toBeNull();
    }
  });

  it("returns the clip for a complete match with a matching hash", () => {
    const entry = resolveSealedFinisher(manifest, { matchId: "m-1", resultHash: "hash-abc", status: "complete" });
    expect(entry?.clip.src).toBe("/media/h3/finisher-m1-hashabc-ko.mp4");
  });

  it("returns null for a complete match with a stale or guessed hash", () => {
    expect(resolveSealedFinisher(manifest, { matchId: "m-1", resultHash: "hash-xyz", status: "complete" })).toBeNull();
    expect(resolveSealedFinisher(manifest, { matchId: "m-2", resultHash: "hash-abc", status: "complete" })).toBeNull();
  });

  it("returns null for empty identifiers", () => {
    expect(resolveSealedFinisher(manifest, { matchId: "", resultHash: "hash-abc", status: "complete" })).toBeNull();
    expect(resolveSealedFinisher(manifest, { matchId: "m-1", resultHash: "", status: "complete" })).toBeNull();
  });

  it("does not leak through the default outcome clips", () => {
    // Defaults are reusable templates, not sealed per-match media.
    const parsed = videoManifestSchema.parse(manifest);
    expect(Object.keys(parsed.finishers.byMatchResult)).toEqual([finisherKey("m-1", "hash-abc")]);
  });
});

describe("resolveRoundCard", () => {
  it("resolves a present card and falls back when absent", () => {
    const manifest = manifestFixture();
    expect(resolveRoundCard(manifest, "round-1")).toMatchObject({ ok: true });
    const missing = resolveRoundCard(manifest, "round-3");
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.fallback.strategy).toBe("dom-card");
  });
});

// ---------------------------------------------------------------------------
// Pre-vis
// ---------------------------------------------------------------------------

describe("previs cardTrack", () => {
  const ids = ["round-1", "round-2", "round-3", "sudden-death"] as const;

  it.each(ids)("%s exports a normalized, schema-valid track", (id) => {
    const spec = resolvePrevisSpec(id);
    const t = previsCardTrack(spec);
    expect(t.length).toBeGreaterThan(2);
    expect(cardTrackSchema.safeParse(t).success).toBe(true);

    for (const k of t) {
      expect(k.x).toBeGreaterThanOrEqual(0);
      expect(k.x).toBeLessThanOrEqual(1);
      expect(k.y).toBeGreaterThanOrEqual(0);
      expect(k.y).toBeLessThanOrEqual(1);
      expect(k.width).toBeGreaterThan(0);
      expect(k.width).toBeLessThanOrEqual(1);
      expect(k.height).toBeGreaterThan(0);
      expect(k.height).toBeLessThanOrEqual(1);
      expect(Math.abs(k.rotateDeg)).toBeLessThanOrEqual(180);
    }

    expect(t[0]!.tMs).toBe(0);
    expect(t[t.length - 1]!.tMs).toBe(spec.durationMs);
    for (let i = 1; i < t.length; i += 1) {
      expect(t[i]!.tMs).toBeGreaterThan(t[i - 1]!.tMs);
    }
  });

  it("settles the card inside the frame and roughly square to camera", () => {
    const t = previsCardTrack(resolvePrevisSpec("round-1"));
    const last = t[t.length - 1]!;
    expect(last.x + last.width).toBeLessThanOrEqual(1);
    expect(last.y + last.height).toBeLessThanOrEqual(1);
    expect(Math.abs(last.rotateDeg)).toBeLessThan(1);
    // The settled card must be big enough to carry composited text.
    expect(last.width).toBeGreaterThan(0.15);
    expect(last.height).toBeGreaterThan(0.15);
  });

  it("is deterministic", () => {
    expect(previsCardTrack(resolvePrevisSpec("round-2"))).toEqual(previsCardTrack(resolvePrevisSpec("round-2")));
  });

  it("returns an empty track for finisher variants", () => {
    expect(previsCardTrack(resolvePrevisSpec("ko"))).toEqual([]);
    expect(isRoundCardVariant("ko")).toBe(false);
  });
});

describe("previs rendering", () => {
  it("renders deterministic frames", () => {
    const spec = resolvePrevisSpec("round-1", { width: 320, height: 180, fps: 10, durationMs: 1000 });
    const a = renderPrevisFrame(spec, 500);
    const b = renderPrevisFrame(spec, 500);
    expect(a.length).toBe(320 * 180 * 3);
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
  });

  it("moves over time", () => {
    const spec = resolvePrevisSpec("round-1", { width: 320, height: 180, fps: 10, durationMs: 1000 });
    const early = renderPrevisFrame(spec, 0);
    const late = renderPrevisFrame(spec, 900);
    expect(Buffer.from(early).equals(Buffer.from(late))).toBe(false);
  });

  it("draws a blank high-contrast placard with no baked text", () => {
    // The settled card region must be a flat, bright fill: no glyph pixels.
    const spec = resolvePrevisSpec("round-1", { width: 640, height: 360, fps: 30, durationMs: 4000 });
    const frame = renderPrevisFrame(spec, 3900);
    const k = sampleCardTrack(previsCardTrack(spec), 3900);
    const x0 = Math.round((k.x + k.width * 0.1) * spec.width);
    const x1 = Math.round((k.x + k.width * 0.9) * spec.width);
    const y0 = Math.round((k.y + k.height * 0.15) * spec.height);
    const y1 = Math.round((k.y + k.height * 0.85) * spec.height);
    const seen = new Set<string>();
    for (let y = y0; y < y1; y += 1) {
      for (let x = x0; x < x1; x += 1) {
        const i = (y * spec.width + x) * 3;
        seen.add(`${frame[i]},${frame[i + 1]},${frame[i + 2]}`);
      }
    }
    expect(seen.size).toBeLessThanOrEqual(2);
    const [r, g, b] = [...seen][0]!.split(",").map(Number);
    expect(r! + g! + b!).toBeGreaterThan(600);
  });

  it("reports a frame count consistent with duration and fps", () => {
    const spec = resolvePrevisSpec("ko");
    expect(previsFrameCount(spec)).toBe(120);
    expect(createPrevisClip(spec).frameCount).toBe(120);
  });
});

// ---------------------------------------------------------------------------
// H3 client
// ---------------------------------------------------------------------------

describe("createH3Client", () => {
  const submitRequest = buildRoundCardRequest({
    id: "round-1",
    motionVideoUrl: "https://example.test/previs.mp4",
    motionDurationSeconds: 4,
  });

  it("submits a v2 reference-to-video request", async () => {
    const fetchMock = vi.fn<FetchMock>(async (_url: string, _init?: RequestInit) => jsonResponse({ task_id: "t-1" }));
    const client = createH3Client({ apiKey: "k", fetch: fetchMock as unknown as typeof fetch, sleep: async () => {} });

    const { taskId } = await client.submit(submitRequest);
    expect(taskId).toBe("t-1");

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("https://api.minimax.io/v2/video_generation");
    expect((init as RequestInit).method).toBe("POST");
    expect((init as RequestInit).headers).toMatchObject({ Authorization: "Bearer k" });

    const body = JSON.parse((init as RequestInit).body as string);
    expect(body.model).toBe("MiniMax-H3");
    expect(body.duration).toBe(4);
    expect(body.resolution).toBe("768P");
    expect(body.ratio).toBe("16:9");
    expect(body.content[0]).toMatchObject({ type: "text" });
    expect(body.content[1]).toMatchObject({ type: "video_url", role: "reference_video" });
  });

  it("submits an image-to-video finisher request", async () => {
    const fetchMock = vi.fn<FetchMock>(async (_url: string, _init?: RequestInit) => jsonResponse({ task_id: "t-2" }));
    const client = createH3Client({ apiKey: "k", fetch: fetchMock as unknown as typeof fetch, sleep: async () => {} });
    await client.submit(buildFinisherRequest({ outcome: "ko", seedImageUrl: "https://example.test/seed.png" }));

    const body = JSON.parse((fetchMock.mock.calls[0]![1] as RequestInit).body as string);
    expect(body.ratio).toBe("adaptive");
    expect(body.content[1]).toMatchObject({ type: "image_url", role: "first_frame" });
    expect(body.content.some((c: { role?: string }) => c.role === "reference_video")).toBe(false);
  });

  it("refuses to mix reference video with a first frame", async () => {
    const client = createH3Client({ apiKey: "k", fetch: vi.fn<FetchMock>() as unknown as typeof fetch });
    await expect(
      client.submit({ ...submitRequest, firstFrame: { url: "https://example.test/a.png" } }),
    ).rejects.toThrow(/cannot be mixed/);
  });

  it("validates duration and prompt length before spending a request", async () => {
    const fetchMock = vi.fn<FetchMock>();
    const client = createH3Client({ apiKey: "k", fetch: fetchMock as unknown as typeof fetch });
    await expect(client.submit({ ...submitRequest, duration: 3 })).rejects.toThrow(/4 to 15/);
    await expect(client.submit({ ...submitRequest, prompt: "" })).rejects.toThrow(/1\.\.7000/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("retries a rate-limited submit and then succeeds", async () => {
    const fetchMock = vi
      .fn<FetchMock>()
      .mockResolvedValueOnce(jsonResponse({ type: "error", error: { message: "rate limit" } }, 429))
      .mockResolvedValueOnce(jsonResponse({ task_id: "t-3" }));
    const sleep = vi.fn(async () => {});
    const client = createH3Client({
      apiKey: "k",
      fetch: fetchMock as unknown as typeof fetch,
      sleep,
      retryBaseMs: 10,
    });

    await expect(client.submit(submitRequest)).resolves.toEqual({ taskId: "t-3" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledWith(10);
  });

  it("does not retry a bad request", async () => {
    const fetchMock = vi.fn<FetchMock>(async (_url: string, _init?: RequestInit) => jsonResponse({ type: "error", error: { message: "invalid params" } }, 400));
    const client = createH3Client({ apiKey: "k", fetch: fetchMock as unknown as typeof fetch, sleep: async () => {} });
    await expect(client.submit(submitRequest)).rejects.toBeInstanceOf(H3Error);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("retries network failures", async () => {
    const fetchMock = vi
      .fn<FetchMock>()
      .mockRejectedValueOnce(new Error("ECONNRESET"))
      .mockResolvedValueOnce(jsonResponse({ task_id: "t-4" }));
    const client = createH3Client({
      apiKey: "k",
      fetch: fetchMock as unknown as typeof fetch,
      sleep: async () => {},
      retryBaseMs: 1,
    });
    await expect(client.submit(submitRequest)).resolves.toEqual({ taskId: "t-4" });
  });

  it("queries a v2 task", async () => {
    const fetchMock = vi.fn<FetchMock>(async (_url: string, _init?: RequestInit) =>
      jsonResponse({
        task: {
          id: "t-5",
          status: "succeeded",
          content: { url: "https://cdn.test/out.mp4" },
          resolution: "768P",
          duration: 4,
          ratio: "16:9",
        },
      }),
    );
    const client = createH3Client({ apiKey: "k", fetch: fetchMock as unknown as typeof fetch, sleep: async () => {} });
    const task = await client.query("t-5");
    expect(fetchMock.mock.calls[0]![0]).toBe("https://api.minimax.io/v2/query/video_generation/t-5");
    expect(task).toMatchObject({ id: "t-5", status: "succeeded", videoUrl: "https://cdn.test/out.mp4", duration: 4 });
  });

  it("polls until the task succeeds", async () => {
    const fetchMock = vi
      .fn<FetchMock>()
      .mockResolvedValueOnce(jsonResponse({ task: { id: "t-6", status: "queued" } }))
      .mockResolvedValueOnce(jsonResponse({ task: { id: "t-6", status: "running" } }))
      .mockResolvedValueOnce(
        jsonResponse({ task: { id: "t-6", status: "succeeded", content: { url: "https://cdn.test/out.mp4" } } }),
      );
    const client = createH3Client({ apiKey: "k", fetch: fetchMock as unknown as typeof fetch, sleep: async () => {} });
    const task = await client.waitForVideo("t-6", { pollIntervalMs: 1 });
    expect(task.videoUrl).toBe("https://cdn.test/out.mp4");
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("fails fast on a failed task", async () => {
    const fetchMock = vi.fn<FetchMock>(async (_url: string, _init?: RequestInit) =>
      jsonResponse({ task: { id: "t-7", status: "failed", error: { code: "1026", message: "sensitive content" } } }),
    );
    const client = createH3Client({ apiKey: "k", fetch: fetchMock as unknown as typeof fetch, sleep: async () => {} });
    await expect(client.waitForVideo("t-7", { pollIntervalMs: 1 })).rejects.toThrow(/sensitive content/);
  });

  it("supports the legacy v1 endpoints", async () => {
    const fetchMock = vi
      .fn<FetchMock>()
      .mockResolvedValueOnce(jsonResponse({ task_id: "t-8" }))
      .mockResolvedValueOnce(jsonResponse({ status: "Success", file_id: "f-1" }))
      .mockResolvedValueOnce(jsonResponse({ file: { download_url: "https://cdn.test/v1.mp4" } }));
    const client = createH3Client({
      apiKey: "k",
      apiVersion: "v1",
      fetch: fetchMock as unknown as typeof fetch,
      sleep: async () => {},
    });
    await client.submit(submitRequest);
    expect(fetchMock.mock.calls[0]![0]).toBe("https://api.minimax.io/v1/video_generation");
    const task = await client.query("t-8");
    expect(fetchMock.mock.calls[1]![0]).toBe("https://api.minimax.io/v1/query/video_generation?task_id=t-8");
    expect(task).toMatchObject({ status: "succeeded", videoUrl: "https://cdn.test/v1.mp4" });
  });
});

describe("request builders", () => {
  it("builds connector arguments with flat media fields", () => {
    const args = toConnectorArgs(
      buildRoundCardRequest({ id: "round-2", motionVideoUrl: "https://x.test/a.mp4", motionDurationSeconds: 4 }),
    );
    expect(args).toMatchObject({ model: "MiniMax-H3", duration: 4, resolution: "768P", ratio: "16:9" });
    expect(args.reference_videos).toEqual([
      { url: "https://x.test/a.mp4", duration_seconds: 4, mime_type: "video/mp4" },
    ]);

    const finisher = toConnectorArgs(buildFinisherRequest({ outcome: "decision", seedImageUrl: "https://x.test/s.png" }));
    expect(finisher.reference_type).toBe("first_frame");
    expect(finisher.input_image).toMatchObject({ url: "https://x.test/s.png", mime_type: "image/png" });
  });

  it("rejects a reference video outside 2..15 seconds", () => {
    expect(() =>
      buildRoundCardRequest({ id: "round-1", motionVideoUrl: "https://x.test/a.mp4", motionDurationSeconds: 1 }),
    ).toThrow(/2\.\.15/);
  });

  it("keeps v1 and v2 bodies in sync on the essentials", () => {
    const request = buildRoundCardRequest({
      id: "round-1",
      motionVideoUrl: "https://x.test/a.mp4",
      motionDurationSeconds: 4,
    });
    expect(buildV1Body(request)).toMatchObject({ model: "MiniMax-H3", duration: 4, resolution: "768P" });
    expect(buildV2Body(request)).toMatchObject({ model: "MiniMax-H3", duration: 4, resolution: "768P" });
  });

  it("writes prompts that forbid baked text and stay within the H3 limit", () => {
    for (const id of ["round-1", "round-2", "round-3", "sudden-death"] as const) {
      const prompt = buildRoundCardPrompt(id);
      expect(prompt.length).toBeLessThanOrEqual(7000);
      expect(prompt).toContain("no text, no letters, no numbers");
      expect(prompt).toContain("<Video 1>");
    }
    for (const outcome of ["ko", "decision", "sudden_death"] as const) {
      const prompt = buildFinisherPrompt(outcome);
      expect(prompt.length).toBeLessThanOrEqual(7000);
      expect(prompt.startsWith("I2VA:")).toBe(true);
      expect(prompt).toContain("No text, no captions");
    }
  });
});

// ---------------------------------------------------------------------------
// Finishers
// ---------------------------------------------------------------------------

describe("finishers", () => {
  it("sanitizes bespoke file names and keys them by match + result hash", () => {
    const name = bespokeFinisherFileName("m/1..2", "hash:abc!!", "sudden_death");
    expect(name).toBe("finisher-m12-hashabc-sudden-death.mp4");
    expect(name).not.toContain("/");
  });

  it("refuses a sealed entry whose clip outcome disagrees", () => {
    expect(() =>
      createSealedFinisher({
        matchId: "m-1",
        resultHash: "h",
        outcome: "ko",
        clip: { outcome: "decision", src: "/media/h3/a.mp4", mode: "h3", durationMs: 4000, width: 1280, height: 720 },
      }),
    ).toThrow(/does not match/);
  });

  it("produces a sealed entry that only resolves once complete", () => {
    const entry = createSealedFinisher({
      matchId: "m-9",
      resultHash: "h-9",
      outcome: "sudden_death",
      clip: {
        outcome: "sudden_death",
        src: "/media/h3/finisher-m9-h9-sudden-death.mp4",
        mode: "h3",
        durationMs: 4000,
        width: 1280,
        height: 720,
      },
    });
    const manifest = videoManifestSchema.parse({
      ...manifestFixture(),
      finishers: { defaults: {}, byMatchResult: { [finisherKey("m-9", "h-9")]: entry } },
    });
    expect(resolveSealedFinisher(manifest, { matchId: "m-9", resultHash: "h-9", status: "airing" })).toBeNull();
    expect(resolveSealedFinisher(manifest, { matchId: "m-9", resultHash: "h-9", status: "complete" })).toEqual(entry);
  });
});

// ---------------------------------------------------------------------------
// Card measurement
// ---------------------------------------------------------------------------

function frameWithCard(width: number, height: number, card: { x: number; y: number; w: number; h: number; rotDeg: number }): Uint8Array {
  const frame = new Uint8Array(width * height * 3);
  for (let i = 0; i < width * height; i += 1) {
    frame[i * 3] = 14;
    frame[i * 3 + 1] = 16;
    frame[i * 3 + 2] = 24;
  }
  const cx = (card.x + card.w / 2) * width;
  const cy = (card.y + card.h / 2) * height;
  const r = (card.rotDeg * Math.PI) / 180;
  const hw = (card.w * width) / 2;
  const hh = (card.h * height) / 2;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const dx = x - cx;
      const dy = y - cy;
      // Inverse-rotate into card space.
      const lx = dx * Math.cos(r) + dy * Math.sin(r);
      const ly = -dx * Math.sin(r) + dy * Math.cos(r);
      if (Math.abs(lx) <= hw && Math.abs(ly) <= hh) {
        const i = (y * width + x) * 3;
        frame[i] = 246;
        frame[i + 1] = 241;
        frame[i + 2] = 228;
      }
    }
  }
  return frame;
}

describe("detectCard", () => {
  it("finds an axis-aligned card", () => {
    const detection = detectCard(frameWithCard(320, 180, { x: 0.3, y: 0.3, w: 0.3, h: 0.25, rotDeg: 0 }), 320, 180);
    expect(detection).not.toBeNull();
    // One pixel of rounding tolerance at this frame size.
    const px = 1 / 320;
    const py = 1 / 180;
    expect(Math.abs(detection!.x - 0.3)).toBeLessThanOrEqual(px);
    expect(Math.abs(detection!.y - 0.3)).toBeLessThanOrEqual(py);
    expect(Math.abs(detection!.width - 0.3)).toBeLessThanOrEqual(px);
    expect(Math.abs(detection!.height - 0.25)).toBeLessThanOrEqual(py);
    expect(Math.abs(detection!.rotateDeg)).toBeLessThan(1.5);
    expect(detection!.fill).toBeGreaterThan(0.95);
  });

  it("estimates a rotated card's angle and still bounds it", () => {
    const detection = detectCard(frameWithCard(320, 180, { x: 0.25, y: 0.25, w: 0.4, h: 0.25, rotDeg: 12 }), 320, 180);
    expect(detection).not.toBeNull();
    expect(detection!.rotateDeg).toBeGreaterThan(8);
    expect(detection!.rotateDeg).toBeLessThan(16);
    // A rotated card's bounding box is larger than the card itself.
    expect(detection!.width).toBeGreaterThan(0.4);
  });

  it("returns null when there is no card", () => {
    const dark = new Uint8Array(320 * 180 * 3);
    expect(detectCard(dark, 320, 180)).toBeNull();
  });

  it("rejects a bright but scattered region", () => {
    const frame = new Uint8Array(320 * 180 * 3);
    for (let i = 0; i < frame.length; i += 3) {
      const on = (i / 3) % 3 === 0;
      frame[i] = on ? 240 : 10;
      frame[i + 1] = on ? 240 : 10;
      frame[i + 2] = on ? 240 : 10;
    }
    expect(detectCard(frame, 320, 180)).toBeNull();
  });

  it("measures drift between two detections", () => {
    const a = { x: 0.3, y: 0.3, width: 0.3, height: 0.25, rotateDeg: 0, fill: 1 };
    const b = { ...a, x: 0.35 };
    expect(detectionDrift(a, b)).toBeCloseTo(0.05, 5);
    expect(detectionDrift(a, a)).toBe(0);
  });

  it("measures a dimly lit card below the strict brightness floor", () => {
    const frame = frameWithCard(320, 180, { x: 0.3, y: 0.3, w: 0.3, h: 0.25, rotDeg: 0 });
    for (let i = 0; i < frame.length; i += 3) {
      if (frame[i] === 246) {
        frame[i] = 172;
        frame[i + 1] = 168;
        frame[i + 2] = 160;
      }
    }
    const detection = detectCard(frame, 320, 180);
    expect(detection).not.toBeNull();
    expect(Math.abs(detection!.width - 0.3)).toBeLessThanOrEqual(1 / 320);
  });

  it("measures a card that shades across its face", () => {
    // Bright on the right, dim on the left: hysteresis must still bound the whole card.
    const width = 320;
    const height = 180;
    const frame = frameWithCard(width, height, { x: 0.25, y: 0.3, w: 0.4, h: 0.3, rotDeg: 0 });
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const i = (y * width + x) * 3;
        if (frame[i] !== 246) continue;
        const k = (x - 0.25 * width) / (0.4 * width);
        const level = Math.round(120 + 110 * Math.min(1, Math.max(0, k)));
        frame[i] = level;
        frame[i + 1] = level - 4;
        frame[i + 2] = level - 10;
      }
    }
    const detection = detectCard(frame, width, height);
    expect(detection).not.toBeNull();
    expect(detection!.x).toBeLessThan(0.3);
    expect(detection!.width).toBeGreaterThan(0.36);
  });

  it("does not latch onto a dim region with no bright seed", () => {
    const width = 320;
    const height = 180;
    const frame = new Uint8Array(width * height * 3);
    for (let y = 40; y < 120; y += 1) {
      for (let x = 60; x < 220; x += 1) {
        const i = (y * width + x) * 3;
        frame[i] = 100;
        frame[i + 1] = 98;
        frame[i + 2] = 94;
      }
    }
    expect(detectCard(frame, width, height)).toBeNull();
  });

  it("recovers the pre-vis card on a rendered frame", () => {
    const spec = resolvePrevisSpec("round-1", { width: 640, height: 360, fps: 30, durationMs: 4000 });
    const frame = renderPrevisFrame(spec, 3900);
    const planned = sampleCardTrack(previsCardTrack(spec), 3900);
    const measured = detectCard(frame, spec.width, spec.height);
    expect(measured).not.toBeNull();
    expect(detectionDrift(measured!, { ...planned, fill: 1 })).toBeLessThan(0.06);
  });
});

// ---------------------------------------------------------------------------
// Media file naming
// ---------------------------------------------------------------------------

describe("media file names", () => {
  it("keeps finisher clips clear of round-card clip names", async () => {
    const { clipFileName, posterFileName } = await import("../scripts/lib.js");
    const variants = ["round-1", "round-2", "round-3", "sudden-death", "ko", "decision", "sudden_death"] as const;
    const names = variants.map((v) => clipFileName(v));
    expect(new Set(names).size).toBe(names.length);
    // The finisher must not overwrite the sudden-death round card.
    expect(clipFileName("sudden_death")).not.toBe(clipFileName("sudden-death"));
    expect(clipFileName("sudden-death")).toBe("sudden-death.mp4");
    expect(clipFileName("sudden_death")).toBe("finisher-sudden-death.mp4");

    const posters = (["round-1", "sudden-death", "sudden_death"] as const).map((v) => posterFileName(v));
    expect(new Set(posters).size).toBe(posters.length);
  });
});

// ---------------------------------------------------------------------------
// On-disk manifest
// ---------------------------------------------------------------------------

describe("generated manifest", () => {
  it.runIf(existsSync(MANIFEST_PATH))("parses and points at files that exist", async () => {
    const raw = await readFile(MANIFEST_PATH, "utf8");
    const manifest = videoManifestSchema.parse(JSON.parse(raw));
    expect(manifest.roundCards.length).toBeGreaterThan(0);

    for (const clip of [...manifest.roundCards, ...Object.values(manifest.finishers.defaults)]) {
      const path = join(REPO_ROOT, "apps/web/public", clip.src.replace(/^\//, ""));
      expect(existsSync(path), `missing ${clip.src}`).toBe(true);
      if (clip.posterSrc) {
        expect(existsSync(join(REPO_ROOT, "apps/web/public", clip.posterSrc.replace(/^\//, "")))).toBe(true);
      }
    }
    for (const card of manifest.roundCards) {
      expect(cardTrackSchema.safeParse(card.cardTrack).success).toBe(true);
      // Generated round cards must carry a track measured from the real clip.
      if (card.mode === "h3") expect(card.cardTrackSource).toBe("measured");
    }
  });
});
