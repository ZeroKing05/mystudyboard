import rough from "roughjs";
import type { Correction, MarkAction, Step, WriteAction, WriteKind } from "../lesson/types";
import { isWrite } from "../lesson/types";
import { getSpeedFactor } from "../speech/speech";
import { placeItems, type Placed } from "./layout";

export interface BoardStyle {
  font: string;
  weight: number;
  color: string;
}

export interface BoardView {
  play(step: Step, durationMs: number, style: BoardStyle): Promise<string[]>;
  flash(ids: string[]): void;
  onItemTap(cb: (id: string, text: string) => void): void;
  knownIds(): Set<string>;
  drawCorrection(c: Correction, region: DOMRect): void;
  clear(): void;
  load(steps: Step[], style: BoardStyle): void;
}

export const BOARD_WIDTH = 1000;
const SVG_NS = "http://www.w3.org/2000/svg";
const SIZES: Record<WriteKind, number> = { title: 34, formula: 30, text: 24, label: 24, bullet: 24, result: 26 };
const PILL_PAD_X = 14;
const PILL_PAD_Y = 6;
const MARK_MS = 400;
const HL: Record<string, string> = {
  yellow: "#FFF0A8",
  pink: "#F9D3E3",
  lilac: "#E6D9FA",
  green: "#CDEFC9",
};

/** Maps a 0..1 box (fractions of an exported ink image) into board units. */
export function mapBox(box: [number, number, number, number], region: DOMRect) {
  return {
    x0: region.x + box[0] * region.width,
    y0: region.y + box[1] * region.height,
    x1: region.x + box[2] * region.width,
    y1: region.y + box[3] * region.height,
  };
}

const prefixFor = (k: WriteKind) => (k === "bullet" ? "• " : k === "result" ? "★ " : "");

/** Resolves `var(--x)` to its computed value (roughjs needs real colours). */
export function resolveColor(c: string): string {
  const m = /^var\((--[\w-]+)\)$/.exec(c.trim());
  if (!m || typeof getComputedStyle === "undefined") return c;
  return getComputedStyle(document.documentElement).getPropertyValue(m[1]).trim() || "#2B2F45";
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function el<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}): SVGElementTagNameMap[K] {
  const e = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
}

/** Fades in rough.js strokes by animating each path's dash offset. */
async function drawStrokes(g: SVGGElement, ms: number) {
  const paths = Array.from(g.querySelectorAll("path"));
  if (ms <= 0) return;
  for (const p of paths) {
    const len = typeof p.getTotalLength === "function" ? p.getTotalLength() : 0;
    if (!len) continue;
    p.style.strokeDasharray = `${len}`;
    p.style.strokeDashoffset = `${len}`;
    p.style.transition = `stroke-dashoffset ${ms}ms ease-out`;
  }
  // Next frame, start the transition.
  await new Promise((r) => requestAnimationFrame(() => r(null)));
  for (const p of paths) p.style.strokeDashoffset = "0";
  await sleep(ms);
}

