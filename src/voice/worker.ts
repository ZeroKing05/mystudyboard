/// <reference lib="webworker" />
/**
 * The voice worker: runs Pocket TTS off the main thread. Lines are made one at a time, in the order asked.
 * GitHub Pages can't send COOP/COEP headers, so WASM runs single-threaded; WebGPU is tried first where it exists.
 */
import { createPocketSynth, type OrtLike, type PocketSynth } from "./pocket";
import { createPackStore, PACK_CACHE } from "./pack";
import { ortWasm } from "./ortWasm";
import { speakable } from "./text";
import type { Backend, WorkerIn, WorkerOut } from "./neuralSpeaker";

declare const self: DedicatedWorkerGlobalScope;

type OrtModule = OrtLike & { env: { wasm: { numThreads?: number; wasmBinary?: Uint8Array } } };

const post = (m: WorkerOut, transfer: Transferable[] = []) => self.postMessage(m, transfer);

/**
 * The ONNX Runtime build for a backend, running on the wasm from the voice download (never fetched here, so it
 * never comes down unasked). When WebGPU fails, the plain WASM build takes over.
 */
async function loadOrt(backend: Backend): Promise<OrtModule> {
  const res = await (await caches.open(PACK_CACHE)).match(ortWasm(backend).url);
  if (!res) throw new Error("speech engine not downloaded");
  const binary = new Uint8Array(await res.arrayBuffer());
  const ort = (backend === "webgpu"
    ? await import("onnxruntime-web/webgpu")
    : await import("onnxruntime-web/wasm")) as unknown as OrtModule;
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmBinary = binary;
  return ort;
}

async function start(wanted: Backend): Promise<{ synth: PocketSynth; backend: Backend }> {
  const store = createPackStore(caches, (u) => fetch(u), `${import.meta.env.BASE_URL}voices/`);
  const manifest = await store.manifest();
  const files = await store.files();
  if (!manifest || files.size !== manifest.files.length) throw new Error("voice pack not downloaded");
  const order: Backend[] = wanted === "webgpu" ? ["webgpu", "wasm"] : ["wasm"];
  let last: unknown;
  for (const backend of order) {
    try {
      const ort = await loadOrt(backend);
      const synth = await createPocketSynth({
        ort, manifest, files, sessionOptions: { executionProviders: [backend], graphOptimizationLevel: "all" },
      });
      // the sessions hold their own copy of the models: let go of the raw bytes (≈130 MB)
      files.clear();
      return { synth, backend };
    } catch (e) {
      last = e;
    }
  }
  throw last;
}

let ready: Promise<PocketSynth> | null = null;
let started: Backend | null = null;
let queue: Promise<void> = Promise.resolve();
const queued = new Set<number>();
const cancelled = new Set<number>();
const running = new Map<number, AbortController>();

async function say(id: number, text: string, voice: string) {
  queued.delete(id);
  if (cancelled.delete(id)) return;
  const ctl = new AbortController();
  running.set(id, ctl);
  try {
    const synth = await ready!;
    const t0 = performance.now();
    const r = await synth.synthesize(
      speakable(text),
      voice,
      (pcm) => post({ type: "chunk", id, pcm, computeMs: performance.now() - t0 }, [pcm.buffer]),
      ctl.signal,
    );
    post({ type: "done", id, computeMs: r.computeMs, audioMs: (r.pcm.length / 24000) * 1000 });
  } catch (e) {
    if ((e as Error).name !== "AbortError") post({ type: "error", id, message: String((e as Error).message ?? e) });
  } finally {
    running.delete(id);
  }
}

self.onmessage = (e: MessageEvent<WorkerIn>) => {
  const m = e.data;
  if (m.type === "init") {
    // every screen's speaker sends init; the models load once per visit
    ready ??= start(m.backend).then(({ synth, backend }) => ((started = backend), synth));
    ready.then(
      () => post({ type: "ready", backend: started! }),
      (err) => post({ type: "error", message: String((err as Error)?.message ?? err) }),
    );
  } else if (m.type === "say") {
    queued.add(m.id);
    queue = queue.then(() => say(m.id, m.text, m.voice));
  } else if (m.type === "cancel") {
    const ctl = running.get(m.id);
    if (ctl) ctl.abort();
    else if (queued.has(m.id)) cancelled.add(m.id);
  }
};
