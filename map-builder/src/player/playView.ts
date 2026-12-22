import { Container, Graphics, Sprite } from "pixi.js";
import { FogRaster } from "../shared/fog";
import { cellForPoint, cellToWorld, clamp, squaresFor } from "../shared/geometry";
import type { Rect } from "../shared/types";
import type { FromPlayer, PlayerScene, ToPlayer } from "../shared/net";
import type { MoveRefusal } from "../shared/party";
import { SceneRenderer } from "../shared/scene";
import type { ImageStore } from "./images";

/**
 * The Player Device's map: the Table Window's scene drawn with the phone's own camera, plus
 * this Player's Character drawn above the fog so it is always visible to its owner.
 *
 * Moves are requests (docs/adr/0002). A drop is shown at once, then either confirmed by the
 * DM Window or slid back to the last confirmed Square.
 */

export interface PlayCharacter {
  id: string;
  name: string;
  imageId: string;
  color: number;
}

type Cell = { col: number; row: number };
type Pt = { x: number; y: number };

/** Comfortable size of one Square on a phone, in CSS px. */
const SQUARE_PX = 64;
const MAX_SQUARE_PX = 200;
const LIFT_SCALE = 1.12;
/** Give up on a move the DM never answered. */
const MOVE_TIMEOUT_MS = 6000;
/** Minimum touch target for the own Token, in CSS px. */
const MIN_HIT_PX = 48;

const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

export function refusalText(reason: MoveRefusal | undefined, name: string): string {
  switch (reason) {
    case "frozen":
      return "The DM has paused moving";
    case "fogged":
      return "You can't move into fog";
    case "not-on-map":
      return `${name} isn't on this map`;
    case "not-yours":
      return "That isn't your Character";
    case "off-table":
      return "You can't move off the table";
    default:
      return "The DM didn't accept that move";
  }
}

export class PlayView {
  readonly renderer: SceneRenderer;
  /** Called with a short message to show the Player. */
  onToast: (text: string) => void = () => {};

  private scene: PlayerScene | null = null;
  private raster: FogRaster | null = null;
  private rasterKey = "";
  private character: PlayCharacter | null = null;
  private canMove = true;
  private online = false;

  // Own Token state
  private confirmed: Cell | null = null;
  private pending: (Cell & { seq: number; timer: number }) | null = null;
  private seq = 0;
  private drag: { pointerId: number; grab: Pt; cell: Cell } | null = null;
  private ownLayer = new Container();
  private ownKey = "";
  private shown: Pt | null = null; // top-left, world units
  private viewMask = new Graphics();
  private lastViewport = "";
  private target: Pt | null = null;
  private lift = 0;

  // Camera
  private insets = { top: 0, bottom: 0 };
  private centredFor: { mapId: string; on: "own" | "fit" } | null = null;
  private camTarget: { cx: number; cy: number; zoom: number } | null = null;

  // Gestures
  private pointers = new Map<number, Pt>();
  private gesture:
    | { kind: "pan"; pointerId: number; last: Pt }
    | { kind: "pinch"; d0: number; mid0: Pt; cam0: { cx: number; cy: number; zoom: number } }
    | null = null;

  private frame = 0;
  private lastTick = 0;

  constructor(
    private host: HTMLElement,
    private send: (msg: FromPlayer) => boolean,
    private images: ImageStore,
  ) {
    this.renderer = new SceneRenderer(
      {
        background: 0x0f1012,
        blankMapColor: 0x3a3f46,
        fogTint: 0x000000,
        fogAlpha: 1,
        gridColorOnImage: 0x000000,
        gridColorBlank: 0xc9d0d6,
        // About 1.6 CSS px at the default 64 px per Square, and darker than the table's hairline.
        gridLine: { width: 0.025, alpha: 0.85 },
      },
      (id) => images.blob(id),
    );
    this.renderer.worldOverlay.addChild(this.ownLayer);
    // Players only see the Table View: everything outside it is masked to the background.
    this.renderer.world.addChild(this.viewMask);
    this.renderer.world.mask = this.viewMask;
    this.renderer.onResize = () => {
      this.maybeCentre();
      this.setCamera(this.renderer.getCamera());
    };
    this.bindGestures();
  }

