import { useSyncExternalStore } from "react";
import type { JoinInfo } from "../shared/net";
import type {
  CalibrationProfile,
  Character,
  FogOp,
  LibraryToken,
  MapDoc,
  MapSummary,
  Point,
  TableInfo,
  TokenInstance,
} from "../shared/types";

export type Tool = "select" | "reveal" | "hide" | "revealRect" | "hideRect";
export type Screen = "start" | "maps" | "editor";

export type GridSetup =
  | { step: "pickA" }
  | { step: "pickB"; a: Point }
  | { step: "count"; a: Point; b: Point }
  | { step: "fine" }
  | null;

/** What undo/redo restores: Token placement and Fog of War. */
export interface Snapshot {
  tokens: TokenInstance[];
  fog: FogOp[];
}

export interface Toast {
  id: number;
  text: string;
  tone: "info" | "error";
}

export interface State {
  loaded: boolean;
  screen: Screen;
  profiles: CalibrationProfile[];
  activeProfileId: string | null;
  lastProfileId: string | null;
  table: { connected: boolean; info: TableInfo | null };
  /** Length of the ruler bar while calibrating, in Table Window CSS px. */
  calibrationLength: number | null;
  maps: MapSummary[];
  library: LibraryToken[];
  doc: MapDoc | null;
  /** Bumped whenever the fog op list grows in place during a stroke. */
  fogRev: number;
  past: Snapshot[];
  future: Snapshot[];
  camera: { cx: number; cy: number; zoom: number };
  /** Bumped to ask the map view to fit the whole Map on screen. */
  fitRev: number;
  tool: Tool;
  /** Brush radius measured in Squares. */
  brushSquares: number;
  selectedTokenId: string | null;
  follow: boolean;
  imageAdjust: boolean;
  gridSetup: GridSetup;
  saveState: "saved" | "saving" | "error";
  toast: Toast | null;
  /** The Party: Characters kept across Maps. */
  party: Character[];
  /** characterId → deviceId of the Player Device that claimed it. Persisted; only Release clears it. */
  claims: Record<string, string>;
  /** deviceId → whether that Player Device is connected right now. */
  devices: Record<string, boolean>;
  playersCanMove: boolean;
  /** The laptop server link for Player Devices. */
  /** `replaced`: another DM Window took over the player server; this one stopped reconnecting. */
  net: { connected: boolean; join: JoinInfo | null; replaced: boolean };
}

let state: State = {
  loaded: false,
  screen: "start",
  profiles: [],
  activeProfileId: null,
  lastProfileId: null,
  table: { connected: false, info: null },
  calibrationLength: null,
  maps: [],
  library: [],
  doc: null,
  fogRev: 0,
  past: [],
  future: [],
  camera: { cx: 0, cy: 0, zoom: 0.3 },
  fitRev: 0,
  tool: "select",
  brushSquares: 1.5,
  selectedTokenId: null,
  follow: false,
  imageAdjust: false,
  gridSetup: null,
  saveState: "saved",
  toast: null,
  party: [],
  claims: {},
  devices: {},
  playersCanMove: true,
  net: { connected: false, join: null, replaced: false },
};

const listeners = new Set<() => void>();

export function getState(): State {
  return state;
}

export function setState(patch: Partial<State> | ((s: State) => Partial<State>)): void {
  const next = typeof patch === "function" ? patch(state) : patch;
  state = { ...state, ...next };
  for (const l of listeners) l();
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Select a slice of state. Selectors must return existing references or primitives. */
export function useStore<T>(selector: (s: State) => T): T {
  return useSyncExternalStore(subscribe, () => selector(state));
}

export function activeProfile(s: State = state): CalibrationProfile | null {
  return s.profiles.find((p) => p.id === s.activeProfileId) ?? null;
}
