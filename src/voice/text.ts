/**
 * Text for the voice: `speakable` turns what the board shows into words the model can read aloud, and
 * `prepareChunks` ports pocket-tts `split_into_best_sentences` + `prepare_text_prompt` (Greek config).
 */
import type { Tokenizer } from "./tokenizer";

export const MAX_CHUNK_TOKENS = 50;

type Gender = "n" | "f";

const UNITS = ["μηδέν", "ένα", "δύο", "τρία", "τέσσερα", "πέντε", "έξι", "επτά", "οκτώ", "εννέα", "δέκα", "έντεκα",
  "δώδεκα", "δεκατρία", "δεκατέσσερα", "δεκαπέντε", "δεκαέξι", "δεκαεπτά", "δεκαοκτώ", "δεκαεννέα"];
const UNITS_F: Record<number, string> = { 1: "μία", 3: "τρεις", 4: "τέσσερις", 13: "δεκατρείς", 14: "δεκατέσσερις" };
const TENS = ["", "", "είκοσι", "τριάντα", "σαράντα", "πενήντα", "εξήντα", "εβδομήντα", "ογδόντα", "ενενήντα"];
const HUNDREDS = ["", "εκατό", "διακόσια", "τριακόσια", "τετρακόσια", "πεντακόσια", "εξακόσια", "επτακόσια",
  "οκτακόσια", "εννιακόσια"];

const unit = (n: number, g: Gender) => (g === "f" && UNITS_F[n]) || UNITS[n];
const hundreds = (h: number, g: Gender) => (g === "f" && h > 1 ? HUNDREDS[h].replace(/α$/, "ες") : HUNDREDS[h]);

function below1000(n: number, g: Gender): string {
  const h = Math.floor(n / 100);
  const r = n % 100;
  const parts: string[] = [];
  if (h) parts.push(h === 1 ? (r ? "εκατόν" : "εκατό") : hundreds(h, g));
  if (r && r < 20) parts.push(unit(r, g));
  else if (r) parts.push(TENS[Math.floor(r / 10)], ...(r % 10 ? [unit(r % 10, g)] : []));
  return parts.join(" ");
}

/** A whole number in Greek words. Above a billion it reads digit by digit. */
export function numberWords(n: number, g: Gender = "n"): string {
  if (n === 0) return UNITS[0];
  if (n >= 1e9) return String(n).split("").map((d) => UNITS[+d]).join(" ");
  const m = Math.floor(n / 1e6);
  const t = Math.floor(n / 1000) % 1000;
  const rest = n % 1000;
  const parts: string[] = [];
  if (m) parts.push(m === 1 ? "ένα εκατομμύριο" : `${below1000(m, "n")} εκατομμύρια`);
  if (t) parts.push(t === 1 ? "χίλια" : `${below1000(t, "f")} χιλιάδες`);
  if (rest) parts.push(below1000(rest, g));
  return parts.join(" ");
}

function decimalWords(digits: string): string {
  const zeros = digits.match(/^0*/)![0].length;
  const rest = digits.slice(zeros);
  return [...Array(zeros).fill(UNITS[0]), ...(rest ? [numberWords(+rest)] : [])].join(" ");
}

/** Units after a number: [plural words, gender for the number, words after «ανά»]. */
const UNIT_WORDS: Record<string, [string, Gender, string]> = {
  "%": ["τοις εκατό", "n", ""],
  "°C": ["βαθμούς Κελσίου", "f", ""],
  mg: ["χιλιοστόγραμμα", "n", "χιλιοστόγραμμο"],
  μg: ["μικρογραμμάρια", "n", "μικρογραμμάριο"],
  g: ["γραμμάρια", "n", "γραμμάριο"],
  kg: ["κιλά", "n", "κιλό"],
  mL: ["χιλιοστόλιτρα", "n", "χιλιοστόλιτρο"],
  ml: ["χιλιοστόλιτρα", "n", "χιλιοστόλιτρο"],
  L: ["λίτρα", "n", "λίτρο"],
  l: ["λίτρα", "n", "λίτρο"],
  km: ["χιλιόμετρα", "n", "χιλιόμετρο"],
  m: ["μέτρα", "n", "μέτρο"],
  cm: ["εκατοστά", "n", "εκατοστό"],
  mm: ["χιλιοστά", "n", "χιλιοστό"],
  nm: ["νανόμετρα", "n", "νανόμετρο"],
  h: ["ώρες", "f", "ώρα"],
  min: ["λεπτά", "n", "λεπτό"],
  s: ["δευτερόλεπτα", "n", "δευτερόλεπτο"],
  d: ["ημέρες", "f", "ημέρα"],
};
const UNIT_KEYS = Object.keys(UNIT_WORDS).filter((k) => /^[a-zμ]+$/i.test(k)).sort((a, b) => b.length - a.length);
const NUMBER = new RegExp(
  String.raw`(?<![A-Za-z\d])(\d{1,3}(?:\.\d{3})+(?![\d,.]\d)|\d+)(?:[.,](\d+))?` +
    String.raw`(?:\s*(%|°C)|\s*(${UNIT_KEYS.join("|")})(?:\/(${UNIT_KEYS.join("|")}))?(?![A-Za-zΑ-Ωα-ωά-ώ]))?`,
  "g",
);