  async init(): Promise<void> {
    await this.renderer.init(this.host);
    this.maybeCentre();
  }

  // ─── Inputs from the app ───────────────────────────────────────────────────

  setInsets(top: number, bottom: number): void {
    this.insets = { top, bottom };
  }

  setOnline(online: boolean): void {
    this.online = online;
    if (!online) {
      this.cancelDrag();
      this.clearPending();
      this.settle();
    }
  }

  setCanMove(on: boolean): void {
    this.canMove = on;
    if (!on && this.drag) {
      this.cancelDrag();
      this.onToast("The DM has paused moving");
    }
  }

  setCharacter(c: PlayCharacter | null): void {
    const changed = c?.id !== this.character?.id;
    this.character = c;
    if (changed) {
      this.cancelDrag();
      this.clearPending();
      this.centredFor = null;
    }
    this.rebuildOwn();
    this.maybeCentre();
  }

  setScene(next: PlayerScene | null): void {
    const prevMap = this.scene?.table.mapId ?? null;
    this.scene = next;
    const r = this.renderer;
    if (!next) {
      this.raster = null;
      this.rasterKey = "";
      this.cancelDrag();
      this.clearPending();
      this.confirmed = null;
      this.centredFor = null;
      r.clearMap();
      this.rebuildOwn();
      return;
    }
    const t = next.table;
    const newMap = t.mapId !== prevMap;
    if (newMap) {
      this.cancelDrag();
      this.clearPending();
      this.shown = null;
    }
    r.setMap(t.bounds, t.image);
    r.setGrid(t.grid, t.showGridLines);
    const ownId = next.own?.tokenId;
    r.setTokens(
      t.tokens
        .filter((tok) => tok.id !== ownId)
        .map((tok) => ({ id: tok.id, imageId: tok.imageId, badge: tok.badge, rect: tok })),
    );
    const key = t.mapId + JSON.stringify(t.bounds);
    if (key !== this.rasterKey) {
      this.rasterKey = key;
      this.raster = new FogRaster(t.bounds);
      r.setFog(this.raster);
      this.send({ type: "need-fog", mapId: t.mapId });
    }

    // The scene is the truth for the own Token, except that a drop still waiting for its
    // answer keeps showing where the Player put it.
    const own = next.own;
    this.confirmed = own ? { col: own.col, row: own.row } : null;
    if (!own) {
      this.cancelDrag();
      this.clearPending();
    } else if (this.pending && this.pending.col === own.col && this.pending.row === own.row) {
      this.clearPending();
    }
    this.rebuildOwn();
    if (!this.drag) this.settle();
    this.followViewport(newMap);
    this.maybeCentre();
  }

  /** Mask to the Table View, and keep the camera inside it when the DM moves it. */
  private followViewport(newMap: boolean): void {
    const s = this.scene;
    if (!s) return;
    const v = s.viewport;
    const key = JSON.stringify(v);
    if (key === this.lastViewport) return;
    const prev = this.lastViewport ? (JSON.parse(this.lastViewport) as Rect) : null;
    this.lastViewport = key;
    this.viewMask.clear().rect(v.x, v.y, v.w, v.h).fill(0xffffff);
    if (newMap || !prev || !this.centredFor || this.renderer.width <= 1) return;
    const cam = this.renderer.getCamera();
    const wasFit = Math.abs(cam.zoom - this.fitZoomFor(prev)) / cam.zoom < 0.02;
    this.camTarget = null;
    if (wasFit) this.setCamera(this.cameraFor({ x: v.x + v.w / 2, y: v.y + v.h / 2 }, this.fitZoom()));
    else this.setCamera({ ...cam, cx: cam.cx + (v.x - prev.x), cy: cam.cy + (v.y - prev.y) });
  }

