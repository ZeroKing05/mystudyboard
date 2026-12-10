import { describe, it, expect } from "vitest";
import { normalizePlan, normalizeSection, normalizeStep, normalizeCorrection, cleanWolfieSay, isGreeklish } from "../../src/ai/schema";
import { GeminiError } from "../../src/ai/gemini";
import type { WriteAction, MarkAction } from "../../src/lesson/types";

const w = (id: string, text = "κείμενο", extra: Record<string, unknown> = {}) => ({ kind: "text", id, text, ...extra });

describe("normalizeStep", () => {
  it("drops an action with an unknown kind", () => {
    const s = normalizeStep({ say: "Γεια", board: [w("a"), { kind: "sparkle", id: "b", text: "x" }] }, "s0", new Set());
    expect(s!.board.map((a) => a.kind)).toEqual(["text"]);
  });

  it("drops a write action with empty text", () => {
    const s = normalizeStep({ say: "Γεια", board: [w("a", "  "), w("b")] }, "s0", new Set());
    expect(s!.board.map((a) => (a as WriteAction).id)).toEqual(["s0-b"]);
  });

  it("drops a mark whose target is not a known id", () => {
    const s = normalizeStep(
      {
        say: "Γεια",
        board: [w("a"), { kind: "underline", target: "a" }, { kind: "circle", target: "ghost" }, { kind: "underline", target: "old" }],
      },
      "s1",
      new Set(["s1-old"]),
    );
    const marks = s!.board.filter((a) => a.kind !== "text") as MarkAction[];
    expect(marks.map((m) => m.target)).toEqual(["s1-a", "s1-old"]);
  });

  it("accepts a target that is already a full known id", () => {
    const s = normalizeStep({ say: "x", board: [{ kind: "circle", target: "s0-a" }] }, "s1", new Set(["s0-a"]));
    expect((s!.board[0] as MarkAction).target).toBe("s0-a");
  });

  it("prefixes ids and rewrites arrow and brace references", () => {
    const s = normalizeStep(
      {
        say: "x",
        board: [w("a"), w("b"), { kind: "arrow", from: "a", to: "b" }, { kind: "brace", targets: ["a", "b", "zzz"] }],
      },
      "s2",
      new Set(),
    );
    expect((s!.board[0] as WriteAction).id).toBe("s2-a");
    const arrow = s!.board[2] as MarkAction;
    expect([arrow.from, arrow.to]).toEqual(["s2-a", "s2-b"]);
    expect((s!.board[3] as MarkAction).targets).toEqual(["s2-a", "s2-b"]);
  });

  it("gives write actions without an id a generated unique id", () => {
    const s = normalizeStep({ say: "x", board: [{ kind: "text", text: "α" }, { kind: "text", text: "β" }] }, "s0", new Set());
    const ids = s!.board.map((a) => (a as WriteAction).id);
    expect(new Set(ids).size).toBe(2);
    expect(ids.every((i) => i.startsWith("s0-"))).toBe(true);
  });

  it("de-duplicates an id already used on the board", () => {
    const s = normalizeStep({ say: "x", board: [w("a")] }, "s0", new Set(["s0-a"]));
    expect((s!.board[0] as WriteAction).id).not.toBe("s0-a");
  });

  it("defaults place to below and clamps indent to 0..3", () => {
    const s = normalizeStep(
      { say: "x", board: [w("a", "t", { indent: 9 }), w("b", "t", { place: "right", indent: -2 }), w("c", "t", { place: "weird" })] },
      "s0",
      new Set(),
    );
    const [a, b, c] = s!.board as WriteAction[];
    expect([a.place, a.indent]).toEqual(["below", 3]);
    expect([b.place, b.indent]).toEqual(["right", 0]);
    expect(c.place).toBe("below");
  });

  it("drops highlight colours it does not know", () => {
    const s = normalizeStep({ say: "x", board: [w("a"), { kind: "highlight", target: "a", color: "neon" }] }, "s0", new Set());
    expect((s!.board[1] as MarkAction).color).toBe("yellow");
  });

  it("drops a step with empty say and no actions", () => {
    expect(normalizeStep({ say: " ", board: [{ kind: "nope" }] }, "s0", new Set())).toBeNull();
    expect(normalizeStep("garbage", "s0", new Set())).toBeNull();
  });

  it("keeps a step that only speaks", () => {
    expect(normalizeStep({ say: "Μόνο λόγια" }, "s0", new Set())).toEqual({ say: "Μόνο λόγια", board: [] });
  });
});