/** Feminine or masculine plurals take «τρεις/τέσσερις»: «τρεις ώρες», «τέσσερις μήνες». */
const takesF = (word: string) => /(ες|οι|εις)$/.test(word);

function readNumbers(s: string): string {
  return s.replace(NUMBER, (match, whole: string, dec: string | undefined, sym, u, per, offset: number) => {
    const key: string | undefined = sym ?? u;
    const next = s.slice(offset + match.length).trim().split(/[\s,.;!?]/)[0] ?? "";
    const g: Gender = key ? UNIT_WORDS[key][1] : takesF(next) ? "f" : "n";
    const n = +whole.replaceAll(".", "");
    let out = dec ? `${numberWords(n)} κόμμα ${decimalWords(dec)}` : numberWords(n, g);
    if (key) out += ` ${UNIT_WORDS[key][0]}`;
    if (per) out += ` ανά ${UNIT_WORDS[per][2]}`;
    return out;
  });
}

const SUB = "₀₁₂₃₄₅₆₇₈₉";
const SUP = "⁰¹²³⁴⁵⁶⁷⁸⁹";
const plainDigits = (s: string) =>
  s.replace(/[₀-₉]/g, (c) => String(SUB.indexOf(c))).replace(/[⁰-⁹]/g, (c) => String(SUP.indexOf(c)));

/** Formulas from the lecture domain, keyed with plain digits and +/- charges. */
const FORMULAS: Record<string, string> = {
  "NH4+": "αμμώνιο",
  NH4: "αμμώνιο",
  NH3: "αμμωνία",
  "NO2-": "νιτρώδη",
  NO2: "νιτρώδη",
  "NO3-": "νιτρικά",
  NO3: "νιτρικά",
  N2: "άζωτο",
  O2: "οξυγόνο",
  CO2: "διοξείδιο του άνθρακα",
  H2O: "νερό",
};
const FORMULA = /(?<![A-Za-z0-9])[A-Z][A-Za-z0-9₀-₉⁰-⁹]*[⁺⁻+-]?(?![A-Za-z0-9])/g;

const LETTERS: Record<string, string> = {
  a: "έι", b: "μπι", c: "σι", d: "ντι", e: "ι", f: "εφ", g: "τζι", h: "έιτς", i: "άι", j: "τζέι", k: "κέι",
  l: "ελ", m: "εμ", n: "εν", o: "όου", p: "πι", q: "κιου", r: "αρ", s: "ες", t: "τι", u: "γιου", v: "βι",
  w: "ντάμπλιου", x: "εξ", y: "γουάι", z: "ζεντ",
};

/** Short Latin abbreviations (pH, DNA, CH₄) letter by letter; longer Latin words stay as they are. */
function spellLatin(s: string): string {
  return s.replace(/(?<![A-Za-z])[A-Za-z][A-Za-z0-9₀-₉⁰-⁹⁺⁻]*(?![A-Za-z])/g, (w) => {
    const letters = w.replace(/[^A-Za-z]/g, "");
    const abbreviation = letters.length <= 3 || /\d|[₀-₉⁰-⁹⁺⁻]|[A-Z].*[A-Z]|[a-z][A-Z]/.test(w);
    if (!abbreviation || letters.length > 5) return w;
    return plainDigits(w)
      .replace(/[A-Za-z]/g, (c) => ` ${LETTERS[c.toLowerCase()]} `)
      .replace(/\d+/g, (d) => ` ${numberWords(+d)} `)
      .replace(/⁺/g, " συν ")
      .replace(/⁻/g, " πλην ")
      .trim();
  });
}

