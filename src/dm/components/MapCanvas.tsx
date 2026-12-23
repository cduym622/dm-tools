import { useEffect, useRef, useState } from "react";
import { Graphics, Text } from "pixi.js";
import { getState, setState, subscribe, type State } from "../store";
import {
  addToken,
  applyFog,
  beginFogStroke,
  beginTokenDrag,
  dragTokenTo,
  endFogStroke,
  endTokenDrag,
  extendFogStroke,
  importTokens,
  moveViewport,
  placeCharacter,
  selectToken,
  setCamera,
  setGridSetup,
  tableViewport,
  updateDoc,
} from "../actions";
import { store } from "../db";
import { FogRaster, FogTracker, isFogged } from "../../shared/fog";
import { clamp, mapBounds, normalizeRect, rectContains, tokenCenter, tokenRect } from "../../shared/geometry";
import { SceneRenderer } from "../../shared/scene";
import type { FogMode, MapDoc, Point, Rect } from "../../shared/types";

export const TOKEN_DRAG_TYPE = "application/x-map-builder-token";
/** Dragging a Character from the Party places (or moves) its Token. */
export const CHARACTER_DRAG_TYPE = "application/x-map-builder-character";

const ACCENT = 0xf4b352;
const ON_ACCENT = 0x201308;
const WHITE = 0xeceff2;
const INK = 0x111214;
const MIN_ZOOM = 0.02;
const MAX_ZOOM = 8;

type Drag =
  | { kind: "pan"; sx: number; sy: number; cam: State["camera"] }
  | { kind: "token"; id: string; start: Point; col: number; row: number }
  | { kind: "viewport"; start: Point; view: { cx: number; cy: number } }
  | { kind: "image"; start: Point; x: number; y: number }
  | { kind: "brush"; last: Point }
  | { kind: "rect"; start: Point; current: Point; mode: FogMode };

