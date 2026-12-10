import { GeminiError } from "./gemini";
import type {
  BoardAction,
  Correction,
  CorrectionMark,
  HighlightColor,
  LessonPlan,
  MarkAction,
  MarkKind,
  SectionScript,
  Step,
  WriteAction,
  WriteKind,
} from "../lesson/types";

/* ---------- Gemini response schemas (OpenAPI subset, no oneOf) ---------- */

const str = { type: "string" } as const;

const BOARD_ACTION = {
  type: "object",
  properties: {
    kind: {
      type: "string",
      enum: ["title", "text", "label", "bullet", "formula", "result", "underline", "circle", "box", "highlight", "arrow", "brace"],
    },
    id: str,
    text: str,
    place: { type: "string", enum: ["below", "right"] },
    indent: { type: "integer" },
    target: str,
    from: str,
    to: str,
    targets: { type: "array", items: str },
    color: { type: "string", enum: ["yellow", "pink", "lilac", "green"] },
  },
  required: ["kind"],
};

export const STEP_SCHEMA = {
  type: "object",
  properties: { say: str, board: { type: "array", items: BOARD_ACTION } },
  required: ["say", "board"],
};

export const PLAN_SCHEMA = {
  type: "object",
  properties: {
    title: str,
    sections: {
      type: "array",
      items: { type: "object", properties: { title: str, notes: str }, required: ["title", "notes"] },
    },
  },
  required: ["title", "sections"],
};

export const SECTION_SCHEMA = {
  type: "object",
  properties: {
    steps: { type: "array", items: STEP_SCHEMA },
    checkQuestion: { type: "object", properties: { question: str, expected: str }, required: ["question", "expected"] },
  },
  required: ["steps", "checkQuestion"],
};

export const GRADE_SCHEMA = {
  type: "object",
  properties: { correct: { type: "boolean" }, step: STEP_SCHEMA },
  required: ["correct", "step"],
};

export const CORRECTION_SCHEMA = {
  type: "object",
  properties: {
    say: str,
    marks: {
      type: "array",
      items: {
        type: "object",
        properties: {
          kind: { type: "string", enum: ["circle", "strike", "write"] },
          box: { type: "array", items: { type: "number" } },
          text: str,
        },
        required: ["kind", "box"],
      },
    },
  },
  required: ["say", "marks"],
};

export const WOLFIE_Q_SCHEMA = {
  type: "object",
  properties: { questions: { type: "array", items: str } },
  required: ["questions"],
};

export const WOLFIE_FB_SCHEMA = {
  type: "object",
  properties: { praise: str, missing: { type: "array", items: str }, step: STEP_SCHEMA },
  required: ["praise", "missing", "step"],
};

/* ---------- validators ---------- */

const WRITE_KINDS: WriteKind[] = ["title", "text", "label", "bullet", "formula", "result"];
const MARK_KINDS: MarkKind[] = ["underline", "circle", "box", "highlight", "arrow", "brace"];
const COLORS: HighlightColor[] = ["yellow", "pink", "lilac", "green"];
const MAX_SECTIONS = 20;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

/**
 * Normalizes one step. `knownIds` holds the full ids already on the board; ids created here
 * are added to it, so callers can thread one set through consecutive steps.
 */
export function normalizeStep(raw: unknown, idPrefix: string, knownIds: Set<string>): Step | null {
  if (!isObj(raw)) return null;
  const say = text(raw.say);
  const rawBoard = Array.isArray(raw.board) ? raw.board : [];
  const local = new Map<string, string>(); // AI id -> full id, for ids created in this step
  const board: BoardAction[] = [];
  let auto = 0;

  const resolve = (ref: unknown): string | null => {
    const r = text(ref);
    if (!r) return null;
    if (local.has(r)) return local.get(r)!;
    if (knownIds.has(r)) return r;
    if (knownIds.has(`${idPrefix}-${r}`)) return `${idPrefix}-${r}`;
    return null;
  };

  for (const a of rawBoard) {
    if (!isObj(a)) continue;
    const kind = a.kind as string;
    if ((WRITE_KINDS as string[]).includes(kind)) {
      const t = text(a.text);
      if (!t) continue;
      const aiId = text(a.id);
      let full = aiId ? `${idPrefix}-${aiId}` : `${idPrefix}-n${auto++}`;
      while (knownIds.has(full)) full = `${full}_${auto++}`;
      if (aiId) local.set(aiId, full);
      knownIds.add(full);
      const indentRaw = typeof a.indent === "number" ? Math.round(a.indent) : 0;
      const action: WriteAction = {
        kind: kind as WriteKind,
        id: full,
        text: t,
        place: a.place === "right" ? "right" : "below",
        indent: Math.max(0, Math.min(3, indentRaw)) as WriteAction["indent"],
      };
      board.push(action);
    } else if ((MARK_KINDS as string[]).includes(kind)) {
      const mark: MarkAction = { kind: kind as MarkKind };
      if (kind === "arrow") {
        const from = resolve(a.from);
        const to = resolve(a.to);
        if (!from || !to) continue;
        Object.assign(mark, { from, to });
      } else if (kind === "brace") {
        const targets = (Array.isArray(a.targets) ? a.targets : []).map(resolve).filter((x): x is string => !!x);
        if (!targets.length) continue;
        mark.targets = targets;
      } else {
        const target = resolve(a.target);
        if (!target) continue;
        mark.target = target;
        if (kind === "highlight") {
          mark.color = COLORS.includes(a.color as HighlightColor) ? (a.color as HighlightColor) : "yellow";
        }
      }
      board.push(mark);
    }
  }
  if (!say && !board.length) return null;
  rejectGreeklish(say, ...board.flatMap((a) => ("text" in a && typeof a.text === "string" ? [a.text] : [])));
  return { say, board };
}

