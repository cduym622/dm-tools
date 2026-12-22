import type { FogOp, Grid, ImagePlacement, Rect, TableInfo, ViewState } from "./types";

/**
 * Messages between the DM Window and the Table Window (see docs/adr/0001).
 * The DM Window owns all state; the Table Window only draws what it is sent and never
 * receives anything players shouldn't see (hidden Tokens are filtered out before sending).
 */

export const CHANNEL_NAME = "dm-tools.map-builder";

export interface TableToken {
  id: string;
  imageId: string;
  /** World-space rectangle. */
  x: number;
  y: number;
  w: number;
  h: number;
  badge: number | null;
}

export interface TableScene {
  mapId: string;
  bounds: Rect;
  image: ImagePlacement | null;
  grid: Grid;
  showGridLines: boolean;
  tokens: TableToken[];
  view: ViewState;
}

export type DmMessage =
  | { type: "dm-hello" }
  | { type: "scene"; scene: TableScene | null }
  /** `from` is how many ops the Table Window must already have drawn; `full` replaces everything. */
  | { type: "fog"; mapId: string; full: boolean; from: number; ops: FogOp[] }
  | { type: "image"; id: string; blob: Blob }
  | { type: "calibrate"; lengthPx: number | null };

export type TableMessage =
  | { type: "table-info"; info: TableInfo; hello: boolean }
  | { type: "table-bye" }
  | { type: "need-image"; id: string }
  | { type: "need-fog"; mapId: string };

export function openChannel<In, Out>(onMessage: (msg: In) => void): {
  post: (msg: Out) => void;
  close: () => void;
} {
  const channel = new BroadcastChannel(CHANNEL_NAME);
  channel.onmessage = (e: MessageEvent<In>) => onMessage(e.data);
  return { post: (msg) => channel.postMessage(msg), close: () => channel.close() };
}
