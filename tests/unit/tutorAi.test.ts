import { describe, it, expect } from "vitest";
import { createTutorAi } from "../../src/ai/tutorAi";
import type { GeminiClient, Part } from "../../src/ai/gemini";
import { PLAN_SCHEMA, SECTION_SCHEMA, CORRECTION_SCHEMA } from "../../src/ai/schema";
import { tutorById } from "../../src/data/tutors";
import { GREEK_ONLY } from "../../src/ai/prompts";
import type { WriteAction } from "../../src/lesson/types";
import plan from "../fixtures/plan.json";
import section1 from "../fixtures/section1.json";
import answer from "../fixtures/answer.json";
import ink from "../fixtures/ink.json";
import grade from "../fixtures/grade.json";
import wq from "../fixtures/wolfie-questions.json";
import wfb from "../fixtures/wolfie-feedback.json";
import wrep from "../fixtures/wolfie-report.json";

type Req = { system: string; parts: Part[]; schema: object };

function fakeClient(reply: unknown) {
  const reqs: Req[] = [];
  const client: GeminiClient = {
    requestCount: 0,
    async generateJson<T>(req: Req) {
      reqs.push(req);
      return structuredClone(reply) as T;
    },
    async listModels() {
      return [];
    },
  };
  return { client, reqs };
}

const athena = tutorById("athena");
const textOf = (parts: Part[]) => parts.map((p) => ("text" in p ? p.text : "")).join("\n");

