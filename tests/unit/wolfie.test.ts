import { describe, it, expect } from "vitest";
import { createWolfieSession, type WolfieSession } from "../../src/lesson/wolfie";
import type { TutorAi } from "../../src/ai/tutorAi";
import { GeminiError } from "../../src/ai/gemini";
import { normalizeStep } from "../../src/ai/schema";
import type { BoardView, BoardStyle } from "../../src/board/board";
import type { Speaker } from "../../src/speech/speech";
import type { Step, WriteAction } from "../../src/lesson/types";
import { isWrite } from "../../src/lesson/types";
import plan from "../fixtures/plan.json";
import wq from "../fixtures/wolfie-questions.json";
import wfb from "../fixtures/wolfie-feedback.json";
import wrep from "../fixtures/wolfie-report.json";

function fakeBoard() {
  const played: { step: Step; style: BoardStyle }[] = [];
  const ids = new Set<string>();
  const board: BoardView = {
    async play(step, _ms, style) {
      played.push({ step, style });
      const out = step.board.filter(isWrite).map((a) => (a as WriteAction).id);
      out.forEach((i) => ids.add(i));
      return out;
    },
    flash() {},
    onItemTap() {},
    knownIds: () => new Set(ids),
    drawCorrection() {},
    clear() {},
    load() {},
  };
  return { board, played };
}

const spoken: string[] = [];
const speaker: Speaker = {
  muted: false,
  async speak(t) {
    spoken.push(t);
  },
  stop() {},
  pause() {},
  resume() {},
};

function fakeAi(opts: { questionsError?: GeminiError } = {}) {
  const calls: string[] = [];
  const ai = {
    async wolfieQuestions() {
      calls.push("questions");
      if (opts.questionsError) throw opts.questionsError;
      return wq.questions.slice();
    },
    async wolfieFeedback(q: { answer: string; idPrefix: string; knownIds: Set<string> }) {
      calls.push(`feedback:${q.answer}`);
      return { praise: wfb.praise, missing: wfb.missing.slice(), step: normalizeStep(structuredClone(wfb.step), q.idPrefix, q.knownIds)! };
    },
    async wolfieReport(q: { exchanges: unknown[] }) {
      calls.push(`report:${q.exchanges.length}`);
      return normalizeStep(structuredClone(wrep), "report", new Set())!;
    },
  } as unknown as TutorAi;
  return { ai, calls };
}

function setup(opts: Parameters<typeof fakeAi>[0] = {}) {
  const b = fakeBoard();
  const a = fakeAi(opts);
  const messages: { who: string; text: string }[] = [];
  const states: WolfieSession["state"][] = [];
  const errors: GeminiError[] = [];
  const s = createWolfieSession({
    plan,
    ai: a.ai,
    board: b.board,
    speaker,
    on: { message: (m) => messages.push(m), state: (st) => states.push(st), error: (e) => errors.push(e) },
  });
  return { s, ...b, ...a, messages, states, errors };
}

describe("Wolfie session", () => {
  it("asks the questions in order and waits for answers", async () => {
    const t = setup();
    await t.s.begin();
    expect(t.messages).toEqual([{ who: "wolfie", text: wq.questions[0] }]);
    expect(t.s.state).toBe("listening");
  });

  it("feedback writes the missing points as bullets in Wolfie's colour, then asks the next question", async () => {
    const t = setup();
    await t.s.begin();
    await t.s.submit("Είναι η μετατροπή του αμμωνιακού αζώτου σε νιτρικά.");
    expect(t.calls).toContain("feedback:Είναι η μετατροπή του αμμωνιακού αζώτου σε νιτρικά.");
    const fb = t.played[0];
    expect(fb.style.color).toBe("var(--wolfie-ink)");
    const texts = fb.step.board.filter(isWrite).map((a) => (a as WriteAction).text);
    expect(texts).toEqual(["Ξέχασες:", "αερόβιες συνθήκες (O₂)", "ενδιάμεσο: NO₂⁻"]);
    expect(t.messages.map((m) => m.who)).toEqual(["wolfie", "student", "wolfie", "wolfie"]);
    expect(t.messages[2].text).toContain(wfb.praise);
    expect(t.messages[3].text).toBe(wq.questions[1]);
  });

  it("plays the final report after the last question", async () => {
    const t = setup();
    await t.s.begin();
    for (const a of ["α", "β", "γ"]) await t.s.submit(a);
    expect(t.calls[t.calls.length - 1]).toBe("report:3");
    expect(t.s.state).toBe("report");
    const last = t.played[t.played.length - 1].step;
    expect((last.board[0] as WriteAction).text).toBe("Τελική αναφορά κατανόησης");
  });

  it("finish() ends early with a report of the answers so far", async () => {
    const t = setup();
    await t.s.begin();
    await t.s.submit("α");
    await t.s.finish();
    expect(t.calls[t.calls.length - 1]).toBe("report:1");
    expect(t.s.state).toBe("report");
  });

  it("the daily limit puts the session in error with the Greek message", async () => {
    const t = setup({ questionsError: new GeminiError("rate_limited_day") });
    await t.s.begin();
    expect(t.s.state).toBe("error");
    expect(t.errors[0].greek).toContain("δωρεάν όριο");
  });
});
