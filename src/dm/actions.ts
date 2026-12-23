import { store } from "./db";
import { importImage, makeThumbnail, nameFromFile } from "./images";
import { fileNameFor, packMap, unpackMap } from "./mapFile";
import { activeProfile, getState, setState, subscribe, type GridSetup, type Snapshot, type State, type Tool } from "./store";
import {
  DRAWN_SQUARE,
  calibrateFromPoints,
  cellForPoint,
  mapBounds,
  squaresFor,
  trueScaleZoom,
} from "../shared/geometry";
import { allSquaresInside, anySquareFogged, nextCharacterColor, type MoveRefusal } from "../shared/party";
import type {
  CalibrationProfile,
  Character,
  CreatureSize,
  FogOp,
  GridKind,
  LibraryToken,
  MapDoc,
  Point,
  Rect,
  TableInfo,
  TokenInstance,
} from "../shared/types";

const HISTORY_LIMIT = 100;
const SAVE_DELAY_MS = 500;
const FALLBACK_PX_PER_INCH = 96;

/** crypto.randomUUID only exists in secure contexts (HTTPS or localhost), not at a LAN address over HTTP. */
const uid = (): string => {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
};

// ─── Feedback ────────────────────────────────────────────────────────────────

let toastTimer = 0;
export function notify(text: string, tone: "info" | "error" = "info"): void {
  clearTimeout(toastTimer);
  setState({ toast: { id: Date.now(), text, tone } });
  toastTimer = window.setTimeout(() => setState({ toast: null }), tone === "error" ? 6000 : 3000);
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

// ─── Startup and Calibration Profiles ────────────────────────────────────────

export async function boot(): Promise<void> {
  const [profiles, maps, library, lastProfileId, party, claims, playersCanMove] = await Promise.all([
    store.listProfiles(),
    store.listMaps(),
    store.listLibrary(),
    store.getMeta<string>("lastProfileId"),
    store.listParty(),
    store.getMeta<Record<string, string>>("claims"),
    store.getMeta<boolean>("playersCanMove"),
  ]);
  setState({
    profiles,
    maps,
    library,
    lastProfileId: lastProfileId ?? null,
    party,
    claims: claims ?? {},
    playersCanMove: playersCanMove ?? true,
    loaded: true,
    screen: "start",
  });
}

export function chooseProfile(id: string): void {
  setState({ activeProfileId: id, lastProfileId: id, screen: getState().doc ? "editor" : "maps" });
  void store.setMeta("lastProfileId", id);
}

export function showStart(): void {
  setState({ screen: "start" });
}

export function setCalibrationLength(lengthPx: number | null): void {
  setState({ calibrationLength: lengthPx });
}

export async function saveProfile(opts: {
  name: string;
  lengthPx: number;
  info: TableInfo;
  replaceId: string | null;
}): Promise<CalibrationProfile> {
  const existing = getState().profiles.find((p) => p.id === opts.replaceId);
  const profile: CalibrationProfile = {
    id: existing?.id ?? uid(),
    name: opts.name.trim() || "Table monitor",
    pxPerInch: opts.lengthPx / 5,
    screenWidth: opts.info.screenWidth,
    screenHeight: opts.info.screenHeight,
    devicePixelRatio: opts.info.devicePixelRatio,
    createdAt: Date.now(),
  };
  await store.putProfile(profile);
  setState((s) => ({ profiles: [...s.profiles.filter((p) => p.id !== profile.id), profile] }));
  return profile;
}

export async function deleteProfile(id: string): Promise<void> {
  await store.deleteProfile(id);
  setState((s) => ({
    profiles: s.profiles.filter((p) => p.id !== id),
    activeProfileId: s.activeProfileId === id ? null : s.activeProfileId,
  }));
}

// ─── Table Window ────────────────────────────────────────────────────────────

let tableWindow: Window | null = null;

export function openTableWindow(): void {
  if (tableWindow && !tableWindow.closed) {
    tableWindow.focus();
    return;
  }
  tableWindow = window.open("./table.html", "map-builder-table", "popup,width=1100,height=700");
  if (!tableWindow) notify("The browser blocked the Table Window. Allow pop-ups for this page and try again.", "error");
}

/** Zoom the Table Window actually uses: locked to 1" Squares when True Scale is on. */
export function tableZoom(doc: MapDoc, profile: CalibrationProfile | null): number {
  if (doc.trueScale) return trueScaleZoom(profile ?? { pxPerInch: FALLBACK_PX_PER_INCH }, doc.grid);
  return doc.view.zoom;
}

/** The Table View: the part of the Map the Table Window shows, in world units. */
export function tableViewport(doc: MapDoc, s: State = getState()): Rect {
  const profile = activeProfile(s);
  const info = s.table.info;
  const w = info?.innerWidth ?? profile?.screenWidth ?? 1920;
  const h = info?.innerHeight ?? profile?.screenHeight ?? 1080;
  const z = tableZoom(doc, profile);
  return { x: doc.view.cx - w / 2 / z, y: doc.view.cy - h / 2 / z, w: w / z, h: h / z };
}

export function pxPerInch(): number {
  return activeProfile()?.pxPerInch ?? FALLBACK_PX_PER_INCH;
}

// ─── Map list ────────────────────────────────────────────────────────────────

async function refreshMaps(): Promise<void> {
  setState({ maps: await store.listMaps() });
}

export async function createMap(opts: {
  name: string;
  kind: GridKind;
  cols: number;
  rows: number;
  file: File | null;
}): Promise<void> {
  const image = opts.file ? await importImage(opts.file) : null;
  if (opts.kind === "printed" && !image) throw new Error("A Printed Grid map needs an image.");
  const now = Date.now();
  const base = {
    id: uid(),
    name: opts.name.trim() || (opts.file ? nameFromFile(opts.file.name) : "Untitled map"),
    createdAt: now,
    updatedAt: now,
    gridKind: opts.kind,
    tokens: [],
    fog: [],
    trueScale: false,
    showGridLines: opts.kind === "drawn",
    thumbnailId: image ? await makeThumbnail(image.blob) : null,
  };
  let doc: MapDoc;
  if (opts.kind === "drawn") {
    const w = opts.cols * DRAWN_SQUARE;
    const h = opts.rows * DRAWN_SQUARE;
    const scale = image ? Math.min(w / image.width, h / image.height) : 1;
    doc = {
      ...base,
      grid: { size: DRAWN_SQUARE, offsetX: 0, offsetY: 0 },
      gridCalibrated: true,
      drawnSize: { cols: opts.cols, rows: opts.rows },
      image: image
        ? {
            id: image.id,
            width: image.width,
            height: image.height,
            scale,
            x: (w - image.width * scale) / 2,
            y: (h - image.height * scale) / 2,
          }
        : null,
      view: { cx: w / 2, cy: h / 2, zoom: 1 },
    };
  } else {
    doc = {
      ...base,
      grid: { size: 50, offsetX: 0, offsetY: 0 },
      gridCalibrated: false,
      drawnSize: null,
      image: { id: image!.id, width: image!.width, height: image!.height, x: 0, y: 0, scale: 1 },
      view: { cx: image!.width / 2, cy: image!.height / 2, zoom: 1 },
    };
  }
  doc.view.zoom = trueScaleZoom({ pxPerInch: pxPerInch() }, doc.grid);
  await store.putMap(doc);
  await refreshMaps();
  openDoc(doc);
}

export async function openMap(id: string): Promise<void> {
  const doc = await store.getMap(id);
  if (!doc) {
    notify("That map couldn't be found. It may have been deleted in another tab.", "error");
    await refreshMaps();
    return;
  }
  openDoc(doc);
}

function openDoc(doc: MapDoc): void {
  setState({
    doc,
    screen: "editor",
    past: [],
    future: [],
    fogRev: 0,
    tool: "select",
    selectedTokenId: null,
    imageAdjust: false,
    follow: false,
    gridSetup: doc.gridKind === "printed" && !doc.gridCalibrated ? { step: "pickA" } : null,
    saveState: "saved",
  });
}

export async function closeMap(): Promise<void> {
  await flushSave();
  setState({ doc: null, screen: "maps", past: [], future: [], gridSetup: null, imageAdjust: false });
  await refreshMaps();
}

export async function renameMap(id: string, name: string): Promise<void> {
  const trimmed = name.trim();
  if (!trimmed) return;
  const s = getState();
  if (s.doc?.id === id) {
    updateDoc({ name: trimmed });
    return;
  }
  const doc = await store.getMap(id);
  if (!doc) return;
  await store.putMap({ ...doc, name: trimmed, updatedAt: Date.now() });
  await refreshMaps();
}

export async function deleteMap(id: string): Promise<void> {
  await store.deleteMap(id);
  await refreshMaps();
  notify("Map deleted.");
}

export async function exportMap(id: string): Promise<void> {
  try {
    if (getState().doc?.id === id) await flushSave();
    const doc = await store.getMap(id);
    if (!doc) throw new Error("That map couldn't be found.");
    const blob = await packMap(doc, store.getImage);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = fileNameFor(doc);
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  } catch (err) {
    notify(`Export failed: ${errorText(err)}`, "error");
  }
}

export async function importMapFile(file: File): Promise<void> {
  try {
    const { doc, images } = await unpackMap(file);
    for (const [id, blob] of images) if (!(await store.hasImage(id))) await store.putImage(id, blob);
    const clash = getState().maps.some((m) => m.id === doc.id);
    const imported: MapDoc = clash ? { ...doc, id: uid(), name: `${doc.name} (copy)` } : doc;
    imported.updatedAt = Date.now();
    await store.putMap(imported);
    await refreshMaps();
    notify(`Imported “${imported.name}”.`);
  } catch (err) {
    notify(`Import failed: ${errorText(err)}`, "error");
  }
}

// ─── Editing the open Map ────────────────────────────────────────────────────

export function updateDoc(patch: Partial<MapDoc> | ((d: MapDoc) => Partial<MapDoc>)): void {
  const doc = getState().doc;
  if (!doc) return;
  const next = typeof patch === "function" ? patch(doc) : patch;
  setState({ doc: { ...doc, ...next } });
}

function snapshot(): Snapshot {
  const doc = getState().doc!;
  return { tokens: doc.tokens, fog: doc.fog };
}

function pushHistory(before: Snapshot): void {
  setState((s) => ({ past: [...s.past, before].slice(-HISTORY_LIMIT), future: [] }));
}

export function undo(): void {
  const s = getState();
  if (!s.doc || s.past.length === 0 || stroke) return;
  const prev = s.past[s.past.length - 1];
  setState({
    past: s.past.slice(0, -1),
    future: [...s.future, snapshot()],
    doc: { ...s.doc, tokens: prev.tokens, fog: prev.fog },
    fogRev: s.fogRev + 1,
    selectedTokenId: prev.tokens.some((t) => t.id === s.selectedTokenId) ? s.selectedTokenId : null,
  });
}

export function redo(): void {
  const s = getState();
  if (!s.doc || s.future.length === 0 || stroke) return;
  const next = s.future[s.future.length - 1];
  setState({
    future: s.future.slice(0, -1),
    past: [...s.past, snapshot()],
    doc: { ...s.doc, tokens: next.tokens, fog: next.fog },
    fogRev: s.fogRev + 1,
    selectedTokenId: next.tokens.some((t) => t.id === s.selectedTokenId) ? s.selectedTokenId : null,
  });
}

export function setTool(tool: Tool): void {
  setState({ tool, imageAdjust: false });
}

export function setBrushSquares(v: number): void {
  setState({ brushSquares: Math.round(Math.min(8, Math.max(0.25, v)) * 4) / 4 });
}

export function setCamera(cx: number, cy: number, zoom: number): void {
  setState({ camera: { cx, cy, zoom } });
  if (getState().follow) updateDoc((d) => ({ view: { ...d.view, cx, cy } }));
}

/** Ask the map view to fit the whole Map in the space between the floating panels. */
export function requestFit(): void {
  setState((s) => ({ fitRev: s.fitRev + 1 }));
}

/** Zoom the DM's view about its centre. */
export function zoomBy(factor: number): void {
  const { cx, cy, zoom } = getState().camera;
  setCamera(cx, cy, Math.min(8, Math.max(0.02, zoom * factor)));
}

export function setFollow(follow: boolean): void {
  setState({ follow });
  if (follow) {
    const { cx, cy } = getState().camera;
    updateDoc((d) => ({ view: { ...d.view, cx, cy } }));
  }
}

export function moveViewport(cx: number, cy: number): void {
  setState({ follow: false });
  updateDoc((d) => ({ view: { ...d.view, cx, cy } }));
}

export function setTrueScale(on: boolean): void {
  updateDoc({ trueScale: on });
}

/** Table zoom expressed as inches per Square, which is what the DM actually cares about. */
export function setTableInchesPerSquare(inches: number): void {
  const doc = getState().doc;
  if (!doc) return;
  const v = Math.min(4, Math.max(0.2, inches));
  updateDoc({ view: { ...doc.view, zoom: (v * pxPerInch()) / doc.grid.size } });
}

// ─── Tokens ──────────────────────────────────────────────────────────────────

export function addToken(lib: LibraryToken, at: Point): void {
  const doc = getState().doc;
  if (!doc) return;
  const before = snapshot();
  const cell = cellForPoint(doc.grid, at, squaresFor(lib.size));
  const token: TokenInstance = {
    id: uid(),
    imageId: lib.imageId,
    name: lib.name,
    size: lib.size,
    col: cell.col,
    row: cell.row,
    badge: null,
  };
  updateDoc({ tokens: [...doc.tokens, token] });
  pushHistory(before);
  setState({ selectedTokenId: token.id, tool: "select" });
}

/** Snapshot taken when a Token drag starts, committed if it actually moved. */
let dragBefore: Snapshot | null = null;

export function beginTokenDrag(): void {
  dragBefore = snapshot();
}

/** Which Token the DM is dragging, so a Player's move of the same Token loses the tie. */
let dmDraggingId: string | null = null;

export function dragTokenTo(id: string, col: number, row: number): void {
  dmDraggingId = id;
  updateDoc((d) => ({ tokens: d.tokens.map((t) => (t.id === id ? { ...t, col, row } : t)) }));
}

export function endTokenDrag(): void {
  if (dragBefore && dragBefore.tokens !== getState().doc?.tokens) pushHistory(dragBefore);
  dragBefore = null;
  dmDraggingId = null;
}

export function updateToken(id: string, patch: Partial<TokenInstance>): void {
  const doc = getState().doc;
  if (!doc) return;
  const before = snapshot();
  updateDoc({ tokens: doc.tokens.map((t) => (t.id === id ? { ...t, ...patch } : t)) });
  pushHistory(before);
}

export function setTokenSize(id: string, size: CreatureSize): void {
  const doc = getState().doc;
  const t = doc?.tokens.find((x) => x.id === id);
  if (!doc || !t) return;
  // Keep the Token centred where it was as it grows or shrinks.
  const oldN = squaresFor(t.size);
  const newN = squaresFor(size);
  const center = {
    x: doc.grid.offsetX + (t.col + oldN / 2) * doc.grid.size,
    y: doc.grid.offsetY + (t.row + oldN / 2) * doc.grid.size,
  };
  updateToken(id, { size, ...cellForPoint(doc.grid, center, newN) });
}

/** Lowest number not already used on a Token with the same image. */
export function nextBadge(doc: MapDoc, token: TokenInstance): number {
  const used = new Set(doc.tokens.filter((t) => t.imageId === token.imageId).map((t) => t.badge));
  let n = 1;
  while (used.has(n)) n++;
  return n;
}

export function removeToken(id: string): void {
  const doc = getState().doc;
  if (!doc) return;
  const before = snapshot();
  updateDoc({ tokens: doc.tokens.filter((t) => t.id !== id) });
  pushHistory(before);
  if (getState().selectedTokenId === id) setState({ selectedTokenId: null });
}

export function selectToken(id: string | null): void {
  setState({ selectedTokenId: id });
}

// ─── Fog of War ──────────────────────────────────────────────────────────────

let stroke: Snapshot | null = null;

export function beginFogStroke(op: FogOp): void {
  const doc = getState().doc;
  if (!doc) return;
  stroke = snapshot();
  // Copy once per stroke; the copy then grows in place so undo keeps the old list intact.
  const draft = [...doc.fog, op];
  setState((s) => ({ doc: { ...doc, fog: draft }, fogRev: s.fogRev + 1 }));
}

export function extendFogStroke(op: FogOp): void {
  const doc = getState().doc;
  if (!doc || !stroke) return;
  doc.fog.push(op);
  setState((s) => ({ fogRev: s.fogRev + 1 }));
}

export function endFogStroke(): void {
  if (!stroke) return;
  pushHistory(stroke);
  stroke = null;
}

export function applyFog(op: FogOp): void {
  const doc = getState().doc;
  if (!doc) return;
  const before = snapshot();
  setState((s) => ({ doc: { ...doc, fog: [...doc.fog, op] }, fogRev: s.fogRev + 1 }));
  pushHistory(before);
}

// ─── Grid setup ──────────────────────────────────────────────────────────────

export function setGridSetup(gridSetup: GridSetup): void {
  setState({ gridSetup, tool: "select", imageAdjust: false });
}

export function finishPrintedCalibration(a: Point, b: Point, across: number, down: number): string | null {
  const result = calibrateFromPoints(a, b, across, down);
  if (!result.ok) return result.reason;
  updateDoc((d) => ({
    grid: result.grid,
    gridCalibrated: true,
    showGridLines: d.showGridLines,
    view: { ...d.view, zoom: d.trueScale ? d.view.zoom : trueScaleZoom({ pxPerInch: pxPerInch() }, result.grid) },
  }));
  setState({ gridSetup: { step: "fine" } });
  return null;
}

export function nudgeGrid(dx: number, dy: number, dSize: number): void {
  updateDoc((d) => ({
    grid: {
      size: Math.max(4, d.grid.size + dSize),
      offsetX: d.grid.offsetX + dx,
      offsetY: d.grid.offsetY + dy,
    },
  }));
}

export function setDrawnSize(cols: number, rows: number): void {
  const c = Math.round(Math.min(200, Math.max(1, cols)));
  const r = Math.round(Math.min(200, Math.max(1, rows)));
  updateDoc({ drawnSize: { cols: c, rows: r } });
}

export async function setBackgroundImage(file: File | null): Promise<void> {
  const doc = getState().doc;
  if (!doc || doc.gridKind !== "drawn") return;
  if (!file) {
    updateDoc({ image: null, thumbnailId: null });
    setState({ imageAdjust: false });
    return;
  }
  try {
    const image = await importImage(file);
    const b = mapBounds(doc);
    const scale = Math.min(b.w / image.width, b.h / image.height);
    updateDoc({
      image: {
        id: image.id,
        width: image.width,
        height: image.height,
        scale,
        x: b.x + (b.w - image.width * scale) / 2,
        y: b.y + (b.h - image.height * scale) / 2,
      },
      thumbnailId: await makeThumbnail(image.blob),
    });
    setState({ imageAdjust: true, tool: "select" });
  } catch (err) {
    notify(errorText(err), "error");
  }
}

/** Resize the Drawn Grid so it just covers the background image. */
export function fitGridToImage(): void {
  const doc = getState().doc;
  if (!doc?.image || !doc.drawnSize) return;
  const { x, y, width, height, scale } = doc.image;
  const s = doc.grid.size;
  const col0 = Math.floor(x / s);
  const row0 = Math.floor(y / s);
  const cols = Math.ceil((x + width * scale) / s) - col0;
  const rows = Math.ceil((y + height * scale) / s) - row0;
  // Shift everything so the grid still starts at the origin.
  const dx = -col0 * s;
  const dy = -row0 * s;
  updateDoc((d) => ({
    drawnSize: { cols, rows },
    image: d.image && { ...d.image, x: d.image.x + dx, y: d.image.y + dy },
    tokens: d.tokens.map((t) => ({ ...t, col: t.col - col0, row: t.row - row0 })),
    fog: [],
    view: { ...d.view, cx: d.view.cx + dx, cy: d.view.cy + dy },
  }));
  setState((st) => ({ past: [], future: [], fogRev: st.fogRev + 1 }));
  notify("Grid resized to cover the image. Fog was reset.");
}

// ─── Token Library ───────────────────────────────────────────────────────────

export async function importTokens(files: File[]): Promise<LibraryToken[]> {
  const created: LibraryToken[] = [];
  const failed: string[] = [];
  for (const file of files) {
    try {
      const image = await importImage(file);
      const existing = getState().library.find((t) => t.imageId === image.id);
      if (existing) {
        created.push(existing);
        continue;
      }
      const token: LibraryToken = {
        id: uid(),
        name: nameFromFile(file.name),
        imageId: image.id,
        size: "medium",
        createdAt: Date.now(),
      };
      await store.putLibraryToken(token);
      created.push(token);
      setState((s) => ({ library: [...s.library, token].sort((a, b) => a.name.localeCompare(b.name)) }));
    } catch {
      failed.push(file.name);
    }
  }
  if (failed.length) notify(`Couldn't import ${failed.join(", ")}. Token images must be PNG or JPEG.`, "error");
  return created;
}

export async function updateLibraryToken(id: string, patch: Partial<LibraryToken>): Promise<void> {
  const t = getState().library.find((x) => x.id === id);
  if (!t) return;
  const next = { ...t, ...patch };
  await store.putLibraryToken(next);
  setState((s) => ({ library: s.library.map((x) => (x.id === id ? next : x)) }));
}

export async function deleteLibraryToken(id: string): Promise<void> {
  await store.deleteLibraryToken(id);
  setState((s) => ({ library: s.library.filter((x) => x.id !== id) }));
}

// ─── Autosave ────────────────────────────────────────────────────────────────

let saveTimer = 0;
let pendingSave: MapDoc | null = null;
let lastDoc: MapDoc | null = null;
let lastFogRev = 0;

subscribe(() => {
  const { doc, fogRev } = getState();
  if (doc === lastDoc && fogRev === lastFogRev) return;
  const sameMap = doc && lastDoc && doc.id === lastDoc.id;
  lastDoc = doc;
  lastFogRev = fogRev;
  if (!doc || !sameMap) return;
  pendingSave = doc;
  if (getState().saveState !== "saving") setState({ saveState: "saving" });
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => void flushSave(), SAVE_DELAY_MS);
});