describe("tutorAi", () => {
  it("createPlan sends the parts with PLAN_SCHEMA and returns a normalized plan", async () => {
    const { client, reqs } = fakeClient(plan);
    const pdf: Part = { inline_data: { mime_type: "application/pdf", data: "AAA" } };
    const p = await createTutorAi(client).createPlan([pdf], athena);
    expect(reqs[0].schema).toBe(PLAN_SCHEMA);
    expect(reqs[0].parts).toContainEqual(pdf);
    expect(p.sections.length).toBe(3);
  });

  it("system prompt carries the tutor persona and the Greek-only rule", async () => {
    const { client, reqs } = fakeClient(plan);
    await createTutorAi(client).createPlan([{ text: "x" }], athena);
    expect(reqs[0].system).toContain(athena.style);
    expect(reqs[0].system).toContain(GREEK_ONLY);
  });

  it("generateSection sends only that section's notes and prefixes ids with s<index>", async () => {
    const { client, reqs } = fakeClient(section1);
    const sec = await createTutorAi(client).generateSection(plan, 1, athena);
    expect(reqs[0].schema).toBe(SECTION_SCHEMA);
    const t = textOf(reqs[0].parts);
    expect(t).toContain(plan.sections[1].notes);
    expect(t).not.toContain(plan.sections[2].notes);
    expect(t).not.toContain(plan.sections[0].notes);
    expect(reqs[0].parts.every((p) => "text" in p)).toBe(true);
    expect((sec.steps[0].board[0] as WriteAction).id).toBe("s1-n");
  });

  it("answerQuestion includes the question and the recent subtitle lines", async () => {
    const { client, reqs } = fakeClient(answer);
    const step = await createTutorAi(client).answerQuestion({
      question: "Τι είναι ο ευτροφισμός;",
      plan,
      section: 0,
      recent: ["Αν μείνει πολύ άζωτο στο νερό, προκαλεί ευτροφισμό."],
      tutor: athena,
      knownIds: new Set(),
      idPrefix: "q1",
    });
    const t = textOf(reqs[0].parts);
    expect(t).toContain("Τι είναι ο ευτροφισμός;");
    expect(t).toContain("Αν μείνει πολύ άζωτο στο νερό");
    expect((step.board[0] as WriteAction).id).toBe("q1-q");
  });

  it("explainItem names the item and the mode", async () => {
    const { client, reqs } = fakeClient(answer);
    await createTutorAi(client).explainItem({
      itemText: "NH₄⁺",
      mode: "simpler",
      plan,
      section: 0,
      tutor: athena,
      knownIds: new Set(),
      idPrefix: "e1",
    });
    const t = textOf(reqs[0].parts);
    expect(t).toContain("NH₄⁺");
    expect(t).toContain("πιο απλά");
  });

  it("gradeAnswer returns correctness and a normalized step", async () => {
    const { client } = fakeClient(grade);
    const g = await createTutorAi(client).gradeAnswer({
      question: "q",
      expected: "e",
      answer: "αμμωνιακό",
      tutor: athena,
      knownIds: new Set(),
      idPrefix: "g1",
    });
    expect(g.correct).toBe(true);
    expect((g.step.board[0] as WriteAction).id).toBe("g1-g");
  });

  it("checkInk sends the board picture as image/png inline data", async () => {
    const { client, reqs } = fakeClient(ink);
    const png = new Blob([new Uint8Array([137, 80, 78, 71])], { type: "image/png" });
    const c = await createTutorAi(client).checkInk({ png, context: "Εξίσωση", tutor: athena });
    expect(reqs[0].schema).toBe(CORRECTION_SCHEMA);
    const img = reqs[0].parts.find((p) => "inline_data" in p) as { inline_data: { mime_type: string; data: string } };
    expect(img.inline_data.mime_type).toBe("image/png");
    expect(img.inline_data.data).toBe(btoa(String.fromCharCode(137, 80, 78, 71)));
    expect(c.marks.length).toBe(2);
  });

  it("wolfieQuestions returns 3 to 5 strings", async () => {
    const many = { questions: ["a", "b", "c", "d", "e", "f", "g"] };
    expect((await createTutorAi(fakeClient(wq).client).wolfieQuestions(plan)).length).toBe(3);
    expect((await createTutorAi(fakeClient(many).client).wolfieQuestions(plan)).length).toBe(5);
  });

  it("the Greek-only rule names the Greek alphabet and forbids Greeklish", () => {
    expect(GREEK_ONLY).toContain("ελληνικό αλφάβητο");
    expect(GREEK_ONLY).toContain("Greeklish");
  });

  it("a question typed in Greeklish is sent as typed, under the Greek-alphabet rule", async () => {
    const { client, reqs } = fakeClient(answer);
    await createTutorAi(client).answerQuestion({
      question: "ti einai i nitropoiisi",
      plan,
      section: 0,
      recent: [],
      tutor: athena,
      knownIds: new Set(),
      idPrefix: "q1",
    });
    expect(reqs[0].parts.map((p) => ("text" in p ? p.text : "")).join("\n")).toContain("ti einai i nitropoiisi");
    expect(reqs[0].system).toContain(GREEK_ONLY);
  });

  it("Wolfie never asks a question in Greeklish", async () => {
    const qs = await createTutorAi(
      fakeClient({ questions: ["Ti einai i nitropoiisi kai giati xreiazetai;", "Τι γίνεται στην απονιτροποίηση;"] }).client,
    ).wolfieQuestions(plan);
    expect(qs).toEqual(["Έχω μια ερώτηση για σένα. Τι γίνεται στην απονιτροποίηση;"]);
  });

  it("Wolfie's prompts ask for friendly, direct questions without barking or repeats", async () => {
    const { client, reqs } = fakeClient(wq);
    await createTutorAi(client).wolfieQuestions(plan);
    const all = reqs[0].system + "\n" + reqs[0].parts.map((p) => ("text" in p ? p.text : "")).join("\n");
    expect(all).toContain("Μπορείς να μου πεις");
    expect(all).toContain("μην επαναλαμβάνεις λέξεις");
    expect(all).toContain("μία σύντομη φιλική πρόταση");
    expect(all.toLowerCase()).not.toContain("γουφ");
  });

  it("wolfieQuestions cleans every question for speaking", async () => {
    const qs = await createTutorAi(fakeClient({ questions: ["Γουφ! Τι τι γίνεται στην απονιτροποίηση;"] }).client)
      .wolfieQuestions(plan);
    expect(qs).toEqual(["Έχω μια ερώτηση για σένα. Τι γίνεται στην απονιτροποίηση;"]);
  });

  it("wolfieFeedback and wolfieReport normalize their steps", async () => {
    const fb = await createTutorAi(fakeClient(wfb).client).wolfieFeedback({
      question: "q",
      answer: "a",
      plan,
      knownIds: new Set(),
      idPrefix: "w1",
    });
    expect(fb.missing.length).toBe(2);
    expect((fb.step.board[0] as WriteAction).text).toBe("Ξέχασες:");
    const rep = await createTutorAi(fakeClient(wrep).client).wolfieReport({
      plan,
      exchanges: [{ question: "q", answer: "a", missing: ["x"] }],
    });
    expect((rep.board[0] as WriteAction).text).toBe("Τελική αναφορά κατανόησης");
  });

  describe("a Greeklish answer is asked for again once", () => {
    function replies(...rs: unknown[]) {
      const reqs: Req[] = [];
      const client: GeminiClient = {
        requestCount: 0,
        async generateJson<T>(req: Req) {
          reqs.push(req);
          return structuredClone(rs[Math.min(reqs.length - 1, rs.length - 1)]) as T;
        },
        async listModels() {
          return [];
        },
      };
      return { client, reqs };
    }
    const greeklish = { say: "I nitropoiisi einai i metatropi tis ammonias se nitrika.", actions: [] };
    const q = {
      question: "ti einai i nitropoiisi", plan, section: 0, recent: [], tutor: athena, knownIds: new Set<string>(), idPrefix: "q1",
    };

    it("answerQuestion retries and returns the Greek answer", async () => {
      const { client, reqs } = replies(greeklish, answer);
      const step = await createTutorAi(client).answerQuestion(q);
      expect(reqs).toHaveLength(2);
      expect(step.say).toBe((answer as { say: string }).say);
    });

    it("gives up with bad_output after the second Greeklish answer", async () => {
      const { client, reqs } = replies(greeklish);
      await expect(createTutorAi(client).explainItem({ ...q, itemText: "NH₄⁺", mode: "again" } as never)).rejects.toMatchObject({
        code: "bad_output",
      });
      expect(reqs).toHaveLength(2);
    });

    it("Wolfie's feedback retries too", async () => {
      const { client, reqs } = replies({ ...(wfb as object), step: greeklish }, wfb);
      await createTutorAi(client).wolfieFeedback({
        question: "Μπορείς να μου πεις τι είναι η νιτροποίηση;", answer: "ti einai", plan, knownIds: new Set(), idPrefix: "w1",
      } as never);
      expect(reqs).toHaveLength(2);
    });
  });
});
