// @vitest-environment node
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { filesToParts, INLINE_LIMIT_BYTES, extractPdfText } from "../../src/lesson/sources";
import { GeminiError } from "../../src/ai/gemini";

const fixture = new Uint8Array(readFileSync(new URL("../fixtures/lecture.pdf", import.meta.url)));

/** A fake "file" whose byte length is large without allocating it. */
function bigFile(name: string, size: number) {
  return { name, bytes: { length: size, byteLength: size } as unknown as Uint8Array };
}

describe("filesToParts", () => {
  it("sends small files inline as base64 PDF", async () => {
    const parts = await filesToParts([{ name: "a.pdf", bytes: fixture }]);
    expect(parts.length).toBe(1);
    const p = parts[0] as { inline_data: { mime_type: string; data: string } };
    expect(p.inline_data.mime_type).toBe("application/pdf");
    const decoded = Uint8Array.from(atob(p.inline_data.data), (c) => c.charCodeAt(0));
    expect(decoded).toEqual(fixture);
  });

  it("sends several small files as separate inline parts", async () => {
    const parts = await filesToParts([
      { name: "a.pdf", bytes: fixture },
      { name: "b.pdf", bytes: fixture },
    ]);
    expect(parts.length).toBe(2);
  });

  it("sends an over-limit file as extracted text", async () => {
    const seen: string[] = [];
    const parts = await filesToParts(
      [{ name: "small.pdf", bytes: fixture }, bigFile("huge.pdf", INLINE_LIMIT_BYTES + 1024 * 1024)],
      async (b) => {
        seen.push(String(b.length));
        return "Νιτροποίηση ".repeat(50);
      },
    );
    expect(seen).toEqual([String(INLINE_LIMIT_BYTES + 1024 * 1024)]);
    const kinds = parts.map((p) => ("text" in p ? "text" : "inline"));
    expect(kinds.sort()).toEqual(["inline", "text"]);
    const t = parts.find((p) => "text" in p) as { text: string };
    expect(t.text.startsWith("Αρχείο: huge.pdf\n")).toBe(true);
  });

  it("counts the base64 size against the limit: a 15 MB PDF (≈20 MB encoded) goes as text", async () => {
    const seen: string[] = [];
    const parts = await filesToParts([bigFile("slides.pdf", 15 * 1024 * 1024)], async (b) => {
      seen.push(String(b.length));
      return "Νιτροποίηση ".repeat(50);
    });
    expect(seen).toEqual([String(15 * 1024 * 1024)]);
    expect((parts[0] as { text: string }).text).toContain("Αρχείο: slides.pdf");
  });

  it("throws too_large with the scanned-PDF message when an over-limit file has no text", async () => {
    try {
      await filesToParts([bigFile("scan.pdf", INLINE_LIMIT_BYTES + 1)], async () => "   ");
      throw new Error("should throw");
    } catch (e) {
      expect(e).toBeInstanceOf(GeminiError);
      expect((e as GeminiError).code).toBe("too_large");
      expect((e as GeminiError).greek).toBe(
        "Το PDF φαίνεται σκαναρισμένο και είναι πολύ μεγάλο. Δοκίμασε μικρότερο αρχείο.",
      );
    }
  });

  it("throws on an empty file list", async () => {
    await expect(filesToParts([])).rejects.toThrow();
  });
});

describe("extractPdfText", () => {
  it("reads Greek text from the fixture lecture", async () => {
    const text = await extractPdfText(fixture.slice());
    expect(text).toContain("Νιτροποίηση");
  });
});
