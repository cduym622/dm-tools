import { store } from "./db";
import { tableZoom } from "./actions";
import { activeProfile, getState, setState, subscribe } from "./store";
import { FogTracker, isFogged } from "../shared/fog";
import { mapBounds, tokenCenter, tokenRect } from "../shared/geometry";
import { openChannel, type DmMessage, type TableMessage, type TableScene } from "../shared/protocol";
import type { MapDoc } from "../shared/types";

/** The Table Window sends its info every 2s; after this long without it we call it gone. */
const STALE_MS = 5000;

/** What the players may see of a Map. Tokens whose centre is under fog are left out entirely. */
export function buildTableScene(doc: MapDoc): TableScene {
  const profile = activeProfile();
  return {
    mapId: doc.id,
    bounds: mapBounds(doc),
    image: doc.image,
    grid: doc.grid,
    showGridLines: doc.showGridLines && doc.gridCalibrated,
    tokens: doc.tokens
      .filter((t) => !isFogged(doc.fog, tokenCenter(doc.grid, t)))
      .map((t) => ({ id: t.id, imageId: t.imageId, badge: t.badge, ...tokenRect(doc.grid, t) })),
    view: { cx: doc.view.cx, cy: doc.view.cy, zoom: tableZoom(doc, profile) },
  };
}

export function startTableLink(): void {
  const fog = new FogTracker();
  let lastScene = "";
  let lastCalibration: number | null | undefined;
  let lastSeen = 0;
  let frame = 0;

  const channel = openChannel<TableMessage, DmMessage>((msg) => {
    switch (msg.type) {
      case "table-info":
        lastSeen = Date.now();
        setState({ table: { connected: true, info: msg.info } });
        if (msg.hello) {
          lastScene = "";
          lastCalibration = undefined;
          fog.invalidate();
        }
        schedule();
        break;
      case "table-bye":
        lastSeen = 0;
        setState({ table: { connected: false, info: getState().table.info } });
        break;
      case "need-image":
        void store.getImage(msg.id).then((blob) => {
          if (blob) channel.post({ type: "image", id: msg.id, blob });
        });
        break;
      case "need-fog":
        fog.invalidate();
        schedule();
        break;
    }
  });

  function send(): void {
    frame = 0;
    const s = getState();
    if (s.calibrationLength !== lastCalibration) {
      lastCalibration = s.calibrationLength;
      channel.post({ type: "calibrate", lengthPx: s.calibrationLength });
    }
    const doc = s.screen === "editor" ? s.doc : null;
    const scene = doc ? buildTableScene(doc) : null;
    const json = JSON.stringify(scene);
    if (json !== lastScene) {
      lastScene = json;
      channel.post({ type: "scene", scene });
    }
    if (doc) {
      const delta = fog.track(doc.fog, doc.id + JSON.stringify(mapBounds(doc)));
      if (delta.kind !== "none") {
        channel.post({
          type: "fog",
          mapId: doc.id,
          full: delta.kind === "reset",
          from: delta.from,
          ops: delta.ops.slice(),
        });
      }
    } else {
      fog.invalidate();
    }
  }

  function schedule(): void {
    if (!frame) frame = requestAnimationFrame(send);
  }

  subscribe(schedule);
  channel.post({ type: "dm-hello" });

  setInterval(() => {
    const { table } = getState();
    if (table.connected && Date.now() - lastSeen > STALE_MS) {
      setState({ table: { connected: false, info: table.info } });
    }
  }, 1000);
}
