import { isFogged } from "./fog";
import { rectContains, squaresFor } from "./geometry";
import type { Character, FogOp, Grid, Rect, TokenInstance } from "./types";

/** Eight outline colours that stay distinct on maps and against each other. */
export const CHARACTER_COLORS: readonly number[] = [
  0xf5a524, // amber
  0x3ea6ff, // blue
  0x4cd07d, // green
  0xff5c8a, // pink
  0xa78bfa, // violet
  0x2dd4bf, // teal
  0xff7a45, // orange
  0xe5e7eb, // white
];

export function nextCharacterColor(party: readonly Character[]): number {
  const used = new Set(party.map((c) => c.color));
  return CHARACTER_COLORS.find((c) => !used.has(c)) ?? CHARACTER_COLORS[party.length % CHARACTER_COLORS.length];
}

export function colorCss(color: number): string {
  return `#${color.toString(16).padStart(6, "0")}`;
}

/** True if the centre of any Square a Token of this size would cover at (col, row) is under fog. */
export function anySquareFogged(
  fog: readonly FogOp[],
  grid: Grid,
  t: Pick<TokenInstance, "col" | "row" | "size">,
): boolean {
  const n = squaresFor(t.size);
  for (let dc = 0; dc < n; dc++) {
    for (let dr = 0; dr < n; dr++) {
      const p = {
        x: grid.offsetX + (t.col + dc + 0.5) * grid.size,
        y: grid.offsetY + (t.row + dr + 0.5) * grid.size,
      };
      if (isFogged(fog, p)) return true;
    }
  }
  return false;
}

/** True if the centre of every Square a Token of this size would cover at (col, row) is inside `area`. */
export function allSquaresInside(
  area: Rect,
  grid: Grid,
  t: Pick<TokenInstance, "col" | "row" | "size">,
): boolean {
  const n = squaresFor(t.size);
  for (let dc = 0; dc < n; dc++) {
    for (let dr = 0; dr < n; dr++) {
      const p = {
        x: grid.offsetX + (t.col + dc + 0.5) * grid.size,
        y: grid.offsetY + (t.row + dr + 0.5) * grid.size,
      };
      if (!rectContains(area, p)) return false;
    }
  }
  return true;
}

export type MoveRefusal = "frozen" | "not-yours" | "not-on-map" | "fogged" | "off-table";
