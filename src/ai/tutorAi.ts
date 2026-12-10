import type { GeminiClient, Part } from "./gemini";
import { GeminiError } from "./gemini";
import {
  CORRECTION_SCHEMA,
  GRADE_SCHEMA,
  PLAN_SCHEMA,
  SECTION_SCHEMA,
  STEP_SCHEMA,
  WOLFIE_FB_SCHEMA,
  WOLFIE_Q_SCHEMA,
  normalizeCorrection,
  normalizePlan,
  normalizeSection,
  normalizeStep,
  cleanWolfieSay,
  isGreeklish,
} from "./schema";
import * as P from "./prompts";
import { tutorById, type Tutor } from "../data/tutors";
import type { Correction, Grade, LessonPlan, SectionScript, Step, WolfieFeedback } from "../lesson/types";

export interface TutorAi {
  createPlan(parts: Part[], tutor: Tutor): Promise<LessonPlan>;
  generateSection(plan: LessonPlan, index: number, tutor: Tutor): Promise<SectionScript>;
  answerQuestion(q: {
    question: string;
    plan: LessonPlan;
    section: number;
    recent: string[];
    tutor: Tutor;
    knownIds: Set<string>;
    idPrefix: string;
  }): Promise<Step>;
  explainItem(q: {
    itemText: string;
    mode: "again" | "simpler" | "example";
    plan: LessonPlan;
    section: number;
    tutor: Tutor;
    knownIds: Set<string>;
    idPrefix: string;
  }): Promise<Step>;
  gradeAnswer(q: {
    question: string;
    expected: string;
    answer: string;
    tutor: Tutor;
    knownIds: Set<string>;
    idPrefix: string;
  }): Promise<Grade>;
  checkInk(q: { png: Blob; context: string; tutor: Tutor }): Promise<Correction>;
  wolfieQuestions(plan: LessonPlan): Promise<string[]>;
  wolfieFeedback(q: {
    question: string;
    answer: string;
    plan: LessonPlan;
    knownIds: Set<string>;
    idPrefix: string;
  }): Promise<WolfieFeedback>;
  wolfieReport(q: { plan: LessonPlan; exchanges: { question: string; answer: string; missing: string[] }[] }): Promise<Step>;
}

const ROLE_TEACH = "Είσαι καθηγήτρια σε ιδιαίτερο μάθημα: μιλάς και ταυτόχρονα γράφεις στον πίνακα.";
const ROLE_PLAN = "Τώρα προετοιμάζεις το μάθημα διαβάζοντας τη διάλεξη.";
const ROLE_WOLFIE = "Είσαι ο μαθητής: η μαθήτρια σού εξηγεί, κι εσύ ελέγχεις και συμπληρώνεις.";

async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/**
 * Asks once more when the answer came back in Greeklish (the model sometimes mirrors a student who types in
 * Greeklish). Lesson sections have their own retry in the engine, so this is for the other calls.
 */
async function againIfGreeklish<T>(ask: () => Promise<T>): Promise<T> {
  try {
    return await ask();
  } catch (e) {
    if (e instanceof GeminiError && e.code === "bad_output" && /Greeklish/.test(e.message)) return ask();
    throw e;
  }
}

/** A step is required; an unusable one becomes a bad_output error. */
function requireStep(raw: unknown, idPrefix: string, knownIds: Set<string>): Step {
  const step = normalizeStep(raw, idPrefix, knownIds);
  if (!step) throw new GeminiError("bad_output", undefined, "empty step");
  return step;
}

