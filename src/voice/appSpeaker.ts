/**
 * The speaker the screens use: the device voice until the natural-voice pack is on the device, then the natural
 * voice (with the device voice as its backup). One voice worker and one AudioContext serve every screen.
 */
import { createSpeaker, type Speaker } from "../speech/speech";
import type { Tutor } from "../data/tutors";
import { createNeuralSpeaker, type AudioContextLike, type NeuralSpeaker } from "./neuralSpeaker";
import { createPackStore, type PackStore } from "./pack";
import { createWorkerHub, type RawWorker } from "./hub";
import { engineFiles, preferredBackend } from "./ortWasm";

export interface AppSpeakerOptions {
  device: Speaker;
  packReady: () => Promise<boolean>;
  makeNeural: (fallback: Speaker, onSlow: () => void) => NeuralSpeaker;
  onSlow: () => void;
  /** False in fast test mode: no natural voice at all. */
  enabled: boolean;
  /** Shared by every speaker of one visit: once too slow, the device voice for the rest of it. */
  session: { slow: boolean };
}

export type AppSpeaker = Speaker & {
  prepare(text: string, tutor: Tutor): void;
  /** Resolves when the first check of the pack is done. */
  ready: Promise<void>;
  /** Checks the pack again (after a download or a delete). */
  refresh(): Promise<void>;
  /** The screen is gone: stop, and let go of the natural voice for good. */
  dispose(): void;
};

export function createAppSpeaker(opts: AppSpeakerOptions): AppSpeaker {
  const { device, session } = opts;
  let neural: NeuralSpeaker | null = null;
  let muted = false;
  let disposed = false;
  const current = (): Speaker => neural ?? device;

  function drop() {
    neural?.stop();
    neural?.dispose?.();
    neural = null;
  }

  async function refresh() {
    if (disposed || !opts.enabled || session.slow) return;
    const ready = await opts.packReady().catch(() => false);
    if (disposed) return;
    if (!ready) drop();
    else if (!neural) {
      neural = opts.makeNeural(device, () => {
        if (session.slow) return;
        session.slow = true;
        opts.onSlow();
      });
      neural.muted = muted;
      // load the models before the first line, so the voice doesn't change after it
      await neural.warm;
    }
  }

  const sp: AppSpeaker = {
    get muted() {
      return muted;
    },
    set muted(m: boolean) {
      muted = m;
      device.muted = m;
      if (neural) neural.muted = m;
    },
    speak: (text, tutor) => current().speak(text, tutor),
    prepare: (text, tutor) => neural?.prepare(text, tutor),
    stop: () => current().stop(),
    pause: () => current().pause(),
    resume: () => current().resume(),
    ready: Promise.resolve(),
    refresh,
    dispose() {
      disposed = true;
      device.stop();
      drop();
    },
  };
  sp.ready = refresh();
  return sp;
}

// ---- the real wiring ----------------------------------------------------------------------------------------

const session = { slow: false };
let runtime: { hub: ReturnType<typeof createWorkerHub>; audio: AudioContext } | null = null;
let store: PackStore | null = null;

/** The pack store for this site, or null where the Cache API is missing (e.g. plain http). */
export function packStore(): PackStore | null {
  if (typeof caches === "undefined") return null;
  store ??= createPackStore(caches, (u) => fetch(u), `${import.meta.env.BASE_URL}voices/`, engineFiles());
  return store;
}

function shared() {
  runtime ??= {
    hub: createWorkerHub(
      new Worker(new URL("./worker.ts", import.meta.url), { type: "module" }) as unknown as RawWorker,
    ),
    audio: new AudioContext(),
  };
  return runtime;
}

/** The speaker for a lesson or Wolfie screen. */
export function appSpeaker(speedFactor: number, onSlow: () => void): AppSpeaker {
  const device = createSpeaker(undefined, undefined, speedFactor);
  const sp = createAppSpeaker({
    device,
    enabled: speedFactor === 1 && typeof Worker !== "undefined" && typeof AudioContext !== "undefined",
    session,
    onSlow,
    packReady: async () => (await packStore()?.status()) === "ready",
    makeNeural: (fallback, slow) => {
      const { hub, audio } = shared();
      const port = hub.port();
      const neural = createNeuralSpeaker({
        worker: port,
        audio: audio as unknown as AudioContextLike,
        fallback,
        onSlow: slow, backend: preferredBackend(),
      });
      neural.dispose = () => port.close();
      const speak = neural.speak;
      // browsers start audio suspended until the page has been tapped; wake it for each line
      neural.speak = (text, tutor) => {
        if (audio.state === "suspended") void audio.resume().catch(() => {});
        return speak(text, tutor);
      };
      return neural;
    },
  });
  return sp;
}
