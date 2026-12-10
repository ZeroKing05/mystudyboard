import { GeminiError } from "../ai/gemini";
import type { TutorAi } from "../ai/tutorAi";
import type { BoardStyle, BoardView } from "../board/board";
import type { Tutor } from "../data/tutors";
import { estimateMs, getSpeedFactor, type Speaker } from "../speech/speech";
import type { Lesson, SectionScript, Step, SubtitleEntry } from "./types";

export type EngineState = "idle" | "preparing" | "playing" | "paused" | "answering" | "asking" | "finished" | "error";

export interface EngineEvents {
  state(s: EngineState): void;
  subtitle(e: SubtitleEntry): void;
  error(e: GeminiError): void;
  checkQuestion(q: string): void;
  progress(p: { section: number; sections: number; elapsedS: number }): void;
}

export interface Engine {
  start(): Promise<void>;
  pause(): void;
  resume(): void;
  ask(question: string): Promise<void>;
  explain(itemText: string, mode: "again" | "simpler" | "example"): Promise<void>;
  answerCheck(answer: string): Promise<void>;
  skipCheck(): void;
  replayCurrent(): Promise<void>;
  jumpTo(entry: SubtitleEntry): void;
  readonly state: EngineState;
  lesson: Lesson;
}

export function boardStyle(tutor: Tutor): BoardStyle {
  return { font: tutor.boardFont, weight: tutor.boardWeight, color: tutor.inkColor };
}

const asGeminiError = (e: unknown) =>
  e instanceof GeminiError ? e : new GeminiError("server", undefined, String((e as Error)?.message ?? e));

