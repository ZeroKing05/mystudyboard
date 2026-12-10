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
  | { type: "chunk"; id: number; pcm: Float32Array }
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

interface Line {
  id: number;
  key: string;
  chunks: Float32Array[];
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

export type NeuralSpeaker = Speaker & { prepare(text: string, tutor: Tutor): void };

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
    const line: Line = { id: nextId++, key, chunks: [], done: false, failed: false };
    lines.set(key, line);
    byId.set(line.id, line);
    worker.postMessage({ type: "say", id: line.id, text, voice: tutor.voice.neural });
    return line;
  }

  function judge(computeMs: number, audioMs: number) {
    if (slow || judged.length >= LINES_TO_JUDGE) return;
    judged.push({ computeMs, audioMs });
    if (judged.length < LINES_TO_JUDGE) return;
    const compute = judged.reduce((a, j) => a + j.computeMs, 0);
    const heard = judged.reduce((a, j) => a + j.audioMs, 0);
    if (heard > 0 && compute / heard > SLOW_RATIO) {
      slow = true;
      opts.onSlow();
    }
  }

  worker.onmessage = ({ data }) => {
    if (data.type === "ready") return;
    if (data.type === "error" && data.id === undefined) {
      broken = true;
      cancelAll();
      return;
    }
    const line = byId.get(data.id!);
    if (!line) return;
    if (data.type === "chunk") line.chunks.push(data.pcm);
    else if (data.type === "done") {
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
  function leadSeconds(text: string): number {
    const ratio = measured.audioMs ? measured.computeMs / measured.audioMs : 0;
    return ratio > 1 ? (ratio - 1) * (estimateMs(text, 1) / 1000) * 1.1 : 0;
  }

  async function play(line: Line, text: string): Promise<"played" | "failed" | "stopped"> {
    const token = stopToken;
    const lead = leadSeconds(text);
    let next = 0;
    let open = 0;
    let started = false;
    return new Promise((resolve) => {
      const check = () => {
        if (token !== stopToken) return resolve("stopped");
        if (!started) {
          const buffered = line.chunks.reduce((a, c) => a + c.length, 0) / rate;
          started = line.done || line.failed || buffered >= lead;
          if (!started) return;
        }
        while (next < line.chunks.length) {
          open++;
          schedule(line.chunks[next++], () => {
            open--;
            check();
          });
        }
        if (line.failed) return resolve(next === 0 ? "failed" : "played");
        if (line.done && open === 0) resolve("played");
      };
      line.wake = check;
      check();
    });
  }

  const speaker: NeuralSpeaker = {
    muted: false,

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
      if (outcome === "failed") await fallback.speak(text, tutor);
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
