import type { FromPlayer } from "../shared/net";

/**
 * Images requested from the DM Window by id. They arrive as data: URLs; each is turned into a
 * Blob once and shared by the Character list (object URLs) and the map renderer.
 */
export class ImageStore {
  private blobs = new Map<string, Blob>();
  private waiting = new Map<string, ((blob: Blob) => void)[]>();
  private urls = new Map<string, string>();
  private listeners = new Set<() => void>();

  constructor(private send: (msg: FromPlayer) => boolean) {}

  blob(id: string): Promise<Blob> {
    const have = this.blobs.get(id);
    if (have) return Promise.resolve(have);
    return new Promise((resolve) => {
      const list = this.waiting.get(id);
      if (list) {
        list.push(resolve);
        return;
      }
      this.waiting.set(id, [resolve]);
      this.send({ type: "need-image", id });
    });
  }

  /** Object URL for an <img>, or null while it is still loading (and asks for it). */
  url(id: string): string | null {
    const url = this.urls.get(id);
    if (url) return url;
    void this.blob(id);
    return null;
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Ask again for everything still missing, e.g. after a reconnect. */
  resendPending(): void {
    for (const id of this.waiting.keys()) this.send({ type: "need-image", id });
  }

  async receive(id: string, dataUrl: string): Promise<void> {
    if (this.blobs.has(id)) return;
    let blob: Blob;
    try {
      blob = await (await fetch(dataUrl)).blob();
    } catch (err) {
      console.error(`Could not decode image ${id}`, err);
      return;
    }
    if (this.blobs.has(id)) return;
    this.blobs.set(id, blob);
    this.urls.set(id, URL.createObjectURL(blob));
    const list = this.waiting.get(id) ?? [];
    this.waiting.delete(id);
    for (const resolve of list) resolve(blob);
    for (const fn of this.listeners) fn();
  }
}