/** The DM's view of the open Map: draws it with Pixi and turns pointer input into edits. */
export function MapCanvas() {
  const hostRef = useRef<HTMLDivElement>(null);
  const [dropping, setDropping] = useState(false);
  const rendererRef = useRef<SceneRenderer | null>(null);

  useEffect(() => {
    const host = hostRef.current!;
    const r = new SceneRenderer(
      {
        background: 0x000000,
        backgroundAlpha: 0,
        blankMapColor: 0x34363b,
        fogTint: 0x6f737c,
        fogAlpha: 0.62,
        gridColorOnImage: 0x000000,
        gridColorBlank: 0xc9d0d6,
      },
      (id) => store.getImage(id),
    );
    rendererRef.current = r;

    const overlay = new Graphics();
    const label = new Text({
      text: "Table view",
      style: { fill: ON_ACCENT, fontFamily: "Geist, system-ui, sans-serif", fontSize: 12, fontWeight: "600" },
      resolution: 2,
    });
    r.screenOverlay.addChild(overlay, label);

    let raster: FogRaster | null = null;
    let tracker = new FogTracker();
    let boundsKey = "";
    let prev: Partial<{
      doc: MapDoc;
      fogRev: number;
      camera: State["camera"];
      gridSetup: State["gridSetup"];
      showGrid: boolean;
      image: MapDoc["image"];
      party: State["party"];
    }> = {};
    let hidden = new Set<string>();
    let pointer: Point | null = null;
    let drag: Drag | null = null;
    let spaceHeld = false;
    let fittedFor = "";
    let fitRev = getState().fitRev;

    // ── Sync store → renderer ────────────────────────────────────────────
    function sync() {
      const s = getState();
      const doc = s.doc;
      if (!doc) return;

      if ((fittedFor !== doc.id || fitRev !== s.fitRev) && r.width > 1) {
        fittedFor = doc.id;
        fitRev = s.fitRev;
        fitToBounds(doc);
        return; // fitToBounds updates the store, which calls sync again
      }

      const bounds = mapBounds(doc);
      const key = JSON.stringify(bounds);
      const boundsChanged = key !== boundsKey;
      if (boundsChanged || doc.image !== prev.image) r.setMap(bounds, doc.image);
      if (boundsChanged) {
        boundsKey = key;
        raster = new FogRaster(bounds);
        tracker = new FogTracker();
        r.setFog(raster);
      }

      let fogChanged = false;
      if (raster) {
        const delta = tracker.track(doc.fog, doc.id + key);
        if (delta.kind === "reset") raster.reset(delta.ops);
        else if (delta.kind === "append") raster.append(delta.ops);
        fogChanged = delta.kind !== "none";
        if (fogChanged) r.fogChanged();
      }

      const showGrid = doc.gridCalibrated && (doc.showGridLines || s.gridSetup?.step === "fine");
      if (boundsChanged || doc.grid !== prev.doc?.grid || showGrid !== prev.showGrid || doc.image !== prev.image) {
        r.setGrid(doc.grid, showGrid);
      }

      if (fogChanged || doc.tokens !== prev.doc?.tokens || doc.grid !== prev.doc?.grid || s.party !== prev.party) {
        hidden = new Set(doc.tokens.filter((t) => isFogged(doc.fog, tokenCenter(doc.grid, t))).map((t) => t.id));
        const rings = new Map(s.party.map((c) => [c.id, c.color]));
        r.setTokens(
          doc.tokens.map((t) => ({
            id: t.id,
            imageId: t.imageId,
            badge: t.badge,
            rect: tokenRect(doc.grid, t),
            dimmed: hidden.has(t.id),
            ring: t.characterId ? (rings.get(t.characterId) ?? null) : null,
          })),
        );
      }

      if (s.camera !== prev.camera) r.setCamera(s.camera.cx, s.camera.cy, s.camera.zoom);
      prev = { doc, fogRev: s.fogRev, camera: s.camera, gridSetup: s.gridSetup, showGrid, image: doc.image, party: s.party };
      drawOverlay();
    }

    /** Fit the Map into the open space between the floating panels and bars. */
    function fitToBounds(doc: MapDoc) {
      const b = mapBounds(doc);
      const wide = r.width > 900;
      const left = wide ? 284 : 24;
      const right = wide ? 308 : 24;
      const top = 72;
      const bottom = 76;
      const w = Math.max(80, r.width - left - right);
      const h = Math.max(80, r.height - top - bottom);
      const zoom = clamp(Math.min(w / b.w, h / b.h), MIN_ZOOM, MAX_ZOOM);
      // Centre the Map in the open area, not the whole canvas.
      const dx = (left - right) / 2 / zoom;
      const dy = (top - bottom) / 2 / zoom;
      setCamera(b.x + b.w / 2 - dx, b.y + b.h / 2 - dy, zoom);
    }

    // ── DM-only overlay ──────────────────────────────────────────────────
    const viewportRect = (doc: MapDoc): Rect => tableViewport(doc);

    function screenRect(rect: Rect): Rect {
      const a = r.worldToScreen(rect.x, rect.y);
      const b = r.worldToScreen(rect.x + rect.w, rect.y + rect.h);
      return { x: a.x, y: a.y, w: b.x - a.x, h: b.y - a.y };
    }

    function labelRect(vp: Rect): Rect {
      return { x: vp.x, y: Math.max(4, vp.y - 24), w: label.width + 16, h: 22 };
    }

    function drawOverlay() {
      const s = getState();
      const doc = s.doc;
      const g = overlay.clear();
      if (!doc) return;
      const zoom = s.camera.zoom;

      // Map edge
      const mb = screenRect(mapBounds(doc));
      g.rect(mb.x, mb.y, mb.w, mb.h).stroke({ width: 1, color: 0x5d6068, alpha: 0.9 });

      // Image being adjusted
      if (s.imageAdjust && doc.image) {
        const ir = screenRect({
          x: doc.image.x,
          y: doc.image.y,
          w: doc.image.width * doc.image.scale,
          h: doc.image.height * doc.image.scale,
        });
        g.rect(ir.x, ir.y, ir.w, ir.h).stroke({ width: 2, color: WHITE });
      }

      // Hidden tokens and selection
      for (const t of doc.tokens) {
        const tr = screenRect(tokenRect(doc.grid, t));
        if (hidden.has(t.id)) {
          const cx = tr.x + tr.w - 10;
          const cy = tr.y + 10;
          g.circle(cx, cy, 9).fill(INK).stroke({ width: 1, color: 0x5d6068 });
          g.ellipse(cx, cy, 5, 3).stroke({ width: 1.25, color: WHITE });
          g.moveTo(cx - 5, cy + 4).lineTo(cx + 5, cy - 4).stroke({ width: 1.25, color: WHITE });
        }
        if (t.id === s.selectedTokenId) {
          g.roundRect(tr.x - 3, tr.y - 3, tr.w + 6, tr.h + 6, 4).stroke({ width: 2, color: WHITE });
        }
      }

      // Table view: amber is reserved for what the players can see.
      const vp = screenRect(viewportRect(doc));
      g.rect(vp.x, vp.y, vp.w, vp.h).stroke({ width: 2, color: ACCENT });
      label.text = s.follow ? "Table view · following" : "Table view";
      const lr = labelRect(vp);
      g.roundRect(lr.x, lr.y, lr.w, lr.h, 4).fill(ACCENT);
      label.position.set(lr.x + 8, lr.y + 4);

      // Grid calibration markers
      const gs = s.gridSetup;
      const marks: Point[] = [];
      if (gs?.step === "pickB" || gs?.step === "count") marks.push(gs.a);
      if (gs?.step === "count") marks.push(gs.b);
      if (marks.length === 2) {
        const a = r.worldToScreen(marks[0].x, marks[0].y);
        const b = r.worldToScreen(marks[1].x, marks[1].y);
        g.rect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y)).stroke({
          width: 1,
          color: WHITE,
          alpha: 0.7,
        });
      }
      for (const m of marks) {
        const p = r.worldToScreen(m.x, m.y);
        g.circle(p.x, p.y, 7).stroke({ width: 3, color: INK });
        g.circle(p.x, p.y, 7).stroke({ width: 1.5, color: WHITE });
        g.moveTo(p.x - 12, p.y).lineTo(p.x + 12, p.y).moveTo(p.x, p.y - 12).lineTo(p.x, p.y + 12);
        g.stroke({ width: 1, color: WHITE });
      }

      // Fog tool previews
      if (drag?.kind === "rect") {
        const rr = screenRect(normalizeRect(drag.start, drag.current));
        g.rect(rr.x, rr.y, rr.w, rr.h)
          .fill({ color: drag.mode === "reveal" ? WHITE : INK, alpha: drag.mode === "reveal" ? 0.12 : 0.45 })
          .stroke({ width: 1.5, color: WHITE });
      }
      if (pointer && (s.tool === "reveal" || s.tool === "hide") && !s.gridSetup && !s.imageAdjust) {
        const p = r.worldToScreen(pointer.x, pointer.y);
        const radius = s.brushSquares * doc.grid.size * zoom;
        g.circle(p.x, p.y, radius).stroke({ width: 3, color: INK, alpha: 0.6 });
        g.circle(p.x, p.y, radius).stroke({ width: 1.5, color: WHITE });
        if (s.tool === "hide") g.circle(p.x, p.y, Math.max(2, radius * 0.5)).stroke({ width: 1, color: WHITE, alpha: 0.6 });
      }
      r.requestRender();
    }

    // ── Pointer input ────────────────────────────────────────────────────
    const local = (e: { clientX: number; clientY: number }) => {
      const rect = host.getBoundingClientRect();
      return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    };
    const toWorld = (e: { clientX: number; clientY: number }) => {
      const p = local(e);
      return r.screenToWorld(p.x, p.y);
    };

    function hitViewport(doc: MapDoc, sp: Point): boolean {
      const vp = screenRect(viewportRect(doc));
      if (rectContains(labelRect(vp), sp)) return true;
      const band = 6;
      const inOuter = rectContains({ x: vp.x - band, y: vp.y - band, w: vp.w + band * 2, h: vp.h + band * 2 }, sp);
      const inInner = rectContains({ x: vp.x + band, y: vp.y + band, w: vp.w - band * 2, h: vp.h - band * 2 }, sp);
      return inOuter && !inInner;
    }

    function hitToken(doc: MapDoc, w: Point) {
      for (let i = doc.tokens.length - 1; i >= 0; i--) {
        if (rectContains(tokenRect(doc.grid, doc.tokens[i]), w)) return doc.tokens[i];
      }
      return null;
    }

    function brushRadius(s: State, doc: MapDoc) {
      return s.brushSquares * doc.grid.size;
    }

    function onPointerDown(e: PointerEvent) {
      const s = getState();
      const doc = s.doc;
      if (!doc || drag) return;
      host.setPointerCapture(e.pointerId);
      const w = toWorld(e);
      const sp = local(e);

      if (e.button === 1 || spaceHeld || e.button === 2) {
        drag = { kind: "pan", sx: e.clientX, sy: e.clientY, cam: s.camera };
        return;
      }
      if (e.button !== 0) return;

      const gs = s.gridSetup;
      if (gs?.step === "pickA") {
        setGridSetup({ step: "pickB", a: w });
        return;
      }
      if (gs?.step === "pickB") {
        setGridSetup({ step: "count", a: gs.a, b: w });
        return;
      }

      if (s.imageAdjust && doc.image) {
        drag = { kind: "image", start: w, x: doc.image.x, y: doc.image.y };
        return;
      }

      switch (s.tool) {
        case "select": {
          if (hitViewport(doc, sp)) {
            drag = { kind: "viewport", start: w, view: { cx: doc.view.cx, cy: doc.view.cy } };
            return;
          }
          const t = hitToken(doc, w);
          if (t) {
            selectToken(t.id);
            beginTokenDrag();
            drag = { kind: "token", id: t.id, start: w, col: t.col, row: t.row };
            return;
          }
          selectToken(null);
          drag = { kind: "pan", sx: e.clientX, sy: e.clientY, cam: s.camera };
          return;
        }
        case "reveal":
        case "hide": {
          const m: FogMode = s.tool;
          const rad = brushRadius(s, doc);
          beginFogStroke({ t: "seg", m, x1: w.x, y1: w.y, x2: w.x, y2: w.y, r: rad });
          drag = { kind: "brush", last: w };
          return;
        }
        case "revealRect":
        case "hideRect":
          drag = { kind: "rect", start: w, current: w, mode: s.tool === "revealRect" ? "reveal" : "hide" };
          drawOverlay();
          return;
      }
    }

    function onPointerMove(e: PointerEvent) {
      const s = getState();
      const doc = s.doc;
      if (!doc) return;
      const w = toWorld(e);
      pointer = w;

      if (!drag) {
        host.style.cursor = cursorFor(s, doc, local(e), w);
        if (s.tool === "reveal" || s.tool === "hide") drawOverlay();
        return;
      }
      switch (drag.kind) {
        case "pan": {
          const { cam } = drag;
          setCamera(cam.cx - (e.clientX - drag.sx) / cam.zoom, cam.cy - (e.clientY - drag.sy) / cam.zoom, cam.zoom);
          break;
        }
        case "token": {
          const col = drag.col + Math.round((w.x - drag.start.x) / doc.grid.size);
          const row = drag.row + Math.round((w.y - drag.start.y) / doc.grid.size);
          const t = doc.tokens.find((x) => x.id === (drag as { id: string }).id);
          if (t && (t.col !== col || t.row !== row)) dragTokenTo(t.id, col, row);
          break;
        }
        case "viewport":
          moveViewport(drag.view.cx + (w.x - drag.start.x), drag.view.cy + (w.y - drag.start.y));
          break;
        case "image": {
          const { x, y, start } = drag;
          updateDoc((d) => ({ image: d.image && { ...d.image, x: x + w.x - start.x, y: y + w.y - start.y } }));
          break;
        }
        case "brush": {
          const rad = brushRadius(s, doc);
          const { last } = drag;
          // Skip tiny moves so long strokes stay a manageable number of ops.
          if (Math.hypot(w.x - last.x, w.y - last.y) < rad * 0.15) {
            drawOverlay();
            break;
          }
          const m: FogMode = s.tool === "hide" ? "hide" : "reveal";
          extendFogStroke({ t: "seg", m, x1: last.x, y1: last.y, x2: w.x, y2: w.y, r: rad });
          drag.last = w;
          break;
        }
        case "rect":
          drag.current = w;
          drawOverlay();
          break;
      }
    }

    function onPointerUp(e: PointerEvent) {
      if (host.hasPointerCapture(e.pointerId)) host.releasePointerCapture(e.pointerId);
      const d = drag;
      drag = null;
      if (!d) return;
      if (d.kind === "token") endTokenDrag();
      if (d.kind === "brush") endFogStroke();
      if (d.kind === "rect") {
        const rect = normalizeRect(d.start, d.current);
        const doc = getState().doc;
        if (doc && rect.w * getState().camera.zoom > 3 && rect.h * getState().camera.zoom > 3) {
          applyFog({ t: "rect", m: d.mode, ...rect });
        }
      }
      drawOverlay();
    }

    function cursorFor(s: State, doc: MapDoc, sp: Point, w: Point): string {
      if (spaceHeld) return "grab";
      if (s.gridSetup?.step === "pickA" || s.gridSetup?.step === "pickB") return "crosshair";
      if (s.imageAdjust) return "move";
      if (s.tool === "select") {
        if (hitViewport(doc, sp)) return "move";
        if (hitToken(doc, w)) return "grab";
        return "default";
      }
      if (s.tool === "reveal" || s.tool === "hide") return "none";
      return "crosshair";
    }

    function onWheel(e: WheelEvent) {
      e.preventDefault();
      const s = getState();
      if (!s.doc) return;
      const k = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
      const { cx, cy, zoom } = s.camera;
      if (e.ctrlKey || e.metaKey) {
        // Pinch on a trackpad arrives as ctrl+wheel; zoom about the pointer.
        const next = clamp(zoom * Math.exp(-e.deltaY * k * 0.01), MIN_ZOOM, MAX_ZOOM);
        const p = local(e);
        const before = r.screenToWorld(p.x, p.y);
        const ncx = before.x - (p.x - r.width / 2) / next;
        const ncy = before.y - (p.y - r.height / 2) / next;
        setCamera(ncx, ncy, next);
      } else {
        const dx = (e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) * k;
        const dy = (e.shiftKey && !e.deltaX ? 0 : e.deltaY) * k;
        setCamera(cx + dx / zoom, cy + dy / zoom, zoom);
      }
    }

    function onPointerLeave() {
      pointer = null;
      drawOverlay();
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === "Space" && !isTyping(e)) {
        spaceHeld = true;
        host.style.cursor = "grab";
        e.preventDefault();
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === "Space") spaceHeld = false;
    };

    host.addEventListener("pointerdown", onPointerDown);
    host.addEventListener("pointermove", onPointerMove);
    host.addEventListener("pointerup", onPointerUp);
    host.addEventListener("pointercancel", onPointerUp);
    host.addEventListener("pointerleave", onPointerLeave);
    host.addEventListener("wheel", onWheel, { passive: false });
    const onContextMenu = (e: MouseEvent) => e.preventDefault();
    host.addEventListener("contextmenu", onContextMenu);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);

    const unsub = subscribe(sync);
    r.onResize = () => {
      sync();
      drawOverlay();
    };
    void r.init(host).then(() => {
      sync();
      drawOverlay();
    });

    return () => {
      unsub();
      host.removeEventListener("pointerdown", onPointerDown);
      host.removeEventListener("pointermove", onPointerMove);
      host.removeEventListener("pointerup", onPointerUp);
      host.removeEventListener("pointercancel", onPointerUp);
      host.removeEventListener("pointerleave", onPointerLeave);
      host.removeEventListener("wheel", onWheel);
      host.removeEventListener("contextmenu", onContextMenu);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      rendererRef.current = null;
      r.destroy();
    };
  }, []);

  // ── Drag and drop: Tokens from the library, Characters from the Party, or PNG files from the desktop ──
  function dropPoint(e: React.DragEvent): Point | null {
    const r = rendererRef.current;
    if (!r) return null;
    const rect = hostRef.current!.getBoundingClientRect();
    return r.screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
  }

  return (
    <div
      className={`canvas-wrap ${dropping ? "drop-target" : ""}`}
      onDragOver={(e) => {
        const types = e.dataTransfer.types;
        if (types.includes(CHARACTER_DRAG_TYPE)) {
          e.preventDefault();
          e.dataTransfer.dropEffect = "move";
          setDropping(true);
        } else if (types.includes(TOKEN_DRAG_TYPE) || types.includes("Files")) {
          e.preventDefault();
          e.dataTransfer.dropEffect = "copy";
          setDropping(true);
        }
      }}
      onDragLeave={() => setDropping(false)}
      onDrop={async (e) => {
        e.preventDefault();
        setDropping(false);
        const at = dropPoint(e);
        if (!at) return;
        const characterId = e.dataTransfer.getData(CHARACTER_DRAG_TYPE);
        if (characterId) {
          placeCharacter(characterId, at);
          return;
        }
        const libId = e.dataTransfer.getData(TOKEN_DRAG_TYPE);
        if (libId) {
          const lib = getState().library.find((t) => t.id === libId);
          if (lib) addToken(lib, at);
          return;
        }
        const files = [...e.dataTransfer.files].filter((f) => f.type.startsWith("image/"));
        if (files.length === 0) return;
        const created = await importTokens(files);
        const size = getState().doc?.grid.size ?? 100;
        created.forEach((lib, i) => addToken(lib, { x: at.x + i * size, y: at.y }));
      }}
    >
      <div ref={hostRef} className="canvas-host" aria-label="Map" role="application" />
    </div>
  );
}