  applyFog(msg: Extract<ToPlayer, { type: "fog" }>): void {
    const { raster, scene } = this;
    if (!raster || !scene || msg.mapId !== scene.table.mapId) return;
    if (msg.full) {
      raster.reset(msg.ops);
    } else if (msg.from === raster.count) {
      raster.append(msg.ops);
    } else {
      this.send({ type: "need-fog", mapId: scene.table.mapId });
      return;
    }
    this.renderer.fogChanged();
  }

  moveResult(msg: Extract<ToPlayer, { type: "move-result" }>): void {
    const p = this.pending;
    if (!p || msg.seq !== p.seq) return;
    this.clearPending();
    if (msg.ok) {
      // Keep it where it was dropped; the next scene confirms it.
      this.confirmed = { col: p.col, row: p.row };
    } else {
      this.onToast(refusalText(msg.reason, this.character?.name ?? "Your Character"));
    }
    if (!this.drag) this.settle();
  }

  /** Re-centre on the own Token (the "Find" button). */
  findMe(): void {
    const g = this.scene?.table.grid.size ?? 100;
    let zoom = this.renderer.getCamera().zoom;
    // Keep the Player's zoom unless it is far from comfortable.
    if (zoom * g < SQUARE_PX * 0.5 || zoom * g > SQUARE_PX * 2.5) zoom = SQUARE_PX / g;
    const cam = this.ownCentreCamera(zoom);
    if (cam) this.animateCamera(cam);
  }

  // ─── Own Token drawing ─────────────────────────────────────────────────────

  private ownSquares(): number {
    return this.scene?.own ? squaresFor(this.scene.own.size) : 1;
  }

  private cellTopLeft(cell: Cell): Pt {
    return cellToWorld(this.scene!.table.grid, cell.col, cell.row);
  }

  /** Where the own Token should rest right now (ignoring any drag). */
  private restingCell(): Cell | null {
    return this.pending ?? this.confirmed;
  }

  private rebuildOwn(): void {
    const own = this.scene?.own;
    const ch = this.character;
    if (!own || !ch || !this.scene) {
      this.ownLayer.removeChildren().forEach((c) => c.destroy({ children: true }));
      this.ownKey = "";
      this.shown = null;
      this.target = null;
      this.renderer.requestRender();
      return;
    }
    const tex = this.renderer.textures.get(own.imageId);
    const size = this.ownSquares() * this.scene.table.grid.size;
    const key = `${own.imageId}|${size}|${ch.color}|${tex ? 1 : 0}`;
    if (key === this.ownKey) return;
    this.ownKey = key;
    if (!tex) {
      // Ask for the image ourselves so we can redraw once it has been turned into a texture.
      void this.images
        .blob(own.imageId)
        .then((blob) => this.renderer.textures.provide(own.imageId, blob))
        .then(() => this.rebuildOwn());
    }

    for (const c of this.ownLayer.removeChildren()) c.destroy({ children: true });
    const holder = new Container();
    const r = size / 2;
    const stroke = Math.max(2, r * 0.12);
    // Drop shadow, shown while lifted.
    const shadow = new Graphics().ellipse(0, r * 0.18, r * 0.98, r * 0.92).fill({ color: 0x000000, alpha: 0.45 });
    shadow.label = "shadow";
    shadow.alpha = 0;
    holder.addChild(shadow);
    if (tex) {
      const sprite = new Sprite(tex);
      sprite.anchor.set(0.5);
      sprite.width = size;
      sprite.height = size;
      holder.addChild(sprite);
    } else {
      holder.addChild(new Graphics().circle(0, 0, r * 0.9).fill({ color: 0x8a939c, alpha: 0.7 }));
    }
    holder.addChild(
      new Graphics()
        .circle(0, 0, r - stroke / 2)
        .stroke({ color: 0x000000, width: stroke + Math.max(1, stroke * 0.35), alpha: 0.55 })
        .circle(0, 0, r - stroke / 2)
        .stroke({ color: ch.color, width: stroke, alpha: 1 }),
    );
    this.ownLayer.addChild(holder);
    this.placeOwn();
  }

