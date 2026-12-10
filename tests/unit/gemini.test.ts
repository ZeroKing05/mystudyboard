import { describe, it, expect } from "vitest";
import { createGeminiClient, GeminiError, pickDefaultModel } from "../../src/ai/gemini";

type Call = { url: string; init: RequestInit };

function fakeFetch(responses: Array<{ status: number; body: unknown } | Error>) {
  const calls: Call[] = [];
  const impl = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const r = responses[Math.min(calls.length - 1, responses.length - 1)];
    if (r instanceof Error) throw r;
    return new Response(JSON.stringify(r.body), { status: r.status, headers: { "content-type": "application/json" } });
  }) as unknown as typeof fetch;
  return { impl, calls };
}

const ok = (obj: unknown) => ({
  status: 200,
  body: { candidates: [{ content: { parts: [{ text: JSON.stringify(obj) }] } }] },
});

const rate = (quotaId: string, delay = "7s") => ({
  status: 429,
  body: {
    error: {
      code: 429,
      status: "RESOURCE_EXHAUSTED",
      message: "quota",
      details: [
        { "@type": "type.googleapis.com/google.rpc.QuotaFailure", violations: [{ quotaId }] },
        { "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay: delay },
      ],
    },
  },
});

const req = { system: "SYS", parts: [{ text: "hello" }], schema: { type: "object" } };

function client(responses: Parameters<typeof fakeFetch>[0]) {
  const f = fakeFetch(responses);
  const sleeps: number[] = [];
  const c = createGeminiClient({
    apiKey: "K",
    model: "M",
    fetchImpl: f.impl,
    sleep: async (ms) => {
      sleeps.push(ms);
    },
  });
  return { c, calls: f.calls, sleeps };
}

async function codeOf(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    expect(e).toBeInstanceOf(GeminiError);
    return (e as GeminiError).code;
  }
  throw new Error("expected rejection");
}

