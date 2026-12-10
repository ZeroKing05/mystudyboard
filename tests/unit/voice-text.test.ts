// @vitest-environment node
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { createTokenizer, type TokenizerJson } from "../../src/voice/tokenizer";
import { speakable, prepareChunks } from "../../src/voice/text";

const read = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf-8"));
const tok = createTokenizer(read("../../public/voices/tokenizer.json") as TokenizerJson);
const golden: { chunks: { text: string; chunks: string[] }[] } = read("../fixtures/voices/golden.json");

const words = (s: string) => s.toLowerCase().split(/\s+/).filter(Boolean);

describe("speakable", () => {
  it("reads chemistry formulas as words", () => {
    const s = speakable("NH₄⁺ → NO₂⁻");
    expect(s).toContain("αμμώνιο");
    expect(s).toContain("νιτρώδη");
    expect(s).not.toMatch(/[A-Za-z₀-₉⁺⁻→]/);
  });

  it("reads percentages", () => {
    expect(speakable("25%")).toBe("είκοσι πέντε τοις εκατό");
  });

  it("leaves no digits", () => {
    expect(speakable("Το 2024 είχε 3 στάδια")).toBe("Το δύο χιλιάδες είκοσι τέσσερα είχε τρία στάδια");
    expect(speakable("Σε 3 ώρες και 3,5 mg/L")).toBe(
      "Σε τρεις ώρες και τρία κόμμα πέντε χιλιοστόγραμμα ανά λίτρο",
    );
    expect(speakable("1.000 και 115 και 100")).toBe("χίλια και εκατόν δεκαπέντε και εκατό");
  });

  it("drops emoji and markdown", () => {
    expect(speakable("**Μπράβο!** 😀 Δες το [σχήμα](https://x.y) ✨")).toBe("Μπράβο! Δες το σχήμα");
  });

  it("spells short Latin abbreviations", () => {
    expect(speakable("pH 7")).toBe("πι έιτς επτά");
  });

  it("reads ranges and abbreviations with digits", () => {
    expect(speakable("25-30 °C")).toBe("είκοσι πέντε έως τριάντα βαθμούς Κελσίου");
    expect(speakable("pH 7,5–8")).toBe("πι έιτς επτά κόμμα πέντε έως οκτώ");
    expect(speakable("BOD₅")).toBe("μπι όου ντι πέντε");
  });

  it("keeps plain Greek as it is", () => {
    const t = "Η απονιτροποίηση γίνεται χωρίς οξυγόνο, σε ανοξικές συνθήκες.";
    expect(speakable(t)).toBe(t);
  });
});

describe("prepareChunks", () => {
  it("matches pocket-tts chunking on the golden texts", () => {
    // golden chunks are split_into_best_sentences output; generation capitalises each one again
    const capital = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
    for (const c of golden.chunks) {
      expect(prepareChunks(c.text, tok).map((x) => x.text)).toEqual(c.chunks.map(capital));
    }
  });

  it("keeps every chunk within 50 tokens and loses no words", () => {
    const all = golden.chunks.map((c) => c.text).join(" ");
    const long = `${all} ${all}`;
    expect(tok.encode(long).length).toBeGreaterThan(140);
    const chunks = prepareChunks(long, tok);
    for (const c of chunks) expect(tok.encode(c.text).length).toBeLessThanOrEqual(50);
    expect(words(chunks.map((c) => c.text).join(" "))).toEqual(words(long));
  });

  it("gives one chunk, with the short-text tail, for a short word", () => {
    expect(prepareChunks("ναι", tok)).toEqual([{ text: "Ναι", framesAfterEos: 5 }]);
  });

  it("gives longer lines one frame of tail plus two", () => {
    expect(prepareChunks("Η νιτροποίηση γίνεται σε δύο στάδια.", tok)).toEqual([
      { text: "Η νιτροποίηση γίνεται σε δύο στάδια.", framesAfterEos: 3 },
    ]);
  });

  it("gives nothing for empty text", () => {
    expect(prepareChunks("   ", tok)).toEqual([]);
  });
});

describe("tokenizer decode", () => {
  it("turns ids back into the text", () => {
    const t = "Τι είναι η νιτροποίηση; NH₄⁺";
    expect(tok.decode(tok.encode(t))).toBe(t);
  });
});