  private placeOwn(): void {
    const holder = this.ownLayer.children[0] as Container | undefined;
    if (!holder || !this.shown || !this.scene) return;
    const half = (this.ownSquares() * this.scene.table.grid.size) / 2;
    holder.position.set(this.shown.x + half, this.shown.y + half);
    holder.scale.set(1 + (LIFT_SCALE - 1) * this.lift);
    const shadow = holder.getChildByLabel("shadow");
    if (shadow) shadow.alpha = this.lift;
    this.renderer.requestRender();
  }

  /** Animate the own Token to its resting Square. */
  private settle(): void {
    const cell = this.restingCell();
    if (!cell || !this.scene?.own) {
      this.target = null;
      return;
    }
    this.target = this.cellTopLeft(cell);
    if (!this.shown) this.shown = { ...this.target };
    this.animate();
  }

  private clearPending(): void {
    if (this.pending) clearTimeout(this.pending.timer);
    this.pending = null;
  }

  // ─── Animation ─────────────────────────────────────────────────────────────

  private animate(): void {
    if (this.frame) return;
    this.lastTick = performance.now();
    this.frame = requestAnimationFrame((now) => this.tick(now));
  }

  private tick(now: number): void {
    this.frame = 0;
    const dt = Math.min(64, now - this.lastTick);
    this.lastTick = now;
    const instant = reducedMotion.matches;
    let busy = false;

    // Own Token: quick follow while dragging, a softer slide otherwise.
    if (this.target && this.shown) {
      const tau = this.drag ? 35 : 70;
      const k = instant ? 1 : 1 - Math.exp(-dt / tau);
      this.shown.x += (this.target.x - this.shown.x) * k;
      this.shown.y += (this.target.y - this.shown.y) * k;
      const liftGoal = this.drag ? 1 : 0;
      this.lift += (liftGoal - this.lift) * (instant ? 1 : 1 - Math.exp(-dt / 50));
      const eps = (this.scene?.table.grid.size ?? 100) * 0.005;
      if (Math.abs(this.target.x - this.shown.x) < eps && Math.abs(this.target.y - this.shown.y) < eps) {
        this.shown = { ...this.target };
      } else busy = true;
      if (Math.abs(this.lift - liftGoal) < 0.01) this.lift = liftGoal;
      else busy = true;
      this.placeOwn();
    }

    // Camera glide for "Find".
    if (this.camTarget) {
      const cur = this.renderer.getCamera();
      const t = this.camTarget;
      const k = instant ? 1 : 1 - Math.exp(-dt / 60);
      const next = {
        cx: cur.cx + (t.cx - cur.cx) * k,
        cy: cur.cy + (t.cy - cur.cy) * k,
        zoom: cur.zoom + (t.zoom - cur.zoom) * k,
      };
      const done =
        Math.abs(t.cx - next.cx) * next.zoom < 0.5 &&
        Math.abs(t.cy - next.cy) * next.zoom < 0.5 &&
        Math.abs(t.zoom - next.zoom) / t.zoom < 0.002;
      this.renderer.setCamera(done ? t.cx : next.cx, done ? t.cy : next.cy, done ? t.zoom : next.zoom);
      if (done) this.camTarget = null;
      else busy = true;
    }

    if (busy) this.animate();
  }

  // ─── Camera ────────────────────────────────────────────────────────────────

