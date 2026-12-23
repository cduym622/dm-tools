import "./table.css";
import { FogRaster } from "../shared/fog";
import { openChannel, type DmMessage, type TableMessage, type TableScene } from "../shared/protocol";
import { SceneRenderer } from "../shared/scene";
import type { TableInfo } from "../shared/types";

/**
 * The player-facing window. It holds no state of its own (docs/adr/0001): it draws whatever
 * the DM Window sends and reports which screen it is on. During play it shows only the Map,
 * Tokens and Fog of War.
 */

const stage = document.getElementById("stage")!;
const pendingImages = new Map<string, (blob: Blob) => void>();

const renderer = new SceneRenderer(
  {
    background: 0x000000,
    blankMapColor: 0x3a3f46,
    fogTint: 0x000000,
    fogAlpha: 1,
    gridColorOnImage: 0x000000,
    gridColorBlank: 0xc9d0d6,
  },
  (id) =>
    new Promise<Blob | null>((resolve) => {
      pendingImages.set(id, resolve);
      channel.post({ type: "need-image", id });
    }),
);

let scene: TableScene | null = null;
let raster: FogRaster | null = null;
let rasterKey = "";

const channel = openChannel<DmMessage, TableMessage>((msg) => {
  switch (msg.type) {
    case "dm-hello":
      reportInfo(true);
      break;
    case "scene":
      applyScene(msg.scene);
      break;
    case "fog":
      applyFog(msg);
      break;
    case "image": {
      const resolve = pendingImages.get(msg.id);
      pendingImages.delete(msg.id);
      if (resolve) resolve(msg.blob);
      break;
    }
    case "calibrate":
      showRuler(msg.lengthPx);
      break;
  }
});

function applyScene(next: TableScene | null): void {
  scene = next;
  idle.hidden = next !== null || !document.fullscreenElement;
  if (!next) {
    raster = null;
    rasterKey = "";
    renderer.clearMap();
    return;
  }
  renderer.setMap(next.bounds, next.image);
  renderer.setGrid(next.grid, next.showGridLines);
  renderer.setTokens(next.tokens.map((t) => ({ id: t.id, imageId: t.imageId, badge: t.badge, rect: t })));
  renderer.setCamera(next.view.cx, next.view.cy, next.view.zoom);
  const key = next.mapId + JSON.stringify(next.bounds);
  if (key !== rasterKey) {
    // New map or new bounds: start from full fog and ask for the whole op list.
    rasterKey = key;
    raster = new FogRaster(next.bounds);
    renderer.setFog(raster);
    channel.post({ type: "need-fog", mapId: next.mapId });
  }
}

function applyFog(msg: Extract<DmMessage, { type: "fog" }>): void {
  if (!raster || !scene || msg.mapId !== scene.mapId) return;
  if (msg.full) {
    raster.reset(msg.ops);
  } else if (msg.from === raster.count) {
    raster.append(msg.ops);
  } else {
    channel.post({ type: "need-fog", mapId: scene.mapId });
    return;
  }
  renderer.fogChanged();
}

// ─── Screen reporting ────────────────────────────────────────────────────────

function info(): TableInfo {
  return {
    screenWidth: screen.width,
    screenHeight: screen.height,
    devicePixelRatio: window.devicePixelRatio,
    innerWidth: window.innerWidth,
    innerHeight: window.innerHeight,
    fullscreen: !!document.fullscreenElement,
  };
}

function reportInfo(hello = false): void {
  channel.post({ type: "table-info", info: info(), hello });
}

window.addEventListener("resize", () => reportInfo());
window.addEventListener("pagehide", () => channel.post({ type: "table-bye" }));
setInterval(() => reportInfo(), 2000);

// Browser zoom changes devicePixelRatio; re-arm the media query each time it fires.
function watchPixelRatio(): void {
  const mq = matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
  mq.addEventListener(
    "change",
    () => {
      reportInfo();
      watchPixelRatio();
    },
    { once: true },
  );
}
watchPixelRatio();

// ─── Full screen prompt, idle message and ruler ─────────────────────────────

const prompt = document.createElement("div");
prompt.className = "prompt";
prompt.innerHTML = `
  <div class="prompt-card">
    <h1>Table Window</h1>
    <p>Drag this window onto the table monitor, then go full screen.</p>
    <button type="button" class="go">Go full screen</button>
    <p class="hint">Press Esc to leave full screen.</p>
  </div>`;
document.body.appendChild(prompt);
prompt.querySelector("button")!.addEventListener("click", () => {
  void document.documentElement.requestFullscreen().catch(() => {
    prompt.querySelector(".hint")!.textContent = "The browser refused full screen. Try pressing F11 instead.";
  });
});

const idle = document.createElement("div");
idle.className = "idle";
idle.textContent = "Waiting for the DM to open a map.";
document.body.appendChild(idle);

document.addEventListener("fullscreenchange", () => {
  prompt.hidden = !!document.fullscreenElement;
  idle.hidden = scene !== null || !document.fullscreenElement;
  reportInfo();
});
idle.hidden = true;

const ruler = document.createElement("div");
ruler.className = "ruler";
ruler.hidden = true;
document.body.appendChild(ruler);

function showRuler(lengthPx: number | null): void {
  ruler.hidden = lengthPx === null;
  prompt.classList.toggle("behind", lengthPx !== null);
  if (lengthPx === null) return;
  const inch = lengthPx / 5;
  const ticks: string[] = [];
  for (let i = 0; i <= 10; i++) {
    const major = i % 2 === 0;
    ticks.push(
      `<span class="tick ${major ? "major" : ""}" style="left:${(i * inch) / 2}px">${major ? `<b>${i / 2}</b>` : ""}</span>`,
    );
  }
  ruler.innerHTML = `
    <p>Hold a ruler against this bar. On the laptop, adjust it until it measures exactly 5 inches.</p>
    <div class="bar" style="width:${lengthPx}px">${ticks.join("")}</div>`;
}

// Hide the pointer when it's still, so it doesn't sit on the map.
let cursorTimer = 0;
window.addEventListener("pointermove", () => {
  document.body.classList.remove("no-cursor");
  clearTimeout(cursorTimer);
  cursorTimer = window.setTimeout(() => document.body.classList.add("no-cursor"), 2000);
});

await renderer.init(stage);
reportInfo(true);
