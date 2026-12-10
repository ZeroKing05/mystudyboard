import { openDB, deleteDB, type IDBPDatabase } from "idb";
import type { Lesson, Stroke } from "./types";

const DB_NAME = "msb";
const KEY = "msb.geminiKey";
const MODEL = "msb.model";

type LessonSummary = Pick<Lesson, "id" | "title" | "createdAt" | "tutorId" | "progress"> & { sectionCount: number };

let dbPromise: Promise<IDBPDatabase> | null = null;

function db(): Promise<IDBPDatabase> {
  dbPromise ??= openDB(DB_NAME, 1, {
    upgrade(d) {
      d.createObjectStore("lessons", { keyPath: "id" });
      d.createObjectStore("sources");
      d.createObjectStore("ink");
    },
  });
  return dbPromise;
}

/** Test helper: closes and deletes the database. */
export async function resetDbForTests(): Promise<void> {
  if (dbPromise) (await dbPromise).close();
  dbPromise = null;
  await deleteDB(DB_NAME);
}

const newId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

export async function saveSource(name: string, bytes: Uint8Array): Promise<string> {
  const id = newId();
  await (await db()).put("sources", { name, bytes }, id);
  return id;
}

export async function loadSource(id: string): Promise<{ name: string; bytes: Uint8Array }> {
  const s = (await (await db()).get("sources", id)) as { name: string; bytes: Uint8Array } | undefined;
  if (!s) throw new Error(`source ${id} not found`);
  return { name: s.name, bytes: new Uint8Array(s.bytes) };
}

export async function saveLesson(l: Lesson): Promise<void> {
  // Structured clone keeps callers' objects detached from what is stored.
  await (await db()).put("lessons", structuredClone(l));
}

export async function loadLesson(id: string): Promise<Lesson | undefined> {
  return (await (await db()).get("lessons", id)) as Lesson | undefined;
}

export async function listLessons(): Promise<LessonSummary[]> {
  const all = (await (await db()).getAll("lessons")) as Lesson[];
  return all
    .sort((a, b) => b.createdAt - a.createdAt)
    .map(({ id, title, createdAt, tutorId, progress, plan }) => ({
      id,
      title,
      createdAt,
      tutorId,
      progress,
      sectionCount: plan.sections.length,
    }));
}

export async function deleteLesson(id: string): Promise<void> {
  const d = await db();
  const l = (await d.get("lessons", id)) as Lesson | undefined;
  const tx = d.transaction(["lessons", "sources", "ink"], "readwrite");
  for (const sid of l?.sourceIds ?? []) await tx.objectStore("sources").delete(sid);
  await tx.objectStore("ink").delete(id);
  await tx.objectStore("lessons").delete(id);
  await tx.done;
}

export async function saveInk(lessonId: string, strokes: Stroke[]): Promise<void> {
  await (await db()).put("ink", structuredClone(strokes), lessonId);
}

export async function loadInk(lessonId: string): Promise<Stroke[]> {
  return ((await (await db()).get("ink", lessonId)) as Stroke[] | undefined) ?? [];
}

export const settings = {
  getKey(): string | null {
    return localStorage.getItem(KEY);
  },
  setKey(k: string): void {
    localStorage.setItem(KEY, k.trim());
  },
  clearKey(): void {
    localStorage.removeItem(KEY);
  },
  getModel(): string | null {
    return localStorage.getItem(MODEL);
  },
  setModel(m: string): void {
    localStorage.setItem(MODEL, m);
  },
};
