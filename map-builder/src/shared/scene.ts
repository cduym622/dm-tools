import { Application, Container, Graphics, ImageSource, Sprite, Text, Texture } from "pixi.js";
import type { FogRaster } from "./fog";
import type { Grid, ImagePlacement, Rect } from "./types";

/** Loads image textures by id and tells the scene to redraw when one arrives. */
export class TextureCache {
  private textures = new Map<string, Texture>();
  private pending = new Set<string>();

  constructor(
    private load: (id: string) => Promise<Blob | null>,
    private onReady: () => void,
  ) {}

  get(id: string): Texture | null {
    const t = this.textures.get(id);
    if (t) return t;
    if (!this.pending.has(id)) {
      this.pending.add(id);
      void this.fetch(id);
    }
    return null;
  }

  /** Supply an image directly (the Table Window receives images over the channel). */
  async provide(id: string, blob: Blob): Promise<void> {
    if (this.textures.has(id)) return;
    const bitmap = await createImageBitmap(blob);
    const source = new ImageSource({ resource: bitmap, autoGenerateMipmaps: true, scaleMode: "linear" });
    this.textures.set(id, new Texture({ source }));
    this.pending.delete(id);
    this.onReady();
  }

  private async fetch(id: string): Promise<void> {
    try {
      const blob = await this.load(id);
      if (blob) await this.provide(id, blob);
    } catch (err) {
      console.error(`Could not load image ${id}`, err);
    }
  }
}

export interface RenderToken {
  id: string;
  imageId: string;
  rect: Rect;
  badge: number | null;
  /** DM Window only: drawn faded because players can't see it. */
  dimmed?: boolean;
  /** Character outline colour (0xRRGGBB), drawn as a ring around the Token. */
  ring?: number | null;
}

export interface SceneOptions {
  background: number;
  /** 0 lets the page show through around the Map (the DM Window's dotted desk). */
  backgroundAlpha?: number;
  blankMapColor: number;
  fogTint: number;
  fogAlpha: number;
  gridColorOnImage: number;
  gridColorBlank: number;
  /**
   * Grid line style. Default: a 1-device-pixel line at 55% opacity, which suits laptop screens.
   * `width` is a fraction of a Square, so lines scale with zoom (high-density phones need this,
   * where one device pixel is a hairline).
   */
  gridLine?: { width: number; alpha: number };
}

/**
 * Draws a Map (image, grid, tokens, fog) with a camera. Used by both windows so the
 * Table Window looks exactly like the DM's preview, minus the DM-only overlay layers.
 * Renders on demand rather than every frame to keep the laptop cool during long sessions.
 */
export class SceneRenderer {
  readonly app = new Application();
  readonly world = new Container();
  /** World-space layer above the fog, for DM-only marks. */
  readonly worldOverlay = new Container();
  /** Screen-space layer above everything, for DM-only UI. */
  readonly screenOverlay = new Container();
  readonly textures: TextureCache;

  private blank = new Graphics();
  private imageLayer = new Container();
  private imageMask = new Graphics();
  private imageSprite: Sprite | null = null;
  private gridGfx = new Graphics();
  private tokenLayer = new Container();
  private fogSprite: Sprite | null = null;
  private fogTexture: Texture | null = null;

  private bounds: Rect | null = null;
  private image: ImagePlacement | null = null;
  private tokens: RenderToken[] = [];
  private camera = { cx: 0, cy: 0, zoom: 1 };
  private frame = 0;
  private resizeObserver: ResizeObserver | null = null;
  private ready = false;
  private destroyed = false;
  onResize: (() => void) | null = null;

  constructor(
    private opts: SceneOptions,
    loadImage: (id: string) => Promise<Blob | null>,
  ) {
    this.textures = new TextureCache(loadImage, () => {
      this.applyImage();
      this.applyTokens();
      this.requestRender();
    });
    // Build the layer tree up front so updates that arrive before init() have somewhere to go.
    this.imageLayer.mask = this.imageMask;
    this.world.addChild(this.blank, this.imageMask, this.imageLayer, this.gridGfx, this.tokenLayer, this.worldOverlay);
  }