  private zoomLimits(): { min: number; max: number } {
    const s = this.scene;
    if (!s) return { min: 0.02, max: 10 };
    const g = s.table.grid.size;
    const fit = this.fitZoom();
    // Can't zoom out past the whole Table View.
    return { min: fit, max: Math.max(fit, MAX_SQUARE_PX / g) };
  }

  private fitZoom(): number {
    const s = this.scene;
    return s ? this.fitZoomFor(s.viewport) : 1;
  }

  private fitZoomFor(b: Rect): number {
    const w = this.renderer.width - 24;
    const h = this.renderer.height - this.insets.top - this.insets.bottom - 24;
    return Math.max(0.01, Math.min(w / b.w, h / b.h));
  }

  /** Screen y (CSS px) of the middle of the area not covered by the top and bottom bars. */
  private visibleMidOffset(): number {
    return (this.insets.top - this.insets.bottom) / 2;
  }

  private cameraFor(world: Pt, zoom: number): { cx: number; cy: number; zoom: number } {
    return { cx: world.x, cy: world.y - this.visibleMidOffset() / zoom, zoom };
  }

  private ownCentreCamera(zoom: number): { cx: number; cy: number; zoom: number } | null {
    const s = this.scene;
    const cell = this.restingCell();
    if (!s?.own || !cell) return null;
    const half = (this.ownSquares() * s.table.grid.size) / 2;
    const tl = this.cellTopLeft(cell);
    return this.cameraFor({ x: tl.x + half, y: tl.y + half }, zoom);
  }

  /** First look at a Map: centre on the own Token, or fit the Map if it isn't placed. */
  private maybeCentre(): void {
    const s = this.scene;
    if (!s || !this.character || this.renderer.width <= 1) return;
    const mapId = s.table.mapId;
    // Always open fitted to the Table View.
    if (this.centredFor?.mapId === mapId) return;
    this.centredFor = { mapId, on: "fit" };
    this.camTarget = null;
    const b = s.viewport;
    this.setCamera(this.cameraFor({ x: b.x + b.w / 2, y: b.y + b.h / 2 }, this.fitZoom()));
  }

  private clampCamera(cam: { cx: number; cy: number; zoom: number }): { cx: number; cy: number; zoom: number } {
    const s = this.scene;
    const { min, max } = this.zoomLimits();
    const zoom = clamp(cam.zoom, min, max);
    if (!s) return { ...cam, zoom };
    // Never pan past the Table View: when it is larger than the screen, the screen stays inside
    // it; when smaller, it stays centred in the area between the bars.
    const v = s.viewport;
    const hw = this.renderer.width / 2 / zoom;
    const top = this.insets.top / zoom;
    const bottom = this.insets.bottom / zoom;
    const hh = this.renderer.height / 2 / zoom;
    const mid = this.cameraFor({ x: v.x + v.w / 2, y: v.y + v.h / 2 }, zoom);
    const cx = v.w <= 2 * hw ? mid.cx : clamp(cam.cx, v.x + hw, v.x + v.w - hw);
    const cy =
      v.h <= 2 * hh - top - bottom ? mid.cy : clamp(cam.cy, v.y + hh - top, v.y + v.h - hh + bottom);
    return { zoom, cx, cy };
  }

  private setCamera(cam: { cx: number; cy: number; zoom: number }): void {
    const c = this.clampCamera(cam);
    this.renderer.setCamera(c.cx, c.cy, c.zoom);
  }

  private animateCamera(cam: { cx: number; cy: number; zoom: number }): void {
    this.camTarget = this.clampCamera(cam);
    this.animate();
  }

  // ─── Gestures ──────────────────────────────────────────────────────────────

