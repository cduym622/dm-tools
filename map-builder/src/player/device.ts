/**
 * The Player Device's id. Kept in localStorage so a reload reconnects as the same device and
 * keeps its Character. The page is served over plain HTTP on the LAN (not a secure context), so
 * only crypto.getRandomValues is available; localStorage can also throw (private mode), in
 * which case the id lives for this page load only.
 */

const KEY = "map-builder.player.device";

function randomId(): string {
  const bytes = new Uint8Array(16);
  try {
    crypto.getRandomValues(bytes);
  } catch {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

let memoryId: string | null = null;

export function deviceId(): string {
  if (memoryId) return memoryId;
  try {
    const saved = localStorage.getItem(KEY);
    if (saved && /^[0-9a-f]{16,64}$/.test(saved)) {
      memoryId = saved;
      return saved;
    }
  } catch {
    // Storage blocked: fall through to an in-memory id.
  }
  memoryId = randomId();
  try {
    localStorage.setItem(KEY, memoryId);
  } catch {
    // Ignore: the id just won't survive a reload.
  }
  return memoryId;
}