  async init(host: HTMLElement): Promise<void> {
    await this.app.init({
      background: this.opts.background,
      backgroundAlpha: this.opts.backgroundAlpha ?? 1,
      antialias: true,
      autoDensity: true,
      resolution: window.devicePixelRatio || 1,
      autoStart: false,
      preference: "webgl",
      width: Math.max(1, host.clientWidth),
      height: Math.max(1, host.clientHeight),
    });
    this.app.ticker.stop();
    if (this.destroyed) {
      this.app.destroy(true, { children: true });
      return;
    }
    host.appendChild(this.app.canvas);
    this.app.stage.addChild(this.world, this.screenOverlay);

    this.resizeObserver = new ResizeObserver(() => {
      const w = Math.max(1, host.clientWidth);
      const h = Math.max(1, host.clientHeight);
      this.app.renderer.resolution = window.devicePixelRatio || 1;
      this.app.renderer.resize(w, h);
      this.applyCamera();
      this.onResize?.();
      this.requestRender();
    });
    this.resizeObserver.observe(host);
    this.ready = true;
    this.applyCamera();
    this.requestRender();
  }

  get width(): number {
    return this.ready ? this.app.screen.width : 1;
  }

  get height(): number {
    return this.ready ? this.app.screen.height : 1;
  }

  destroy(): void {
    cancelAnimationFrame(this.frame);
    this.resizeObserver?.disconnect();
    if (this.ready) this.app.destroy(true, { children: true });
    this.ready = false;
    this.destroyed = true;
  }