export function createBoard(svg: SVGSVGElement, scroller: HTMLElement): BoardView {
  const rc = rough.svg(svg);
  const under = el("g", { class: "layer-under" });
  const text = el("g", { class: "layer-text" });
  const over = el("g", { class: "layer-over" });
  const corr = el("g", { class: "layer-corrections" });
  svg.append(under, text, over, corr);
  svg.setAttribute("viewBox", `0 0 ${BOARD_WIDTH} 600`);

  const placed: Placed[] = [];
  const byId = new Map<string, { p: Placed; group: SVGGElement; style: BoardStyle }>();
  let tapCb: ((id: string, text: string) => void) | null = null;
  let loading: Promise<unknown> = Promise.resolve();
  let height = 600;
  const speed = getSpeedFactor();
  const canvas = typeof document !== "undefined" ? document.createElement("canvas") : null;
  const ctx = canvas?.getContext?.("2d") ?? null;

  function fontFor(kind: WriteKind, style: BoardStyle) {
    const weight = kind === "title" ? Math.max(style.weight, 600) : style.weight;
    return `${weight} ${SIZES[kind]}px ${style.font}`;
  }

  function measureText(t: string, kind: WriteKind, style: BoardStyle): number {
    if (ctx) {
      ctx.font = fontFor(kind, style);
      const w = ctx.measureText(t).width;
      if (w) return w;
    }
    return t.length * SIZES[kind] * 0.55;
  }

  function measure(style: BoardStyle) {
    return (t: string, kind: WriteKind) => {
      const lineH = Math.round(SIZES[kind] * 1.35);
      const w = measureText(prefixFor(kind) + t, kind, style);
      return kind === "label" ? { w: w + PILL_PAD_X * 2, h: lineH + PILL_PAD_Y * 2 } : { w, h: lineH };
    };
  }

  function growTo(bottom: number) {
    if (bottom + 80 <= height) return;
    height = bottom + 200;
    svg.setAttribute("viewBox", `0 0 ${BOARD_WIDTH} ${height}`);
  }

  function scrollToY(yBottom: number) {
    const scale = svg.clientWidth ? svg.clientWidth / BOARD_WIDTH : 1;
    const target = yBottom * scale - scroller.clientHeight * 0.65;
    if (target > scroller.scrollTop) scroller.scrollTo?.({ top: target, behavior: speed < 1 ? "auto" : "smooth" });
  }

  /** Splits text into lines that fit the placed width. */
  function wrapLines(p: Placed, style: BoardStyle): string[] {
    const full = prefixFor(p.kind) + p.text;
    const avail = p.kind === "label" ? p.w - PILL_PAD_X * 2 : p.w;
    if (!p.lines) return [full];
    const lines: string[] = [];
    let cur = "";
    for (const word of full.split(/\s+/)) {
      const tryLine = cur ? `${cur} ${word}` : word;
      if (cur && measureText(tryLine, p.kind, style) > avail) {
        lines.push(cur);
        cur = word;
      } else cur = tryLine;
    }
    if (cur) lines.push(cur);
    return lines;
  }

  async function writeItem(p: Placed, style: BoardStyle, ms: number) {
    const color = resolveColor(style.color);
    const group = el("g", { class: `item item-${p.kind}`, "data-id": p.id });
    group.style.cursor = "pointer";
    const decoration = el("g");
    under.append(decoration);
    if (p.kind === "label") {
      const r = el("rect", {
        x: p.x,
        y: p.y,
        width: p.w,
        height: p.h,
        rx: p.h / 2,
        fill: HL.green,
        stroke: "#6BBF6A",
        "stroke-width": 2,
      });
      decoration.append(r);
    } else if (p.kind === "title" || p.kind === "result") {
      const r = el("rect", {
        x: p.x - 10,
        y: p.y + p.h * 0.35,
        width: p.w + 20,
        height: p.h * 0.6,
        rx: 8,
        fill: HL.pink,
        opacity: 0.85,
      });
      decoration.append(r);
    }
    const size = SIZES[p.kind];
    const lineH = Math.round(size * 1.35);
    const padX = p.kind === "label" ? PILL_PAD_X : 0;
    const padY = p.kind === "label" ? PILL_PAD_Y : 0;
    const t = el("text", {
      x: p.x + padX,
      y: p.y + padY + size,
      "font-size": size,
      "font-weight": p.kind === "title" ? Math.max(style.weight, 600) : style.weight,
    });
    t.style.fontFamily = style.font;
    t.style.fill = color;
    group.append(t);
    // An invisible hit area makes small items easy to tap.
    const hit = el("rect", { x: p.x - 6, y: p.y - 4, width: p.w + 12, height: p.h + 8, fill: "transparent" });
    group.prepend(hit);
    group.addEventListener("click", () => tapCb?.(p.id, p.text));
    text.append(group);
    byId.set(p.id, { p, group, style });

    const lines = wrapLines(p, style);
    const spans = lines.map((_, i) => {
      const s = el("tspan", { x: p.x + padX, ...(i ? { dy: lineH } : {}) });
      t.append(s);
      return s;
    });
    const total = lines.reduce((n, l) => n + l.length, 0);
    if (ms <= 0 || total === 0) {
      lines.forEach((l, i) => (spans[i].textContent = l));
      return;
    }
    // Letter by letter, in small batches so long items still finish on time.
    const start = performance.now();
    let shown = 0;
    while (shown < total) {
      await new Promise((r) => requestAnimationFrame(() => r(null)));
      const target = Math.min(total, Math.ceil(((performance.now() - start) / ms) * total));
      if (target === shown) continue;
      shown = target;
      let left = shown;
      lines.forEach((l, i) => {
        const n = Math.min(l.length, Math.max(0, left));
        spans[i].textContent = l.slice(0, n);
        left -= l.length;
      });
    }
  }

  function bbox(ids: string[]): { x: number; y: number; w: number; h: number } | null {
    const ps = ids.map((i) => byId.get(i)?.p).filter((p): p is Placed => !!p);
    if (!ps.length) return null;
    const x = Math.min(...ps.map((p) => p.x));
    const y = Math.min(...ps.map((p) => p.y));
    const x1 = Math.max(...ps.map((p) => p.x + p.w));
    const y1 = Math.max(...ps.map((p) => p.y + p.h));
    return { x, y, w: x1 - x, h: y1 - y };
  }

  async function drawMark(m: MarkAction, style: BoardStyle, ms: number) {
    const color = resolveColor(style.color);
    const accent = "#7B4FC9";
    const opts = { stroke: color, strokeWidth: 2.2, roughness: 1.2, bowing: 1.2 };
    const g = el("g", { class: `mark mark-${m.kind}` });
    if (m.kind === "highlight") {
      const b = m.target ? bbox([m.target]) : null;
      if (!b) return;
      const r = el("rect", { x: b.x - 6, y: b.y + b.h * 0.2, width: b.w + 12, height: b.h * 0.85, rx: 6, fill: HL[m.color ?? "yellow"] });
      r.style.opacity = ms > 0 ? "0" : "0.9";
      r.style.transition = `opacity ${ms}ms`;
      under.append(r);
      if (ms > 0) {
        await new Promise((res) => requestAnimationFrame(() => res(null)));
        r.style.opacity = "0.9";
        await sleep(ms);
      }
      return;
    }
    if (m.kind === "underline" || m.kind === "circle" || m.kind === "box") {
      const b = m.target ? bbox([m.target]) : null;
      if (!b) return;
      if (m.kind === "underline") g.append(rc.line(b.x, b.y + b.h + 4, b.x + b.w, b.y + b.h + 2, { ...opts, stroke: accent }));
      if (m.kind === "circle")
        g.append(rc.ellipse(b.x + b.w / 2, b.y + b.h / 2, b.w + 34, b.h + 22, { ...opts, stroke: "#2E8B57" }));
      if (m.kind === "box") g.append(rc.rectangle(b.x - 8, b.y - 6, b.w + 16, b.h + 12, opts));
    } else if (m.kind === "arrow") {
      const a = m.from ? bbox([m.from]) : null;
      const b = m.to ? bbox([m.to]) : null;
      if (!a || !b) return;
      let x1: number, y1: number, x2: number, y2: number;
      if (b.x >= a.x + a.w) {
        [x1, y1, x2, y2] = [a.x + a.w + 4, a.y + a.h / 2, b.x - 6, b.y + b.h / 2];
      } else if (b.y >= a.y + a.h) {
        [x1, y1, x2, y2] = [a.x + a.w / 2, a.y + a.h + 4, b.x + b.w / 2, b.y - 6];
      } else {
        [x1, y1, x2, y2] = [a.x + a.w / 2, a.y - 4, b.x + b.w / 2, b.y + b.h + 6];
      }
      const ang = Math.atan2(y2 - y1, x2 - x1);
      const head = 12;
      g.append(rc.line(x1, y1, x2, y2, { ...opts, stroke: accent }));
      g.append(rc.line(x2, y2, x2 - head * Math.cos(ang - 0.45), y2 - head * Math.sin(ang - 0.45), { ...opts, stroke: accent }));
      g.append(rc.line(x2, y2, x2 - head * Math.cos(ang + 0.45), y2 - head * Math.sin(ang + 0.45), { ...opts, stroke: accent }));
    } else if (m.kind === "brace") {
      const b = m.targets ? bbox(m.targets) : null;
      if (!b) return;
      const x = b.x - 14;
      const top = b.y;
      const bot = b.y + b.h;
      const mid = (top + bot) / 2;
      const d = `M ${x + 8} ${top} Q ${x} ${top} ${x} ${top + 10} L ${x} ${mid - 8} Q ${x} ${mid} ${x - 8} ${mid} Q ${x} ${mid} ${x} ${mid + 8} L ${x} ${bot - 10} Q ${x} ${bot} ${x + 8} ${bot}`;
      g.append(rc.path(d, { ...opts, roughness: 0.6 }));
    }
    over.append(g);
    await drawStrokes(g, ms);
  }

  async function render(step: Step, durationMs: number, style: BoardStyle, animate: boolean): Promise<string[]> {
    const writes = step.board.filter(isWrite) as WriteAction[];
    const fresh = writes.filter((w) => !byId.has(w.id));
    const newPlaced = placeItems(placed, fresh, measure(style), BOARD_WIDTH);
    placed.push(...newPlaced);
    const placedById = new Map(newPlaced.map((p) => [p.id, p]));
    const bottom = placed.reduce((m, p) => Math.max(m, p.y + p.h), 0);
    growTo(bottom);
    const writeBudget = animate ? durationMs * 0.7 : 0;
    const totalChars = fresh.reduce((n, w) => n + w.text.length, 0) || 1;
    const ids: string[] = [];
    for (const a of step.board) {
      if (isWrite(a)) {
        const p = placedById.get(a.id);
        if (!p) continue;
        if (animate) scrollToY(p.y + p.h);
        await writeItem(p, style, (writeBudget * a.text.length) / totalChars);
        ids.push(a.id);
      } else {
        await drawMark(a as MarkAction, style, animate ? MARK_MS * speed : 0);
      }
    }
    return ids;
  }

  return {
    async play(step, durationMs, style) {
      await loading;
      return render(step, durationMs, style, true);
    },

    load(steps, style) {
      loading = steps
        .reduce<Promise<unknown>>((chain, s) => chain.then(() => render(s, 0, style, false)), loading)
        .then(() => {
          const bottom = placed.reduce((m, p) => Math.max(m, p.y + p.h), 0);
          requestAnimationFrame(() => scrollToY(bottom));
        });
    },

    flash(ids) {
      const items = ids.map((i) => byId.get(i)).filter((x) => !!x);
      if (!items.length) return;
      const first = items[0]!.p;
      const scale = svg.clientWidth ? svg.clientWidth / BOARD_WIDTH : 1;
      scroller.scrollTo?.({ top: Math.max(0, first.y * scale - scroller.clientHeight * 0.3), behavior: "smooth" });
      for (const it of items) {
        it!.group.classList.remove("flash");
        void it!.group.getBoundingClientRect?.();
        it!.group.classList.add("flash");
        setTimeout(() => it!.group.classList.remove("flash"), 1500);
      }
    },

    onItemTap(cb) {
      tapCb = cb;
    },

    knownIds: () => new Set(byId.keys()),

    drawCorrection(c, region) {
      const red = "#D9453F";
      const green = "#2E8B57";
      const opts = { stroke: red, strokeWidth: 2.6, roughness: 1.3 };
      const g = el("g", { class: "correction" });
      for (const m of c.marks) {
        const b = mapBox(m.box, region);
        const w = Math.max(8, b.x1 - b.x0);
        const h = Math.max(8, b.y1 - b.y0);
        if (m.kind === "circle") g.append(rc.ellipse(b.x0 + w / 2, b.y0 + h / 2, w + 18, h + 14, opts));
        if (m.kind === "strike") g.append(rc.line(b.x0, b.y1, b.x1, b.y0, opts));
        if (m.kind === "write" && m.text) {
          const size = 24;
          const tw = measureText(m.text, "text", { font: "'Playpen Sans', cursive", weight: 600, color: green });
          const fitsRight = b.x1 + 14 + tw <= BOARD_WIDTH - 20;
          const t = el("text", {
            x: fitsRight ? b.x1 + 14 : b.x0,
            y: fitsRight ? b.y0 + Math.min(h, size * 1.2) : b.y1 + size + 6,
            "font-size": size,
            "font-weight": 600,
          });
          t.style.fontFamily = "'Playpen Sans', cursive";
          t.style.fill = green;
          t.textContent = m.text;
          g.append(t);
          growTo(fitsRight ? b.y1 : b.y1 + size * 2);
        }
      }
      corr.append(g);
      void drawStrokes(g, MARK_MS * 1.5 * speed);
    },

    clear() {
      for (const g of [under, text, over, corr]) g.replaceChildren();
      placed.length = 0;
      byId.clear();
      height = 600;
      svg.setAttribute("viewBox", `0 0 ${BOARD_WIDTH} ${height}`);
    },
  };
}