describe("gemini client", () => {
  it("sends key header and JSON config", async () => {
    const { c, calls } = client([ok({ a: 1 })]);
    await c.generateJson(req);
    expect(calls[0].url.endsWith("/models/M:generateContent")).toBe(true);
    const headers = new Headers(calls[0].init.headers);
    expect(headers.get("x-goog-api-key")).toBe("K");
    const body = JSON.parse(String(calls[0].init.body));
    expect(body.systemInstruction.parts[0].text).toBe("SYS");
    expect(body.contents[0].parts).toEqual([{ text: "hello" }]);
    expect(body.generationConfig.responseMimeType).toBe("application/json");
    expect(body.generationConfig.responseSchema).toEqual({ type: "object" });
  });

  it("parses candidates[0].content.parts[0].text as JSON", async () => {
    const { c } = client([ok({ title: "Άζωτο" })]);
    expect(await c.generateJson(req)).toEqual({ title: "Άζωτο" });
  });

  it("joins multiple text parts before parsing", async () => {
    const { c } = client([
      { status: 200, body: { candidates: [{ content: { parts: [{ text: '{"a":' }, { text: "2}" }] } }] } },
    ]);
    expect(await c.generateJson(req)).toEqual({ a: 2 });
  });

  it("429 per-minute sleeps for retryDelay then retries once", async () => {
    const { c, calls, sleeps } = client([rate("GenerateRequestsPerMinutePerProjectPerModel-FreeTier"), ok({ a: 1 })]);
    expect(await c.generateJson(req)).toEqual({ a: 1 });
    expect(sleeps).toEqual([7000]);
    expect(calls.length).toBe(2);
  });

  it("429 per-minute twice throws rate_limited_minute", async () => {
    const r = rate("GenerateRequestsPerMinutePerProjectPerModel-FreeTier");
    const { c, calls } = client([r, r, r]);
    expect(await codeOf(c.generateJson(req))).toBe("rate_limited_minute");
    expect(calls.length).toBe(2);
  });

  it("caps the retry wait at 60 s", async () => {
    const { c, sleeps } = client([rate("PerMinute", "300s"), ok({})]);
    await c.generateJson(req);
    expect(sleeps).toEqual([60000]);
  });

  it("429 per-day throws rate_limited_day without retry", async () => {
    const { c, calls } = client([rate("GenerateRequestsPerDayPerProjectPerModel-FreeTier")]);
    const err = c.generateJson(req);
    expect(await codeOf(err)).toBe("rate_limited_day");
    expect(calls.length).toBe(1);
  });

  it("maps a bad key, network failure and payload size errors", async () => {
    const bad = client([
      { status: 400, body: { error: { code: 400, message: "API key not valid", status: "INVALID_ARGUMENT", details: [{ reason: "API_KEY_INVALID" }] } } },
    ]);
    expect(await codeOf(bad.c.generateJson(req))).toBe("bad_key");
    const net = client([new TypeError("Failed to fetch")]);
    expect(await codeOf(net.c.generateJson(req))).toBe("network");
    const big = client([{ status: 413, body: { error: { code: 413, message: "too big" } } }]);
    expect(await codeOf(big.c.generateJson(req))).toBe("too_large");
    const big2 = client([{ status: 400, body: { error: { code: 400, message: "Request payload size exceeds the limit" } } }]);
    expect(await codeOf(big2.c.generateJson(req))).toBe("too_large");
  });

  it("invalid JSON text retries once, then bad_output", async () => {
    const junk = { status: 200, body: { candidates: [{ content: { parts: [{ text: "not json" }] } }] } };
    const { c, calls } = client([junk, junk, junk]);
    expect(await codeOf(c.generateJson(req))).toBe("bad_output");
    expect(calls.length).toBe(2);
  });

  it("blocked prompt maps to blocked", async () => {
    const { c } = client([{ status: 200, body: { promptFeedback: { blockReason: "SAFETY" } } }]);
    expect(await codeOf(c.generateJson(req))).toBe("blocked");
  });

  it("counts every HTTP request", async () => {
    const { c } = client([rate("PerMinute"), ok({})]);
    await c.generateJson(req);
    expect(c.requestCount).toBe(2);
  });

  it("uses Greek user-facing messages", () => {
    expect(new GeminiError("bad_key").greek).toBe("Το κλειδί Gemini δεν είναι σωστό. Έλεγξέ το στις Ρυθμίσεις.");
    expect(new GeminiError("rate_limited_day").greek).toBe(
      "Έφτασες το δωρεάν όριο για σήμερα. Δοκίμασε ξανά αύριο ή άλλαξε μοντέλο στις Ρυθμίσεις.",
    );
    expect(new GeminiError("network").greek).toBe("Δεν υπάρχει σύνδεση στο ίντερνετ.");
  });

  it("listModels returns generateContent models without the models/ prefix", async () => {
    const { c, calls } = client([
      {
        status: 200,
        body: {
          models: [
            { name: "models/gemini-3.5-flash-lite", supportedGenerationMethods: ["generateContent", "countTokens"] },
            { name: "models/text-embedding-004", supportedGenerationMethods: ["embedContent"] },
          ],
        },
      },
    ]);
    expect(await c.listModels()).toEqual(["gemini-3.5-flash-lite"]);
    expect(new Headers(calls[0].init.headers).get("x-goog-api-key")).toBe("K");
  });
});

describe("pickDefaultModel", () => {
  it("picks the newest flash-lite", () => {
    expect(pickDefaultModel(["gemini-2.5-flash", "gemini-3.5-flash-lite", "gemini-3.1-flash-lite"])).toBe(
      "gemini-3.5-flash-lite",
    );
  });
  it("ignores preview/tts/image variants when a plain one exists", () => {
    expect(
      pickDefaultModel(["gemini-3.8-flash-lite-preview-tts", "gemini-3.5-flash-lite", "gemini-3.8-flash-lite-image"]),
    ).toBe("gemini-3.5-flash-lite");
  });
  it("falls back to the newest flash when no flash-lite exists", () => {
    expect(pickDefaultModel(["gemini-2.5-flash", "gemini-3.0-flash", "gemini-3.0-pro"])).toBe("gemini-3.0-flash");
  });
});