const SYMBOLS: [RegExp, string][] = [
  [/→|⟶|=>/g, " γίνεται "],
  [/←/g, " από "],
  [/≈/g, " περίπου "],
  [/±/g, " συν πλην "],
  [/×/g, " επί "],
  [/÷/g, " διά "],
  [/≤/g, " μικρότερο ή ίσο από "],
  [/≥/g, " μεγαλύτερο ή ίσο από "],
  [/\s<\s/g, " μικρότερο από "],
  [/\s>\s/g, " μεγαλύτερο από "],
  [/\s=\s|=/g, " ίσον "],
  [/\s\+\s/g, " συν "],
  [/&/g, " και "],
];

/** What the voice reads for a line the board shows. */
export function speakable(text: string): string {
  let s = text
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/^\s*(?:[-•*>]|#+)\s+/gm, "")
    .replace(/[*_`#~]+/g, "");
  s = s.replace(FORMULA, (f) => {
    const key = plainDigits(f).replace("⁺", "+").replace("⁻", "-");
    return FORMULAS[key] ?? FORMULAS[key.replace(/[+-]$/, "")] ?? f;
  });
  for (const [re, words] of SYMBOLS) s = s.replace(re, words);
  s = plainDigits(s).replace(/(\d)\s*[-–—]\s*(?=\d)/g, "$1 έως ");
  s = readNumbers(s);
  s = spellLatin(s);
  s = s.replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}\u{20E3}]/gu, "");
  return s.replace(/\s+/g, " ").replace(/\s+([,.;:!?…])/g, "$1").trim();
}

// ---- pocket-tts chunking -------------------------------------------------------------------------------------

const isDigit = (c: string | undefined) => !!c && /[\p{Nd}²³¹⁰-⁹₀-₉]/u.test(c);
const isUpper = (c: string) => c !== c.toLowerCase() && c === c.toUpperCase();

/** pocket-tts `prepare_text_prompt` with the Greek config; null for empty text. */
function prepareText(text: string): { text: string; framesAfterEos: number } | null {
  let t = text.trim();
  if (!t) return null;
  t = t.replaceAll("\n", " ").replaceAll("\r", " ").replaceAll("  ", " ");
  const framesAfterEos = (t.split(/\s+/).filter(Boolean).length <= 4 ? 3 : 1) + 2;
  const [first] = Array.from(t);
  if (!isUpper(first)) t = first.toUpperCase() + t.slice(first.length);
  return { text: t, framesAfterEos };
}

function boundaries(tokens: number[], marks: Set<number>, tok: Tokenizer | null): number[] {
  const out = [0];
  let previous = false;
  tokens.forEach((t, i) => {
    if (marks.has(t)) {
      previous = true;
      return;
    }
    if (previous) {
      const decimal =
        tok !== null &&
        (() => {
          const before = tok.decode(tokens.slice(0, i));
          const after = tok.decode(tokens.slice(i));
          return before.length >= 2 && before.at(-1) === "." && isDigit(before.at(-2)) && isDigit(after[0]);
        })();
      if (!decimal) out.push(i);
    }
    previous = false;
  });
  out.push(tokens.length);
  return out;
}

function segments(tokens: number[], at: number[], tok: Tokenizer): [number, string][] {
  return at.slice(0, -1).map((start, i) => [at[i + 1] - start, tok.decode(tokens.slice(start, at[i + 1]))]);
}

/** Splits text into chunks of ≤ 50 tokens the way pocket-tts does, each ready for generation. */
export function prepareChunks(text: string, tok: Tokenizer): { text: string; framesAfterEos: number }[] {
  const prepared = prepareText(text);
  if (!prepared) return [];
  const tokens = tok.encode(prepared.text.trim());
  const sentenceEnds = new Set(tok.encode(".!...?").slice(1));
  const fallback = new Set(tok.encode(",;:").slice(1));
  const refined: [number, string][] = [];
  for (const [count, sentence] of segments(tokens, boundaries(tokens, sentenceEnds, tok), tok)) {
    if (count <= MAX_CHUNK_TOKENS) {
      refined.push([count, sentence]);
      continue;
    }
    const sub = tok.encode(sentence.trim());
    const parts = segments(sub, boundaries(sub, fallback, null), tok);
    if (parts.length > 1) refined.push(...parts);
    else refined.push([count, sentence]);
  }
  const chunks: string[] = [];
  let current = "";
  let size = 0;
  for (const [count, sentence] of refined) {
    if (!current) {
      [current, size] = [sentence, count];
    } else if (size + count > MAX_CHUNK_TOKENS) {
      chunks.push(current.trim());
      [current, size] = [sentence, count];
    } else {
      current += " " + sentence;
      size += count;
    }
  }
  if (current) chunks.push(current.trim());
  return chunks.map(prepareText).filter((c): c is { text: string; framesAfterEos: number } => c !== null);
}
