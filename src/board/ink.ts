import type { Stroke } from "../lesson/types";
import { BOARD_WIDTH, resolveColor } from "./board";

export type InkTool = "pen" | "highlighter" | "eraser" | "none";

export interface Ink {
  setTool(t: InkTool): void;
  undo(): void;
  clear(): void;
  strokes(): Stroke[];
  load(s: Stroke[]): void;
  /** Redraws at the canvas' current size (call after the board resizes). */
  redraw(): void;
  exportRegion(): Promise<{ png: Blob; region: DOMRect } | null>;
  onChange(cb: () => void): void;
}

const PEN = { color: "var(--ink)", width: 3 };
const HIGHLIGHTER = { color: "#FFF0A8", width: 18 };
const ERASE_RADIUS = 14;
const EXPORT_PAD = 24;
const EXPORT_MAX_PX = 1024;

export function strokesBBox(strokes: Stroke[], pad: number): DOMRect | null {
  const pts = strokes.flatMap((s) => s.points);
  if (!pts.length) return null;
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const x = Math.min(...xs) - pad;
  const y = Math.min(...ys) - pad;
  const width = Math.max(...xs) + pad - x;
  const height = Math.max(...ys) + pad - y;
  return { x, y, width, height, left: x, top: y, right: x + width, bottom: y + height, toJSON: () => ({}) } as DOMRect;
}

function distToSegment(p: [number, number], a: [number, number], b: [number, number]): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2)) : 0;
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

export function eraseAt(strokes: Stroke[], p: [number, number], radius: number): Stroke[] {
  return strokes.filter((s) => {
    const pts = s.points;
    if (pts.length === 1) return Math.hypot(pts[0][0] - p[0], pts[0][1] - p[1]) > radius;
    for (let i = 1; i < pts.length; i++) if (distToSegment(p, pts[i - 1], pts[i]) <= radius) return false;
    return true;
  });
}

function drawStroke(ctx: CanvasRenderingContext2D, s: Stroke, scale: number, ox = 0, oy = 0) {
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.strokeStyle = resolveColor(s.color);
  ctx.lineWidth = s.width * scale;
  if (s.tool === "highlighter") ctx.globalAlpha = 0.5;
  ctx.beginPath();
  s.points.forEach(([x, y], i) => {
    const px = (x - ox) * scale;
    const py = (y - oy) * scale;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  });
  if (s.points.length === 1) ctx.lineTo((s.points[0][0] - ox) * scale + 0.1, (s.points[0][1] - oy) * scale);
  ctx.stroke();
  ctx.restore();
}

export function createInk(canvas: HTMLCanvasElement, toBoard: (clientX: number, clientY: number) => [number, number]): Ink {
  let strokes: Stroke[] = [];
  let tool: InkTool = "none";
  let current: Stroke | null = null;
  const listeners: Array<() => void> = [];
  const changed = () => listeners.forEach((f) => f());
  const ctx = () => canvas.getContext?.("2d") ?? null;

  function redraw() {
    const c = ctx();
    if (!c) return;
    c.clearRect(0, 0, canvas.width, canvas.height);
    const scale = canvas.width / BOARD_WIDTH;
    for (const s of strokes) drawStroke(c, s, scale);
    if (current) drawStroke(c, current, scale);
  }

  canvas.style.touchAction = "none";
  canvas.style.pointerEvents = "none";

  canvas.addEventListener("pointerdown", (e) => {
    if (tool === "none") return;
    canvas.setPointerCapture?.(e.pointerId);
    const p = toBoard(e.clientX, e.clientY);
    if (tool === "eraser") {
      strokes = eraseAt(strokes, p, ERASE_RADIUS);
      redraw();
      return;
    }
    const kind = tool === "highlighter" ? HIGHLIGHTER : PEN;
    current = { tool, color: kind.color, width: kind.width, points: [p] };
    redraw();
  });
  canvas.addEventListener("pointermove", (e) => {
    if (tool === "none" || e.buttons === 0) return;
    const p = toBoard(e.clientX, e.clientY);
    if (tool === "eraser") {
      const before = strokes.length;
      strokes = eraseAt(strokes, p, ERASE_RADIUS);
      if (strokes.length !== before) redraw();
      return;
    }
    if (!current) return;
    current.points.push(p);
    redraw();
  });
  const finish = () => {
    if (tool === "eraser") {
      changed();
      return;
    }
    if (!current) return;
    strokes.push(current);
    current = null;
    redraw();
    changed();
  };
  canvas.addEventListener("pointerup", finish);
  canvas.addEventListener("pointercancel", finish);

  return {
    setTool(t) {
      tool = t;
      canvas.style.pointerEvents = t === "none" ? "none" : "auto";
    },
    undo() {
      if (!strokes.length) return;
      strokes = strokes.slice(0, -1);
      redraw();
      changed();
    },
    clear() {
      strokes = [];
      redraw();
      changed();
    },
    strokes: () => strokes.slice(),
    load(s) {
      strokes = s.slice();
      redraw();
    },
    redraw,
    async exportRegion() {
      const region = strokesBBox(strokes, EXPORT_PAD);
      if (!region) return null;
      const scale = Math.min(2, EXPORT_MAX_PX / Math.max(region.width, region.height));
      const out = document.createElement("canvas");
      out.width = Math.max(1, Math.round(region.width * scale));
      out.height = Math.max(1, Math.round(region.height * scale));
      const c = out.getContext("2d");
      if (!c) return null;
      c.fillStyle = "#ffffff";
      c.fillRect(0, 0, out.width, out.height);
      for (const s of strokes) drawStroke(c, s, scale, region.x, region.y);
      const png = await new Promise<Blob | null>((r) => out.toBlob(r, "image/png"));
      return png ? { png, region } : null;
    },
    onChange(cb) {
      listeners.push(cb);
    },
  };
}
