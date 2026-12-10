import type { Page, Route } from "@playwright/test";
import { readFileSync } from "node:fs";

const fx = (name: string) => JSON.parse(readFileSync(new URL(`../fixtures/${name}`, import.meta.url), "utf8"));

export type Kind =
  | "models"
  | "plan"
  | "section0"
  | "section1"
  | "section2"
  | "answer"
  | "grade"
  | "ink"
  | "wolfieQuestions"
  | "wolfieFeedback"
  | "wolfieReport";

export interface GeminiCall {
  kind: Kind;
  body: any;
  text: string;
}

type ErrorSpec = { status: number; body: unknown };

export const ERR = {
  badKey: {
    status: 400,
    body: { error: { code: 400, message: "API key not valid. Please pass a valid API key.", status: "INVALID_ARGUMENT", details: [{ reason: "API_KEY_INVALID" }] } },
  },
  perDay: {
    status: 429,
    body: {
      error: {
        code: 429,
        message: "Quota exceeded",
        status: "RESOURCE_EXHAUSTED",
        details: [{ "@type": "type.googleapis.com/google.rpc.QuotaFailure", violations: [{ quotaId: "GenerateRequestsPerDayPerProjectPerModel-FreeTier" }] }],
      },
    },
  },
} satisfies Record<string, ErrorSpec>;

function classify(body: any): Kind {
  const props = body?.generationConfig?.responseSchema?.properties ?? {};
  const text: string = (body?.contents?.[0]?.parts ?? []).map((p: any) => p.text ?? "").join("\n");
  if (props.sections) return "plan";
  if (props.steps) {
    const m = /διδάσκεις την ενότητα (\d+)/.exec(text);
    const i = m ? Number(m[1]) - 1 : 0;
    return (["section0", "section1", "section2"] as const)[Math.min(i, 2)];
  }
  if (props.correct) return "grade";
  if (props.marks) return "ink";
  if (props.questions) return "wolfieQuestions";
  if (props.praise) return "wolfieFeedback";
  if (text.includes("Τελική αναφορά κατανόησης")) return "wolfieReport";
  return "answer";
}

const FIXTURE: Record<Exclude<Kind, "models">, string> = {
  plan: "plan.json",
  section0: "section0.json",
  section1: "section1.json",
  section2: "section2.json",
  answer: "answer.json",
  grade: "grade.json",
  ink: "ink.json",
  wolfieQuestions: "wolfie-questions.json",
  wolfieFeedback: "wolfie-feedback.json",
  wolfieReport: "wolfie-report.json",
};

/**
 * Routes every Gemini request to fixtures. `errors[kind]` answers that kind with an error
 * (once per array entry, then normally).
 */
export async function mockGemini(page: Page, errors: Partial<Record<Kind, ErrorSpec[]>> = {}) {
  const calls: GeminiCall[] = [];
  await page.route("https://generativelanguage.googleapis.com/**", async (route: Route) => {
    const req = route.request();
    const json = (status: number, body: unknown) =>
      route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body), headers: { "access-control-allow-origin": "*" } });
    if (req.method() === "OPTIONS") {
      return route.fulfill({
        status: 204,
        headers: {
          "access-control-allow-origin": "*",
          "access-control-allow-headers": "*",
          "access-control-allow-methods": "GET, POST, OPTIONS",
        },
      });
    }
    let kind: Kind;
    let body: any = null;
    if (req.method() === "GET") kind = "models";
    else {
      body = req.postDataJSON();
      kind = classify(body);
    }
    const text = (body?.contents?.[0]?.parts ?? []).map((p: any) => p.text ?? "").join("\n");
    calls.push({ kind, body, text });
    const queued = errors[kind];
    if (queued?.length) {
      const e = queued.shift()!;
      return json(e.status, e.body);
    }
    if (kind === "models") {
      return json(200, {
        models: [
          { name: "models/gemini-3.5-flash-lite", supportedGenerationMethods: ["generateContent"] },
          { name: "models/gemini-3.8-flash", supportedGenerationMethods: ["generateContent"] },
        ],
      });
    }
    return json(200, { candidates: [{ content: { parts: [{ text: JSON.stringify(fx(FIXTURE[kind])) }] } }] });
  });
  return calls;
}

/** Starts the app with a saved key, skipping setup. */
export async function seedKey(page: Page, key = "AIzaTESTKEY") {
  await page.addInitScript((k) => {
    if (!localStorage.getItem("msb.geminiKey")) {
      localStorage.setItem("msb.geminiKey", k);
      localStorage.setItem("msb.model", "gemini-3.5-flash-lite");
    }
  }, key);
}

export const LECTURE = new URL("../fixtures/lecture.pdf", import.meta.url).pathname;
