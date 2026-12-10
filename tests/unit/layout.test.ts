import { describe, it, expect } from "vitest";
import { placeItems, type Placed } from "../../src/board/layout";
import type { WriteAction } from "../../src/lesson/types";

const measure = (text: string) => ({ w: text.length * 10, h: 30 });
const item = (id: string, text: string, extra: Partial<WriteAction> = {}): WriteAction => ({
  kind: "text",
  id,
  text,
  place: "below",
  indent: 0,
  ...extra,
});

describe("placeItems", () => {
  it("places the first item at the top-left margin", () => {
    const [p] = placeItems([], [item("a", "abc")], measure, 1000);
    expect([p.x, p.y, p.w, p.h]).toEqual([40, 24, 30, 30]);
  });

  it("places 'below' under the lowest item, indented 60 units per level", () => {
    const prev: Placed[] = [
      { id: "p", kind: "text", text: "x", x: 40, y: 24, w: 100, h: 30 },
      { id: "q", kind: "text", text: "x", x: 400, y: 24, w: 100, h: 50 },
    ];
    const [p] = placeItems(prev, [item("a", "abc", { indent: 2 })], measure, 1000);
    expect(p.x).toBe(160);
    expect(p.y).toBe(24 + 50 + 18);
  });

  it("places 'right' on the same row, 36 units after the previous item", () => {
    const out = placeItems([], [item("a", "abcdefghij"), item("b", "xyz", { place: "right" })], measure, 1000);
    expect(out[1].x).toBe(40 + 100 + 36);
    expect(out[1].y).toBe(out[0].y);
  });

  it("wraps a 'right' item below when it would pass the right margin", () => {
    const out = placeItems([], [item("a", "a".repeat(80)), item("b", "b".repeat(30), { place: "right" })], measure, 1000);
    expect(out[1].x).toBe(40);
    expect(out[1].y).toBe(out[0].y + 30 + 18);
  });

  it("centres a title", () => {
    const [p] = placeItems([], [item("t", "a".repeat(20), { kind: "title" })], measure, 1000);
    expect(p.x).toBe((1000 - 200) / 2);
  });

  it("caps an over-wide item at the board width", () => {
    const [p] = placeItems([], [item("a", "a".repeat(200))], measure, 1000);
    expect(p.x + p.w).toBeLessThanOrEqual(980);
  });

  it("leaves extra space after a title", () => {
    const out = placeItems([], [item("t", "Τίτλος", { kind: "title" }), item("a", "x")], measure, 1000);
    expect(out[1].y).toBe(out[0].y + 30 + 30);
  });
});
