import { describe, it, expect } from "vitest";
import { createWorkerHub, type RawWorker } from "../../src/voice/hub";
import type { WorkerOut } from "../../src/voice/neuralSpeaker";

function fakeRaw() {
  const sent: unknown[] = [];
  const raw: RawWorker = { postMessage: (m) => void sent.push(m), onmessage: null, onerror: null };
  const emit = (data: WorkerOut) => raw.onmessage?.({ data } as MessageEvent<WorkerOut>);
  return { raw, sent, emit };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

describe("worker hub", () => {
  it("passes messages both ways and every speaker hears the worker", () => {
    const w = fakeRaw();
    const hub = createWorkerHub(w.raw);
    const a = hub.port();
    const b = hub.port();
    const heardA: WorkerOut[] = [];
    const heardB: WorkerOut[] = [];
    a.onmessage = (e) => void heardA.push(e.data);
    b.onmessage = (e) => void heardB.push(e.data);
    a.postMessage({ type: "say", id: 1, text: "Γεια.", voice: "eleni" });
    expect(w.sent).toEqual([{ type: "say", id: 1, text: "Γεια.", voice: "eleni" }]);
    w.emit({ type: "done", id: 1, computeMs: 1, audioMs: 1 });
    expect(heardA).toHaveLength(1);
    expect(heardB).toHaveLength(1);
  });

  it("a speaker made later does not take the worker away from an earlier one", () => {
    const w = fakeRaw();
    const hub = createWorkerHub(w.raw);
    const a = hub.port();
    const heardA: WorkerOut[] = [];
    a.onmessage = (e) => void heardA.push(e.data);
    const b = hub.port();
    b.onmessage = () => {};
    w.emit({ type: "chunk", id: 7, pcm: new Float32Array(1) });
    expect(heardA).toHaveLength(1);
  });

  it("a crashed worker reaches every speaker as a start-up error, including ones made after", async () => {
    const w = fakeRaw();
    const hub = createWorkerHub(w.raw);
    const a = hub.port();
    const heardA: WorkerOut[] = [];
    a.onmessage = (e) => void heardA.push(e.data);
    w.raw.onerror!({ preventDefault() {} } as unknown as ErrorEvent);
    expect(heardA).toEqual([{ type: "error", message: "voice worker failed" }]);
    const b = hub.port();
    const heardB: WorkerOut[] = [];
    b.onmessage = (e) => void heardB.push(e.data);
    b.postMessage({ type: "init", backend: "wasm" });
    await tick();
    expect(heardB).toEqual([{ type: "error", message: "voice worker failed" }]);
  });

  it("a closed port hears nothing more", () => {
    const w = fakeRaw();
    const hub = createWorkerHub(w.raw);
    const a = hub.port();
    const heard: WorkerOut[] = [];
    a.onmessage = (e) => void heard.push(e.data);
    a.close();
    w.emit({ type: "ready", backend: "wasm" });
    expect(heard).toEqual([]);
  });
});
