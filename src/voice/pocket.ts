/**
 * Pocket TTS Greek on ONNX Runtime: a port of tools/voices/reference_loop.py that runs on any ORT
 * (onnxruntime-web in the browser worker, onnxruntime-node in tests).
 */
import { createTokenizer, type Tokenizer, type TokenizerJson } from "./tokenizer";
import { prepareChunks } from "./text";

export interface Manifest {
  version: string;
  sampleRate: number;
  frameSamples: number;
  latentDim: number;
  eosThreshold: number;
  minFramesBeforeEos: number;
  mimiStepsPerLatent: number;
  tokensPerSecond: number;
  genSecondsPadding: number;
  frameRate: number;
  layers: number;
  stateDtype: "float16";
  mimiState: { name: string; shape: number[] }[];
  files: { name: string; bytes: number; sha256: string }[];
  totalBytes: number;
  voices: { id: string; file: string; frames: number; source: string }[];
}

export interface OrtTensor {
  data: unknown;
  dims: readonly number[];
}

export interface OrtSession {
  run(feeds: Record<string, unknown>): Promise<Record<string, OrtTensor>>;
  release?(): unknown;
}

export interface OrtLike {
  InferenceSession: { create(bytes: Uint8Array, opts?: object): Promise<OrtSession> };
  Tensor: new (type: string, data: unknown, dims: number[]) => unknown;
}

export interface ChunkTrace {
  ids: number[];
  eosFrame: number | null;
  frames: number;
  /** The first three latents, for comparing with the Python loop. */
  firstLatents: number[][];
}

export interface SynthResult {
  pcm: Float32Array;
  computeMs: number;
  chunks: ChunkTrace[];
}

export interface PocketSynth {
  synthesize(text: string, voice: string, onChunk?: (pcm: Float32Array) => void, signal?: AbortSignal):
    Promise<SynthResult>;
  dispose(): void;
}

export interface PocketOptions {
  ort: OrtLike;
  manifest: Manifest;
  /** Pack files by manifest name. */
  files: Map<string, Uint8Array>;
  temperature?: number;
  random?: () => number;
  sessionOptions?: object;
}

const KV_HEADS = 16;
const HEAD_DIM = 64;
const MODEL_DIM = 1024;
const FRAMES_PER_CALLBACK = 4;
const GRAPHS = ["text_conditioner", "latent_input", "flow_lm_main", "flow_net", "mimi_decoder"] as const;

/** IEEE half floats (little-endian) to float32. */
export function halfToFloat(bytes: Uint8Array): Float32Array {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out = new Float32Array(bytes.byteLength / 2);
  for (let i = 0; i < out.length; i++) {
    const h = view.getUint16(i * 2, true);
    const sign = h & 0x8000 ? -1 : 1;
    const exp = (h >> 10) & 0x1f;
    const frac = h & 0x3ff;
    out[i] = exp === 0 ? sign * 2 ** -14 * (frac / 1024)
      : exp === 31 ? (frac ? NaN : sign * Infinity)
      : sign * 2 ** (exp - 15) * (1 + frac / 1024);
  }
  return out;
}

function abortError(): Error {
  return typeof DOMException === "function"
    ? new DOMException("Speech was stopped", "AbortError")
    : Object.assign(new Error("Speech was stopped"), { name: "AbortError" });
}

