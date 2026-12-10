import { describe, it, expect } from "vitest";
import { createEngine, type EngineState } from "../../src/lesson/engine";
import type { TutorAi } from "../../src/ai/tutorAi";
import { GeminiError } from "../../src/ai/gemini";
import { normalizeSection, normalizeStep } from "../../src/ai/schema";
import type { BoardView } from "../../src/board/board";
import type { Speaker } from "../../src/speech/speech";
import { tutorById } from "../../src/data/tutors";
import type { Lesson, SectionScript, Step, SubtitleEntry, WriteAction } from "../../src/lesson/types";
import { isWrite } from "../../src/lesson/types";
import plan from "../fixtures/plan.json";
import s0 from "../fixtures/section0.json";
import s1 from "../fixtures/section1.json";
import s2 from "../fixtures/section2.json";
import answer from "../fixtures/answer.json";
import grade from "../fixtures/grade.json";

const RAW = [s0, s1, s2];
const tutor = tutorById("athena");
const tick = () => new Promise((r) => setTimeout(r, 0));

function newLesson(): Lesson {
  return {
    id: "L",
    title: "Άζωτο",
    createdAt: 1,
    tutorId: "athena",
    sourceIds: [],
    plan: structuredClone(plan),
    sections: [null, null, null],
    history: [],
    progress: { section: 0, step: 0, done: false },
    requests: 1,
  };
}

function fakeBoard() {
  const played: Step[] = [];
  const loaded: Step[][] = [];
  const flashed: string[][] = [];
  const ids = new Set<string>();
  let gate: Promise<void> | null = null;
  const board: BoardView & { hold(p: Promise<void>): void } = {
    async play(step) {
      played.push(step);
      if (gate) await gate;
      const out = step.board.filter(isWrite).map((a) => (a as WriteAction).id);
      out.forEach((i) => ids.add(i));
      return out;
    },
    flash(i) {
      flashed.push(i);
    },
    onItemTap() {},
    knownIds: () => new Set(ids),
    drawCorrection() {},
    clear() {
      ids.clear();
    },
    load(steps) {
      loaded.push(steps);
      steps.forEach((s) => s.board.filter(isWrite).forEach((a) => ids.add((a as WriteAction).id)));
    },
    hold(p) {
      gate = p;
    },
  };
  return { board, played, loaded, flashed };
}

const speaker: Speaker = {
  muted: false,
  async speak() {},
  stop() {},
  pause() {},
  resume() {},
};

type AiOpts = { sectionErrors?: Record<number, GeminiError[]>; badOutput?: Record<number, number> };

function fakeAi(opts: AiOpts = {}) {
  const calls: string[] = [];
  const ai: Partial<TutorAi> = {
    async generateSection(_p, i): Promise<SectionScript> {
      calls.push(`section${i}`);
      const errs = opts.sectionErrors?.[i];
      if (errs?.length) throw errs.shift();
      if (opts.badOutput?.[i]) {
        opts.badOutput[i]--;
        return normalizeSection({ steps: [] }, `s${i}`);
      }
      return normalizeSection(structuredClone(RAW[i]), `s${i}`);
    },
    async answerQuestion(q) {
      calls.push(`answer:${q.question}`);
      return normalizeStep(structuredClone(answer), q.idPrefix, q.knownIds)!;
    },
    async explainItem(q) {
      calls.push(`explain:${q.mode}:${q.itemText}`);
      return normalizeStep(structuredClone(answer), q.idPrefix, q.knownIds)!;
    },
    async gradeAnswer(q) {
      calls.push(`grade:${q.answer}`);
      return { correct: true, step: normalizeStep(structuredClone(grade.step), q.idPrefix, q.knownIds)! };
    },
  };
  return { ai: ai as TutorAi, calls };
}