export function createEngine(deps: {
  lesson: Lesson;
  ai: TutorAi;
  board: BoardView;
  speaker: Speaker;
  tutor: Tutor;
  save: (l: Lesson) => Promise<void>;
  on: EngineEvents;
  now?: () => number;
}): Engine {
  const { lesson, ai, board, speaker, tutor, on } = deps;
  const now = deps.now ?? (() => Date.now());
  const style = boardStyle(tutor);
  const speed = getSpeedFactor();
  const n = lesson.plan.sections.length;

  let state: EngineState = "idle";
  let running = false; // main loop active
  let paused = false;
  let interrupts = 0;
  let waiters: Array<() => void> = [];
  let currentStep: Promise<unknown> | null = null;
  let checkWaiter: (() => void) | null = null;
  let loadedHistory = false;
  let extra = 0;
  const inflight = new Map<number, Promise<SectionScript>>();
  const sessionStart = now();
  const baseT = lesson.history.length ? lesson.history[lesson.history.length - 1].t : 0;

  const setState = (s: EngineState) => {
    state = s;
    on.state(s);
  };
  const elapsed = () => Math.round(baseT + (now() - sessionStart) / 1000);
  const save = () => deps.save(lesson);
  const release = () => {
    const w = waiters;
    waiters = [];
    w.forEach((f) => f());
  };
  const gate = async () => {
    while (paused || interrupts > 0) await new Promise<void>((r) => waiters.push(r));
  };

  function subtitle(text: string, who: SubtitleEntry["who"], itemIds: string[]) {
    const e: SubtitleEntry = { t: elapsed(), text, section: lesson.progress.section, step: lesson.progress.step, itemIds, who };
    lesson.history.push(e);
    on.subtitle(e);
  }

  /** Speaks and writes one step together. */
  async function perform(step: Step, who: SubtitleEntry["who"] = "tutor"): Promise<string[]> {
    const p = Promise.all([speaker.speak(step.say, tutor), board.play(step, estimateMs(step.say, tutor.voice.rate) * speed, style)]);
    currentStep = p;
    try {
      const [, ids] = await p;
      if (step.say || ids.length) subtitle(step.say, who, ids);
      return ids;
    } finally {
      if (currentStep === p) currentStep = null;
    }
  }

  function generate(i: number): Promise<SectionScript> {
    const existing = inflight.get(i);
    if (existing) return existing;
    const p = (async () => {
      lesson.requests++;
      try {
        return await ai.generateSection(lesson.plan, i, tutor);
      } catch (e) {
        if (asGeminiError(e).code !== "bad_output") throw e;
        lesson.requests++;
        return await ai.generateSection(lesson.plan, i, tutor);
      }
    })();
    inflight.set(i, p);
    p.then(
      (sec) => {
        if (!lesson.sections[i]) lesson.sections[i] = sec;
        void save();
      },
      () => {},
    ).finally(() => inflight.delete(i));
    return p;
  }

  async function ensureSection(i: number): Promise<SectionScript> {
    const have = lesson.sections[i];
    if (have) return have;
    const sec = await generate(i);
    lesson.sections[i] = sec;
    await save();
    return sec;
  }

  /** Starts the next section's generation in the background (one request in flight at most). */
  function prefetch(i: number) {
    if (i >= n || lesson.sections[i] || inflight.size) return;
    generate(i).catch(() => {
      /* surfaced when the section is actually needed */
    });
  }

  function loadHistoryOnce() {
    if (loadedHistory) return;
    loadedHistory = true;
    if (board.knownIds().size) return;
    const steps: Step[] = [];
    for (let s = 0; s <= Math.min(lesson.progress.section, n - 1); s++) {
      const sec = lesson.sections[s];
      if (!sec) break;
      const upto = s < lesson.progress.section ? sec.steps.length : Math.min(lesson.progress.step, sec.steps.length);
      steps.push(...sec.steps.slice(0, upto));
    }
    if (steps.length) board.load(steps, style);
  }

  async function askCheck(sec: SectionScript) {
    if (!sec.checkQuestion.question) return;
    setState("asking");
    on.checkQuestion(sec.checkQuestion.question);
    const waiting = new Promise<void>((r) => (checkWaiter = r));
    await speaker.speak(sec.checkQuestion.question, tutor);
    subtitle(sec.checkQuestion.question, "tutor", []);
    await waiting;
  }

  async function loop() {
    running = true;
    try {
      while (lesson.progress.section < n) {
        const i = lesson.progress.section;
        if (!lesson.sections[i]) setState("preparing");
        let sec: SectionScript;
        try {
          sec = await ensureSection(i);
        } catch (e) {
          const err = asGeminiError(e);
          await save();
          setState("error");
          on.error(err);
          return;
        }
        if (state !== "paused") setState("playing");
        prefetch(i + 1);
        while (lesson.progress.step < sec.steps.length) {
          await gate();
          if (!running) return;
          if (state !== "playing") setState("playing");
          const playing = perform(sec.steps[lesson.progress.step]);
          // queued after the current line, so the voice makes the next two while this one plays
          [...sec.steps.slice(lesson.progress.step + 1).map((s) => s.say), sec.checkQuestion.question]
            .filter((t) => t?.trim())
            .slice(0, 2)
            .forEach((t) => speaker.prepare?.(t, tutor));
          await playing;
          lesson.progress.step++;
          on.progress({ section: i, sections: n, elapsedS: elapsed() });
          await save();
        }
        await gate();
        if (!running) return;
        await askCheck(sec);
        await gate();
        lesson.progress = { section: i + 1, step: 0, done: false };
        await save();
      }
      lesson.progress.done = true;
      await save();
      setState("finished");
    } finally {
      running = false;
    }
  }

  /** Runs an interruption (question, explanation) between steps, then lets the lesson continue. */
  async function interrupt(fn: () => Promise<void>) {
    interrupts++;
    const prev = state;
    speaker.stop();
    if (currentStep) await currentStep.catch(() => {});
    setState("answering");
    try {
      await fn();
    } catch (e) {
      on.error(asGeminiError(e));
    } finally {
      interrupts--;
      setState(prev === "answering" ? "playing" : prev);
      release();
    }
  }

  const idPrefix = () => `x${lesson.history.length}-${extra++}`;
  const recent = () =>
    lesson.history
      .filter((h) => h.who === "tutor")
      .slice(-4)
      .map((h) => h.text);

  const engine: Engine = {
    lesson,
    get state() {
      return state;
    },

    async start() {
      if (running) {
        engine.resume();
        return;
      }
      paused = false;
      loadHistoryOnce();
      await loop();
    },

    pause() {
      paused = true;
      speaker.pause();
      if (state === "playing" || state === "preparing") setState("paused");
    },

    resume() {
      if (!paused) return;
      paused = false;
      speaker.resume();
      if (state === "paused") setState(running ? "playing" : "idle");
      release();
    },

    ask(question) {
      return interrupt(async () => {
        subtitle(question, "student", []);
        lesson.requests++;
        const step = await ai.answerQuestion({
          question,
          plan: lesson.plan,
          section: Math.min(lesson.progress.section, n - 1),
          recent: recent(),
          tutor,
          knownIds: board.knownIds(),
          idPrefix: idPrefix(),
        });
        await perform(step);
        await save();
      });
    },

    explain(itemText, mode) {
      return interrupt(async () => {
        lesson.requests++;
        const step = await ai.explainItem({
          itemText,
          mode,
          plan: lesson.plan,
          section: Math.min(lesson.progress.section, n - 1),
          tutor,
          knownIds: board.knownIds(),
          idPrefix: idPrefix(),
        });
        await perform(step);
        await save();
      });
    },

    async answerCheck(answer) {
      const sec = lesson.sections[Math.min(lesson.progress.section, n - 1)];
      if (!sec) return;
      subtitle(answer, "student", []);
      setState("answering");
      try {
        lesson.requests++;
        const g = await ai.gradeAnswer({
          question: sec.checkQuestion.question,
          expected: sec.checkQuestion.expected,
          answer,
          tutor,
          knownIds: board.knownIds(),
          idPrefix: idPrefix(),
        });
        await perform(g.step);
      } catch (e) {
        on.error(asGeminiError(e));
        setState("asking");
        return;
      }
      engine.skipCheck();
    },

    skipCheck() {
      const w = checkWaiter;
      checkWaiter = null;
      w?.();
    },

    async replayCurrent() {
      const sec = lesson.sections[Math.min(lesson.progress.section, n - 1)];
      const idx = Math.max(0, lesson.progress.step - 1);
      const step = sec?.steps[idx];
      if (!step) return;
      await interrupt(async () => {
        const ids = step.board.flatMap((a) => ("id" in a ? [a.id] : []));
        board.flash(ids);
        await speaker.speak(step.say, tutor);
      });
    },

    jumpTo(entry) {
      board.flash(entry.itemIds);
    },
  };
  return engine;
}
