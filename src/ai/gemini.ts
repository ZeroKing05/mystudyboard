export type GeminiErrorCode =
  | "bad_key"
  | "rate_limited_minute"
  | "rate_limited_day"
  | "network"
  | "too_large"
  | "blocked"
  | "bad_output"
  | "server";

const GREEK: Record<GeminiErrorCode, string> = {
  bad_key: "Το κλειδί Gemini δεν είναι σωστό. Έλεγξέ το στις Ρυθμίσεις.",
  rate_limited_minute: "Πολλά αιτήματα μέσα σε λίγο χρόνο. Περίμενε ένα λεπτό και πάτησε «Δοκίμασε ξανά».",
  rate_limited_day: "Έφτασες το δωρεάν όριο για σήμερα. Δοκίμασε ξανά αύριο ή άλλαξε μοντέλο στις Ρυθμίσεις.",
  network: "Δεν υπάρχει σύνδεση στο ίντερνετ.",
  too_large: "Το αρχείο είναι πολύ μεγάλο. Δοκίμασε μικρότερο αρχείο.",
  blocked: "Το AI αρνήθηκε να απαντήσει σε αυτό. Δοκίμασε να το διατυπώσεις αλλιώς.",
  bad_output: "Το AI έδωσε μια απάντηση που δεν μπορέσαμε να διαβάσουμε. Πάτησε «Δοκίμασε ξανά».",
  server: "Η υπηρεσία AI δεν απαντά αυτή τη στιγμή. Δοκίμασε ξανά σε λίγο.",
};

export class GeminiError extends Error {
  code: GeminiErrorCode;
  greek: string;
  constructor(code: GeminiErrorCode, greek?: string, detail?: string) {
    super(detail ? `${code}: ${detail}` : code);
    this.name = "GeminiError";
    this.code = code;
    this.greek = greek ?? GREEK[code];
  }
}

export type Part = { text: string } | { inline_data: { mime_type: string; data: string } };

export interface GeminiClient {
  generateJson<T>(req: { system: string; parts: Part[]; schema: object; temperature?: number }): Promise<T>;
  listModels(): Promise<string[]>;
  requestCount: number;
}

const API = "https://generativelanguage.googleapis.com/v1beta";
const MAX_WAIT_MS = 60_000;

interface ApiErrorBody {
  error?: { code?: number; message?: string; status?: string; details?: Array<Record<string, unknown>> };
}

function parseDelay(s: unknown): number | null {
  if (typeof s !== "string") return null;
  const m = /^([\d.]+)s$/.exec(s.trim());
  return m ? Math.round(parseFloat(m[1]) * 1000) : null;
}

/** Turns a non-OK response into a GeminiError, plus the retry wait for per-minute limits. */
function classify(status: number, body: ApiErrorBody): { err: GeminiError; waitMs?: number } {
  const e = body.error ?? {};
  const message = e.message ?? "";
  const details = e.details ?? [];
  if (status === 429) {
    let perDay = false;
    let waitMs: number | undefined;
    for (const d of details) {
      const type = String(d["@type"] ?? "");
      if (type.endsWith("QuotaFailure")) {
        const v = (d.violations as Array<{ quotaId?: string }>) ?? [];
        if (v.some((x) => /PerDay/i.test(x.quotaId ?? ""))) perDay = true;
      }
      if (type.endsWith("RetryInfo")) waitMs = parseDelay(d.retryDelay) ?? undefined;
    }
    if (perDay) return { err: new GeminiError("rate_limited_day", undefined, message) };
    return { err: new GeminiError("rate_limited_minute", undefined, message), waitMs: waitMs ?? 20_000 };
  }
  if (status === 413 || /payload size|too large/i.test(message)) {
    return { err: new GeminiError("too_large", undefined, message) };
  }
  const keyBad =
    details.some((d) => d.reason === "API_KEY_INVALID") || /api key not valid|API_KEY_INVALID/i.test(message);
  if (keyBad || status === 401 || status === 403) return { err: new GeminiError("bad_key", undefined, message) };
  return { err: new GeminiError("server", undefined, `${status} ${message}`) };
}

