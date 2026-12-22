import JSZip from "jszip";
import type { MapDoc } from "../shared/types";

/** A single file holding one Map and every image it uses, so a backup can't lose its images. */
export const MAP_FILE_EXTENSION = ".dmmap";
const FORMAT = "dm-tools.map-builder.map";
const VERSION = 1;

export function imageIdsOf(doc: MapDoc): string[] {
  const ids = new Set<string>();
  if (doc.image) ids.add(doc.image.id);
  if (doc.thumbnailId) ids.add(doc.thumbnailId);
  for (const t of doc.tokens) ids.add(t.imageId);
  return [...ids];
}

export async function packMap(doc: MapDoc, getImage: (id: string) => Promise<Blob | null>): Promise<Blob> {
  const zip = new JSZip();
  zip.file("map.json", JSON.stringify({ format: FORMAT, version: VERSION, map: doc }));
  for (const id of imageIdsOf(doc)) {
    const blob = await getImage(id);
    if (!blob) throw new Error(`Image ${id} is missing from storage, so this Map can't be exported.`);
    zip.file(`images/${id}`, await blob.arrayBuffer());
  }
  return zip.generateAsync({ type: "blob", mimeType: "application/zip" });
}

export async function unpackMap(file: Blob): Promise<{ doc: MapDoc; images: Map<string, Blob> }> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(await file.arrayBuffer());
  } catch {
    throw new Error(`That isn't a ${MAP_FILE_EXTENSION} file.`);
  }
  const json = zip.file("map.json");
  if (!json) throw new Error(`That isn't a ${MAP_FILE_EXTENSION} file: map.json is missing.`);
  const parsed = JSON.parse(await json.async("string")) as { format?: string; version?: number; map?: MapDoc };
  if (parsed.format !== FORMAT || !parsed.map) throw new Error(`That isn't a ${MAP_FILE_EXTENSION} file.`);
  if ((parsed.version ?? 0) > VERSION) throw new Error("This Map was saved by a newer version of Map Builder.");
  const doc = parsed.map;
  const images = new Map<string, Blob>();
  for (const id of imageIdsOf(doc)) {
    const entry = zip.file(`images/${id}`);
    if (!entry) throw new Error(`The file is missing image ${id}.`);
    images.set(id, new Blob([await entry.async("arraybuffer")]));
  }
  return { doc, images };
}

export function fileNameFor(doc: MapDoc): string {
  const safe = doc.name.replace(/[^\w\- ]+/g, "").trim() || "map";
  return `${safe}${MAP_FILE_EXTENSION}`;
}
