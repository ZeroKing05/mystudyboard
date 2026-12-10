import type { TutorId } from "../data/tutors";

export type WriteKind = "title" | "text" | "label" | "bullet" | "formula" | "result";
export type MarkKind = "underline" | "circle" | "box" | "highlight" | "arrow" | "brace";
export type HighlightColor = "yellow" | "pink" | "lilac" | "green";

export interface WriteAction {
  kind: WriteKind;
  id: string;
  text: string;
  place: "below" | "right";
  indent: 0 | 1 | 2 | 3;
}

export interface MarkAction {
  kind: MarkKind;
  target?: string;
  from?: string;
  to?: string;
  targets?: string[];
  color?: HighlightColor;
}

export type BoardAction = WriteAction | MarkAction;

export interface Step {
  say: string;
  board: BoardAction[];
}

export interface PlanSection {
  title: string;
  /** Detailed Greek source notes: facts, definitions, formulas, numbers. */
  notes: string;
}

export interface LessonPlan {
  title: string;
  sections: PlanSection[];
}

export interface SectionScript {
  steps: Step[];
  checkQuestion: { question: string; expected: string };
}

export interface SubtitleEntry {
  /** Seconds since lesson start. */
  t: number;
  text: string;
  section: number;
  step: number;
  itemIds: string[];
  who: "tutor" | "student" | "wolfie";
}

export interface Lesson {
  id: string;
  title: string;
  createdAt: number;
  tutorId: TutorId;
  sourceIds: string[];
  plan: LessonPlan;
  sections: (SectionScript | null)[];
  history: SubtitleEntry[];
  progress: { section: number; step: number; done: boolean };
  requests: number;
}

export interface Stroke {
  tool: "pen" | "highlighter";
  color: string;
  width: number;
  /** Points in board units. */
  points: [number, number][];
}

export interface CorrectionMark {
  kind: "circle" | "strike" | "write";
  /** [x0, y0, x1, y1] as fractions (0..1) of the checked image. */
  box: [number, number, number, number];
  text?: string;
}

export interface Correction {
  say: string;
  marks: CorrectionMark[];
}

export interface Grade {
  correct: boolean;
  step: Step;
}

export interface WolfieFeedback {
  praise: string;
  missing: string[];
  step: Step;
}

export function isWrite(a: BoardAction): a is WriteAction {
  return ["title", "text", "label", "bullet", "formula", "result"].includes(a.kind);
}