export async function flushSave(): Promise<void> {
  clearTimeout(saveTimer);
  const doc = pendingSave;
  pendingSave = null;
  if (!doc) return;
  try {
    // Copy the fog list: it may still be growing in place if a stroke is in progress.
    await store.putMap({ ...doc, fog: doc.fog.slice(), updatedAt: Date.now() });
    if (!pendingSave) setState({ saveState: "saved" });
  } catch (err) {
    setState({ saveState: "error" });
    notify(`Saving failed: ${errorText(err)}. Export the map as a backup.`, "error");
  }
}

window.addEventListener("pagehide", () => void flushSave());

// ─── Party and Players ───────────────────────────────────────────────────────

/** Add a Character to the Party, using a Token Library image. */
export async function addCharacter(lib: LibraryToken, name?: string): Promise<Character> {
  const c: Character = {
    id: uid(),
    name: (name ?? lib.name).trim() || lib.name,
    imageId: lib.imageId,
    size: lib.size,
    color: nextCharacterColor(getState().party),
    createdAt: Date.now(),
  };
  await store.putCharacter(c);
  setState((s) => ({ party: [...s.party, c] }));
  return c;
}

/** Name, size and colour changes also update this Character's Token on the open Map. */
export async function updateCharacter(id: string, patch: Partial<Pick<Character, "name" | "size" | "color" | "imageId">>): Promise<void> {
  const c = getState().party.find((p) => p.id === id);
  if (!c) return;
  const next = { ...c, ...patch };
  await store.putCharacter(next);
  setState((s) => ({ party: s.party.map((p) => (p.id === id ? next : p)) }));
  const doc = getState().doc;
  if (doc?.tokens.some((t) => t.characterId === id)) {
    updateDoc((d) => ({
      tokens: d.tokens.map((t) =>
        t.characterId === id ? { ...t, name: next.name, size: next.size, imageId: next.imageId } : t,
      ),
    }));
  }
}