  private local(e: PointerEvent | WheelEvent): Pt {
    const rect = this.host.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  private bindGestures(): void {
    const el = this.host;
    el.addEventListener("pointerdown", (e) => this.onDown(e));
    el.addEventListener("pointermove", (e) => this.onMove(e));
    el.addEventListener("pointerup", (e) => this.onUp(e, false));
    el.addEventListener("pointercancel", (e) => this.onUp(e, true));
    el.addEventListener("lostpointercapture", (e) => {
      if (this.pointers.has(e.pointerId)) this.onUp(e, true);
    });
    el.addEventListener("wheel", (e) => this.onWheel(e), { passive: false });
    el.addEventListener("contextmenu", (e) => e.preventDefault());
  }

  private hitsOwn(p: Pt): boolean {
    const s = this.scene;
    if (!s?.own || !this.shown || !this.character) return false;
    const w = this.renderer.screenToWorld(p.x, p.y);
    const size = this.ownSquares() * s.table.grid.size;
    const zoom = this.renderer.getCamera().zoom;
    const pad = Math.max(0, (MIN_HIT_PX / zoom - size) / 2);
    return (
      w.x >= this.shown.x - pad &&
      w.x <= this.shown.x + size + pad &&
      w.y >= this.shown.y - pad &&
      w.y <= this.shown.y + size + pad
    );
  }

  private onDown(e: PointerEvent): void {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if (this.pointers.size >= 2) return;
    e.preventDefault();
    try {
      this.host.setPointerCapture(e.pointerId);
    } catch {
      // Pointer already gone.
    }
    const p = this.local(e);
    this.pointers.set(e.pointerId, p);
    this.camTarget = null;

    if (this.pointers.size === 1) {
      if (this.hitsOwn(p)) {
        if (!this.canMove) {
          this.onToast("The DM has paused moving");
        } else if (!this.online) {
          this.onToast("Not connected. Reconnecting…");
        } else {
          this.startDrag(e.pointerId, p);
          return;
        }
      }
      this.gesture = { kind: "pan", pointerId: e.pointerId, last: p };
      return;
    }

    // Second finger: a pinch. Any drag in progress is dropped back where it was.
    this.cancelDrag();
    this.startPinch();
  }

  private startPinch(): void {
    const [a, b] = [...this.pointers.values()];
    this.gesture = {
      kind: "pinch",
      d0: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
      mid0: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
      cam0: this.renderer.getCamera(),
    };
  }

  private onMove(e: PointerEvent): void {
    if (!this.pointers.has(e.pointerId)) return;
    const p = this.local(e);
    this.pointers.set(e.pointerId, p);
    const g = this.gesture;

    if (this.drag && this.drag.pointerId === e.pointerId) {
      this.updateDrag(p);
      return;
    }
    if (g?.kind === "pan" && g.pointerId === e.pointerId) {
      const cam = this.renderer.getCamera();
      this.setCamera({ cx: cam.cx - (p.x - g.last.x) / cam.zoom, cy: cam.cy - (p.y - g.last.y) / cam.zoom, zoom: cam.zoom });
      g.last = p;
      return;
    }
    if (g?.kind === "pinch" && this.pointers.size >= 2) {
      const [a, b] = [...this.pointers.values()];
      const d = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const { min, max } = this.zoomLimits();
      const zoom = clamp(g.cam0.zoom * (d / g.d0), min, max);
      const W = this.renderer.width;
      const H = this.renderer.height;
      // The world point that was under the starting midpoint stays under the current one.
      const wx = (g.mid0.x - W / 2) / g.cam0.zoom + g.cam0.cx;
      const wy = (g.mid0.y - H / 2) / g.cam0.zoom + g.cam0.cy;
      this.setCamera({ cx: wx - (mid.x - W / 2) / zoom, cy: wy - (mid.y - H / 2) / zoom, zoom });
    }
  }

  private onUp(e: PointerEvent, cancelled: boolean): void {
    if (!this.pointers.has(e.pointerId)) return;
    this.pointers.delete(e.pointerId);
    if (this.drag && this.drag.pointerId === e.pointerId) {
      if (cancelled) this.cancelDrag();
      else this.finishDrag();
      this.gesture = null;
      return;
    }
    const g = this.gesture;
    if (g?.kind === "pinch") {
      // One finger left: carry on as a pan from where it is.
      const rest = [...this.pointers.entries()][0];
      this.gesture = rest ? { kind: "pan", pointerId: rest[0], last: rest[1] } : null;
      return;
    }
    if (g?.kind === "pan" && g.pointerId === e.pointerId) this.gesture = null;
  }

  private onWheel(e: WheelEvent): void {
    e.preventDefault();
    this.camTarget = null;
    const p = this.local(e);
    const cam = this.renderer.getCamera();
    const { min, max } = this.zoomLimits();
    const zoom = clamp(cam.zoom * Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0015)), min, max);
    const before = this.renderer.screenToWorld(p.x, p.y);
    const W = this.renderer.width;
    const H = this.renderer.height;
    this.setCamera({ cx: before.x - (p.x - W / 2) / zoom, cy: before.y - (p.y - H / 2) / zoom, zoom });
  }

  // ─── Dragging the own Token ────────────────────────────────────────────────

  private startDrag(pointerId: number, p: Pt): void {
    const s = this.scene!;
    const cell = this.restingCell();
    if (!cell || !this.shown) return;
    const half = (this.ownSquares() * s.table.grid.size) / 2;
    const w = this.renderer.screenToWorld(p.x, p.y);
    this.drag = {
      pointerId,
      grab: { x: w.x - (this.shown.x + half), y: w.y - (this.shown.y + half) },
      cell: { ...cell },
    };
    this.gesture = null;
    this.animate();
  }

  private updateDrag(p: Pt): void {
    const d = this.drag;
    const s = this.scene;
    if (!d || !s) return;
    const g = s.table.grid;
    const n = this.ownSquares();
    const w = this.renderer.screenToWorld(p.x, p.y);
    let cell = cellForPoint(g, { x: w.x - d.grab.x, y: w.y - d.grab.y }, n);
    // Stay on the Map and inside the Table View.
    const b = intersect(s.table.bounds, s.viewport);
    const minCol = Math.ceil((b.x - g.offsetX) / g.size - 0.001);
    const minRow = Math.ceil((b.y - g.offsetY) / g.size - 0.001);
    const maxCol = Math.floor((b.x + b.w - g.offsetX) / g.size + 0.001) - n;
    const maxRow = Math.floor((b.y + b.h - g.offsetY) / g.size + 0.001) - n;
    cell = { col: clamp(cell.col, minCol, Math.max(minCol, maxCol)), row: clamp(cell.row, minRow, Math.max(minRow, maxRow)) };
    if (cell.col !== d.cell.col || cell.row !== d.cell.row) {
      d.cell = cell;
      this.target = this.cellTopLeft(cell);
      this.animate();
    }
  }

  private finishDrag(): void {
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    const rest = this.restingCell();
    if (!rest || (rest.col === d.cell.col && rest.row === d.cell.row)) {
      this.settle();
      return;
    }
    const seq = ++this.seq;
    if (!this.send({ type: "move", seq, col: d.cell.col, row: d.cell.row })) {
      this.onToast("Not connected. Reconnecting…");
      this.settle();
      return;
    }
    this.clearPending();
    const timer = window.setTimeout(() => {
      if (this.pending?.seq !== seq) return;
      this.clearPending();
      this.onToast("The DM didn't answer. Try again.");
      if (!this.drag) this.settle();
    }, MOVE_TIMEOUT_MS);
    this.pending = { seq, col: d.cell.col, row: d.cell.row, timer };
    this.settle();
  }

  private cancelDrag(): void {
    if (!this.drag) return;
    this.drag = null;
    this.settle();
  }
}

function intersect(a: Rect, b: Rect): Rect {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  return { x, y, w: Math.max(0, Math.min(a.x + a.w, b.x + b.w) - x), h: Math.max(0, Math.min(a.y + a.h, b.y + b.h) - y) };
}
