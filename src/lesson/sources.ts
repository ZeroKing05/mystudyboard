import { GeminiError, type Part } from "../ai/gemini";

/**
 * Budget for inline PDF data in one request, measured as base64 (what is actually sent).
 * Gemini's whole request must stay under ~20 MB; base64 makes a file a third larger.
 */
export const INLINE_LIMIT_BYTES = 18 * 1024 * 1024;
const encodedSize = (n: number) => 4 * Math.ceil(n / 3);
const MIN_TEXT_CHARS = 200;
const SCANNED_TOO_LARGE = "Το PDF φαίνεται σκαναρισμένο και είναι πολύ μεγάλο. Δοκίμασε μικρότερο αρχείο.";

export interface SourceFile {
  name: string;
  bytes: Uint8Array;
}

function toBase64(bytes: Uint8Array): string {
  let bin = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(bin);
}

/** Extracts the text layer of a PDF with pdf.js (loaded lazily). */
export async function extractPdfText(bytes: Uint8Array): Promise<string> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  if (typeof document !== "undefined" && !pdfjs.GlobalWorkerOptions.workerSrc) {
    const worker = await import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url");
    pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  }
  const task = pdfjs.getDocument({ data: bytes, useSystemFonts: false });
  const doc = await task.promise;
  const pages: string[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const content = await page.getTextContent();
    const line = content.items.map((it) => ("str" in it ? it.str : "")).join(" ");
    pages.push(`[Σελίδα ${i}]\n${line}`);
  }
  await task.destroy();
  return pages.join("\n\n");
}

/**
 * Turns lecture PDFs into Gemini parts. Everything goes inline as PDF when it fits; otherwise the
 * largest files are sent as extracted text until the inline rest fits.
 */
export async function filesToParts(
  files: SourceFile[],
  extractText: (bytes: Uint8Array) => Promise<string> = extractPdfText,
): Promise<Part[]> {
  if (!files.length) throw new Error("no files");
  const asText = new Set<SourceFile>();
  let inlineTotal = files.reduce((n, f) => n + encodedSize(f.bytes.length), 0);
  for (const f of [...files].sort((a, b) => b.bytes.length - a.bytes.length)) {
    if (inlineTotal <= INLINE_LIMIT_BYTES) break;
    asText.add(f);
    inlineTotal -= encodedSize(f.bytes.length);
  }
  const parts: Part[] = [];
  for (const f of files) {
    if (asText.has(f)) {
      const text = (await extractText(f.bytes)).trim();
      if (text.length < MIN_TEXT_CHARS) throw new GeminiError("too_large", SCANNED_TOO_LARGE, f.name);
      parts.push({ text: `Αρχείο: ${f.name}\n${text}` });
    } else {
      parts.push({ inline_data: { mime_type: "application/pdf", data: toBase64(f.bytes) } });
    }
  }
  return parts;
}
