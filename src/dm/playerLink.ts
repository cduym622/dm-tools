import { store } from "./db";
import { characterForDevice, claimCharacter, playerMove, setDeviceConnected, tableViewport } from "./actions";
import { getState, setState, subscribe, type State } from "./store";
import { buildTableScene } from "./tableLink";
import { FogTracker } from "../shared/fog";
import { mapBounds, rectContains, tokenRect } from "../shared/geometry";
import {
  JOIN_INFO_PATH,
  PLAYER_MAX_IMAGE_EDGE,
  WS_PATH,
  type DmEnvelope,
  type FromPlayer,
  type JoinInfo,
  type LobbyCharacter,
  type PlayerScene,
  type ToDm,
  type ToPlayer,
} from "../shared/net";
import type { TableScene } from "../shared/protocol";
import type { Character, MapDoc } from "../shared/types";

/**
 * The DM Window's link to Player Devices through the laptop server (docs/adr/0002).
 * The DM Window stays the only owner of state (docs/adr/0001): phones get a fog-filtered copy
 * of what the Table Window sees, and their moves are requests refereed here.
 */

const MIN_BACKOFF_MS = 500;
const MAX_BACKOFF_MS = 10_000;
/** Data URLs above this are re-encoded as JPEG so they fit the server's frame limit. */
const MAX_DATA_URL = 40 * 1024 * 1024;

type YouCharacter = Extract<ToPlayer, { type: "you" }>["character"];

interface DeviceLink {
  fog: FogTracker;
  /** JSON of the last PlayerScene sent; "" forces a resend. */
  scene: string;
  /** JSON of the last `you` character sent; undefined forces a resend. */
  you: string | undefined;
  /** Character id last sent in `you`, to tell "released" from "removed". */
  youId: string | null;
  /** Set once the device has been greeted; until then the store subscription leaves it alone. */
  ready: boolean;
}

/** Reconnects a DM Window that another DM Window replaced. Set by startPlayerLink. */
let takeOver: () => void = () => {};

/** Make this DM Window the one Players are connected to (the other DM Window gets "replaced"). */
export function takeOverPlayers(): void {
  takeOver();
}

/** The server closes a DM socket with this code when a newer DM Window connects. */
const REPLACED_CODE = 4000;

