import { describe, it, expect, vi } from "vitest";
import { createNeuralSpeaker, type AudioContextLike, type WorkerLike, type WorkerOut } from "../../src/voice/neuralSpeaker";
import type { Speaker } from "../../src/speech/speech";
import { tutorById } from "../../src/data/tutors";

const athena = tutorById("athena");
const wolfie = tutorById("wolfie");
const tick = () => new Promise((r) => setTimeout(r, 0));

function fakeWorker() {
  const sent: { type: string; id?: number; text?: string; voice?: string; backend?: string }[] = [];
  const w: WorkerLike = { postMessage: (m) => void sent.push(m as (typeof sent)[number]), onmessage: null };
  const emit = (data: WorkerOut) => w.onmessage?.({ data });
  const says = () => sent.filter((m) => m.type === "say");
  return { w, sent, emit, says };
}

function fakeAudio() {
  const sources: { start: number; ended: boolean; stopped: boolean; end(): void; onended: (() => void) | null }[] = [];
  const ctx: AudioContextLike & { suspended: number; resumed: number } = {
    currentTime: 0,
    destination: {},
    suspended: 0,
    resumed: 0,
    createBuffer: (_c, length) => ({ length, copyToChannel() {} }),
    createBufferSource() {
      const s = {
        buffer: null as unknown,
        start: -1,
        ended: false,
        stopped: false,
        onended: null as (() => void) | null,
        connect() {},
        end() {
          if (s.ended) return;
          s.ended = true;
          s.onended?.();
        },
      };
      const node = {
        set buffer(b: unknown) { s.buffer = b; },
        get buffer() { return s.buffer; },
        set onended(f: (() => void) | null) { s.onended = f; },
        get onended() { return s.onended; },
        connect() {},
        start(when = 0) { s.start = when; sources.push(s); },
        stop() { s.stopped = true; s.end(); },
      };
      return node;
    },
    async suspend() { ctx.suspended++; },
    async resume() { ctx.resumed++; },
  };
  const endAll = () => sources.forEach((s) => s.end());
  return { ctx, sources, endAll };
}

function fakeFallback() {
  const spoken: string[] = [];
  const fb: Speaker = {
    muted: false,
    async speak(text) { spoken.push(text); },
    stop() {},
    pause() {},
    resume() {},
  };
  return { fb, spoken };
}

function setup() {
  const worker = fakeWorker();
  const audio = fakeAudio();
  const fallback = fakeFallback();
  const onSlow = vi.fn();
  const sp = createNeuralSpeaker({ worker: worker.w, audio: audio.ctx, fallback: fallback.fb, onSlow, backend: "wasm" });
  return { sp, ...worker, ...audio, ...fallback, onSlow };
}

const pcm = (n = 2400) => new Float32Array(n).fill(0.1);