export function normalizeSection(raw: unknown, idPrefix: string, knownIds: Set<string> = new Set()): SectionScript {
  const r = isObj(raw) ? raw : {};
  const steps: Step[] = [];
  for (const s of Array.isArray(r.steps) ? r.steps : []) {
    const step = normalizeStep(s, idPrefix, knownIds);
    if (step) steps.push(step);
  }
  if (!steps.length) throw new GeminiError("bad_output", undefined, "section has no valid steps");
  const cq = isObj(r.checkQuestion) ? r.checkQuestion : {};
  rejectGreeklish(text(cq.question));
  return { steps, checkQuestion: { question: text(cq.question), expected: text(cq.expected) } };
}

export function normalizePlan(raw: unknown): LessonPlan {
  const r = isObj(raw) ? raw : {};
  const sections = (Array.isArray(r.sections) ? r.sections : [])
    .filter(isObj)
    .map((s) => ({ title: text(s.title), notes: text(s.notes) }))
    .filter((s) => s.title)
    .slice(0, MAX_SECTIONS);
  if (!sections.length) throw new GeminiError("bad_output", undefined, "plan has no sections");
  return { title: text(r.title) || "Μάθημα", sections };
}

const clamp01 = (n: unknown) => (typeof n === "number" && isFinite(n) ? Math.max(0, Math.min(1, n)) : NaN);

export function normalizeCorrection(raw: unknown): Correction {
  const r = isObj(raw) ? raw : {};
  const marks: CorrectionMark[] = [];
  for (const m of Array.isArray(r.marks) ? r.marks : []) {
    if (!isObj(m) || !["circle", "strike", "write"].includes(m.kind as string)) continue;
    const b = Array.isArray(m.box) ? m.box.map(clamp01) : [];
    if (b.length !== 4 || b.some((n) => isNaN(n))) continue;
    const box: CorrectionMark["box"] = [Math.min(b[0], b[2]), Math.min(b[1], b[3]), Math.max(b[0], b[2]), Math.max(b[1], b[3])];
    const mark: CorrectionMark = { kind: m.kind as CorrectionMark["kind"], box };
    if (m.kind === "write") {
      const t = text(m.text);
      if (!t) continue;
      mark.text = t;
    }
    marks.push(mark);
  }
  return { say: text(r.say), marks };
}

// ---- Wolfie's spoken lines ----------------------------------------------------------------------------------

/**
 * A short friendly sentence before a question. Pocket TTS slurs short lines that open straight on a question
 * («Μπορείς…», «Μου λες…»); a sentence before it fixes that (tools/voices/README.md).
 */
export const WOLFIE_OPENERS = ["Έχω μια ερώτηση για σένα.", "Τώρα έχω άλλη μία ερώτηση για σένα."];

const plainWord = (w: string) =>
  w.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}-]/gu, "");
const isBark = (w: string) => {
  const parts = plainWord(w).split("-").filter(Boolean);
  return parts.length > 0 && parts.every((p) => /^(γουφ|woof|wouf|wuf|γαβ)+$/.test(p));
};
const endPunct = (w: string) => w.match(/[.!;?;…]+$/)?.[0] ?? "";
/**
 * Greek words doubled on purpose, where the doubling changes the meaning («σιγά σιγά» is "gradually", «ένα ένα»
 * "one at a time", «ίσα ίσα» "on the contrary"). Plain emphasis like «πολύ πολύ» is still collapsed.
 */
const DOUBLED_ON_PURPOSE = new Set("σιγα λιγο ενα ενας μια μια δυο τρια βημα κομματι τωρα μολις ισα".split(" "));
const trailing = (w: string) => w.match(/[^\p{L}\p{N}]+$/u)?.[0] ?? "";
const bare = (w: string) => w.replace(/[^\p{L}\p{N}]+$/u, "");