export async function createPocketSynth(opts: PocketOptions): Promise<PocketSynth> {
  const { ort, manifest: m, files } = opts;
  const temperature = opts.temperature ?? 0.5;
  const random = opts.random ?? Math.random;
  const file = (name: string) => {
    const bytes = files.get(name);
    if (!bytes) throw new Error(`voice pack file missing: ${name}`);
    return bytes;
  };
  const sessions = await Promise.all(GRAPHS.map((g) => ort.InferenceSession.create(file(`${g}.onnx`), opts.sessionOptions)));
  const [textCond, latentIn, lm, flow, mimi] = sessions;
  const tok: Tokenizer = createTokenizer(JSON.parse(new TextDecoder().decode(file("tokenizer.json"))) as TokenizerJson);
  // keep only the small voice states: the caller can then drop the raw model bytes (≈130 MB) it handed in
  const states = new Map(m.voices.map((v) => [v.file, files.get(v.file)]));
  const voices = new Map<string, Float32Array[]>();

  const f32 = (data: Float32Array, dims: number[]) => new ort.Tensor("float32", data, dims);
  const i64 = (data: number[], dims: number[]) => new ort.Tensor("int64", BigInt64Array.from(data.map(BigInt)), dims);
  const ZERO = f32(new Float32Array(1), [1, 1]);
  const ONE = f32(new Float32Array([1]), [1, 1]);

  function voicePast(id: string): Float32Array[] {
    const cached = voices.get(id);
    if (cached) return cached;
    const v = m.voices.find((x) => x.id === id);
    if (!v) throw new Error(`unknown voice ${id}`);
    const bytes = states.get(v.file);
    if (!bytes) throw new Error(`voice pack file missing: ${v.file}`);
    const all = halfToFloat(bytes);
    const perLayer = 2 * v.frames * KV_HEADS * HEAD_DIM;
    const past = Array.from({ length: m.layers }, (_, i) => all.slice(i * perLayer, (i + 1) * perLayer));
    voices.set(id, past);
    return past;
  }

  function gaussian(): number {
    const u = 1 - random();
    const v = random();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }

  async function synthesize(text: string, voice: string, onChunk?: (pcm: Float32Array) => void,
                            signal?: AbortSignal): Promise<SynthResult> {
    const started = performance.now();
    const voiceKv = voicePast(voice);
    const voiceFrames = voiceKv[0].length / (2 * KV_HEADS * HEAD_DIM);
    const run = async (s: OrtSession, feeds: Record<string, unknown>) => {
      if (signal?.aborted) throw abortError();
      const out = await s.run(feeds);
      if (signal?.aborted) throw abortError();
      return out;
    };
    const audio: Float32Array[] = [];
    let pending: Float32Array[] = [];
    const emit = () => {
      if (!pending.length) return;
      const joined = new Float32Array(pending.reduce((n, p) => n + p.length, 0));
      pending.reduce((at, p) => (joined.set(p, at), at + p.length), 0);
      pending = [];
      onChunk?.(joined);
    };
    const traces: ChunkTrace[] = [];
    const sigma = Math.sqrt(temperature);

    for (const chunk of prepareChunks(text, tok)) {
      const ids = tok.encode(chunk.text);
      const emb = (await run(textCond, { tokens: i64(ids, [1, ids.length]) })).embeddings;
      const lmStep = (x: unknown, past: unknown[]) =>
        run(lm, Object.fromEntries([["x", x], ...past.map((p, i) => [`past_${i}`, p])]));
      let past: unknown[] = voiceKv.map((d) => f32(d, [2, 1, voiceFrames, KV_HEADS, HEAD_DIM]));
      let out = await lmStep(emb, past);
      past = Array.from({ length: m.layers }, (_, i) => out[`present_${i}`]);

      const maxGen = Math.ceil((ids.length / m.tokensPerSecond + m.genSecondsPadding) * m.frameRate);
      let latent = new Float32Array(m.latentDim).fill(NaN);
      let eosFrame: number | null = null;
      let frames = 0;
      const firstLatents: number[][] = [];
      let mimiState: Record<string, unknown> = Object.fromEntries(
        m.mimiState.map((s) => [s.name, f32(new Float32Array(s.shape.reduce((a, b) => a * b, 1)), s.shape)]),
      );

      // Mimi decodes FRAMES_PER_CALLBACK latents per call: same audio as frame by frame, fewer state copies
      let batch: Float32Array[] = [];
      let decodedFrames = 0;
      const decodeBatch = async () => {
        if (!batch.length) return;
        const lat = new Float32Array(batch.length * m.latentDim);
        batch.forEach((b, k) => lat.set(b, k * m.latentDim));
        const decoded = await run(mimi, {
          latent: f32(lat, [1, batch.length, m.latentDim]),
          pos: i64([decodedFrames * m.mimiStepsPerLatent], []),
          ...mimiState,
        });
        mimiState = Object.fromEntries(m.mimiState.map((s) => [s.name, decoded[`new_${s.name}`]]));
        const pcm = Float32Array.from(decoded.audio.data as Float32Array);
        if (decodedFrames === 0) {
          const fade = Math.min(Math.floor(m.sampleRate / 200), pcm.length);
          for (let k = 0; k < fade; k++) pcm[k] *= k / (m.sampleRate / 200 - 1);
        }
        decodedFrames += batch.length;
        batch = [];
        audio.push(pcm);
        pending.push(pcm);
        emit();
      };

      for (let step = 0; step < maxGen; step++) {
        const x = (await run(latentIn, { latent: f32(latent, [1, 1, m.latentDim]) })).x;
        out = await lmStep(x, past);
        past = Array.from({ length: m.layers }, (_, i) => out[`present_${i}`]);
        const condAll = out.cond.data as Float32Array;
        const rows = out.cond.dims[0];
        const cond = condAll.slice((rows - 1) * MODEL_DIM, rows * MODEL_DIM);
        const eosAll = out.eos_logit.data as Float32Array;
        const eos = eosAll[eosAll.length - 1];
        const noise = new Float32Array(m.latentDim);
        if (sigma > 0) for (let j = 0; j < noise.length; j++) noise[j] = gaussian() * sigma;
        const vel = (await run(flow, { cond: f32(cond, [1, MODEL_DIM]), s: ZERO, t: ONE, x: f32(noise, [1, m.latentDim]) }))
          .velocity.data as Float32Array;
        const next = new Float32Array(m.latentDim);
        for (let j = 0; j < next.length; j++) next[j] = noise[j] + vel[j];
        if (eos > m.eosThreshold && eosFrame === null && step >= m.minFramesBeforeEos) eosFrame = step;
        if (eosFrame !== null && step >= eosFrame + chunk.framesAfterEos) break;

        batch.push(next);
        if (batch.length === FRAMES_PER_CALLBACK) await decodeBatch();
        if (firstLatents.length < 3) firstLatents.push(Array.from(next));
        frames++;
        latent = next;
      }
      await decodeBatch();
      traces.push({ ids, eosFrame, frames, firstLatents });
    }
    emit();
    const pcm = new Float32Array(audio.reduce((n, p) => n + p.length, 0));
    audio.reduce((at, p) => (pcm.set(p, at), at + p.length), 0);
    return { pcm, computeMs: performance.now() - started, chunks: traces };
  }

  return {
    synthesize,
    dispose() {
      for (const s of sessions) void s.release?.();
      voices.clear();
    },
  };
}