describe("neural speaker", () => {
  it("starts the worker on the chosen backend", () => {
    const t = setup();
    expect(t.sent[0]).toEqual({ type: "init", backend: "wasm" });
  });

  it("asks the worker for the tutor's voice and resolves after the last chunk has played", async () => {
    const t = setup();
    let finished = false;
    const p = t.sp.speak("Καλημέρα!", athena).then(() => (finished = true));
    await tick();
    const [say] = t.says();
    expect(say).toMatchObject({ text: "Καλημέρα!", voice: "athina" });
    t.emit({ type: "chunk", id: say.id!, pcm: pcm() });
    t.emit({ type: "chunk", id: say.id!, pcm: pcm() });
    t.emit({ type: "done", id: say.id!, computeMs: 50, audioMs: 200 });
    await tick();
    expect(t.sources.map((s) => s.start)).toEqual([0, 0.1]);
    expect(finished).toBe(false);
    t.endAll();
    await p;
    expect(finished).toBe(true);
  });

  it("sends one say for a line that was prepared and then spoken", async () => {
    const t = setup();
    t.sp.prepare("Η νιτροποίηση.", athena);
    const p = t.sp.speak("Η νιτροποίηση.", athena);
    await tick();
    expect(t.says()).toHaveLength(1);
    const id = t.says()[0].id!;
    t.emit({ type: "chunk", id, pcm: pcm() });
    t.emit({ type: "done", id, computeMs: 10, audioMs: 100 });
    await tick();
    t.endAll();
    await p;
  });

  it("uses Wolfie's male voice for Wolfie", async () => {
    const t = setup();
    t.sp.prepare("Έχω μια ερώτηση για σένα.", wolfie);
    expect(t.says()[0].voice).toBe("nikos");
  });

  it("stop cancels every pending line, resolves the open speak and ignores late chunks", async () => {
    const t = setup();
    t.sp.prepare("Δεύτερη.", athena);
    const p = t.sp.speak("Πρώτη.", athena);
    await tick();
    const ids = t.says().map((s) => s.id!);
    t.emit({ type: "chunk", id: ids[1], pcm: pcm() });
    await tick();
    t.sp.stop();
    await p;
    expect(t.sent.filter((m) => m.type === "cancel").map((m) => m.id).sort()).toEqual([...ids].sort());
    expect(t.sources.every((s) => s.stopped)).toBe(true);
    const before = t.sources.length;
    t.emit({ type: "chunk", id: ids[1], pcm: pcm() });
    await tick();
    expect(t.sources.length).toBe(before);
  });

  it("pause suspends the audio and resume resumes it", () => {
    const t = setup();
    t.sp.pause();
    t.sp.resume();
    expect([t.ctx.suspended, t.ctx.resumed]).toEqual([1, 1]);
  });

  it("switches to the device voice once, after three slow lines", async () => {
    const t = setup();
    for (const line of ["Ένα.", "Δύο.", "Τρία."]) {
      const p = t.sp.speak(line, athena);
      await tick();
      const id = t.says().at(-1)!.id!;
      t.emit({ type: "chunk", id, pcm: pcm() });
      t.emit({ type: "done", id, computeMs: 300, audioMs: 200 });
      await tick();
      t.endAll();
      await p;
    }
    expect(t.onSlow).toHaveBeenCalledTimes(1);
    await t.sp.speak("Τέσσερα.", athena);
    await t.sp.speak("Πέντε.", athena);
    expect(t.spoken).toEqual(["Τέσσερα.", "Πέντε."]);
    expect(t.says()).toHaveLength(3);
    expect(t.onSlow).toHaveBeenCalledTimes(1);
  });

  it("on a device slower than real time, waits for enough audio before starting a line", async () => {
    const t = setup();
    const first = t.sp.speak("Ένα.", athena);
    await tick();
    const id1 = t.says()[0].id!;
    t.emit({ type: "chunk", id: id1, pcm: pcm() });
    t.emit({ type: "done", id: id1, computeMs: 300, audioMs: 200 });
    await tick();
    t.endAll();
    await first;
    const long = "Η νιτροποίηση γίνεται σε δύο στάδια από αερόβια βακτήρια που χρειάζονται οξυγόνο για να ζήσουν.";
    const p = t.sp.speak(long, athena);
    await tick();
    const id = t.says()[1].id!;
    const before = t.sources.length;
    t.emit({ type: "chunk", id, pcm: pcm() });
    await tick();
    expect(t.sources.length).toBe(before);
    t.emit({ type: "chunk", id, pcm: pcm(24000 * 4) });
    await tick();
    expect(t.sources.length).toBe(before + 2);
    t.emit({ type: "done", id, computeMs: 300, audioMs: 200 });
    await tick();
    t.endAll();
    await p;
  });

  it("keeps the natural voice when it is fast enough", async () => {
    const t = setup();
    for (const line of ["Ένα.", "Δύο.", "Τρία."]) {
      const p = t.sp.speak(line, athena);
      await tick();
      const id = t.says().at(-1)!.id!;
      t.emit({ type: "chunk", id, pcm: pcm() });
      t.emit({ type: "done", id, computeMs: 100, audioMs: 200 });
      await tick();
      t.endAll();
      await p;
    }
    expect(t.onSlow).not.toHaveBeenCalled();
  });

  it("speaks a line with the device voice when the worker fails on it", async () => {
    const t = setup();
    const p = t.sp.speak("Σφάλμα εδώ.", athena);
    await tick();
    t.emit({ type: "error", id: t.says()[0].id!, message: "boom" });
    await p;
    expect(t.spoken).toEqual(["Σφάλμα εδώ."]);
  });

  it("uses the device voice for everything after the worker fails to start", async () => {
    const t = setup();
    t.emit({ type: "error", message: "no wasm" });
    await t.sp.speak("Γεια.", athena);
    expect(t.spoken).toEqual(["Γεια."]);
    expect(t.says()).toHaveLength(0);
  });

  it("does nothing for empty text", async () => {
    const t = setup();
    await t.sp.speak("  ", athena);
    expect(t.says()).toHaveLength(0);
  });
});
