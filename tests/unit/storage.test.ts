import "fake-indexeddb/auto";
import { describe, it, expect, beforeEach } from "vitest";
import {
  saveSource,
  loadSource,
  saveLesson,
  loadLesson,
  listLessons,
  deleteLesson,
  saveInk,
  loadInk,
  settings,
  resetDbForTests,
} from "../../src/lesson/storage";
import type { Lesson } from "../../src/lesson/types";
import plan from "../fixtures/plan.json";

function lesson(id: string, createdAt: number, sourceIds: string[] = []): Lesson {
  return {
    id,
    title: `Μάθημα ${id}`,
    createdAt,
    tutorId: "nora",
    sourceIds,
    plan,
    sections: [null, null, null],
    history: [],
    progress: { section: 0, step: 0, done: false },
    requests: 1,
  };
}

beforeEach(async () => {
  await resetDbForTests();
  localStorage.clear();
});

describe("storage", () => {
  it("round-trips a lesson with sections and progress", async () => {
    const l = lesson("a", 1);
    l.sections[0] = { steps: [{ say: "Γεια", board: [] }], checkQuestion: { question: "q", expected: "e" } };
    l.progress = { section: 1, step: 2, done: false };
    await saveLesson(l);
    expect(await loadLesson("a")).toEqual(l);
    expect(await loadLesson("missing")).toBeUndefined();
  });

  it("round-trips source bytes", async () => {
    const id = await saveSource("x.pdf", new Uint8Array([1, 2, 3]));
    const s = await loadSource(id);
    expect(s.name).toBe("x.pdf");
    expect(Array.from(s.bytes)).toEqual([1, 2, 3]);
  });

  it("lists lessons newest first with summary fields only", async () => {
    await saveLesson(lesson("old", 1));
    await saveLesson(lesson("new", 5));
    const list = await listLessons();
    expect(list.map((l) => l.id)).toEqual(["new", "old"]);
    expect(Object.keys(list[0]).sort()).toEqual(["createdAt", "id", "progress", "sectionCount", "title", "tutorId"]);
    expect(list[0].sectionCount).toBe(3);
  });

  it("deleteLesson removes its sources and ink", async () => {
    const sid = await saveSource("x.pdf", new Uint8Array([1]));
    await saveLesson(lesson("a", 1, [sid]));
    await saveInk("a", [{ tool: "pen", color: "#000", width: 3, points: [[0, 0], [1, 1]] }]);
    await deleteLesson("a");
    expect(await loadLesson("a")).toBeUndefined();
    await expect(loadSource(sid)).rejects.toThrow();
    expect(await loadInk("a")).toEqual([]);
  });

  it("round-trips ink and returns [] when none", async () => {
    expect(await loadInk("nope")).toEqual([]);
    const strokes = [{ tool: "highlighter" as const, color: "#ff0", width: 18, points: [[1, 2]] as [number, number][] }];
    await saveInk("a", strokes);
    expect(await loadInk("a")).toEqual(strokes);
  });

  it("setKey trims whitespace and newlines", () => {
    settings.setKey("  AIzaKEY123 \n");
    expect(settings.getKey()).toBe("AIzaKEY123");
    expect(localStorage.getItem("msb.geminiKey")).toBe("AIzaKEY123");
  });

  it("stores the model", () => {
    expect(settings.getModel()).toBeNull();
    settings.setModel("gemini-3.5-flash-lite");
    expect(localStorage.getItem("msb.model")).toBe("gemini-3.5-flash-lite");
  });
});
