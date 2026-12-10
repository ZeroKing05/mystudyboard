import { GeminiError } from "../ai/gemini";
import type { TutorAi } from "../ai/tutorAi";
import type { BoardView } from "../board/board";
import { tutorById } from "../data/tutors";
import { estimateMs, getSpeedFactor, type Speaker } from "../speech/speech";
import { boardStyle } from "./engine";
import type { LessonPlan, Step } from "./types";

export interface WolfieSession {
  begin(): Promise<void>;
  submit(answer: string): Promise<void>;
  finish(): Promise<void>;
  readonly state: "asking" | "listening" | "feedback" | "report" | "error";
}

export function createWolfieSession(deps: {
  plan: LessonPlan;
  ai: TutorAi;
  board: BoardView;
  speaker: Speaker;
  on: {
    message(m: { who: "wolfie" | "student"; text: string }): void;
    state(s: WolfieSession["state"]): void;
    error(e: GeminiError): void;
  };
}): WolfieSession {
  const { plan, ai, board, speaker, on } = deps;
  const wolfie = tutorById("wolfie");
  const style = boardStyle(wolfie);
  const speed = getSpeedFactor();
  let state: WolfieSession["state"] = "asking";
  let questions: string[] = [];
  let index = 0;
  let n = 0;
  const exchanges: { question: string; answer: string; missing: string[] }[] = [];

  const setState = (s: WolfieSession["state"]) => {
    state = s;
    on.state(s);
  };
  const fail = (e: unknown) => {
    setState("error");
    on.error(e instanceof GeminiError ? e : new GeminiError("server", undefined, String(e)));
  };
  const perform = (step: Step) =>
    Promise.all([speaker.speak(step.say, wolfie), board.play(step, estimateMs(step.say, wolfie.voice.rate) * speed, style)]);

  async function ask() {
    setState("asking");
    const q = questions[index];
    on.message({ who: "wolfie", text: q });
    await speaker.speak(q, wolfie);
    setState("listening");
  }

  async function report() {
    setState("feedback");
    try {
      const step = await ai.wolfieReport({ plan, exchanges });
      on.message({ who: "wolfie", text: step.say });
      await perform(step);
      setState("report");
    } catch (e) {
      fail(e);
    }
  }

  return {
    get state() {
      return state;
    },

    async begin() {
      setState("asking");
      try {
        questions = await ai.wolfieQuestions(plan);
      } catch (e) {
        fail(e);
        return;
      }
      index = 0;
      await ask();
    },

    async submit(answer) {
      if (state !== "listening" && state !== "error") return;
      on.message({ who: "student", text: answer });
      setState("feedback");
      const question = questions[index];
      try {
        const fb = await ai.wolfieFeedback({ question, answer, plan, knownIds: board.knownIds(), idPrefix: `w${n++}` });
        exchanges.push({ question, answer, missing: fb.missing });
        on.message({ who: "wolfie", text: [fb.praise, fb.step.say].filter(Boolean).join(" ") });
        await perform(fb.step);
      } catch (e) {
        fail(e);
        setState("listening");
        return;
      }
      index++;
      if (index < questions.length) await ask();
      else await report();
    },

    async finish() {
      if (state === "report") return;
      await report();
    },
  };
}
