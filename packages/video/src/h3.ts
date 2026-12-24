/**
 * Stage 2 — MiniMax H3 motion-guided pass.
 *
 * HTTP client for the MiniMax video generation API plus the prompt builders for
 * the two pipelines:
 *   - round cards: reference-to-video, pre-vis motion clip as `reference_video`
 *   - finishers:   image-to-video, arena frame as `first_frame`
 *
 * The current H3 contract is v2 (`POST /v2/video_generation`,
 * `GET /v2/query/video_generation/{task_id}`, multimodal `content[]`).
 * The legacy v1 endpoints are still supported via `apiVersion: "v1"`.
 *
 * No credentials are read here: the caller injects the API key.
 */

import type { FinisherOutcome, RoundCardId } from "./manifest.js";

export const H3_MODEL = "MiniMax-H3";
export const H3_DEFAULT_BASE_URL = "https://api.minimax.io";

export type H3ApiVersion = "v2" | "v1";
export type H3TaskStatus = "queued" | "running" | "succeeded" | "failed" | "cancelled";

export interface H3ReferenceVideo {
  url: string;
  /** Whole seconds, rounded up from the real duration. Required by the connector. */
  durationSeconds: number;
  mimeType?: "video/mp4" | "video/quicktime";
}

export interface H3ImageInput {
  url: string;
  mimeType?: "image/jpeg" | "image/png" | "image/webp" | "image/heic" | "image/heif";
}

export interface H3SubmitRequest {
  prompt: string;
  model?: string;
  duration: number;
  resolution: "480P" | "768P" | "2K";
  ratio?: "adaptive" | "21:9" | "16:9" | "4:3" | "1:1" | "3:4" | "9:16";
  /** Reference-to-video: motion reference. Mutually exclusive with `firstFrame`. */
  referenceVideos?: H3ReferenceVideo[];
  /** Image-to-video: opening frame. Mutually exclusive with `referenceVideos`. */
  firstFrame?: H3ImageInput;
  generateAudio?: boolean;
}

export interface H3Task {
  id: string;
  status: H3TaskStatus;
  videoUrl?: string;
  error?: { code: string; message: string };
  resolution?: string;
  duration?: number;
  ratio?: string;
}

export class H3Error extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly body?: unknown,
  ) {
    super(message);
    this.name = "H3Error";
  }
}

export interface H3ClientOptions {
  apiKey: string;
  baseUrl?: string;
  apiVersion?: H3ApiVersion;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  maxRetries?: number;
  retryBaseMs?: number;
}

const RETRYABLE_STATUS = new Set([429, 500, 502, 503, 529]);

const defaultSleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export interface H3Client {
  submit(request: H3SubmitRequest): Promise<{ taskId: string }>;
  query(taskId: string): Promise<H3Task>;
  waitForVideo(taskId: string, opts?: { pollIntervalMs?: number; timeoutMs?: number }): Promise<H3Task>;
}

/** v2 body: multimodal `content[]`. */
export function buildV2Body(request: H3SubmitRequest): Record<string, unknown> {
  const content: Record<string, unknown>[] = [{ type: "text", text: request.prompt }];
  for (const video of request.referenceVideos ?? []) {
    content.push({ type: "video_url", video_url: { url: video.url }, role: "reference_video" });
  }
  if (request.firstFrame) {
    content.push({ type: "image_url", image_url: { url: request.firstFrame.url }, role: "first_frame" });
  }
  const body: Record<string, unknown> = {
    model: request.model ?? H3_MODEL,
    content,
    resolution: request.resolution,
    duration: request.duration,
  };
  if (request.ratio) body.ratio = request.ratio;
  if (request.generateAudio !== undefined) body.generate_audio = request.generateAudio;
  return body;
}

/** Legacy v1 body. */
export function buildV1Body(request: H3SubmitRequest): Record<string, unknown> {
  const body: Record<string, unknown> = {
    model: request.model ?? H3_MODEL,
    prompt: request.prompt,
    duration: request.duration,
    resolution: request.resolution,
  };
  if (request.ratio) body.ratio = request.ratio;
  if (request.firstFrame) body.first_frame_image = request.firstFrame.url;
  if (request.referenceVideos?.[0]) body.reference_video = request.referenceVideos[0].url;
  return body;
}

const V1_STATUS_MAP: Record<string, H3TaskStatus> = {
  Queueing: "queued",
  Preparing: "queued",
  Processing: "running",
  Success: "succeeded",
  Fail: "failed",
};

