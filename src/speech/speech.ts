import type { Tutor } from "../data/tutors";

/** Rough speaking time: 14 characters per second at rate 1, at least 1.2 s. */
export function estimateMs(text: string, rate: number): number {
  return Math.max(1200, (text.length / (14 * rate)) * 1000);
}

/** `?speed=fast` shrinks every wait and animation (used by automated tests). */
export function getSpeedFactor(): number {
  if (typeof location === "undefined") return 1;
  return new URLSearchParams(location.search).get("speed") === "fast" ? 0.05 : 1;
}

export interface Speaker {
  speak(text: string, tutor: Tutor): Promise<void>;
  stop(): void;
  pause(): void;
  resume(): void;
  muted: boolean;
  /** Start making a line that will be spoken soon (the natural voice synthesises ahead). */
  prepare?(text: string, tutor: Tutor): void;
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function greekVoices(synth: SpeechSynthesis): SpeechSynthesisVoice[] {
  return synth.getVoices().filter((v) => /^el([-_]|$)/i.test(v.lang));
}

/** Device voice names that say the voice is a woman's or a man's. */
const FEMALE = /Athina|Melina|Μελίνα|Αθηνά|Maria|Μαρία|female|γυναικ/i;
const MALE = /Stefanos|Στέφανος|Nestoras|Νέστορας|Nikos|Νίκος|\bmale\b|ανδρ/i;

function voiceGender(v: SpeechSynthesisVoice): "female" | "male" | null {
  if (MALE.test(v.name)) return "male";
  // Google's Greek voice is a woman's, and its name says nothing about gender
  if (FEMALE.test(v.name) || /google/i.test(v.name)) return "female";
  return null;
}

/** A Greek device voice of the given gender, chosen by index; null when the device has none of that kind. */
export function pickDeviceVoice(
  voices: readonly SpeechSynthesisVoice[],
  gender: "female" | "male",
  index: number,
): SpeechSynthesisVoice | null {
  const fit = voices.filter((v) => /^el([-_]|$)/i.test(v.lang) && voiceGender(v) === gender);
  return fit.length ? fit[index % fit.length] : null;
}

/** Chrome loads voices asynchronously; wait briefly for them the first time. */
function waitForVoices(synth: SpeechSynthesis): Promise<void> {
  if (synth.getVoices().length) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => resolve();
    setTimeout(done, 1000);
    if ("addEventListener" in synth) synth.addEventListener("voiceschanged", done, { once: true });
  });
}

export function createSpeaker(
  synth: SpeechSynthesis | undefined = typeof speechSynthesis !== "undefined" ? speechSynthesis : undefined,
  sleep: (ms: number) => Promise<void> = defaultSleep,
  speedFactor = 1,
): Speaker {
  const speaker: Speaker = {
    muted: false,

    async speak(text, tutor) {
      const wait = () => sleep(estimateMs(text, tutor.voice.rate) * speedFactor);
      if (!synth || speaker.muted || speedFactor < 1 || !text.trim()) return wait();
      await waitForVoices(synth);
      const u = new SpeechSynthesisUtterance(text);
      u.lang = "el-GR";
      const voices = greekVoices(synth);
      const fit = pickDeviceVoice(voices, tutor.voice.gender, tutor.voice.index);
      // none of the right kind: the device's default Greek voice, with the tutor's pitch
      if (fit) u.voice = fit;
      else if (voices.length) u.voice = voices.find((v) => v.default) ?? voices[0];
      u.pitch = tutor.voice.pitch;
      u.rate = tutor.voice.rate;
      const ok = await new Promise<boolean>((resolve) => {
        // Some Android builds never fire onend: give up after a generous timeout.
        const guard = setTimeout(() => resolve(true), estimateMs(text, tutor.voice.rate) * 2.5 + 3000);
        u.onend = () => {
          clearTimeout(guard);
          resolve(true);
        };
        u.onerror = (e) => {
          clearTimeout(guard);
          const err = (e as SpeechSynthesisErrorEvent).error;
          // A deliberate stop is not a failure: resolve at once.
          resolve(err === "interrupted" || err === "canceled");
        };
        synth.speak(u);
      });
      if (!ok) await wait();
    },

    stop() {
      synth?.cancel();
    },
    pause() {
      synth?.pause();
    },
    resume() {
      synth?.resume();
    },
  };
  return speaker;
}

type RecognitionCtor = new () => {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
};

/** Greek speech-to-text where the browser supports it (Chrome on Android does). */
export function createRecognizer(): { supported: boolean; listen(): Promise<string> } {
  const w = (typeof window !== "undefined" ? window : {}) as Record<string, unknown>;
  const Ctor = (w.SpeechRecognition ?? w.webkitSpeechRecognition) as RecognitionCtor | undefined;
  return {
    supported: !!Ctor,
    listen() {
      return new Promise((resolve, reject) => {
        if (!Ctor) return reject(new Error("unsupported"));
        const r = new Ctor();
        r.lang = "el-GR";
        r.interimResults = false;
        r.maxAlternatives = 1;
        let text = "";
        r.onresult = (e) => {
          text = Array.from(e.results)
            .map((res) => res[0]?.transcript ?? "")
            .join(" ")
            .trim();
        };
        r.onerror = (e) => (e.error === "no-speech" ? resolve("") : reject(new Error(e.error)));
        r.onend = () => resolve(text);
        r.start();
      });
    },
  };
}
