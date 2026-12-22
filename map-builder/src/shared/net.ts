import type { MoveRefusal } from "./party";
import type { TableScene } from "./protocol";
import type { CreatureSize, FogOp, Rect } from "./types";

/**
 * Network protocol for Player Devices (docs/adr/0002).
 *
 * One WebSocket endpoint on the laptop server: `ws://<host>/ws`.
 *   - The DM Window connects with `?role=dm`. Only one DM connection is kept; a newer one replaces the older.
 *   - A Player Device connects with `?role=player&device=<deviceId>`. The deviceId is a random id the
 *     phone keeps in localStorage, so a reload reconnects as the same device.
 *
 * The server is a relay and holds no game state (ADR 0001 still holds: the DM Window owns everything).
 * All frames are JSON text.
 */

export const WS_PATH = "/ws";
/** GET this on the server for the address phones should open, e.g. {"url":"http://10.0.0.157:5173/player.html"}. */
export const JOIN_INFO_PATH = "/api/join";
export const PLAYER_PAGE = "player.html";
/** Phones get map images scaled down to at most this many pixels on the long edge. */
export const PLAYER_MAX_IMAGE_EDGE = 4096;

export interface JoinInfo {
  /** Join link for phones, using the laptop's Wi-Fi address. */
  url: string;
  /** Every non-internal IPv4 address the server found, in case the first guess is wrong. */
  addresses: string[];
}

// ─── Player Device ⇄ DM Window (relayed) ─────────────────────────────────────

/** What a phone sees in the Character list. */
export interface LobbyCharacter {
  id: string;
  name: string;
  imageId: string;
  color: number;
  claimed: boolean;
}

/**
 * The scene a Player Device draws. It is the Table Window's scene (fog-filtered Tokens),
 * plus this Player's own Character Token even when it is under fog.
 */
export interface PlayerScene {
  /** Tokens are limited to those whose centre is inside `viewport`. */
  table: TableScene;
  /** The Table View in world units: the only part of the Map a Player Device may show. */
  viewport: Rect;
  /** The Character is on this Map but outside the Table View (`own` is then null). */
  offTable: boolean;
  /** This Player's Character on this Map; null if it isn't placed on the current Map. */
  own: {
    tokenId: string;
    imageId: string;
    size: CreatureSize;
    col: number;
    row: number;
    x: number;
    y: number;
    w: number;
    h: number;
  } | null;
}

export type ToPlayer =
  /** Whether a DM Window is connected to the server. Sent by the server itself. */
  | { type: "dm-status"; connected: boolean }
  | { type: "lobby"; characters: LobbyCharacter[] }
  /**
   * Which Character this device plays. `character` null means "pick one" (never claimed, or released).
   * `reason: "taken"` means the claim just failed because another device got there first.
   */
  | {
      type: "you";
      character: { id: string; name: string; imageId: string; color: number } | null;
      reason?: "taken" | "released" | "removed";
    }
  /** Players Can Move switch. */
  | { type: "can-move"; on: boolean }
  /** null means the DM has no Map open. */
  | { type: "scene"; scene: PlayerScene | null }
  /** Same semantics as the Table Window's fog message. */
  | { type: "fog"; mapId: string; full: boolean; from: number; ops: FogOp[] }
  /** Image bytes as a data: URL, already scaled to PLAYER_MAX_IMAGE_EDGE. */
  | { type: "image"; id: string; dataUrl: string }
  | { type: "move-result"; seq: number; ok: boolean; reason?: MoveRefusal };

export type FromPlayer =
  /** Sent on every (re)connect. The DM answers with lobby, you, can-move, scene and fog. */
  | { type: "hello" }
  | { type: "claim"; characterId: string }
  /** Move this device's Character's Token so its top-left Square is (col, row). */
  | { type: "move"; seq: number; col: number; row: number }
  | { type: "need-image"; id: string }
  | { type: "need-fog"; mapId: string };

// ─── Server envelopes ────────────────────────────────────────────────────────

/** What the DM Window sends to the server. `to: "*"` goes to every Player Device. */
export interface DmEnvelope {
  to: string | "*";
  msg: ToPlayer;
}

/** What the server sends to the DM Window. */
export type ToDm =
  | { type: "device"; deviceId: string; connected: boolean }
  /** Sent right after the DM connects: every Player Device currently connected. */
  | { type: "devices"; deviceIds: string[] }
  | { type: "from"; deviceId: string; msg: FromPlayer };
