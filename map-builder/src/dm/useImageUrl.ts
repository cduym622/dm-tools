import { useEffect, useState } from "react";
import { store } from "./db";

const urls = new Map<string, string>();

/** Object URL for a stored image, cached for the life of the page. */
export function useImageUrl(id: string | null | undefined): string | null {
  const [url, setUrl] = useState<string | null>(id ? (urls.get(id) ?? null) : null);
  useEffect(() => {
    if (!id) {
      setUrl(null);
      return;
    }
    const cached = urls.get(id);
    if (cached) {
      setUrl(cached);
      return;
    }
    let alive = true;
    void store.getImage(id).then((blob) => {
      if (!blob || !alive) return;
      const u = urls.get(id) ?? URL.createObjectURL(blob);
      urls.set(id, u);
      setUrl(u);
    });
    return () => {
      alive = false;
    };
  }, [id]);
  return url;
}