describe("normalizeSection", () => {
  it("normalizes steps across the section so later marks can point at earlier steps", () => {
    const sec = normalizeSection(
      {
        steps: [
          { say: "Πρώτο", board: [w("t", "Άζωτο", { kind: "title" })] },
          { say: "Δεύτερο", board: [{ kind: "underline", target: "t" }] },
        ],
        checkQuestion: { question: "Τι είναι;", expected: "Στοιχείο" },
      },
      "s3",
    );
    expect(sec.steps.length).toBe(2);
    expect((sec.steps[1].board[0] as MarkAction).target).toBe("s3-t");
    expect(sec.checkQuestion.question).toBe("Τι είναι;");
  });

  it("throws bad_output when there are zero valid steps", () => {
    expect(() => normalizeSection({ steps: [{ say: "", board: [] }] }, "s0")).toThrowError(GeminiError);
    try {
      normalizeSection({}, "s0");
    } catch (e) {
      expect((e as GeminiError).code).toBe("bad_output");
    }
  });

  it("fills a missing check question with an empty one", () => {
    const sec = normalizeSection({ steps: [{ say: "x" }] }, "s0");
    expect(sec.checkQuestion).toEqual({ question: "", expected: "" });
  });
});

describe("normalizePlan", () => {
  it("throws bad_output when there are no sections", () => {
    expect(() => normalizePlan({ title: "x", sections: [] })).toThrowError(GeminiError);
  });

  it("drops sections without a title and trims to at most 20", () => {
    const sections = Array.from({ length: 25 }, (_, i) => ({ title: `Ενότητα ${i}`, notes: "σημειώσεις" }));
    sections.splice(1, 0, { title: "", notes: "x" });
    const p = normalizePlan({ title: " Άζωτο ", sections });
    expect(p.sections.length).toBe(20);
    expect(p.title).toBe("Άζωτο");
    expect(p.sections[1].title).toBe("Ενότητα 1");
  });

  it("uses a default title", () => {
    expect(normalizePlan({ sections: [{ title: "a", notes: "b" }] }).title).toBe("Μάθημα");
  });
});

describe("normalizeCorrection", () => {
  it("clamps boxes to 0..1 and orders corners", () => {
    const c = normalizeCorrection({
      say: "Πρόσεξε",
      marks: [
        { kind: "circle", box: [0.8, 1.4, -0.2, 0.3] },
        { kind: "write", box: [0.1, 0.1, 0.2, 0.2], text: "3x = 12" },
        { kind: "bogus", box: [0, 0, 1, 1] },
        { kind: "strike", box: [0, 0] },
      ],
    });
    expect(c.marks.length).toBe(2);
    expect(c.marks[0].box).toEqual([0, 0.3, 0.8, 1]);
    expect(c.marks[1].text).toBe("3x = 12");
  });

  it("drops write marks without text", () => {
    const c = normalizeCorrection({ say: "x", marks: [{ kind: "write", box: [0, 0, 1, 1] }] });
    expect(c.marks).toEqual([]);
  });
});

describe("cleanWolfieSay", () => {
  it("drops barking and repeated words, and puts a friendly sentence before an opening question", () => {
    expect(cleanWolfieSay("Γουφ γουφ! Πες μου, πες μου τι είναι;")).toBe("Έχω μια ερώτηση για σένα. Πες μου τι είναι;");
  });

  it("leaves a line that already opens with a friendly sentence", () => {
    expect(cleanWolfieSay("Τέλεια! Μπορείς να μου πεις τι είναι;")).toBe("Τέλεια! Μπορείς να μου πεις τι είναι;");
  });

  it("removes barking in any spelling", () => {
    expect(cleanWolfieSay("Woof! Ωραία το είπες, γαβ γαβ.")).toBe("Ωραία το είπες.");
    expect(cleanWolfieSay("ΓΟΎΦ-γουφ! Μπράβο σου.")).toBe("Μπράβο σου.");
  });

  it("collapses a repeated word or phrase of up to three words", () => {
    expect(cleanWolfieSay("Μπράβο μπράβο, το είπες πολύ πολύ καλά.")).toBe("Μπράβο, το είπες πολύ καλά.");
    expect(cleanWolfieSay("Θα μου πεις, θα μου πεις τι κάνουν τα βακτήρια;")).toBe(
      "Έχω μια ερώτηση για σένα. Θα μου πεις τι κάνουν τα βακτήρια;",
    );
  });

  it("varies the opener by question number", () => {
    const a = cleanWolfieSay("Τι γίνεται μετά;", 0);
    const b = cleanWolfieSay("Τι γίνεται μετά;", 1);
    expect(a).not.toBe(b);
    expect(b).toMatch(/^[^;]+[.!] Τι γίνεται μετά;$/);
  });

  it("keeps statements as they are", () => {
    expect(cleanWolfieSay("Η νιτροποίηση θέλει οξυγόνο.")).toBe("Η νιτροποίηση θέλει οξυγόνο.");
  });
});

