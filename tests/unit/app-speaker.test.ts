import { describe, it, expect, vi } from "vitest";
import { createAppSpeaker } from "../../src/voice/appSpeaker";
import type { Speaker } from "../../src/speech/speech";
import type { NeuralSpeaker } from "../../src/voice/neuralSpeaker";
import { tutorById } from "../../src/data/tutors";

const athena = tutorById("athena");

function recorder(name: string, log: string[], warm: Promise<void> = Promise.resolve()) {
  const sp: NeuralSpeaker = {
    muted: false,
    warm,
    dispose() { log.push(`${name}:dispose`); },
    async speak(text) { log.push(`${name}:${text}`); },
    prepare(text) { log.push(`${name}:prepare:${text}`); },
    stop() { log.push(`${name}:stop`); },
    pause() { log.push(`${name}:pause`); },
    resume() { log.push(`${name}:resume`); },
  };
  return sp;
}

function setup(opts: { ready?: boolean; enabled?: boolean; warm?: Promise<void> } = {}) {
  const log: string[] = [];
  const pack = { ready: opts.ready ?? true };
  const device: Speaker = recorder("device", log);
  let slowHook: () => void = () => {};
  const neural = recorder("neural", log, opts.warm);
  const makeNeural = vi.fn((_fallback: Speaker, onSlow: () => void) => ((slowHook = onSlow), neural));
  const onSlow = vi.fn();
  const session = { slow: false };
  const sp = createAppSpeaker({
    device,
    packReady: async () => pack.ready,
    makeNeural,
    onSlow,
    enabled: opts.enabled ?? true,
    session,
  });
  return { sp, log, makeNeural, onSlow, session, neural, pack, slow: () => slowHook() };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

describe("app speaker", () => {
  it("uses the device voice until it knows the pack is ready, then the natural voice", async () => {
    const t = setup();
    await t.sp.speak("Ένα.", athena);
    await t.sp.ready;
    t.sp.prepare!("Δύο.", athena);
    await t.sp.speak("Δύο.", athena);
    expect(t.log).toEqual(["device:Ένα.", "neural:prepare:Δύο.", "neural:Δύο."]);
  });

  it("keeps the device voice when the pack is not downloaded, and switches after refresh", async () => {
    const t = setup({ ready: false });
    await t.sp.ready;
    t.sp.prepare!("Ένα.", athena);
    await t.sp.speak("Ένα.", athena);
    expect(t.makeNeural).not.toHaveBeenCalled();
    t.pack.ready = true;
    await t.sp.refresh();
    await t.sp.speak("Δύο.", athena);
    expect(t.log).toEqual(["device:Ένα.", "neural:Δύο."]);
  });

  it("never loads the natural voice in fast test mode", async () => {
    const t = setup({ enabled: false });
    await t.sp.ready;
    await t.sp.speak("Ένα.", athena);
    expect(t.makeNeural).not.toHaveBeenCalled();
  });

  it("passes on slowness once and remembers it for the session", async () => {
    const t = setup();
    await t.sp.ready;
    t.slow();
    expect(t.onSlow).toHaveBeenCalledTimes(1);
    expect(t.session.slow).toBe(true);
    const again = createAppSpeaker({
      device: recorder("device2", t.log),
      packReady: async () => true,
      makeNeural: t.makeNeural,
      onSlow: t.onSlow,
      enabled: true,
      session: t.session,
    });
    await again.ready;
    expect(t.makeNeural).toHaveBeenCalledTimes(1);
  });

  it("mutes both voices and stops, pauses and resumes the one in use", async () => {
    const t = setup();
    await t.sp.ready;
    t.sp.muted = true;
    expect(t.neural.muted).toBe(true);
    t.sp.pause();
    t.sp.resume();
    t.sp.stop();
    await tick();
    expect(t.log).toEqual(["neural:pause", "neural:resume", "neural:stop"]);
  });

  it("is ready only once the natural voice has loaded its models", async () => {
    let warmed!: () => void;
    const t = setup({ warm: new Promise<void>((r) => (warmed = r)) });
    let ready = false;
    void t.sp.ready.then(() => (ready = true));
    await tick();
    expect(ready).toBe(false);
    warmed();
    await tick();
    expect(ready).toBe(true);
  });

  it("dispose lets go of the natural voice for good, and a later refresh brings nothing back", async () => {
    const t = setup();
    await t.sp.ready;
    t.sp.dispose();
    expect(t.log).toContain("neural:dispose");
    await t.sp.refresh();
    expect(t.makeNeural).toHaveBeenCalledTimes(1);
    await t.sp.speak("Γεια.", athena);
    expect(t.log.at(-1)).toBe("device:Γεια.");
  });
});
