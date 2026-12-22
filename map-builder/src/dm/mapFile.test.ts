import { describe, expect, it } from "vitest";
import { imageIdsOf, packMap, unpackMap } from "./mapFile";
import type { MapDoc } from "../shared/types";

const doc: MapDoc = {
  id: "m1",
  name: "Goblin ambush",
  createdAt: 1,
  updatedAt: 2,
  gridKind: "printed",
  grid: { size: 52, offsetX: 3, offsetY: 4 },
  gridCalibrated: true,
  drawnSize: null,
  image: { id: "img", width: 10, height: 10, x: 0, y: 0, scale: 1 },
  tokens: [{ id: "t1", imageId: "tok", name: "Goblin", size: "small", col: 1, row: 2, badge: 3 }],
  fog: [{ t: "all", m: "reveal" }],
  view: { cx: 5, cy: 5, zoom: 1.5 },
  trueScale: true,
  showGridLines: false,
  thumbnailId: "thumb",
};

describe("map files", () => {
  it("lists every image a map uses once", () => {
    expect(imageIdsOf({ ...doc, tokens: [...doc.tokens, { ...doc.tokens[0], id: "t2" }] }).sort()).toEqual([
      "img",
      "thumb",
      "tok",
    ]);
  });

  it("round-trips a map and its images", async () => {
    const blobs: Record<string, Blob> = {
      img: new Blob([new Uint8Array([1, 2, 3])]),
      tok: new Blob([new Uint8Array([4])]),
      thumb: new Blob([new Uint8Array([5, 6])]),
    };
    const file = await packMap(doc, async (id) => blobs[id] ?? null);
    const { doc: back, images } = await unpackMap(file);
    expect(back).toEqual(doc);
    expect(new Uint8Array(await images.get("img")!.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
    expect(images.size).toBe(3);
  });

  it("refuses to export when an image is missing", async () => {
    await expect(packMap(doc, async () => null)).rejects.toThrow(/missing/);
  });

  it("rejects files that aren't map files", async () => {
    await expect(unpackMap(new Blob(["hello"]))).rejects.toThrow(/isn't a \.dmmap file/);
  });
});