/** Removes the Character from the Party. Tokens already on Maps stay, as ordinary Tokens. */
export async function removeCharacter(id: string): Promise<void> {
  await store.deleteCharacter(id);
  const claims = { ...getState().claims };
  delete claims[id];
  setState((s) => ({ party: s.party.filter((p) => p.id !== id), claims }));
  await store.setMeta("claims", claims);
  if (getState().doc?.tokens.some((t) => t.characterId === id)) {
    updateDoc((d) => ({ tokens: d.tokens.map((t) => (t.characterId === id ? { ...t, characterId: null } : t)) }));
  }
}

/** Place a Character on the open Map at a world point. If it is already on this Map, it moves there instead. */
export function placeCharacter(characterId: string, at: Point): void {
  const doc = getState().doc;
  const c = getState().party.find((p) => p.id === characterId);
  if (!doc || !c) return;
  const before = snapshot();
  const cell = cellForPoint(doc.grid, at, squaresFor(c.size));
  const existing = doc.tokens.find((t) => t.characterId === characterId);
  if (existing) {
    updateDoc({ tokens: doc.tokens.map((t) => (t.id === existing.id ? { ...t, ...cell } : t)) });
    pushHistory(before);
    setState({ selectedTokenId: existing.id, tool: "select" });
    return;
  }
  const token: TokenInstance = {
    id: uid(),
    imageId: c.imageId,
    name: c.name,
    size: c.size,
    col: cell.col,
    row: cell.row,
    badge: null,
    characterId,
  };
  updateDoc({ tokens: [...doc.tokens, token] });
  pushHistory(before);
  setState({ selectedTokenId: token.id, tool: "select" });
}