const NON_TEXT_INPUTS = new Set(["checkbox", "radio", "range", "button", "submit", "reset", "file", "color"]);

/** True when a key press is meant for a text field rather than a shortcut. */
export function isTyping(e: KeyboardEvent): boolean {
  const el = e.target as HTMLElement | null;
  if (!el) return false;
  // Custom controls that take arrow keys themselves (steppers, dropdowns, segmented controls).
  if (/^(Arrow|Home$|End$|Page)/.test(e.key) && el.closest?.('[role="spinbutton"],[role="combobox"],[role="listbox"],[role="radiogroup"],[role="menu"]')) {
    return true;
  }
  if (el instanceof HTMLInputElement) {
    // Sliders and radio groups use the arrow keys themselves; don't also move the selected Token.
    if ((el.type === "range" || el.type === "radio") && /^(Arrow|Home$|End$|Page)/.test(e.key)) return true;
    return !NON_TEXT_INPUTS.has(el.type);
  }
  return el.tagName === "SELECT" || el.tagName === "TEXTAREA" || el.isContentEditable;
}

/** Centre of the DM's current view, for placing things "here". */
export function viewCenter(): Point {
  const { cx, cy } = getState().camera;
  return { x: cx, y: cy };
}

// Re-export for the Inspector's "Move table view here".
export function centerTableViewOnCamera(): void {
  const { cx, cy } = getState().camera;
  moveViewport(cx, cy);
  setState({ follow: false });
}
