// Domain types shared by the DM Window and the Table Window.
// Vocabulary follows GLOSSARY.md. All map coordinates are "world units".

export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A grid of square cells. Lines sit at offset + n * size on both axes. */
export interface Grid {
  /** World units per Square. */
  size: number;
  offsetX: number;
  offsetY: number;
}

export type GridKind = "drawn" | "printed";

export type CreatureSize = "tiny" | "small" | "medium" | "large" | "huge" | "gargantuan";

/** Where the Source Image sits in world space. */
export interface ImagePlacement {
  id: string;
  width: number;
  height: number;
  x: number;
  y: number;
  scale: number;
}

export interface TokenInstance {
  id: string;
  imageId: string;
  name: string;
  size: CreatureSize;
  /** Top-left Square of the Token. */
  col: number;
  row: number;
  badge: number | null;
  /** Set when this Token shows a Character from the Party. At most one Token per Character on a Map. */
  characterId?: string | null;
}

/** A creature controlled by one Player, kept across Maps (GLOSSARY: Character). */
export interface Character {
  id: string;
  name: string;
  imageId: string;
  size: CreatureSize;
  /** Outline colour, 0xRRGGBB, from CHARACTER_COLORS. */
  color: number;
  createdAt: number;
}

export interface LibraryToken {
  id: string;
  name: string;
  imageId: string;
  size: CreatureSize;
  createdAt: number;
}

/** What the Table Window shows: centre of the Viewport and its zoom (CSS px per world unit). */
export interface ViewState {
  cx: number;
  cy: number;
  zoom: number;
}

export type FogMode = "reveal" | "hide";

export type FogOp =
  | { t: "all"; m: FogMode }
  | { t: "rect"; m: FogMode; x: number; y: number; w: number; h: number }
  | { t: "seg"; m: FogMode; x1: number; y1: number; x2: number; y2: number; r: number };

export interface MapDoc {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  gridKind: GridKind;
  grid: Grid;
  /** Printed Grid only: false until the DM has calibrated it against the image. */
  gridCalibrated: boolean;
  /** Drawn Grid only: playable area measured in Squares. */
  drawnSize: { cols: number; rows: number } | null;
  image: ImagePlacement | null;
  tokens: TokenInstance[];
  fog: FogOp[];
  view: ViewState;
  trueScale: boolean;
  showGridLines: boolean;
  thumbnailId: string | null;
}

export interface MapSummary {
  id: string;
  name: string;
  updatedAt: number;
  gridKind: GridKind;
  thumbnailId: string | null;
}

export interface CalibrationProfile {
  id: string;
  name: string;
  /** CSS pixels in the Table Window that make one real inch. */
  pxPerInch: number;
  screenWidth: number;
  screenHeight: number;
  devicePixelRatio: number;
  createdAt: number;
}

/** What the Table Window reports about the screen it is on. */
export interface TableInfo {
  screenWidth: number;
  screenHeight: number;
  devicePixelRatio: number;
  innerWidth: number;
  innerHeight: number;
  fullscreen: boolean;
}