/** The Character a Player Device has claimed, if any. */
export function characterForDevice(deviceId: string): Character | null {
  const { claims, party } = getState();
  const id = Object.keys(claims).find((cid) => claims[cid] === deviceId);
  return party.find((p) => p.id === id) ?? null;
}

/** First claim wins. Returns false if another device already holds it (or it doesn't exist). */
export function claimCharacter(deviceId: string, characterId: string): boolean {
  const { claims, party } = getState();
  if (!party.some((p) => p.id === characterId)) return false;
  const holder = claims[characterId];
  if (holder && holder !== deviceId) return false;
  const next: Record<string, string> = {};
  // A device plays one Character: drop any older claim it held.
  for (const [cid, dev] of Object.entries(claims)) if (dev !== deviceId) next[cid] = dev;
  next[characterId] = deviceId;
  setState({ claims: next });
  void store.setMeta("claims", next);
  return true;
}

export function releaseCharacter(characterId: string): void {
  const claims = { ...getState().claims };
  delete claims[characterId];
  setState({ claims });
  void store.setMeta("claims", claims);
}

export function setPlayersCanMove(on: boolean): void {
  setState({ playersCanMove: on });
  void store.setMeta("playersCanMove", on);
}

export function setDeviceConnected(deviceId: string, connected: boolean): void {
  setState((s) => ({ devices: { ...s.devices, [deviceId]: connected } }));
}

