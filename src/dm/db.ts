import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import type { CalibrationProfile, Character, LibraryToken, MapDoc, MapSummary } from "../shared/types";

interface MapBuilderDB extends DBSchema {
  images: { key: string; value: { id: string; blob: Blob } };
  maps: { key: string; value: MapDoc };
  mapIndex: { key: string; value: MapSummary };
  library: { key: string; value: LibraryToken };
  profiles: { key: string; value: CalibrationProfile };
  party: { key: string; value: Character };
  meta: { key: string; value: unknown };
}

let dbPromise: Promise<IDBPDatabase<MapBuilderDB>> | null = null;

function db(): Promise<IDBPDatabase<MapBuilderDB>> {
  dbPromise ??= openDB<MapBuilderDB>("map-builder", 2, {
    upgrade(d, oldVersion) {
      if (oldVersion < 1) {
        d.createObjectStore("images", { keyPath: "id" });
        d.createObjectStore("maps", { keyPath: "id" });
        d.createObjectStore("mapIndex", { keyPath: "id" });
        d.createObjectStore("library", { keyPath: "id" });
        d.createObjectStore("profiles", { keyPath: "id" });
        d.createObjectStore("meta");
      }
      if (oldVersion < 2) d.createObjectStore("party", { keyPath: "id" });
    },
  });
  return dbPromise;
}

export function summarize(doc: MapDoc): MapSummary {
  return {
    id: doc.id,
    name: doc.name,
    updatedAt: doc.updatedAt,
    gridKind: doc.gridKind,
    thumbnailId: doc.thumbnailId,
  };
}

export const store = {
  async putImage(id: string, blob: Blob): Promise<void> {
    await (await db()).put("images", { id, blob });
  },
  async getImage(id: string): Promise<Blob | null> {
    return (await (await db()).get("images", id))?.blob ?? null;
  },
  async hasImage(id: string): Promise<boolean> {
    return (await (await db()).getKey("images", id)) !== undefined;
  },

  async listMaps(): Promise<MapSummary[]> {
    const all = await (await db()).getAll("mapIndex");
    return all.sort((a, b) => b.updatedAt - a.updatedAt);
  },
  async getMap(id: string): Promise<MapDoc | null> {
    return (await (await db()).get("maps", id)) ?? null;
  },
  async putMap(doc: MapDoc): Promise<void> {
    const tx = (await db()).transaction(["maps", "mapIndex"], "readwrite");
    await Promise.all([tx.objectStore("maps").put(doc), tx.objectStore("mapIndex").put(summarize(doc)), tx.done]);
  },
  async deleteMap(id: string): Promise<void> {
    const tx = (await db()).transaction(["maps", "mapIndex"], "readwrite");
    await Promise.all([tx.objectStore("maps").delete(id), tx.objectStore("mapIndex").delete(id), tx.done]);
  },

  async listLibrary(): Promise<LibraryToken[]> {
    const all = await (await db()).getAll("library");
    return all.sort((a, b) => a.name.localeCompare(b.name));
  },
  async putLibraryToken(t: LibraryToken): Promise<void> {
    await (await db()).put("library", t);
  },
  async deleteLibraryToken(id: string): Promise<void> {
    await (await db()).delete("library", id);
  },

  async listProfiles(): Promise<CalibrationProfile[]> {
    return (await db()).getAll("profiles");
  },
  async putProfile(p: CalibrationProfile): Promise<void> {
    await (await db()).put("profiles", p);
  },
  async deleteProfile(id: string): Promise<void> {
    await (await db()).delete("profiles", id);
  },

  async listParty(): Promise<Character[]> {
    const all = await (await db()).getAll("party");
    return all.sort((a, b) => a.createdAt - b.createdAt);
  },
  async putCharacter(c: Character): Promise<void> {
    await (await db()).put("party", c);
  },
  async deleteCharacter(id: string): Promise<void> {
    await (await db()).delete("party", id);
  },

  async getMeta<T>(key: string): Promise<T | undefined> {
    return (await (await db()).get("meta", key)) as T | undefined;
  },
  async setMeta(key: string, value: unknown): Promise<void> {
    await (await db()).put("meta", value, key);
  },
};
