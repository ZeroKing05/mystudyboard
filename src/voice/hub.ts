/**
 * One voice worker shared by every screen's speaker. Each speaker gets its own port: the worker's messages go to
 * every open port (line ids are unique, so each speaker keeps only its own), and a worker that crashes or never
 * loads reaches every speaker, now and later, as a start-up error so they all hand over to the device voice.
 */
import type { WorkerIn, WorkerLike, WorkerOut } from "./neuralSpeaker";

export interface RawWorker {
  postMessage(message: WorkerIn): void;
  onmessage: ((e: MessageEvent<WorkerOut>) => void) | null;
  onerror: ((e: ErrorEvent) => void) | null;
  onmessageerror?: ((e: MessageEvent) => void) | null;
}

export type Port = WorkerLike & { close(): void };

const DEAD: WorkerOut = { type: "error", message: "voice worker failed" };

export function createWorkerHub(worker: RawWorker): { port(): Port } {
  const ports = new Set<Port>();
  let dead = false;
  const broadcast = (data: WorkerOut) => {
    for (const p of [...ports]) p.onmessage?.({ data });
  };
  worker.onmessage = (e) => broadcast(e.data);
  worker.onerror = (e) => {
    e.preventDefault?.();
    dead = true;
    broadcast(DEAD);
  };
  worker.onmessageerror = () => {
    dead = true;
    broadcast(DEAD);
  };
  return {
    port() {
      const port: Port = {
        onmessage: null,
        postMessage(m) {
          if (!dead) return worker.postMessage(m);
          if (m.type === "init") setTimeout(() => port.onmessage?.({ data: DEAD }), 0);
        },
        close() {
          ports.delete(port);
          port.onmessage = null;
        },
      };
      ports.add(port);
      return port;
    },
  };
}