export function createTutorAi(client: GeminiClient): TutorAi {
  const wolfie = tutorById("wolfie");
  const text = (t: string): Part => ({ text: t });

  return {
    async createPlan(parts, tutor) {
      const raw = await client.generateJson<unknown>({
        system: P.systemPrompt(tutor, ROLE_PLAN),
        parts: [...parts, text(P.planInstructions())],
        schema: PLAN_SCHEMA,
        temperature: 0.3,
      });
      return normalizePlan(raw);
    },

    async generateSection(plan, index, tutor) {
      const raw = await client.generateJson<unknown>({
        system: P.systemPrompt(tutor, ROLE_TEACH),
        parts: [text(P.sectionInstructions(plan, index))],
        schema: SECTION_SCHEMA,
      });
      return normalizeSection(raw, `s${index}`);
    },

    answerQuestion(q) {
      return againIfGreeklish(async () => {
        const raw = await client.generateJson<unknown>({
          system: P.systemPrompt(q.tutor, ROLE_TEACH),
          parts: [text(P.answerInstructions(q))],
          schema: STEP_SCHEMA,
        });
        return requireStep(raw, q.idPrefix, q.knownIds);
      });
    },

    explainItem(q) {
      return againIfGreeklish(async () => {
        const raw = await client.generateJson<unknown>({
          system: P.systemPrompt(q.tutor, ROLE_TEACH),
          parts: [text(P.explainInstructions(q))],
          schema: STEP_SCHEMA,
        });
        return requireStep(raw, q.idPrefix, q.knownIds);
      });
    },

    gradeAnswer(q) {
      return againIfGreeklish(async () => {
        const raw = await client.generateJson<{ correct?: unknown; step?: unknown }>({
          system: P.systemPrompt(q.tutor, ROLE_TEACH),
          parts: [text(P.gradeInstructions(q))],
          schema: GRADE_SCHEMA,
          temperature: 0.3,
        });
        return { correct: raw?.correct === true, step: requireStep(raw?.step, q.idPrefix, q.knownIds) };
      });
    },

    async checkInk(q) {
      const raw = await client.generateJson<unknown>({
        system: P.systemPrompt(q.tutor, ROLE_TEACH),
        parts: [
          { inline_data: { mime_type: "image/png", data: await blobToBase64(q.png) } },
          text(P.inkInstructions(q.context)),
        ],
        schema: CORRECTION_SCHEMA,
        temperature: 0.2,
      });
      return normalizeCorrection(raw);
    },

    async wolfieQuestions(plan) {
      const raw = await client.generateJson<{ questions?: unknown }>({
        system: P.systemPrompt(wolfie, ROLE_WOLFIE),
        parts: [text(P.wolfieQuestionsInstructions(plan))],
        schema: WOLFIE_Q_SCHEMA,
      });
      const qs = (Array.isArray(raw?.questions) ? raw.questions : [])
        .filter((x): x is string => typeof x === "string" && !!x.trim())
        .filter((x) => !isGreeklish(x))
        .slice(0, 5)
        .map((x, i) => cleanWolfieSay(x.trim(), i));
      if (!qs.length) throw new GeminiError("bad_output", undefined, "no wolfie questions");
      return qs;
    },

    wolfieFeedback(q) {
      return againIfGreeklish(async () => {
        const raw = await client.generateJson<{ praise?: unknown; missing?: unknown; step?: unknown }>({
          system: P.systemPrompt(wolfie, ROLE_WOLFIE),
          parts: [text(P.wolfieFeedbackInstructions(q))],
          schema: WOLFIE_FB_SCHEMA,
          temperature: 0.4,
        });
        const missing = (Array.isArray(raw?.missing) ? raw.missing : [])
          .filter((x): x is string => typeof x === "string" && !!x.trim())
          .map((x) => x.trim());
        const step = requireStep(raw?.step, q.idPrefix, q.knownIds);
        return {
          praise: typeof raw?.praise === "string" ? cleanWolfieSay(raw.praise.trim()) : "",
          missing,
          step: { ...step, say: cleanWolfieSay(step.say) },
        };
      });
    },

    wolfieReport(q) {
      return againIfGreeklish(async () => {
        const raw = await client.generateJson<unknown>({
          system: P.systemPrompt(wolfie, ROLE_WOLFIE),
          parts: [text(P.wolfieReportInstructions(q))],
          schema: STEP_SCHEMA,
        });
        const step = requireStep(raw, "report", new Set());
        return { ...step, say: cleanWolfieSay(step.say) };
      });
    },
  };
}
