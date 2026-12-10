/**
 * The natural voice: a `Speaker` that has the voice worker synthesise lines (ahead of time when asked to
 * `prepare`) and plays the audio with Web Audio. It hands lines to the device voice when the worker fails or
 * when this device turns out too slow.
 */
import { estimateMs, type Speaker } from "../speech/speech";
import type { Tutor } from "../data/tutors";

export type Backend = "webgpu" | "wasm";

export type WorkerIn =
  | { type: "init"; backend: Backend }
  | { type: "say"; id: number; text: string; voice: string }
  | { type: "cancel"; id: number };

export type WorkerOut =
  | { type: "ready"; backend: Backend }
  /** `computeMs`: time spent on this line so far, when the worker measures it. */
  | { type: "chunk"; id: number; pcm: Float32Array; computeMs?: number }
  | { type: "done"; id: number; computeMs: number; audioMs: number }
  | { type: "error"; id?: number; message: string };

export interface WorkerLike {
  postMessage(message: WorkerIn): void;
  onmessage: ((e: { data: WorkerOut }) => void) | null;
}

interface SourceLike {
  buffer: unknown;
  onended: (() => void) | null;
  connect(destination: unknown): unknown;
  start(when?: number): void;
  stop(): void;
}

export interface AudioContextLike {
  currentTime: number;
  destination: unknown;
  createBuffer(channels: number, length: number, sampleRate: number): { copyToChannel(data: Float32Array, channel: number): void };
  createBufferSource(): SourceLike;
  suspend(): Promise<void>;
  resume(): Promise<void>;
}

/** Compute time over audio time above which the device is too slow for the natural voice. */
export const SLOW_RATIO = 1.15;
/** Lines measured before deciding. */
const LINES_TO_JUDGE = 3;
/** Far slower than real time: switch at once, without waiting for three lines. */
const FAST_FAIL_RATIO = 2;
/** Chunks (of 0.32 s) a line needs before its own speed is trusted, and before the very first line starts. */
const JUDGE_CHUNKS = 3;
/** A line done on its own counts for the fast switch only from this much audio (short lines carry start-up time). */
const FAST_FAIL_MIN_AUDIO_MS = 1500;
/** No word from the worker for this long: the line goes to the device voice. */
const STALL_MS = 8000;
/** Longest wait for buffered audio before a line starts anyway. */
const MAX_WAIT_MS = 4000;
/** Longest wait for the models to load before the lesson starts anyway. */
const WARM_MS = 20_000;

interface Line {
  id: number;
  key: string;
  chunks: Float32Array[];
  samples: number;
  /** Worker time spent on this line so far (0 when the worker doesn't say). */
  computeMs: number;
  done: boolean;
  failed: boolean;
  wake?: () => void;
}

export interface NeuralSpeakerOptions {
  worker: WorkerLike;
  audio: AudioContextLike;
  fallback: Speaker;
  onSlow: () => void;
  backend: Backend;
  sampleRate?: number;
}

export type NeuralSpeaker = Speaker & {
  prepare(text: string, tutor: Tutor): void;
  /** Resolves when the models are loaded, when loading failed, or after 20 s, whichever comes first. */
  warm: Promise<void>;
  /** Set by the owner to let go of the worker for good. */
  dispose?(): void;
};

/** Line ids are unique across speakers that share one worker, so a late message never reaches a new line. */
let nextId = 1;