function versionOf(id: string): number[] {
  const m = /gemini-(\d+(?:\.\d+)*)/.exec(id);
  return m ? m[1].split(".").map(Number) : [0];
}

function cmpVersion(a: number[], b: number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

const VARIANT = /(tts|image|audio|live|embedding|thinking|exp)/i;

export function pickDefaultModel(ids: string[]): string {
  const newest = (list: string[]) => [...list].sort((a, b) => cmpVersion(versionOf(b), versionOf(a)))[0];
  const usable = ids.filter((id) => !VARIANT.test(id));
  const plain = (list: string[]) => list.filter((id) => !/preview/i.test(id));
  for (const pool of [plain(usable), usable]) {
    const lite = pool.filter((id) => id.includes("flash-lite"));
    if (lite.length) return newest(lite);
  }
  for (const pool of [plain(usable), usable]) {
    const flash = pool.filter((id) => id.includes("flash"));
    if (flash.length) return newest(flash);
  }
  return ids[0];
}

export function createGeminiClient(opts: {
  apiKey: string;
  model: string;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}): GeminiClient {
  const doFetch = opts.fetchImpl ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const headers = { "content-type": "application/json", "x-goog-api-key": opts.apiKey };

  const client: GeminiClient = {
    requestCount: 0,

    async listModels() {
      const res = await send(`${API}/models?pageSize=200`, { method: "GET", headers });
      const body = (await res.json()) as {
        models?: Array<{ name: string; supportedGenerationMethods?: string[] }>;
      };
      return (body.models ?? [])
        .filter((m) => m.supportedGenerationMethods?.includes("generateContent"))
        .map((m) => m.name.replace(/^models\//, ""));
    },

    async generateJson<T>(req: { system: string; parts: Part[]; schema: object; temperature?: number }) {
      const body = JSON.stringify({
        systemInstruction: { parts: [{ text: req.system }] },
        contents: [{ role: "user", parts: req.parts }],
        generationConfig: {
          responseMimeType: "application/json",
          responseSchema: req.schema,
          temperature: req.temperature ?? 0.7,
        },
      });
      const url = `${API}/models/${encodeURIComponent(opts.model)}:generateContent`;
      let badOutputs = 0;
      for (;;) {
        const res = await send(url, { method: "POST", headers, body });
        const data = (await res.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> }; finishReason?: string }>;
          promptFeedback?: { blockReason?: string };
        };
        if (data.promptFeedback?.blockReason) throw new GeminiError("blocked", undefined, data.promptFeedback.blockReason);
        const cand = data.candidates?.[0];
        if (cand?.finishReason === "SAFETY" || cand?.finishReason === "PROHIBITED_CONTENT") {
          throw new GeminiError("blocked", undefined, cand.finishReason);
        }
        const text = (cand?.content?.parts ?? []).map((p) => p.text ?? "").join("");
        try {
          return JSON.parse(text) as T;
        } catch {
          badOutputs++;
          if (badOutputs >= 2) throw new GeminiError("bad_output", undefined, text.slice(0, 200));
        }
      }
    },
  };

  /** One HTTP exchange with the single per-minute retry. Returns an OK response or throws GeminiError. */
  async function send(url: string, init: RequestInit): Promise<Response> {
    let retried = false;
    for (;;) {
      let res: Response;
      client.requestCount++;
      try {
        res = await doFetch(url, init);
      } catch (e) {
        throw new GeminiError("network", undefined, String(e));
      }
      if (res.ok) return res;
      let body: ApiErrorBody = {};
      try {
        body = (await res.json()) as ApiErrorBody;
      } catch {
        /* non-JSON error page */
      }
      const { err, waitMs } = classify(res.status, body);
      if (err.code === "rate_limited_minute" && !retried) {
        retried = true;
        await sleep(Math.min(waitMs ?? 20_000, MAX_WAIT_MS));
        continue;
      }
      throw err;
    }
  }

  return client;
}