/** Wolfie's line as he should say it: no barking, no doubled words, a friendly sentence before a question. */
export function cleanWolfieSay(s: string, questionIndex = 0): string {
  const words: string[] = [];
  for (const w of s.split(/\s+/).filter(Boolean)) {
    if (!isBark(w)) {
      words.push(w);
      continue;
    }
    // keep the sentence end a dropped bark carried: «το είπες, γαβ.» → «το είπες.»
    const end = endPunct(w);
    if (end && words.length && !endPunct(words[words.length - 1])) {
      words[words.length - 1] = bare(words[words.length - 1]) + end;
    }
  }
  let changed = true;
  while (changed) {
    changed = false;
    for (let i = 0; i < words.length && !changed; i++) {
      for (const n of [3, 2, 1]) {
        if (i + 2 * n > words.length) continue;
        const a = words.slice(i, i + n).map(plainWord).join(" ");
        const b = words.slice(i + n, i + 2 * n).map(plainWord).join(" ");
        if (!a || a !== b) continue;
        // a word repeated across a sentence end is two sentences, not a stutter
        if (endPunct(words[i + n - 1])) continue;
        if (n === 1 && DOUBLED_ON_PURPOSE.has(a)) continue;
        // keep the first copy, with the punctuation that followed the second
        words[i + n - 1] = bare(words[i + n - 1]) + trailing(words[i + 2 * n - 1]);
        words.splice(i + n, n);
        changed = true;
        break;
      }
    }
  }
  let out = words.join(" ").trim();
  if (!out) return out;
  out = out.charAt(0).toUpperCase() + out.slice(1);
  const firstEnd = out.match(/[.!;?;…]/)?.[0];
  if (firstEnd === ";" || firstEnd === "?" || firstEnd === ";") {
    out = `${WOLFIE_OPENERS[questionIndex % WOLFIE_OPENERS.length]} ${out}`;
  }
  return out;
}

// ---- Greek alphabet only ------------------------------------------------------------------------------------

const UNIT = /^(mg|μg|g|kg|mL|ml|L|l|km|m|cm|mm|nm|h|min|s|d|pH|ppm)(\/[A-Za-z]+)?[.,;:!?]?$/;

/**
 * Small Greek words as they look in Greeklish; scientific Latin names never contain them. Words that are also
 * ordinary English or French words («to», «i», «me», «de», «den», «ego»…) are left out.
 */
const GREEKLISH_WORDS = new Set(
  ("kai ke einai ine eimai ime ta tou twn ti oi ena enas mia na tha gia apo " +
    "pou poy pws oti otan alla giati sto sti stin ston stis stous kala nai oxi ochi esy afto poli poly " +
    "pio exei echei exoun mou sou sas ginetai").split(" "),
);
/** English and French function words: a line full of them is a quotation, not Greeklish («to» counts for neither). */
const FOREIGN_WORDS = new Set(
  ("the of and is are was were be by with from this that these which in on for an as it its or not into " +
    "le la les des est et du une un je de en que qui").split(" "),
);

/**
 * True when a line is Greek written in Latin letters: after dropping formulas, symbols, units, digits, capitals
 * abbreviations and Latin terms in brackets, at least 40 % of the letters left (and at least 8) are Latin, and
 * small Greek words («kai», «einai», «gia»…) are among them, more than English or French ones («the», «of»,
 * «de»…). That keeps Latin names like «Nitrosomonas» and quoted English or French definitions allowed.
 */
export function isGreeklish(s: string): boolean {
  const kept = s
    .replace(/\([^()]*[A-Za-z][^()]*\)/g, " ")
    .split(/\s+/)
    .filter((w) => !/[0-9₀-₉⁰-⁹⁺⁻]/.test(w) && !UNIT.test(w) && !/^[A-Z]{1,6}[.,;:!?]?$/.test(w))
    .join(" ");
  const latin = (kept.match(/[A-Za-z]/g) ?? []).length;
  const greek = (kept.match(/[\u0370-\u03FF\u1F00-\u1FFF]/g) ?? []).length;
  const words = kept.toLowerCase().split(/[^a-z]+/);
  const greeklish = words.filter((w) => GREEKLISH_WORDS.has(w)).length;
  const foreign = words.filter((w) => FOREIGN_WORDS.has(w)).length;
  return latin >= 8 && latin / (latin + greek) >= 0.4 && greeklish > 0 && greeklish > foreign;
}

function rejectGreeklish(...lines: string[]) {
  if (lines.some(isGreeklish)) throw new GeminiError("bad_output", undefined, "Greeklish output");
}
