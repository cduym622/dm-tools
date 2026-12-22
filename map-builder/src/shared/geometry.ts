import type {
  CalibrationProfile,
  CreatureSize,
  Grid,
  MapDoc,
  Point,
  Rect,
  TableInfo,
  TokenInstance,
} from "./types";

/** World units per Square on a Drawn Grid. */
export const DRAWN_SQUARE = 100;

export const CREATURE_SIZES: { value: CreatureSize; label: string; squares: number }[] = [
  { value: "tiny", label: "Tiny", squares: 1 },
  { value: "small", label: "Small", squares: 1 },
  { value: "medium", label: "Medium", squares: 1 },
  { value: "large", label: "Large", squares: 2 },
  { value: "huge", label: "Huge", squares: 3 },
  { value: "gargantuan", label: "Gargantuan", squares: 4 },
];

export function squaresFor(size: CreatureSize): number {
  return CREATURE_SIZES.find((s) => s.value === size)?.squares ?? 1;
}

/**
 * Top-left Square for a Token of `n` Squares centred as closely as possible on a world point.
 * Odd sizes centre on a Square, even sizes on a grid intersection.
 */
export function cellForPoint(grid: Grid, p: Point, n: number): { col: number; row: number } {
  return {
    // `+ 0` turns -0 into 0 so cells compare and serialise cleanly.
    col: Math.round((p.x - grid.offsetX) / grid.size - n / 2) + 0,
    row: Math.round((p.y - grid.offsetY) / grid.size - n / 2) + 0,
  };
}

export function cellToWorld(grid: Grid, col: number, row: number): Point {
  return { x: grid.offsetX + col * grid.size, y: grid.offsetY + row * grid.size };
}

export function tokenRect(grid: Grid, t: Pick<TokenInstance, "col" | "row" | "size">): Rect {
  const n = squaresFor(t.size);
  const p = cellToWorld(grid, t.col, t.row);
  return { x: p.x, y: p.y, w: n * grid.size, h: n * grid.size };
}

export function tokenCenter(grid: Grid, t: Pick<TokenInstance, "col" | "row" | "size">): Point {
  const r = tokenRect(grid, t);
  return { x: r.x + r.w / 2, y: r.y + r.h / 2 };
}

/** The playable area of a Map in world units. Fog covers exactly this. */
export function mapBounds(doc: Pick<MapDoc, "gridKind" | "grid" | "drawnSize" | "image">): Rect {
  if (doc.gridKind === "drawn" && doc.drawnSize) {
    return {
      x: doc.grid.offsetX,
      y: doc.grid.offsetY,
      w: doc.drawnSize.cols * doc.grid.size,
      h: doc.drawnSize.rows * doc.grid.size,
    };
  }
  if (doc.image) {
    const { x, y, width, height, scale } = doc.image;
    return { x, y, w: width * scale, h: height * scale };
  }
  return { x: 0, y: 0, w: 30 * DRAWN_SQUARE, h: 20 * DRAWN_SQUARE };
}

export type CalibrationResult = { ok: true; grid: Grid } | { ok: false; reason: string };

/**
 * Fit a Printed Grid from two grid intersections the DM clicked and the number of
 * Squares between them across and down. Measuring over many Squares averages out click error.
 */
export function calibrateFromPoints(a: Point, b: Point, across: number, down: number): CalibrationResult {
  const sizes: number[] = [];
  if (across > 0) sizes.push(Math.abs(b.x - a.x) / across);
  if (down > 0) sizes.push(Math.abs(b.y - a.y) / down);
  if (sizes.length === 0) {
    return { ok: false, reason: "Enter how many Squares lie between the two corners." };
  }
  const size = sizes.reduce((s, v) => s + v, 0) / sizes.length;
  if (!Number.isFinite(size) || size < 4) {
    return { ok: false, reason: "The corners are too close together for that many Squares." };
  }
  return { ok: true, grid: { size, offsetX: mod(a.x, size), offsetY: mod(a.y, size) } };
}

export function mod(v: number, m: number): number {
  return ((v % m) + m) % m;
}

/** Zoom (CSS px per world unit) at which one Square measures one real inch. */
export function trueScaleZoom(profile: Pick<CalibrationProfile, "pxPerInch">, grid: Pick<Grid, "size">): number {
  return profile.pxPerInch / grid.size;
}

export function profileMatchesScreen(
  profile: Pick<CalibrationProfile, "screenWidth" | "screenHeight" | "devicePixelRatio">,
  info: Pick<TableInfo, "screenWidth" | "screenHeight" | "devicePixelRatio">,
): boolean {
  return (
    profile.screenWidth === info.screenWidth &&
    profile.screenHeight === info.screenHeight &&
    Math.abs(profile.devicePixelRatio - info.devicePixelRatio) < 0.01
  );
}

/** Most recently created profile whose screen matches; falls back to `fallbackId`. */
export function suggestProfile(
  profiles: CalibrationProfile[],
  info: TableInfo | null,
  fallbackId: string | null,
): string | null {
  if (info) {
    const match = [...profiles]
      .sort((a, b) => b.createdAt - a.createdAt)
      .find((p) => profileMatchesScreen(p, info));
    if (match) return match.id;
  }
  if (fallbackId && profiles.some((p) => p.id === fallbackId)) return fallbackId;
  return profiles[0]?.id ?? null;
}

export function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

export function normalizeRect(a: Point, b: Point): Rect {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) };
}

export function rectContains(r: Rect, p: Point): boolean {
  return p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
}
