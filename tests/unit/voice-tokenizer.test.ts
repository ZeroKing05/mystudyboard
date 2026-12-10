// @vitest-environment node
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { createTokenizer, type TokenizerJson } from "../../src/voice/tokenizer";

const read = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf-8"));
const vocab: TokenizerJson = read("../../public/voices/tokenizer.json");
const golden: { tokenizer: { text: string; ids: number[] }[] } = read("../fixtures/voices/golden.json");

describe("createTokenizer", () => {
  const tok = createTokenizer(vocab);

  it("has 200 golden cases from SentencePiece", () => {
    expect(golden.tokenizer).toHaveLength(200);
  });

  it("matches SentencePiece on every golden case", () => {
    const wrong = golden.tokenizer.filter((c) => JSON.stringify(tok.encode(c.text)) !== JSON.stringify(c.ids));
    expect(wrong.map((c) => c.text)).toEqual([]);
  });

  it("splits a Greek question into known pieces, with no unknown ids", () => {
    const ids = tok.encode("Τι είναι η νιτροποίηση;");
    expect(ids.length).toBeGreaterThan(3);
    expect(ids).not.toContain(vocab.unkId);
  });

  it("gives an empty list for empty text", () => {
    expect(tok.encode("")).toEqual([]);
  });
});