describe("isGreeklish", () => {
  it("spots Greek written in Latin letters", () => {
    expect(isGreeklish("Ti einai i nitropoiisi kai giati xreiazetai oxygono")).toBe(true);
    expect(isGreeklish("Kalimera! Simera tha mathoume gia to azoto.")).toBe(true);
  });

  it("allows formulas, symbols, units and short Latin terms in Greek text", () => {
    expect(isGreeklish("Η αμμωνία (NH₄⁺) γίνεται NO₂⁻ με O₂")).toBe(false);
    expect(isGreeklish("pH 7")).toBe(false);
    expect(isGreeklish("Το BOD₅ είναι 250 mg/L στα λύματα")).toBe(false);
    expect(isGreeklish("Τα βακτήρια Nitrosomonas (Nitrosomonas europaea) κάνουν τη νιτροποίηση")).toBe(false);
    expect(isGreeklish("")).toBe(false);
    expect(isGreeklish("Nitrosomonas, Nitrobacter")).toBe(false);
    expect(isGreeklish("Escherichia coli και Pseudomonas")).toBe(false);
  });
});

describe("Greek alphabet only", () => {
  const step = (say: string, text = "Νιτροποίηση") => ({ say, board: [{ kind: "title", id: "t", text }] });

  it("a section with a Greeklish line is bad output", () => {
    expect(() => normalizeSection({ steps: [step("Ti einai i nitropoiisi kai giati xreiazetai")] }, "s0")).toThrow(
      expect.objectContaining({ code: "bad_output" }),
    );
  });

  it("Greeklish written on the board is bad output too", () => {
    expect(() => normalizeStep(step("Ας δούμε.", "Nitropoiisi kai apo-nitropoiisi"), "a", new Set())).toThrow(
      expect.objectContaining({ code: "bad_output" }),
    );
  });

  it("Greek with formulas passes", () => {
    expect(normalizeStep(step("Η αμμωνία NH₄⁺ γίνεται NO₂⁻.", "NH₄⁺ → NO₂⁻"), "a", new Set())?.say).toBe(
      "Η αμμωνία NH₄⁺ γίνεται NO₂⁻.",
    );
  });
});

describe("review fixes: English and French are not Greeklish", () => {
  it.each([
    "Ammonia is converted to nitrite by bacteria",
    "I like to go to school every day",
    "Je viens de Paris et j'aime la chimie",
    "To nitrogen cycle",
    "The den of the ego is in the ton of tin",
    "Denitrification is the reduction of nitrate to nitrogen gas",
  ])("%s", (line) => {
    expect(isGreeklish(line)).toBe(false);
  });

  it.each(["ti einai i nitropoiisi", "Kalimera, to mathima simera einai gia to azoto", "pws ginetai afto?"])(
    "still catches %s",
    (line) => {
      expect(isGreeklish(line)).toBe(true);
    },
  );
});

describe("review fixes: Wolfie keeps sentence ends and Greek doubled phrases", () => {
  it("does not merge a word repeated across a sentence end", () => {
    expect(cleanWolfieSay("Μίλησες για το άζωτο. Άζωτο είναι το N₂.")).toBe("Μίλησες για το άζωτο. Άζωτο είναι το N₂.");
  });

  it.each(["Σιγά σιγά η αμμωνία γίνεται νιτρώδη.", "Λίγο λίγο μαθαίνεις.", "Τα βακτήρια δουλεύουν ένα ένα."])(
    "keeps «%s»",
    (line) => {
      expect(cleanWolfieSay(line)).toBe(line);
    },
  );

  it("still collapses a real doubled word", () => {
    expect(cleanWolfieSay("Μπράβο μπράβο, το είπες σωστά σωστά.")).toBe("Μπράβο, το είπες σωστά.");
  });
});
