import { describe, expect, it } from "vitest";
import { allSquaresInside, anySquareFogged, CHARACTER_COLORS, nextCharacterColor } from "./party";
import type { Character, FogOp, Grid } from "./types";

const grid: Grid = { size: 100, offsetX: 0, offsetY: 0 };
/** Fully fogged, then Squares (0..2, 0..2) revealed. */
const fog: FogOp[] = [
  { t: "all", m: "hide" },
  { t: "rect", m: "reveal", x: 0, y: 0, w: 300, h: 300 },
];

describe("anySquareFogged", () => {
  it("allows a Medium Token on a revealed Square", () => {
    expect(anySquareFogged(fog, grid, { col: 1, row: 1, size: "medium" })).toBe(false);
  });
  it("refuses a Medium Token on a fogged Square", () => {
    expect(anySquareFogged(fog, grid, { col: 3, row: 0, size: "medium" })).toBe(true);
  });
  it("refuses a Large Token when only one of its four Squares is fogged", () => {
    expect(anySquareFogged(fog, grid, { col: 1, row: 1, size: "large" })).toBe(false);
    expect(anySquareFogged(fog, grid, { col: 2, row: 1, size: "large" })).toBe(true);
  });
});

describe("nextCharacterColor", () => {
  it("picks the first unused colour", () => {
    const party = [{ color: CHARACTER_COLORS[0] }, { color: CHARACTER_COLORS[2] }] as Character[];
    expect(nextCharacterColor(party)).toBe(CHARACTER_COLORS[1]);
  });
});

describe("allSquaresInside", () => {
  const view = { x: 0, y: 0, w: 500, h: 300 };
  it("accepts a Token fully inside the Table View", () => {
    expect(allSquaresInside(view, grid, { col: 3, row: 1, size: "large" })).toBe(true);
  });
  it("refuses a Large Token with one column outside the Table View", () => {
    expect(allSquaresInside(view, grid, { col: 4, row: 1, size: "large" })).toBe(false);
  });
});
