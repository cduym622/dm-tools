import type { IncomingMessage, Server as HttpServer, ServerResponse } from "node:http";
import type { Server as HttpsServer } from "node:https";
import type { Http2SecureServer } from "node:http2";
import { networkInterfaces } from "node:os";
import type { Duplex } from "node:stream";
import { WebSocket, WebSocketServer, type RawData } from "ws";
import {
  JOIN_INFO_PATH,
  PLAYER_PAGE,
  WS_PATH,
  type DmEnvelope,
  type FromPlayer,
  type JoinInfo,
  type ToDm,
  type ToPlayer,
} from "../src/shared/net.ts";

/**
 * The laptop server for Player Devices (docs/adr/0002). It only relays JSON frames between the
 * DM Window and the phones and holds no game state (docs/adr/0001).
 */

/** DM frames carry map images as data URLs, so they can be big. */
export const DM_MAX_FRAME = 48 * 1024 * 1024;
/** Player frames are small requests. */
export const PLAYER_MAX_FRAME = 16 * 1024;
export const HEARTBEAT_MS = 10_000;

const DEVICE_ID = /^[A-Za-z0-9_-]{1,128}$/;

export interface Relay {
  /** Stops the heartbeat and closes every connection. Does not close the http server. */
  close(): void;
}

type AnyHttpServer = HttpServer | HttpsServer | Http2SecureServer;

export function attachRelay(httpServer: AnyHttpServer, opts: { heartbeatMs?: number } = {}): Relay {
  const dmWss = new WebSocketServer({ noServer: true, maxPayload: DM_MAX_FRAME });
  const playerWss = new WebSocketServer({ noServer: true, maxPayload: PLAYER_MAX_FRAME });
  let dm: WebSocket | null = null;
  const players = new Map<string, WebSocket>();
  const alive = new WeakSet<WebSocket>();

  function send(ws: WebSocket | null | undefined, msg: ToDm | ToPlayer): void {
    if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
  }

  function track(ws: WebSocket): void {
    alive.add(ws);
    ws.on("pong", () => alive.add(ws));
    // A socket error is followed by a close event; just keep it from crashing the process.
    ws.on("error", () => {});
  }

  function onDm(ws: WebSocket): void {
    const old = dm;
    dm = ws;
    track(ws);
    if (old) old.close(4000, "replaced");
    send(ws, { type: "devices", deviceIds: [...players.keys()] });
    if (!old) for (const p of players.values()) send(p, { type: "dm-status", connected: true });

    ws.on("message", (data, isBinary) => {
      if (dm !== ws || isBinary) return;
      const env = parse(data);
      if (!isDmEnvelope(env)) return;
      const text = JSON.stringify(env.msg);
      if (env.to === "*") {
        for (const p of players.values()) if (p.readyState === WebSocket.OPEN) p.send(text);
      } else {
        const p = players.get(env.to);
        if (p && p.readyState === WebSocket.OPEN) p.send(text);
      }
    });
    ws.on("close", () => {
      if (dm !== ws) return;
      dm = null;
      for (const p of players.values()) send(p, { type: "dm-status", connected: false });
    });
  }

  function onPlayer(ws: WebSocket, deviceId: string): void {
    const old = players.get(deviceId);
    players.set(deviceId, ws);
    track(ws);
    if (old) old.close(4000, "replaced");
    send(ws, { type: "dm-status", connected: dm !== null });
    send(dm, { type: "device", deviceId, connected: true });

    ws.on("message", (data, isBinary) => {
      if (players.get(deviceId) !== ws || isBinary) return;
      const msg = parse(data);
      if (!isFromPlayer(msg)) return;
      send(dm, { type: "from", deviceId, msg });
    });
    ws.on("close", () => {
      if (players.get(deviceId) !== ws) return;
      players.delete(deviceId);
      send(dm, { type: "device", deviceId, connected: false });
    });
  }

  function onUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer): void {
    const url = new URL(req.url ?? "/", "http://localhost");
    // Other paths (Vite's HMR socket) belong to someone else.
    if (url.pathname !== WS_PATH) return;
    const role = url.searchParams.get("role");
    const deviceId = url.searchParams.get("device") ?? "";
    if (role === "dm") {
      dmWss.handleUpgrade(req, socket, head, onDm);
    } else if (role === "player" && DEVICE_ID.test(deviceId)) {
      playerWss.handleUpgrade(req, socket, head, (ws) => onPlayer(ws, deviceId));
    } else {
      socket.end("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
    }
  }

  httpServer.on("upgrade", onUpgrade);

  const heartbeat = setInterval(() => {
    for (const ws of [...dmWss.clients, ...playerWss.clients]) {
      if (!alive.has(ws)) {
        ws.terminate();
        continue;
      }
      alive.delete(ws);
      ws.ping();
    }
  }, opts.heartbeatMs ?? HEARTBEAT_MS);
  heartbeat.unref?.();

  const relay: Relay = {
    close() {
      clearInterval(heartbeat);
      httpServer.off("upgrade", onUpgrade);
      for (const ws of [...dmWss.clients, ...playerWss.clients]) ws.terminate();
      dmWss.close();
      playerWss.close();
      dm = null;
      players.clear();
    },
  };
  httpServer.on("close", () => relay.close());
  return relay;
}