function setup(lesson = newLesson(), aiOpts: AiOpts = {}, sp: Speaker = speaker) {
  const b = fakeBoard();
  const a = fakeAi(aiOpts);
  const states: EngineState[] = [];
  const subtitles: SubtitleEntry[] = [];
  const errors: GeminiError[] = [];
  const checks: string[] = [];
  const saves: Lesson[] = [];
  const engine = createEngine({
    lesson,
    ai: a.ai,
    board: b.board,
    speaker: sp,
    tutor,
    save: async (l) => void saves.push(structuredClone(l)),
    on: {
      state: (s) => states.push(s),
      subtitle: (e) => subtitles.push(e),
      error: (e) => errors.push(e),
      checkQuestion: (q) => checks.push(q),
      progress: () => {},
    },
  });
  return { engine, ...b, ...a, states, subtitles, errors, checks, saves };
}

/** Answers every check question by skipping it. */
async function runToEnd(t: ReturnType<typeof setup>) {
  const done = t.engine.start();
  for (let i = 0; i < 50 && t.states[t.states.length - 1] !== "finished"; i++) {
    await tick();
    if (t.states[t.states.length - 1] === "asking") t.engine.skipCheck();
  }
  await done;
}

describe("lesson engine", () => {
  it("plays every step of every section in order and finishes", async () => {
    const t = setup();
    await runToEnd(t);
    expect(t.played.map((s) => s.say)).toEqual([...s0.steps, ...s1.steps, ...s2.steps].map((s) => s.say));
    expect(t.states[t.states.length - 1]).toBe("finished");
    expect(t.engine.lesson.progress.done).toBe(true);
    expect(t.checks.length).toBe(3);
  });

  it("emits subtitles carrying section, step and the item ids written", async () => {
    const t = setup();
    await runToEnd(t);
    const first = t.subtitles.find((e) => e.who === "tutor")!;
    expect(first).toMatchObject({ section: 0, step: 0, text: s0.steps[0].say, itemIds: ["s0-t"] });
    expect(t.engine.lesson.history.length).toBeGreaterThanOrEqual(9);
  });

  it("does not regenerate saved sections after a reload, and resumes at the saved step", async () => {
    const lesson = newLesson();
    lesson.sections[0] = normalizeSection(structuredClone(s0), "s0");
    lesson.progress = { section: 0, step: 2, done: false };
    const t = setup(lesson);
    const done = t.engine.start();
    await tick();
    expect(t.played[0].say).toBe(s0.steps[2].say);
    expect(t.calls).not.toContain("section0");
    expect(t.loaded[0].map((s) => s.say)).toEqual([s0.steps[0].say, s0.steps[1].say]);
    t.engine.pause();
    void done;
  });

  it("asks the speaker to prepare the next two lines while a step plays", async () => {
    const prepared: string[] = [];
    const t = setup(newLesson(), {}, { ...speaker, prepare: (text) => void prepared.push(text) });
    t.board.hold(new Promise<void>(() => {}));
    const done = t.engine.start();
    await tick();
    await tick();
    expect(t.played[0].say).toBe(s0.steps[0].say);
    expect(prepared).toEqual([s0.steps[1].say, s0.steps[2].say]);
    t.engine.pause();
    void done;
  });

  it("prefetches the next section while the current one plays, one request at a time", async () => {
    const t = setup();
    let release!: () => void;
    t.board.hold(new Promise<void>((r) => (release = r)));
    const done = t.engine.start();
    await tick();
    await tick();
    expect(t.calls).toEqual(["section0", "section1"]);
    release();
    t.engine.pause();
    void done;
  });

  it("stops with a Greek error on the daily limit, saves, and resumes the same section on start()", async () => {
    const t = setup(newLesson(), { sectionErrors: { 1: [new GeminiError("rate_limited_day"), new GeminiError("rate_limited_day")] } });
    const first = t.engine.start();
    for (let i = 0; i < 20 && !t.states.includes("error"); i++) {
      await tick();
      if (t.states[t.states.length - 1] === "asking") t.engine.skipCheck();
    }
    await first;
    expect(t.states[t.states.length - 1]).toBe("error");
    expect(t.errors[0].greek).toContain("δωρεάν όριο");
    const saved = t.saves[t.saves.length - 1];
    expect(saved.progress).toEqual({ section: 1, step: 0, done: false });
    expect(saved.sections[0]).not.toBeNull();
    await runToEnd(t);
    expect(t.calls.filter((c) => c === "section0").length).toBe(1);
    expect(t.states[t.states.length - 1]).toBe("finished");
  });

  it("regenerates a bad section once and plays it", async () => {
    const t = setup(newLesson(), { badOutput: { 0: 1 } });
    await runToEnd(t);
    expect(t.calls.filter((c) => c === "section0").length).toBe(2);
    expect(t.states[t.states.length - 1]).toBe("finished");
  });

  it("errors with a Greek message when a section is bad twice", async () => {
    const t = setup(newLesson(), { badOutput: { 0: 2 } });
    await t.engine.start();
    expect(t.states[t.states.length - 1]).toBe("error");
    expect(t.errors[0].code).toBe("bad_output");
    expect(t.errors[0].greek.length).toBeGreaterThan(10);
  });

  it("ask() answers on the board between steps and the lesson continues", async () => {
    const t = setup();
    const done = t.engine.start();
    await tick();
    await t.engine.ask("Τι είναι ο ευτροφισμός;");
    expect(t.calls).toContain("answer:Τι είναι ο ευτροφισμός;");
    expect(t.played.some((s) => s.say === answer.say)).toBe(true);
    expect(t.subtitles.some((e) => e.who === "student" && e.text === "Τι είναι ο ευτροφισμός;")).toBe(true);
    for (let i = 0; i < 50 && t.states[t.states.length - 1] !== "finished"; i++) {
      await tick();
      if (t.states[t.states.length - 1] === "asking") t.engine.skipCheck();
    }
    await done;
    expect(t.states[t.states.length - 1]).toBe("finished");
  });

  it("explain() sends the tapped item text and mode", async () => {
    const t = setup();
    await t.engine.explain("NH₄⁺", "simpler");
    expect(t.calls).toContain("explain:simpler:NH₄⁺");
    expect(t.played[t.played.length - 1].say).toBe(answer.say);
  });

  it("answerCheck grades the answer, then moves to the next section", async () => {
    const t = setup();
    const done = t.engine.start();
    for (let i = 0; i < 20 && t.states[t.states.length - 1] !== "asking"; i++) await tick();
    expect(t.checks[0]).toBe(s0.checkQuestion.question);
    await t.engine.answerCheck("αμμωνιακό άζωτο");
    expect(t.calls).toContain("grade:αμμωνιακό άζωτο");
    for (let i = 0; i < 20 && !t.played.some((s) => s.say === s1.steps[0].say); i++) await tick();
    expect(t.played.some((s) => s.say === s1.steps[0].say)).toBe(true);
    t.engine.pause();
    void done;
  });

  it("re-asks the check question when resuming at the end of a section", async () => {
    const lesson = newLesson();
    lesson.sections[0] = normalizeSection(structuredClone(s0), "s0");
    lesson.progress = { section: 0, step: s0.steps.length, done: false };
    const t = setup(lesson);
    const done = t.engine.start();
    for (let i = 0; i < 10 && !t.checks.length; i++) await tick();
    expect(t.checks).toEqual([s0.checkQuestion.question]);
    expect(t.played.length).toBe(0);
    t.engine.skipCheck();
    t.engine.pause();
    void done;
  });

  it("jumpTo flashes the items of a subtitle entry", () => {
    const t = setup();
    t.engine.jumpTo({ t: 0, text: "x", section: 0, step: 0, itemIds: ["s0-t"], who: "tutor" });
    expect(t.flashed).toEqual([["s0-t"]]);
  });
});
