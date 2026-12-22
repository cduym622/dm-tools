import { describe, expect, it } from "vitest";
import {
  calibrateFromPoints,
  cellForPoint,
  mapBounds,
  profileMatchesScreen,
  squaresFor,
  suggestProfile,
  tokenCenter,
  trueScaleZoom,
} from "./geometry";
import type { CalibrationProfile } from "./types";

const grid = { size: 100, offsetX: 0, offsetY: 0 };

describe("cellForPoint", () => {
  it("puts a 1-Square token in the Square under the point", () => {
    expect(cellForPoint(grid, { x: 250, y: 120 }, 1)).toEqual({ col: 2, row: 1 });
    expect(cellForPoint(grid, { x: 299, y: 100 }, 1)).toEqual({ col: 2, row: 1 });
  });

  it("centres a 2×2 token on the nearest grid intersection", () => {
    expect(cellForPoint(grid, { x: 290, y: 310 }, 2)).toEqual({ col: 2, row: 2 });
  });

  it("centres a 3×3 token on the Square under the point", () => {
    expect(cellForPoint(grid, { x: 250, y: 250 }, 3)).toEqual({ col: 1, row: 1 });
  });

  it("respects grid offsets", () => {
    expect(cellForPoint({ size: 50, offsetX: 10, offsetY: 20 }, { x: 15, y: 25 }, 1)).toEqual({ col: 0, row: 0 });
    expect(cellForPoint({ size: 50, offsetX: 10, offsetY: 20 }, { x: 5, y: 25 }, 1)).toEqual({ col: -1, row: 0 });
  });
});

describe("creature sizes", () => {
  it("covers the right number of Squares", () => {
    expect(squaresFor("tiny")).toBe(1);
    expect(squaresFor("medium")).toBe(1);
    expect(squaresFor("large")).toBe(2);
    expect(squaresFor("huge")).toBe(3);
    expect(squaresFor("gargantuan")).toBe(4);
  });

  it("finds the centre of a large token", () => {
    expect(tokenCenter(grid, { col: 1, row: 1, size: "large" })).toEqual({ x: 200, y: 200 });
  });
});

describe("calibrateFromPoints", () => {
  it("averages horizontal and vertical measurements", () => {
    const r = calibrateFromPoints({ x: 37, y: 12 }, { x: 37 + 10 * 52, y: 12 + 8 * 52.5 }, 10, 8);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.grid.size).toBeCloseTo(52.25);
    expect(r.grid.offsetX).toBeCloseTo(37);
    expect(r.grid.offsetY).toBeCloseTo(12);
  });

  it("works with points in a straight line", () => {
    const r = calibrateFromPoints({ x: 500, y: 40 }, { x: 100, y: 40 }, 8, 0);
    expect(r.ok && r.grid.size).toBe(50);
    expect(r.ok && r.grid.offsetX).toBe(0);
  });

  it("rejects missing counts and tiny Squares", () => {
    expect(calibrateFromPoints({ x: 0, y: 0 }, { x: 100, y: 100 }, 0, 0).ok).toBe(false);
    expect(calibrateFromPoints({ x: 0, y: 0 }, { x: 10, y: 0 }, 10, 0).ok).toBe(false);
  });
});

describe("mapBounds", () => {
  it("uses Squares for a Drawn Grid", () => {
    expect(mapBounds({ gridKind: "drawn", grid, drawnSize: { cols: 30, rows: 20 }, image: null })).toEqual({
      x: 0,
      y: 0,
      w: 3000,
      h: 2000,
    });
  });

  it("uses the image for a Printed Grid", () => {
    const image = { id: "a", width: 1200, height: 800, x: 0, y: 0, scale: 1 };
    expect(mapBounds({ gridKind: "printed", grid, drawnSize: null, image })).toEqual({ x: 0, y: 0, w: 1200, h: 800 });
  });
});

describe("calibration profiles", () => {
  const profile = (id: string, w: number, createdAt: number): CalibrationProfile => ({
    id,
    name: id,
    pxPerInch: 92,
    screenWidth: w,
    screenHeight: 1080,
    devicePixelRatio: 1,
    createdAt,
  });
  const info = { screenWidth: 1920, screenHeight: 1080, devicePixelRatio: 1 } as const;

  it("matches on resolution and pixel ratio", () => {
    expect(profileMatchesScreen(profile("a", 1920, 0), info)).toBe(true);
    expect(profileMatchesScreen(profile("a", 1920, 0), { ...info, devicePixelRatio: 1.1 })).toBe(false);
  });

  it("suggests the newest matching profile, else the last used", () => {
    const ps = [profile("old", 1920, 1), profile("new", 1920, 2), profile("other", 2560, 3)];
    expect(suggestProfile(ps, { ...info, innerWidth: 0, innerHeight: 0, fullscreen: true }, "other")).toBe("new");
    expect(suggestProfile(ps, null, "other")).toBe("other");
    expect(suggestProfile([], null, null)).toBe(null);
  });

  it("makes one Square one inch under True Scale", () => {
    expect(trueScaleZoom({ pxPerInch: 92 }, { size: 100 }) * 100).toBeCloseTo(92);
  });
});