  requestRender(): void {
    if (this.frame || !this.ready) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.app.render();
    });
  }

  setCamera(cx: number, cy: number, zoom: number): void {
    this.camera = { cx, cy, zoom };
    this.applyCamera();
    this.requestRender();
  }

  getCamera(): { cx: number; cy: number; zoom: number } {
    return { ...this.camera };
  }

  worldToScreen(x: number, y: number): { x: number; y: number } {
    const { cx, cy, zoom } = this.camera;
    return { x: (x - cx) * zoom + this.width / 2, y: (y - cy) * zoom + this.height / 2 };
  }

  screenToWorld(x: number, y: number): { x: number; y: number } {
    const { cx, cy, zoom } = this.camera;
    return { x: (x - this.width / 2) / zoom + cx, y: (y - this.height / 2) / zoom + cy };
  }

  private applyCamera(): void {
    const { cx, cy, zoom } = this.camera;
    this.world.scale.set(zoom);
    this.world.position.set(this.width / 2 - cx * zoom, this.height / 2 - cy * zoom);
  }

  setMap(bounds: Rect, image: ImagePlacement | null): void {
    this.bounds = bounds;
    this.image = image;
    this.blank.clear().rect(bounds.x, bounds.y, bounds.w, bounds.h).fill(this.opts.blankMapColor);
    this.imageMask.clear().rect(bounds.x, bounds.y, bounds.w, bounds.h).fill(0xffffff);
    this.applyImage();
    this.requestRender();
  }

  clearMap(): void {
    this.bounds = null;
    this.image = null;
    this.blank.clear();
    this.imageMask.clear();
    this.gridGfx.clear();
    this.tokens = [];
    this.applyImage();
    this.applyTokens();
    this.setFog(null);
    this.requestRender();
  }

  private applyImage(): void {
    const img = this.image;
    const tex = img ? this.textures.get(img.id) : null;
    if (!img || !tex) {
      this.imageSprite?.destroy();
      this.imageSprite = null;
      return;
    }
    if (!this.imageSprite) {
      this.imageSprite = new Sprite(tex);
      this.imageLayer.addChild(this.imageSprite);
    }
    this.imageSprite.texture = tex;
    this.imageSprite.position.set(img.x, img.y);
    this.imageSprite.width = img.width * img.scale;
    this.imageSprite.height = img.height * img.scale;
  }

  setGrid(grid: Grid | null, visible: boolean): void {
    const g = this.gridGfx.clear();
    const b = this.bounds;
    if (!grid || !visible || !b || grid.size <= 0) {
      this.requestRender();
      return;
    }
    const color = this.image ? this.opts.gridColorOnImage : this.opts.gridColorBlank;
    const firstX = grid.offsetX + Math.ceil((b.x - grid.offsetX) / grid.size) * grid.size;
    const firstY = grid.offsetY + Math.ceil((b.y - grid.offsetY) / grid.size) * grid.size;
    for (let x = firstX; x <= b.x + b.w + 0.01; x += grid.size) g.moveTo(x, b.y).lineTo(x, b.y + b.h);
    for (let y = firstY; y <= b.y + b.h + 0.01; y += grid.size) g.moveTo(b.x, y).lineTo(b.x + b.w, y);
    const line = this.opts.gridLine;
    if (line) g.stroke({ width: grid.size * line.width, color, alpha: line.alpha });
    else g.stroke({ width: 1, color, alpha: 0.55, pixelLine: true });
    this.requestRender();
  }

  setTokens(tokens: RenderToken[]): void {
    this.tokens = tokens;
    this.applyTokens();
    this.requestRender();
  }

  private applyTokens(): void {
    for (const child of this.tokenLayer.removeChildren()) child.destroy({ children: true });
    for (const t of this.tokens) {
      const tex = this.textures.get(t.imageId);
      const holder = new Container();
      holder.position.set(t.rect.x, t.rect.y);
      holder.alpha = t.dimmed ? 0.45 : 1;
      if (tex) {
        const sprite = new Sprite(tex);
        sprite.width = t.rect.w;
        sprite.height = t.rect.h;
        holder.addChild(sprite);
      } else {
        holder.addChild(
          new Graphics()
            .circle(t.rect.w / 2, t.rect.h / 2, t.rect.w * 0.45)
            .fill({ color: 0x8a939c, alpha: 0.6 }),
        );
      }
      if (t.ring != null) {
        const r = Math.min(t.rect.w, t.rect.h) / 2;
        const stroke = Math.max(2, r * 0.1);
        holder.addChild(
          new Graphics()
            .circle(t.rect.w / 2, t.rect.h / 2, r - stroke / 2)
            .stroke({ color: t.ring, width: stroke, alpha: 1 }),
        );
      }
      if (t.badge !== null) holder.addChild(makeBadge(t.badge, t.rect.w));
      this.tokenLayer.addChild(holder);
    }
  }

  setFog(raster: FogRaster | null): void {
    this.fogSprite?.destroy();
    this.fogTexture?.destroy(true);
    this.fogSprite = null;
    this.fogTexture = null;
    if (raster) {
      this.fogTexture = Texture.from(raster.canvas, true);
      this.fogSprite = new Sprite(this.fogTexture);
      this.fogSprite.position.set(raster.bounds.x, raster.bounds.y);
      this.fogSprite.scale.set(1 / raster.scale);
      this.fogSprite.tint = this.opts.fogTint;
      this.fogSprite.alpha = this.opts.fogAlpha;
      this.world.addChildAt(this.fogSprite, this.world.getChildIndex(this.worldOverlay));
    }
    this.requestRender();
  }

  /** Call after drawing into the fog raster. */
  fogChanged(): void {
    this.fogTexture?.source.update();
    this.requestRender();
  }
}

/** A numbered disc in the Token's lower-right corner, sized relative to the Token. */
function makeBadge(n: number, tokenSize: number): Container {
  const unit = Math.min(tokenSize, 140);
  const r = unit * 0.2;
  const c = new Container();
  c.position.set(tokenSize - r * 0.95, tokenSize - r * 0.95);
  c.addChild(new Graphics().circle(0, 0, r).fill(0x14181d).stroke({ width: r * 0.16, color: 0xf2f4f6 }));
  const label = new Text({
    text: String(n),
    style: {
      fill: 0xffffff,
      fontFamily: "system-ui, -apple-system, Segoe UI, sans-serif",
      fontWeight: "700",
      fontSize: r * (n > 9 ? 1.0 : 1.25),
    },
    resolution: 4,
  });
  label.anchor.set(0.5);
  c.addChild(label);
  return c;
}
