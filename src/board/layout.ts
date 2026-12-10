import type { WriteAction, WriteKind } from "../lesson/types";

export interface Placed {
  id: string;
  kind: WriteKind;
  text: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Number of text lines (an over-wide item wraps). */
  lines?: number;
}

const LEFT = 40;
const TOP = 24;
const RIGHT_MARGIN = 20;
const ROW_GAP = 18;
const TITLE_GAP = 30;
const INDENT = 60;
const SIDE_GAP = 36;

/**
 * Flow layout for board items. Board space is 1000 units wide with unbounded height.
 * `below` starts a new row under everything already placed; `right` continues the current row.
 */
export function placeItems(
  prev: Placed[],
  items: WriteAction[],
  measure: (text: string, kind: WriteKind) => { w: number; h: number },
  width: number,
): Placed[] {
  const all = [...prev];
  const out: Placed[] = [];
  const maxRight = width - RIGHT_MARGIN;

  const bottom = () => {
    if (!all.length) return TOP;
    const last = all.reduce((m, p) => Math.max(m, p.y + p.h), 0);
    const gap = all[all.length - 1].kind === "title" ? TITLE_GAP : ROW_GAP;
    return last + gap;
  };

  for (const it of items) {
    const m = measure(it.text, it.kind);
    const prevItem = all[all.length - 1];
    let x: number;
    let y: number;
    if (it.place === "right" && prevItem && prevItem.kind !== "title" && prevItem.x + prevItem.w + SIDE_GAP + m.w <= maxRight) {
      x = prevItem.x + prevItem.w + SIDE_GAP;
      y = prevItem.y;
    } else {
      y = bottom();
      x = it.kind === "title" ? Math.max(LEFT, (width - Math.min(m.w, maxRight - LEFT)) / 2) : LEFT + it.indent * INDENT;
    }
    const avail = maxRight - x;
    let w = m.w;
    let h = m.h;
    let lines = 1;
    if (w > avail) {
      lines = Math.ceil(w / avail);
      w = avail;
      h = m.h * lines;
    }
    const p: Placed = { id: it.id, kind: it.kind, text: it.text, x, y, w, h, ...(lines > 1 ? { lines } : {}) };
    all.push(p);
    out.push(p);
  }
  return out;
}
