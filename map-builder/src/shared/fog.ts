import type { FogOp, Point, Rect } from "./types";

/**
 * Fog of War is an append-only list of operations over the Map's bounds, starting fully fogged.
 * The list is the source of truth; `FogRaster` turns it into a soft-edged mask for display, and
 * `isFogged` answers "is this point hidden?" geometrically so no pixel readback is needed.
 */

/** Fraction of a brush radius at which the soft edge reaches half opacity. */
const EDGE_THRESHOLD = 0.75;
/** Fraction of a brush radius that is fully opaque before the soft fall-off. */
const SOLID_CORE = 0.5;
/** Largest fog mask edge in pixels. Soft edges hide the upscaling. */
const MAX_RASTER_EDGE = 2048;

export function isFogged(ops: readonly FogOp[], p: Point): boolean {
  for (let i = ops.length - 1; i >= 0; i--) {
    const op = ops[i];
    if (opCovers(op, p)) return op.m === "hide";
  }
  return true;
}

function opCovers(op: FogOp, p: Point): boolean {
  switch (op.t) {
    case "all":
      return true;
    case "rect":
      return p.x >= op.x && p.x <= op.x + op.w && p.y >= op.y && p.y <= op.y + op.h;
    case "seg":
      return distToSegment(p, op.x1, op.y1, op.x2, op.y2) <= op.r * EDGE_THRESHOLD;
  }
}

export function distToSegment(p: Point, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : ((p.x - x1) * dx + (p.y - y1) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (x1 + t * dx), p.y - (y1 + t * dy));
}

/**
 * Works out what changed in a fog op list since the last call. Op objects are never mutated,
 * and edits either append to the list or swap in a different list (undo/redo), so checking
 * the identity of the last op seen tells an append apart from a replacement.
 */
export class FogTracker {
  private count = 0;
  private last: FogOp | undefined;
  private key: string | null = null;

  track(
    ops: readonly FogOp[],
    key: string,
  ): { kind: "reset" | "append" | "none"; ops: readonly FogOp[]; from: number } {
    const from = this.count;
    let kind: "reset" | "append" | "none";
    if (key !== this.key || from > ops.length || (from > 0 && ops[from - 1] !== this.last)) {
      kind = "reset";
    } else {
      kind = ops.length > from ? "append" : "none";
    }
    this.key = key;
    this.count = ops.length;
    this.last = ops[ops.length - 1];
    if (kind === "reset") return { kind, ops, from: 0 };
    return { kind, ops: ops.slice(from), from };
  }

  invalidate(): void {
    this.key = null;
  }
}

/** Pixels of mask per world unit for a map of these bounds. */
export function rasterScale(bounds: Rect): number {
  return Math.min(1, MAX_RASTER_EDGE / Math.max(bounds.w, bounds.h, 1));
}

/**
 * Draws fog ops into a canvas: opaque white where fogged, transparent where revealed.
 * Each window tints it (solid black on the Table Window, translucent grey for the DM).
 */
export class FogRaster {
  readonly canvas: HTMLCanvasElement;
  readonly scale: number;
  /** Number of ops drawn since the last reset. */
  count = 0;
  private ctx: CanvasRenderingContext2D;
  private stamps = new Map<number, HTMLCanvasElement>();

  constructor(readonly bounds: Rect) {
    this.scale = rasterScale(bounds);
    this.canvas = document.createElement("canvas");
    this.canvas.width = Math.max(1, Math.ceil(bounds.w * this.scale));
    this.canvas.height = Math.max(1, Math.ceil(bounds.h * this.scale));
    const ctx = this.canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D is not available");
    this.ctx = ctx;
    this.reset([]);
  }

  reset(ops: readonly FogOp[]): void {
    const { ctx, canvas } = this;
    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    this.count = 0;
    this.append(ops);
  }

  append(ops: readonly FogOp[]): void {
    for (const op of ops) this.draw(op);
    this.count += ops.length;
  }

  private draw(op: FogOp): void {
    const { ctx, canvas, scale, bounds } = this;
    ctx.globalCompositeOperation = op.m === "reveal" ? "destination-out" : "source-over";
    ctx.fillStyle = "#fff";
    switch (op.t) {
      case "all":
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        break;
      case "rect":
        ctx.fillRect((op.x - bounds.x) * scale, (op.y - bounds.y) * scale, op.w * scale, op.h * scale);
        break;
      case "seg": {
        const r = Math.max(1, op.r * scale);
        const stamp = this.stamp(r);
        const x1 = (op.x1 - bounds.x) * scale;
        const y1 = (op.y1 - bounds.y) * scale;
        const x2 = (op.x2 - bounds.x) * scale;
        const y2 = (op.y2 - bounds.y) * scale;
        const len = Math.hypot(x2 - x1, y2 - y1);
        const step = Math.max(1, r * 0.2);
        const n = Math.ceil(len / step);
        for (let i = 0; i <= n; i++) {
          const t = n === 0 ? 0 : i / n;
          ctx.drawImage(stamp, x1 + (x2 - x1) * t - stamp.width / 2, y1 + (y2 - y1) * t - stamp.height / 2);
        }
        break;
      }
    }
    ctx.globalCompositeOperation = "source-over";
  }

  /** A pre-rendered soft round brush of radius r (pixels), cached by size. */
  private stamp(r: number): HTMLCanvasElement {
    const key = Math.round(r);
    let c = this.stamps.get(key);
    if (c) return c;
    c = document.createElement("canvas");
    c.width = c.height = key * 2 + 2;
    const g = c.getContext("2d")!;
    const mid = key + 1;
    const grad = g.createRadialGradient(mid, mid, 0, mid, mid, key);
    grad.addColorStop(0, "rgba(255,255,255,1)");
    grad.addColorStop(SOLID_CORE, "rgba(255,255,255,1)");
    grad.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grad;
    g.fillRect(0, 0, c.width, c.height);
    this.stamps.set(key, c);
    return c;
  }
}
