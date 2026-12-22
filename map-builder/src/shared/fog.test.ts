import { describe, expect, it } from "vitest";
import { FogTracker, isFogged } from "./fog";
import type { FogOp } from "./types";

describe("isFogged", () => {
  it("starts fully fogged", () => {
    expect(isFogged([], { x: 10, y: 10 })).toBe(true);
  });

  it("uses the most recent op that covers the point", () => {
    const ops: FogOp[] = [
      { t: "all", m: "reveal" },
      { t: "rect", m: "hide", x: 0, y: 0, w: 100, h: 100 },
      { t: "seg", m: "reveal", x1: 50, y1: 50, x2: 50, y2: 50, r: 20 },
    ];
    expect(isFogged(ops, { x: 500, y: 500 })).toBe(false);
    expect(isFogged(ops, { x: 10, y: 10 })).toBe(true);
    expect(isFogged(ops, { x: 55, y: 50 })).toBe(false);
  });

  it("treats the soft brush edge as half covered", () => {
    const ops: FogOp[] = [{ t: "seg", m: "reveal", x1: 0, y1: 0, x2: 100, y2: 0, r: 20 }];
    expect(isFogged(ops, { x: 50, y: 14 })).toBe(false);
    expect(isFogged(ops, { x: 50, y: 17 })).toBe(true);
    expect(isFogged(ops, { x: 130, y: 0 })).toBe(true);
  });
});

describe("FogTracker", () => {
  const a: FogOp = { t: "all", m: "reveal" };
  const b: FogOp = { t: "rect", m: "hide", x: 0, y: 0, w: 1, h: 1 };
  const c: FogOp = { t: "rect", m: "reveal", x: 0, y: 0, w: 1, h: 1 };

  it("sends everything first, then only appended ops", () => {
    const t = new FogTracker();
    const ops: FogOp[] = [a];
    expect(t.track(ops, "m")).toMatchObject({ kind: "reset", ops: [a], from: 0 });
    ops.push(b);
    expect(t.track(ops, "m")).toMatchObject({ kind: "append", ops: [b], from: 1 });
    expect(t.track(ops, "m").kind).toBe("none");
  });

  it("treats a copied list with the same prefix as an append", () => {
    const t = new FogTracker();
    const ops = [a, b];
    t.track(ops, "m");
    expect(t.track([...ops, c], "m")).toMatchObject({ kind: "append", ops: [c], from: 2 });
  });

  it("resets after undo or when the map changes", () => {
    const t = new FogTracker();
    t.track([a, b], "m");
    expect(t.track([a], "m").kind).toBe("reset");
    expect(t.track([a, c], "m")).toMatchObject({ kind: "append", from: 1 });
    expect(t.track([a, b], "m").kind).toBe("reset");
    expect(t.track([a, b], "other").kind).toBe("reset");
  });
});