export type PlayerMoveResult = { ok: true } | { ok: false; reason: MoveRefusal };

/**
 * A Player Device asks to move its Character's Token. The DM Window is the referee (ADR 0002):
 * refused if Players Can Move is off, the device has no Character, the Character isn't on this Map,
 * or any Square it would cover is outside the Table View or fogged. Accepted moves go into the DM's undo history.
 * If the DM is dragging that same Token right now, the DM wins.
 */
export function playerMove(deviceId: string, col: number, row: number): PlayerMoveResult {
  const s = getState();
  if (!s.playersCanMove) return { ok: false, reason: "frozen" };
  const c = characterForDevice(deviceId);
  if (!c) return { ok: false, reason: "not-yours" };
  const doc = s.doc;
  const token = s.screen === "editor" ? doc?.tokens.find((t) => t.characterId === c.id) : undefined;
  if (!doc || !token) return { ok: false, reason: "not-on-map" };
  if (dragBefore && dmDraggingId === token.id) return { ok: false, reason: "frozen" };
  if (!Number.isFinite(col) || !Number.isFinite(row)) return { ok: false, reason: "fogged" };
  col = Math.round(col);
  row = Math.round(row);
  if (!allSquaresInside(tableViewport(doc, s), doc.grid, { col, row, size: token.size })) {
    return { ok: false, reason: "off-table" };
  }
  if (anySquareFogged(doc.fog, doc.grid, { col, row, size: token.size })) return { ok: false, reason: "fogged" };
  if (token.col === col && token.row === row) return { ok: true };
  const before = snapshot();
  updateDoc({ tokens: doc.tokens.map((t) => (t.id === token.id ? { ...t, col, row } : t)) });
  pushHistory(before);
  return { ok: true };
}