export function createH3Client(options: H3ClientOptions): H3Client {
  const baseUrl = (options.baseUrl ?? H3_DEFAULT_BASE_URL).replace(/\/+$/, "");
  const version = options.apiVersion ?? "v2";
  const doFetch = options.fetch ?? fetch;
  const sleep = options.sleep ?? defaultSleep;
  const maxRetries = options.maxRetries ?? 3;
  const retryBaseMs = options.retryBaseMs ?? 500;

  async function request(path: string, init: RequestInit): Promise<unknown> {
    let lastError: unknown;
    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      try {
        const response = await doFetch(`${baseUrl}${path}`, {
          ...init,
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${options.apiKey}`,
            ...(init.headers ?? {}),
          },
        });
        const text = await response.text();
        const parsed: unknown = text.length > 0 ? JSON.parse(text) : {};
        if (response.ok) return parsed;
        const error = new H3Error(`MiniMax H3 ${response.status}: ${text}`, response.status, parsed);
        if (!RETRYABLE_STATUS.has(response.status) || attempt === maxRetries) throw error;
        lastError = error;
      } catch (err) {
        // Network-level failures are retryable; H3Error is rethrown above.
        if (err instanceof H3Error) throw err;
        if (attempt === maxRetries) throw err;
        lastError = err;
      }
      await sleep(retryBaseMs * 2 ** attempt);
    }
    throw lastError instanceof Error ? lastError : new Error("MiniMax H3 request failed");
  }

  return {
    async submit(req) {
      if (req.referenceVideos?.length && req.firstFrame) {
        throw new Error("reference-to-video and image-to-video cannot be mixed in one H3 request");
      }
      if (req.duration < 4 || req.duration > 15 || !Number.isInteger(req.duration)) {
        throw new Error("MiniMax-H3 duration must be an integer from 4 to 15 seconds");
      }
      if (req.prompt.length === 0 || req.prompt.length > 7000) {
        throw new Error("MiniMax-H3 prompt must be 1..7000 characters");
      }
      if (version === "v1") {
        const body = await request("/v1/video_generation", {
          method: "POST",
          body: JSON.stringify(buildV1Body(req)),
        });
        const taskId = (body as { task_id?: string }).task_id;
        if (!taskId) throw new H3Error("MiniMax H3 submit returned no task_id", 200, body);
        return { taskId };
      }
      const body = await request("/v2/video_generation", {
        method: "POST",
        body: JSON.stringify(buildV2Body(req)),
      });
      const taskId = (body as { task_id?: string }).task_id;
      if (!taskId) throw new H3Error("MiniMax H3 submit returned no task_id", 200, body);
      return { taskId };
    },

    async query(taskId) {
      if (version === "v1") {
        const body = (await request(`/v1/query/video_generation?task_id=${encodeURIComponent(taskId)}`, {
          method: "GET",
        })) as { status?: string; file_id?: string; error?: { code?: string; message?: string } };
        const status = V1_STATUS_MAP[body.status ?? ""] ?? "running";
        const task: H3Task = { id: taskId, status };
        if (body.error) task.error = { code: body.error.code ?? "unknown", message: body.error.message ?? "" };
        if (body.file_id) {
          const file = (await request(`/v1/files/retrieve?file_id=${encodeURIComponent(body.file_id)}`, {
            method: "GET",
          })) as { file?: { download_url?: string } };
          task.videoUrl = file.file?.download_url;
        }
        return task;
      }
      const body = (await request(`/v2/query/video_generation/${encodeURIComponent(taskId)}`, {
        method: "GET",
      })) as {
        task?: {
          id?: string;
          status?: H3TaskStatus;
          content?: { url?: string };
          error?: { code?: string; message?: string };
          resolution?: string;
          duration?: number;
          ratio?: string;
        };
      };
      const task = body.task;
      if (!task) throw new H3Error("MiniMax H3 query returned no task", 200, body);
      const result: H3Task = { id: task.id ?? taskId, status: task.status ?? "running" };
      if (task.content?.url) result.videoUrl = task.content.url;
      if (task.error) result.error = { code: task.error.code ?? "unknown", message: task.error.message ?? "" };
      if (task.resolution) result.resolution = task.resolution;
      if (task.duration !== undefined) result.duration = task.duration;
      if (task.ratio) result.ratio = task.ratio;
      return result;
    },

    async waitForVideo(taskId, opts) {
      const pollIntervalMs = opts?.pollIntervalMs ?? 30_000;
      const timeoutMs = opts?.timeoutMs ?? 2 * 60 * 60 * 1000;
      const deadline = Date.now() + timeoutMs;
      for (;;) {
        const task = await this.query(taskId);
        if (task.status === "succeeded") {
          if (!task.videoUrl) throw new H3Error("MiniMax H3 task succeeded without a video URL", 200, task);
          return task;
        }
        if (task.status === "failed" || task.status === "cancelled") {
          throw new H3Error(
            `MiniMax H3 task ${task.status}: ${task.error?.message ?? "no error detail"}`,
            200,
            task,
          );
        }
        if (Date.now() > deadline) throw new H3Error("MiniMax H3 poll timed out", 408, task);
        await sleep(pollIntervalMs);
      }
    },
  };
}

// ---------------------------------------------------------------------------
// Connector arguments (live path in a MiniMax Code session)
// ---------------------------------------------------------------------------

/**
 * Arguments for `connector__matrix__submit_video_generation`.
 * The connector takes flat media fields instead of the v2 `content[]` array.
 */
export function toConnectorArgs(request: H3SubmitRequest): Record<string, unknown> {
  const args: Record<string, unknown> = {
    model: request.model ?? H3_MODEL,
    prompt: request.prompt,
    duration: request.duration,
    resolution: request.resolution,
  };
  if (request.ratio) args.ratio = request.ratio;
  if (request.referenceVideos?.length) {
    args.reference_videos = request.referenceVideos.map((video) => ({
      url: video.url,
      duration_seconds: video.durationSeconds,
      mime_type: video.mimeType ?? "video/mp4",
    }));
  }
  if (request.firstFrame) {
    args.input_image = { url: request.firstFrame.url, mime_type: request.firstFrame.mimeType ?? "image/png" };
    args.reference_type = "first_frame";
  }
  return args;
}

// ---------------------------------------------------------------------------
// Prompts
// ---------------------------------------------------------------------------

const NO_TEXT_RULE =
  "The placard stays completely blank for the whole shot: no text, no letters, no numbers, no logos, no sponsor marks, no scribbles, no reflections of lettering.";

/**
 * Full-reference prompt format for reference-to-video: the pre-vis clip supplies
 * motion, the prompt supplies the televised broadcast look.
 */
export function buildRoundCardPrompt(id: RoundCardId): string {
  const beat: Record<RoundCardId, string> = {
    "round-1": "the ring-card model walks in from the left and stops at the centre mark",
    "round-2": "the ring-card model walks in from the right and stops at the centre mark",
    "round-3": "the ring-card model walks in from the left with a slight camera roll that settles level",
    "sudden-death": "the ring-card model strides in fast from the right under a hard spotlight",
  };
  return [
    "subject_definitions:",
    "<Subject 1>: The adult female ring-card model from <Video 1> — a professional boxing ring-card girl in a classic fight-night two-piece ring-card outfit (cropped top and high-waisted shorts) and boots, hair tied back, standing upright, holding a large rectangular placard above her head with both arms raised.",
    "<Subject 2>: The blank placard from <Video 1> — a rigid, flat, bright off-white rectangular board with a thin dark edge, held above her head with both arms fully raised for the entire shot.",
    "<Subject 3>: The boxing arena and crowd from <Video 1> — the ring with its red and white ropes, corner posts and pads, and canvas, and the crowd behind it.",
    "<Video 1>: The supplied pre-vis motion reference. Its camera move, the model's walk-in path and the placard's motion are the motion guide for the target video.",
    "",
    "summary:",
    `[reference generation] A televised boxing ring-card presentation for ${id.replace("-", " ")}. <Video 1> supplies the motion; the target video renders the same choreography as a clean ringside broadcast shot with a real packed fight-night arena, real broadcast lighting and a real adult female ring-card model.`,
    "",
    "retention_analysis:",
    "<Video 1>: partially_preserved — the camera move, the model's walk-in path and the placard's overhead motion are preserved; the flat pre-vis rendering is replaced by a photographed broadcast look.",
    "<Subject 1>: attribute_transfer — the pre-vis figure becomes a realistic adult female ring-card model with the same proportions, path and timing; the raised-arm pose and the two-piece outfit blocks are preserved.",
    `<Subject 2>: fully_preserved — the placard keeps its size, position, flat surface and blank face. ${NO_TEXT_RULE}`,
    "<Subject 3>: attribute_transfer — the pre-vis ring geometry (rope heights, corner posts, canvas line) is kept, while the flat grey crowd shapes become a real packed arena: tiered seating full of spectators, ringside photographers, corner pads in red and blue, and an overhead lighting truss.",
    "",
    "detailed_description:",
    "Clean televised sports broadcast aesthetic, sharp focus, high-contrast arena lighting, realistic skin, fabric and rope textures, no stylisation, no cartoon look.",
    `[Shot 1] Ringside broadcast camera at mat level inside a packed fight-night arena: ${beat[id]}, exactly following the camera path and timing of <Video 1>. <Subject 3> fills the background: tiered seating crowded with spectators in soft focus, a few phone lights and camera flashes in the haze, photographers crouched at ringside, red and blue corner pads, and a lighting truss throwing hard white beams down onto the canvas, where a spotlight pool sits under her feet. No banners, no sponsor boards, no screens and no lettering anywhere in the arena. <Subject 1> carries <Subject 2> above her head with both arms raised from the first frame and never lowers it: the placard stays overhead, level and square to the camera, for the whole shot, while the camera pushes in slowly on her and the board. ${NO_TEXT_RULE} The shot ends with the placard held high, filling the upper centre of frame, completely blank, evenly lit and free of glare, with the crowd still visible behind it.`,
    "",
    "overall_soundscape:",
    "A full arena crowd murmur with a few rising cheers as she walks out, distant air-conditioning hum, boots stepping on canvas, a soft fabric rustle as she squares the placard, and scattered camera shutters. No speech and no bell.",
    "",
    "non_diegetic_music:",
    "N/A",
  ].join("\n");
}

/**
 * Reference-to-video request for one round card: the pre-vis motion clip is the
 * motion reference, the prompt supplies the broadcast look.
 */
export function buildRoundCardRequest(args: {
  id: RoundCardId;
  motionVideoUrl: string;
  /** Real duration of the pre-vis clip, rounded up to whole seconds. */
  motionDurationSeconds: number;
  duration?: number;
  resolution?: "480P" | "768P" | "2K";
  ratio?: "adaptive" | "16:9";
}): H3SubmitRequest {
  if (args.motionDurationSeconds < 2 || args.motionDurationSeconds > 15) {
    throw new Error("reference video must be 2..15 seconds");
  }
  return {
    model: H3_MODEL,
    prompt: buildRoundCardPrompt(args.id),
    duration: args.duration ?? 4,
    resolution: args.resolution ?? "768P",
    ratio: args.ratio ?? "16:9",
    referenceVideos: [{ url: args.motionVideoUrl, durationSeconds: args.motionDurationSeconds, mimeType: "video/mp4" }],
  };
}

/** I2VA prompt format for image-to-video finishers seeded from an arena frame. */
export function buildFinisherPrompt(outcome: FinisherOutcome): string {
  const action: Record<FinisherOutcome, string> = {
    ko: "the red-corner fighter lands one clean finishing blow, the blue-corner fighter staggers back and drops to the canvas, and the red-corner fighter raises both arms",
    decision:
      "the referee steps between the two fighters, takes the red-corner fighter's wrist and raises it high while the blue-corner fighter stands still with head lowered",
    sudden_death:
      "both fighters lunge at once under a strobing spotlight, the red-corner fighter lands the deciding blow, the blue-corner fighter falls to the canvas and the red-corner fighter turns to the crowd",
  };
  const soundscape: Record<FinisherOutcome, string> = {
    ko: "A sharp leather impact, a body hitting canvas, a rope twang, then a swelling crowd roar. No speech.",
    decision: "A referee's firm grip, a canvas creak, then a rising crowd cheer. No speech.",
    sudden_death: "Two fast footwork scuffs, one heavy impact, a body hitting canvas, then a roaring crowd. No speech.",
  };
  return [
    "I2VA:",
    "For the target video, at 0.00 seconds into the target video, <Picture 1> (from [Shot 1]) is fully referenced.",
    "",
    `integrated_multimodal_description: [Shot 1] The pixel-art boxing arena of <Picture 1> stays exactly as it is: the same fighters, ring, ropes, palette and lighting, rendered in the same chunky pixel style. Immediately from the first frame, ${action[outcome]}. The camera holds the arena framing with a slight handheld shake and a slow push in. No text, no captions, no scoreboards, no logos and no lettering appear anywhere in the frame. The shot ends on the result, held and readable.`,
    "",
    `overall_soundscape: ${soundscape[outcome]}`,
    "",
    "non_diegetic_music:",
    "N/A",
  ].join("\n");
}
