import { describe, it, expect } from "vitest";
import { strokesBBox, eraseAt, createInk } from "../../src/board/ink";
import { mapBox } from "../../src/board/board";
import type { Stroke } from "../../src/lesson/types";

const s = (points: [number, number][], tool: Stroke["tool"] = "pen"): Stroke => ({ tool, color: "#000", width: 3, points });

describe("strokesBBox", () => {
  it("returns null for no strokes", () => {
    expect(strokesBBox([], 10)).toBeNull();
  });
  it("bounds all points plus padding", () => {
    const b = strokesBBox([s([[10, 20], [30, 5]]), s([[50, 40]])], 4)!;
    expect([b.x, b.y, b.width, b.height]).toEqual([6, 1, 48, 43]);
  });
});

describe("eraseAt", () => {
  it("removes only strokes that pass within the radius", () => {
    const a = s([[0, 0], [10, 0]]);
    const b = s([[100, 100], [110, 100]]);
    expect(eraseAt([a, b], [12, 2], 5)).toEqual([b]);
  });
  it("removes a stroke whose segment passes the point even between sample points", () => {
    const a = s([[0, 0], [100, 0]]);
    expect(eraseAt([a], [50, 3], 5)).toEqual([]);
  });
});

describe("createInk", () => {
  function canvas() {
    const c = document.createElement("canvas");
    c.width = 1000;
    c.height = 600;
    return c;
  }

  it("undo removes the last stroke and notifies", () => {
    const ink = createInk(canvas(), (x, y) => [x, y]);
    let changes = 0;
    ink.onChange(() => changes++);
    ink.load([s([[0, 0], [1, 1]]), s([[5, 5], [6, 6]])]);
    ink.undo();
    expect(ink.strokes().length).toBe(1);
    expect(ink.strokes()[0].points[0]).toEqual([0, 0]);
    expect(changes).toBe(1);
  });

  it("clear removes everything", () => {
    const ink = createInk(canvas(), (x, y) => [x, y]);
    ink.load([s([[0, 0], [1, 1]])]);
    ink.clear();
    expect(ink.strokes()).toEqual([]);
  });

  it("exportRegion is null without strokes", async () => {
    const ink = createInk(canvas(), (x, y) => [x, y]);
    expect(await ink.exportRegion()).toBeNull();
  });
});

describe("mapBox", () => {
  it("maps a 0..1 box into a board region", () => {
    const r = { x: 100, y: 200, width: 400, height: 100 } as DOMRect;
    expect(mapBox([0.5, 0, 1, 0.5], r)).toEqual({ x0: 300, y0: 200, x1: 500, y1: 250 });
  });
});