// ─── Frame validation ────────────────────────────────────────────────────────

function parse(data: RawData): unknown {
  try {
    const text = Array.isArray(data) ? Buffer.concat(data).toString("utf8") : Buffer.from(data as ArrayBuffer).toString("utf8");
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isId = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= 256;

export function isDmEnvelope(v: unknown): v is DmEnvelope {
  return isObject(v) && typeof v.to === "string" && isObject(v.msg) && typeof v.msg.type === "string";
}

export function isFromPlayer(v: unknown): v is FromPlayer {
  if (!isObject(v)) return false;
  switch (v.type) {
    case "hello":
      return true;
    case "claim":
      return isId(v.characterId);
    case "move":
      return isNum(v.seq) && isNum(v.col) && isNum(v.row);
    case "need-image":
      return isId(v.id);
    case "need-fog":
      return isId(v.mapId);
    default:
      return false;
  }
}

// ─── Join info ───────────────────────────────────────────────────────────────

const WIFI_NAME = /^(en\d|wlan|wlp|wlx|wl|wi-?fi|wireless|eth\d|ethernet)/i;
const VIRTUAL_NAME = /^(utun|tun|tap|bridge|docker|veth|vboxnet|vmnet|virbr|awdl|llw|zt|tailscale|ham|vethernet)/i;

function privateRank(addr: string): number {
  const [a, b] = addr.split(".").map(Number);
  if (a === 192 && b === 168) return 0;
  if (a === 10) return 1;
  if (a === 172 && b >= 16 && b <= 31) return 2;
  if (a === 169 && b === 254) return 4; // link-local: almost never what a phone can reach
  return 3;
}

/** Non-internal IPv4 addresses, the most likely Wi-Fi address first. */
export function lanAddresses(ifaces = networkInterfaces()): string[] {
  const found: { addr: string; score: number[] }[] = [];
  for (const [name, list] of Object.entries(ifaces)) {
    for (const info of list ?? []) {
      // Node 18.0–18.3 reported family as a number.
      const family = info.family as string | number;
      if ((family !== "IPv4" && family !== 4) || info.internal) continue;
      const rank = privateRank(info.address);
      found.push({
        addr: info.address,
        score: [rank <= 2 ? 0 : 1, VIRTUAL_NAME.test(name) ? 1 : 0, WIFI_NAME.test(name) ? 0 : 1, rank],
      });
    }
  }
  found.sort((x, y) => {
    for (let i = 0; i < x.score.length; i++) if (x.score[i] !== y.score[i]) return x.score[i] - y.score[i];
    return 0;
  });
  return [...new Set(found.map((f) => f.addr))];
}

export function joinInfo(port: number | undefined, hostHeader: string | undefined, addresses = lanAddresses()): JoinInfo {
  const base = addresses.length && port ? `${addresses[0]}:${port}` : (hostHeader ?? `localhost:${port ?? 80}`);
  return { url: `http://${base}/${PLAYER_PAGE}`, addresses };
}

/** Connect-style middleware answering `GET JOIN_INFO_PATH` with JoinInfo JSON. */
export function joinInfoMiddleware(req: IncomingMessage, res: ServerResponse, next: () => void): void {
  const path = (req.url ?? "").split("?")[0];
  if (path !== JOIN_INFO_PATH || (req.method !== "GET" && req.method !== "HEAD")) {
    next();
    return;
  }
  const body = JSON.stringify(joinInfo(req.socket.localPort, req.headers.host));
  res.statusCode = 200;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(req.method === "HEAD" ? undefined : body);
}
