import { store } from "./db";

/** GPUs can't hold arbitrarily large textures; book scans above this are scaled down on import. */
const MAX_IMAGE_EDGE = 8192;
const THUMB_EDGE = 360;

export interface ImportedImage {
  id: string;
  width: number;
  height: number;
  blob: Blob;
}

/** Content-addressed id, so importing the same file twice stores it once. */
export async function hashBlob(blob: Blob): Promise<string> {
  const buf = await blob.arrayBuffer();
  // crypto.subtle only exists in secure contexts (HTTPS or localhost), not at a LAN address over HTTP.
  if (!crypto.subtle) return hash128(new Uint8Array(buf));
  const digest = await crypto.subtle.digest("SHA-256", buf);
  return Array.from(new Uint8Array(digest).slice(0, 16), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Non-cryptographic 128-bit hash (cyrb128), good enough to dedupe image files. */
function hash128(bytes: Uint8Array): string {
  let h1 = 1779033703, h2 = 3144134277, h3 = 1013904242, h4 = 2773480762;
  for (let i = 0; i < bytes.length; i++) {
    const k = bytes[i];
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  h1 ^= h2 ^ h3 ^ h4;
  h2 ^= h1;
  h3 ^= h1;
  h4 ^= h1;
  return [h1, h2, h3, h4].map((h) => (h >>> 0).toString(16).padStart(8, "0")).join("");
}

export async function importImage(file: Blob): Promise<ImportedImage> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error("That file isn't an image this browser can open. Try a PNG or JPEG.");
  }
  let blob = file;
  let { width, height } = bitmap;
  const longest = Math.max(width, height);
  if (longest > MAX_IMAGE_EDGE) {
    const k = MAX_IMAGE_EDGE / longest;
    width = Math.round(width * k);
    height = Math.round(height * k);
    blob = await drawToBlob(bitmap, width, height, file.type === "image/png" ? "image/png" : "image/jpeg");
  }
  bitmap.close();
  const id = await hashBlob(blob);
  if (!(await store.hasImage(id))) await store.putImage(id, blob);
  return { id, width, height, blob };
}

export async function makeThumbnail(blob: Blob): Promise<string> {
  const bitmap = await createImageBitmap(blob);
  const k = Math.min(1, THUMB_EDGE / Math.max(bitmap.width, bitmap.height));
  const thumb = await drawToBlob(bitmap, Math.round(bitmap.width * k), Math.round(bitmap.height * k), "image/jpeg");
  bitmap.close();
  const id = await hashBlob(thumb);
  if (!(await store.hasImage(id))) await store.putImage(id, thumb);
  return id;
}

async function drawToBlob(src: CanvasImageSource, w: number, h: number, type: string): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(src, 0, 0, w, h);
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not encode image"))), type, 0.9),
  );
}

/** "goblin-boss_v2.png" → "Goblin boss v2" */
export function nameFromFile(filename: string): string {
  const base = filename.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ").trim();
  if (!base) return "Token";
  return base.charAt(0).toUpperCase() + base.slice(1);
}