export function createNeuralSpeaker(opts: NeuralSpeakerOptions): NeuralSpeaker {
  const { worker, audio, fallback } = opts;
  const rate = opts.sampleRate ?? 24000;
  const lines = new Map<string, Line>();
  const byId = new Map<number, Line>();
  const playing = new Set<SourceLike>();
  let broken = false;
  let slow = false;
  let stopToken = 0;
  let cursor = 0;
  const judged: { computeMs: number; audioMs: number }[] = [];
  /** Everything measured so far, for how much audio to buffer before a line starts. */
  const measured = { computeMs: 0, audioMs: 0 };

  const keyOf = (text: string, tutor: Tutor) => `${tutor.voice.neural}\u0000${text}`;
  const useFallback = () => broken || slow || speaker.muted;

  function forget(line: Line) {
    lines.delete(line.key);
    byId.delete(line.id);
  }

  function cancelAll() {
    for (const line of byId.values()) {
      if (!line.done && !line.failed) worker.postMessage({ type: "cancel", id: line.id });
      line.failed = true;
      line.wake?.();
    }
    lines.clear();
    byId.clear();
  }

  function request(text: string, tutor: Tutor): Line {
    const key = keyOf(text, tutor);
    const have = lines.get(key);
    if (have) return have;
    const line: Line = { id: nextId++, key, chunks: [], samples: 0, computeMs: 0, done: false, failed: false };
    lines.set(key, line);
    byId.set(line.id, line);
    worker.postMessage({ type: "say", id: line.id, text, voice: tutor.voice.neural });
    return line;
  }

  function markSlow() {
    if (slow) return;
    slow = true;
    opts.onSlow();
  }

  /** This line's own compute time over audio time, once it has enough chunks to tell. */
  function liveRatio(line: Line): number {
    if (line.chunks.length < JUDGE_CHUNKS || !line.computeMs || !line.samples) return 0;
    return line.computeMs / ((line.samples / rate) * 1000);
  }

  function judge(computeMs: number, audioMs: number) {
    if (audioMs >= FAST_FAIL_MIN_AUDIO_MS && computeMs / audioMs > FAST_FAIL_RATIO) return markSlow();
    if (slow || judged.length >= LINES_TO_JUDGE) return;
    judged.push({ computeMs, audioMs });
    if (judged.length < LINES_TO_JUDGE) return;
    const compute = judged.reduce((a, j) => a + j.computeMs, 0);
    const heard = judged.reduce((a, j) => a + j.audioMs, 0);
    if (heard > 0 && compute / heard > SLOW_RATIO) markSlow();
  }

  let warmed!: () => void;
  const warm = new Promise<void>((resolve) => (warmed = resolve));
  setTimeout(() => warmed(), WARM_MS);

  worker.onmessage = ({ data }) => {
    if (data.type === "ready") return warmed();
    if (data.type === "error" && data.id === undefined) {
      broken = true;
      warmed();
      cancelAll();
      return;
    }
    const line = byId.get(data.id!);
    if (!line) return;
    if (data.type === "chunk") {
      line.chunks.push(data.pcm);
      line.samples += data.pcm.length;
      if (data.computeMs !== undefined) line.computeMs = data.computeMs;
      if (liveRatio(line) > FAST_FAIL_RATIO) markSlow();
    } else if (data.type === "done") {
      line.done = true;
      measured.computeMs += data.computeMs;
      measured.audioMs += data.audioMs;
      judge(data.computeMs, data.audioMs);
    } else line.failed = true;
    line.wake?.();
  };
  worker.postMessage({ type: "init", backend: opts.backend });

  function schedule(pcm: Float32Array, onEnd: () => void) {
    const buffer = audio.createBuffer(1, pcm.length, rate);
    buffer.copyToChannel(pcm, 0);
    const src = audio.createBufferSource();
    src.buffer = buffer;
    src.connect(audio.destination);
    src.onended = () => {
      playing.delete(src);
      onEnd();
    };
    cursor = Math.max(cursor, audio.currentTime);
    src.start(cursor);
    cursor += pcm.length / rate;
    playing.add(src);
  }

  /**
   * Seconds of audio to hold back before a line starts. Where the device makes audio slower than it plays
   * (ratio r > 1), a line of d seconds needs about (r − 1)·d buffered to play through without gaps.
   */
  function leadSeconds(text: string, line: Line): number {
    const ratio = Math.max(measured.audioMs ? measured.computeMs / measured.audioMs : 0, liveRatio(line));
    return ratio > 1 ? (ratio - 1) * (estimateMs(text, 1) / 1000) * 1.1 : 0;
  }

  /**
   * Plays a line as its chunks arrive. "handoff": the device turned out too slow before the line started, so the
   * device voice says it instead. The lesson never waits in silence: a worker that goes quiet for 8 s fails the
   * line, and a line waiting for buffered audio starts after 4 s at most.
   */
  async function play(line: Line, text: string): Promise<"played" | "failed" | "stopped" | "handoff"> {
    const token = stopToken;
    let next = 0;
    let open = 0;
    let started = false;
    let waitedEnough = false;
    let stall: ReturnType<typeof setTimeout> | undefined;
    let wait: ReturnType<typeof setTimeout> | undefined;
    return new Promise((resolve) => {
      const finish = (outcome: "played" | "failed" | "stopped" | "handoff") => {
        clearTimeout(stall);
        clearTimeout(wait);
        line.wake = undefined;
        resolve(outcome);
      };
      const watch = () => {
        clearTimeout(stall);
        if (line.done || line.failed) return;
        stall = setTimeout(() => {
          if (line.done || line.failed) return;
          worker.postMessage({ type: "cancel", id: line.id });
          line.failed = true;
          check();
        }, STALL_MS);
      };
      const check = () => {
        if (token !== stopToken) return finish("stopped");
        if (!started) {
          if (slow && !line.done && !line.failed) return finish("handoff");
          const enough = measured.audioMs
            ? line.samples / rate >= leadSeconds(text, line)
            : line.chunks.length >= JUDGE_CHUNKS;
          started = line.done || line.failed || (line.chunks.length > 0 && (enough || waitedEnough));
          if (!started) return;
        }
        while (next < line.chunks.length) {
          open++;
          schedule(line.chunks[next++], () => {
            open--;
            check();
          });
        }
        if (line.failed) return finish(next === 0 ? "failed" : "played");
        if (line.done && open === 0) finish("played");
      };
      line.wake = () => {
        watch();
        check();
      };
      wait = setTimeout(() => {
        waitedEnough = true;
        check();
      }, MAX_WAIT_MS);
      watch();
      check();
    });
  }

  const speaker: NeuralSpeaker = {
    muted: false,
    warm,

    prepare(text, tutor) {
      if (!text.trim() || useFallback()) return;
      request(text, tutor);
    },

    async speak(text, tutor) {
      if (!text.trim()) return;
      if (useFallback()) return fallback.speak(text, tutor);
      const line = request(text, tutor);
      const outcome = await play(line, text);
      forget(line);
      if (outcome === "handoff") worker.postMessage({ type: "cancel", id: line.id });
      if (outcome === "failed" || outcome === "handoff") await fallback.speak(text, tutor);
      if (slow) cancelAll();
    },

    stop() {
      stopToken++;
      cancelAll();
      for (const src of [...playing]) src.stop();
      playing.clear();
      cursor = 0;
      fallback.stop();
    },

    pause() {
      void audio.suspend();
      fallback.pause();
    },

    resume() {
      void audio.resume();
      fallback.resume();
    },
  };
  return speaker;
}