export function startPlayerLink(): void {
  let ws: WebSocket | null = null;
  let backoff = MIN_BACKOFF_MS;
  let frame = 0;
  let timer = 0;
  const devices = new Map<string, DeviceLink>();
  const images = new Map<string, Promise<string | null>>();
  let lastLobby = "";
  let lastCanMove: boolean | undefined;

  // ─── Socket ────────────────────────────────────────────────────────────────

  function connect(): void {
    const proto = location.protocol === "https:" ? "wss" : "ws";
    const sock = new WebSocket(`${proto}://${location.host}${WS_PATH}?role=dm`);
    ws = sock;
    sock.onopen = () => {
      backoff = MIN_BACKOFF_MS;
      setState((s) => ({ net: { ...s.net, connected: true, replaced: false } }));
      void fetchJoinInfo();
    };
    sock.onmessage = (e) => {
      if (typeof e.data !== "string") return;
      let msg: ToDm;
      try {
        msg = JSON.parse(e.data) as ToDm;
      } catch {
        return;
      }
      onServer(msg);
    };
    sock.onclose = (e) => {
      if (ws !== sock) return;
      ws = null;
      devices.clear();
      // Another DM Window took over. Reconnecting would kick it off in turn, and the two
      // windows would take turns forever, so wait for the DM to choose this window again.
      const replaced = e.code === REPLACED_CODE;
      setState((s) => ({
        net: { ...s.net, connected: false, replaced },
        devices: Object.fromEntries(Object.keys(s.devices).map((d) => [d, false])),
      }));
      if (replaced) return;
      setTimeout(connect, backoff);
      backoff = Math.min(backoff * 2, MAX_BACKOFF_MS);
    };
  }

  takeOver = () => {
    if (ws) return;
    backoff = MIN_BACKOFF_MS;
    connect();
  };

  function post(to: string, msg: ToPlayer): void {
    if (ws?.readyState !== WebSocket.OPEN) return;
    const env: DmEnvelope = { to, msg };
    ws.send(JSON.stringify(env));
  }

  async function fetchJoinInfo(): Promise<void> {
    try {
      const res = await fetch(JOIN_INFO_PATH, { cache: "no-store" });
      if (!res.ok) return;
      const join = (await res.json()) as JoinInfo;
      if (typeof join?.url === "string") setState((s) => ({ net: { ...s.net, join } }));
    } catch {
      // Not served by our server (e.g. a static host): no join link.
    }
  }

  // ─── Messages from the server ──────────────────────────────────────────────

  function onServer(msg: ToDm): void {
    switch (msg?.type) {
      case "devices": {
        if (!Array.isArray(msg.deviceIds)) return;
        const live = new Set(msg.deviceIds);
        setState((s) => {
          const next: Record<string, boolean> = {};
          for (const d of Object.keys(s.devices)) next[d] = live.has(d);
          for (const d of live) next[d] = true;
          return { devices: next };
        });
        // These phones were already connected (the DM Window reloaded): bring them up to date.
        for (const d of live) greet(d);
        break;
      }
      case "device":
        setDeviceConnected(msg.deviceId, msg.connected);
        if (msg.connected) link(msg.deviceId);
        else devices.delete(msg.deviceId);
        break;
      case "from":
        onPlayer(msg.deviceId, msg.msg);
        break;
    }
  }

  function onPlayer(deviceId: string, msg: FromPlayer): void {
    if (!msg || typeof msg !== "object") return;
    switch (msg.type) {
      case "hello":
        if (!getState().devices[deviceId]) setDeviceConnected(deviceId, true);
        greet(deviceId);
        break;
      case "claim": {
        const dev = link(deviceId);
        if (claimCharacter(deviceId, msg.characterId)) {
          sendYou(deviceId, dev);
          sendLobby(true);
        } else {
          const c = youOf(characterForDevice(deviceId));
          dev.you = JSON.stringify(c);
          dev.youId = c?.id ?? null;
          post(deviceId, { type: "you", character: c, reason: "taken" });
        }
        break;
      }
      case "move": {
        const r = playerMove(deviceId, msg.col, msg.row);
        post(deviceId, r.ok ? { type: "move-result", seq: msg.seq, ok: true } : { type: "move-result", seq: msg.seq, ok: false, reason: r.reason });
        break;
      }
      case "need-image":
        if (typeof msg.id !== "string") return;
        void playerImage(msg.id).then((dataUrl) => {
          if (dataUrl) post(deviceId, { type: "image", id: msg.id, dataUrl });
        });
        break;
      case "need-fog":
        link(deviceId).fog.invalidate();
        schedule();
        break;
    }
  }

  // ─── Per-device state ──────────────────────────────────────────────────────

  function link(deviceId: string): DeviceLink {
    let dev = devices.get(deviceId);
    if (!dev) {
      dev = { fog: new FogTracker(), scene: "", you: undefined, youId: null, ready: false };
      devices.set(deviceId, dev);
    }
    return dev;
  }

  /** Everything a phone needs after (re)connecting: lobby, you, can-move, scene and full fog. */
  function greet(deviceId: string): void {
    const dev = link(deviceId);
    dev.ready = true;
    dev.scene = "";
    dev.you = undefined;
    dev.fog.invalidate();
    const s = getState();
    post(deviceId, { type: "lobby", characters: lobby(s) });
    sendYou(deviceId, dev);
    post(deviceId, { type: "can-move", on: s.playersCanMove });
    flushDevice(deviceId, dev, playerDoc(s));
  }

  function sendYou(deviceId: string, dev: DeviceLink, reason?: "released" | "removed"): void {
    const c = youOf(characterForDevice(deviceId));
    dev.you = JSON.stringify(c);
    dev.youId = c?.id ?? null;
    post(deviceId, reason ? { type: "you", character: c, reason } : { type: "you", character: c });
  }

  function sendLobby(force = false): void {
    const characters = lobby(getState());
    const json = JSON.stringify(characters);
    if (!force && json === lastLobby) return;
    lastLobby = json;
    post("*", { type: "lobby", characters });
  }

  // ─── Store subscription ────────────────────────────────────────────────────

  function flush(): void {
    cancelAnimationFrame(frame);
    clearTimeout(timer);
    frame = 0;
    timer = 0;
    if (ws?.readyState !== WebSocket.OPEN) return;
    const s = getState();
    sendLobby();
    if (s.playersCanMove !== lastCanMove) {
      lastCanMove = s.playersCanMove;
      post("*", { type: "can-move", on: s.playersCanMove });
    }
    const doc = playerDoc(s);
    const table = doc ? buildTableScene(doc) : null;
    for (const [deviceId, dev] of devices) {
      if (!dev.ready) continue;
      const c = youOf(characterForDevice(deviceId));
      const json = JSON.stringify(c);
      if (json !== dev.you) {
        const prev = dev.youId;
        const reason = c || !prev ? undefined : s.party.some((p) => p.id === prev) ? "released" : "removed";
        sendYou(deviceId, dev, reason);
      }
      flushDevice(deviceId, dev, doc, table);
    }
  }

  function flushDevice(
    deviceId: string,
    dev: DeviceLink,
    doc: MapDoc | null,
    table = doc ? buildTableScene(doc) : null,
  ): void {
    const scene: PlayerScene | null = doc && table ? playerScene(doc, table, deviceId) : null;
    const json = JSON.stringify(scene);
    if (json !== dev.scene) {
      dev.scene = json;
      post(deviceId, { type: "scene", scene });
    }
    if (!doc) {
      dev.fog.invalidate();
      return;
    }
    const delta = dev.fog.track(doc.fog, doc.id + JSON.stringify(mapBounds(doc)));
    if (delta.kind !== "none") {
      post(deviceId, {
        type: "fog",
        mapId: doc.id,
        full: delta.kind === "reset",
        from: delta.from,
        ops: delta.ops.slice(),
      });
    }
  }

  /**
   * Coalesce store changes into one send per frame, like the Table link. The timeout keeps
   * phones updated when the DM Window is in a background tab and animation frames pause.
   */
  function schedule(): void {
    if (frame || timer) return;
    frame = requestAnimationFrame(flush);
    timer = window.setTimeout(flush, 100);
  }

  // Wait for the saved Party and claims to load before answering any phone.
  if (getState().loaded) {
    connect();
  } else {
    const off = subscribe(() => {
      if (!getState().loaded) return;
      off();
      connect();
    });
  }
  subscribe(schedule);

  // ─── Images ────────────────────────────────────────────────────────────────

  function playerImage(id: string): Promise<string | null> {
    let p = images.get(id);
    if (!p) {
      p = store
        .getImage(id)
        .then((blob) => (blob ? encodeForPlayer(blob) : null))
        .catch(() => null);
      images.set(id, p);
      // Don't cache a miss: the image may be added later.
      void p.then((url) => {
        if (!url) images.delete(id);
      });
    }
    return p;
  }
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function playerDoc(s: State): MapDoc | null {
  return s.screen === "editor" ? s.doc : null;
}

function lobby(s: State): LobbyCharacter[] {
  return s.party.map((c) => ({ id: c.id, name: c.name, imageId: c.imageId, color: c.color, claimed: !!s.claims[c.id] }));
}

function youOf(c: Character | null): YouCharacter {
  return c ? { id: c.id, name: c.name, imageId: c.imageId, color: c.color } : null;
}

/**
 * What one Player Device may see: the Table Window's scene limited to the Table View.
 * Tokens outside it are left out, and so is the device's own Character when it is off the table.
 */
function playerScene(doc: MapDoc, table: TableScene, deviceId: string): PlayerScene {
  const viewport = tableViewport(doc);
  const inView = (r: { x: number; y: number; w: number; h: number }) =>
    rectContains(viewport, { x: r.x + r.w / 2, y: r.y + r.h / 2 });
  const own = ownToken(doc, deviceId);
  const ownInView = own !== null && inView(own);
  return {
    table: { ...table, tokens: table.tokens.filter(inView) },
    viewport,
    own: ownInView ? own : null,
    offTable: own !== null && !ownInView,
  };
}

/** This device's Character Token on the Map, even if it is under fog. */
function ownToken(doc: MapDoc, deviceId: string): PlayerScene["own"] {
  const c = characterForDevice(deviceId);
  const t = c ? doc.tokens.find((tok) => tok.characterId === c.id) : undefined;
  if (!t) return null;
  return { tokenId: t.id, imageId: t.imageId, size: t.size, col: t.col, row: t.row, ...tokenRect(doc.grid, t) };
}

/** Scale an image to PLAYER_MAX_IMAGE_EDGE on the long edge and return it as a data URL. */
export async function encodeForPlayer(blob: Blob): Promise<string> {
  const bitmap = await createImageBitmap(blob);
  try {
    const scale = Math.min(1, PLAYER_MAX_IMAGE_EDGE / Math.max(bitmap.width, bitmap.height, 1));
    if (scale === 1 && blob.size < MAX_DATA_URL * 0.7) return await blobToDataUrl(blob);
    const w = Math.max(1, Math.round(bitmap.width * scale));
    const h = Math.max(1, Math.round(bitmap.height * scale));
    const png = blob.type === "image/png";
    let out = await drawToBlob(bitmap, w, h, png ? "image/png" : "image/jpeg");
    if (png && out.size > MAX_DATA_URL * 0.7) out = await drawToBlob(bitmap, w, h, "image/jpeg");
    return await blobToDataUrl(out);
  } finally {
    bitmap.close();
  }
}

async function drawToBlob(bitmap: ImageBitmap, w: number, h: number, type: string): Promise<Blob> {
  const quality = type === "image/jpeg" ? 0.9 : undefined;
  if (typeof OffscreenCanvas !== "undefined") {
    const canvas = new OffscreenCanvas(w, h);
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(bitmap, 0, 0, w, h);
      return canvas.convertToBlob({ type, quality });
    }
  }
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D is not available");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmap, 0, 0, w, h);
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Image encoding failed"))), type, quality),
  );
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error ?? new Error("Could not read image"));
    reader.readAsDataURL(blob);
  });
}
