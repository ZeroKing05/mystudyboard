import { describe, it, expect } from "vitest";
import { createSpeaker, estimateMs, pickDeviceVoice } from "../../src/speech/speech";
import { tutorById } from "../../src/data/tutors";

type Utt = { text: string; lang: string; voice: { name: string } | null; pitch: number; rate: number;
  onend: (() => void) | null; onerror: ((e: unknown) => void) | null };

/** Minimal speechSynthesis stand-in. `mode` decides how each utterance ends. */
function fakeSynth(voices: { name: string; lang: string }[], mode: "end" | "error" = "end") {
  const spoken: Utt[] = [];
  const synth = {
    getVoices: () => voices,
    speak(u: Utt) {
      spoken.push(u);
      queueMicrotask(() => (mode === "end" ? u.onend?.() : u.onerror?.({ error: "synthesis-failed" })));
    },
    cancel() {},
    pause() {},
    resume() {},
  };
  return { synth: synth as unknown as SpeechSynthesis, spoken };
}

class FakeUtterance {
  text: string;
  lang = "";
  voice = null;
  pitch = 1;
  rate = 1;
  onend = null;
  onerror = null;
  constructor(t: string) {
    this.text = t;
  }
}
(globalThis as unknown as { SpeechSynthesisUtterance: unknown }).SpeechSynthesisUtterance = FakeUtterance;

const greekVoices = [
  { name: "el-A", lang: "el-GR" },
  { name: "en-A", lang: "en-US" },
  { name: "el-B", lang: "el_GR" },
];

describe("pickDeviceVoice", () => {
  const v = (name: string, lang = "el-GR") => ({ name, lang }) as SpeechSynthesisVoice;
  const names = (list: string[]) => list.map((n) => v(n));
  it.each([
    [["Stefanos", "Google Ελληνικά"], "female", "Google Ελληνικά"],
    [["Stefanos", "Google Ελληνικά"], "male", "Stefanos"],
    [["Stefanos"], "female", null],
    [["Greek Female", "Greek Male"], "male", "Greek Male"],
    [["Greek Female", "Greek Male"], "female", "Greek Female"],
    [["Μελίνα", "Νέστορας"], "female", "Μελίνα"],
    [["Google Ελληνικά"], "male", null],
  ] as const)("from %j picks a %s voice: %s", (list, gender, picked) => {
    expect(pickDeviceVoice(names([...list]), gender, 0)?.name ?? null).toBe(picked);
  });

  it("ignores voices that are not Greek", () => {
    expect(pickDeviceVoice([v("Google UK English Female", "en-GB")], "female", 0)).toBeNull();
  });
});

describe("estimateMs", () => {
  it("is 14 characters per second at rate 1", () => {
    expect(estimateMs("x".repeat(140), 1)).toBe(10000);
  });
  it("never goes below 1.2 s", () => {
    expect(estimateMs("ok", 1)).toBe(1200);
  });
});

describe("createSpeaker", () => {
  it("gives each teacher a female Greek voice by index and Wolfie a male one", async () => {
    const { synth, spoken } = fakeSynth([
      { name: "Microsoft Stefanos", lang: "el-GR" },
      { name: "Google Ελληνικά", lang: "el-GR" },
      { name: "en-A", lang: "en-US" },
      { name: "Microsoft Athina", lang: "el_GR" },
    ]);
    const sp = createSpeaker(synth, async () => {});
    await sp.speak("Γεια", tutorById("nora")); // female index 0
    await sp.speak("Γεια", tutorById("lulu")); // female index 1
    await sp.speak("Γεια", tutorById("zoe")); // female index 4 -> 0
    await sp.speak("Γεια", tutorById("wolfie"));
    expect(spoken.map((u) => u.voice?.name)).toEqual([
      "Google Ελληνικά",
      "Microsoft Athina",
      "Google Ελληνικά",
      "Microsoft Stefanos",
    ]);
    expect(spoken[1].pitch).toBe(1.15);
    expect(spoken[1].rate).toBe(1.05);
    expect(spoken.every((u) => u.lang === "el-GR")).toBe(true);
  });

  it("uses the default Greek voice with the tutor's pitch when none is of the right kind", async () => {
    const { synth, spoken } = fakeSynth([
      { name: "Microsoft Stefanos", lang: "el-GR" },
      { name: "el-B", lang: "el-GR", default: true } as { name: string; lang: string },
    ]);
    await createSpeaker(synth, async () => {}).speak("Γεια", tutorById("zoe"));
    expect(spoken[0].voice?.name).toBe("el-B");
    expect(spoken[0].pitch).toBe(1.25);
  });

  it("with no Greek voices, sets lang el-GR and leaves the voice unset", async () => {
    const { synth, spoken } = fakeSynth([{ name: "en", lang: "en-US" }]);
    await createSpeaker(synth, async () => {}).speak("Γεια", tutorById("zoe"));
    expect(spoken[0].voice).toBeNull();
    expect(spoken[0].lang).toBe("el-GR");
  });

  it("resolves after the estimated time when speech errors", async () => {
    const { synth } = fakeSynth(greekVoices, "error");
    const waits: number[] = [];
    await createSpeaker(synth, async (ms) => void waits.push(ms)).speak("x".repeat(140), tutorById("athena"));
    expect(waits).toEqual([estimateMs("x".repeat(140), 0.95)]);
  });

  it("resolves after the estimated time when speech synthesis is missing", async () => {
    const waits: number[] = [];
    await createSpeaker(undefined, async (ms) => void waits.push(ms)).speak("x".repeat(140), tutorById("nora"));
    expect(waits).toEqual([estimateMs("x".repeat(140), 0.9)]);
  });

  it("when muted, waits instead of speaking", async () => {
    const { synth, spoken } = fakeSynth(greekVoices);
    const waits: number[] = [];
    const sp = createSpeaker(synth, async (ms) => void waits.push(ms));
    sp.muted = true;
    await sp.speak("Γεια σου", tutorById("nora"));
    expect(spoken.length).toBe(0);
    expect(waits.length).toBe(1);
  });

  it("scales fallback waits by the speed factor", async () => {
    const waits: number[] = [];
    await createSpeaker(undefined, async (ms) => void waits.push(ms), 0.05).speak("x".repeat(140), tutorById("lulu"));
    expect(waits[0]).toBeCloseTo(estimateMs("x".repeat(140), 1.05) * 0.05);
  });

  it("in fast mode never uses real speech", async () => {
    const { synth, spoken } = fakeSynth(greekVoices);
    await createSpeaker(synth, async () => {}, 0.05).speak("Γεια", tutorById("nora"));
    expect(spoken.length).toBe(0);
  });
});
