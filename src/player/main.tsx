import "./player.css";
import { ChevronRight, LocateFixed, Pause } from "lucide-react";
import { StrictMode, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import type { LobbyCharacter } from "../shared/net";
import { colorCss } from "../shared/party";
import type { PlayCharacter } from "./playView";
import { store, type PlayerState } from "./store";

/**
 * Player Device: a phone at the table. It picks a Character, then shows what the Table Window
 * shows plus its own Character, which it can drag (docs/adr/0002).
 */

function useStore(): PlayerState {
  return useSyncExternalStore(store.subscribe, store.get);
}

function useImageUrl(id: string | null | undefined): string | null {
  const [, bump] = useState(0);
  useEffect(() => store.images.subscribe(() => bump((n) => n + 1)), []);
  return id ? store.images.url(id) : null;
}

function Avatar({ imageId, color, size }: { imageId: string; color: number; size: "sm" | "md" }) {
  const url = useImageUrl(imageId);
  return (
    <span className={`avatar avatar-${size}`} style={{ "--ring": colorCss(color) } as React.CSSProperties}>
      {url ? <img src={url} alt="" draggable={false} /> : <span className="avatar-blank" />}
    </span>
  );
}

function App() {
  const s = useStore();
  const playing = !!s.you;

  useEffect(() => {
    document.body.classList.toggle("playing", playing);
  }, [playing]);

  if (playing) return <Play s={s} you={s.you!} />;
  if (!s.online) return <Status title="Connecting…" body="Looking for the DM's laptop on this Wi-Fi." busy />;
  if (s.dm === false)
    return (
      <Status
        title="Waiting for the DM"
        body="The DM's laptop hasn't opened Map Builder yet. This page connects by itself when it does."
        busy
      />
    );
  if (s.you === undefined) return <Status title="Joining…" body="Asking the DM for the Party." busy />;
  return <Picker s={s} />;
}

function Status({ title, body, busy }: { title: string; body: string; busy?: boolean }) {
  return (
    <main className="screen status" aria-live="polite">
      {busy && <span className="spinner" aria-hidden="true" />}
      <h1>{title}</h1>
      <p>{body}</p>
    </main>
  );
}

// ─── Character picker ────────────────────────────────────────────────────────

function Picker({ s }: { s: PlayerState }) {
  return (
    <main className="screen picker">
      <header className="picker-head">
        <h1>Pick your Character</h1>
        <p>This phone will remember it. Only you and the DM can move it.</p>
      </header>
      {s.notice && (
        <p className="notice" role="alert">
          {s.notice}
        </p>
      )}
      {s.lobby.length === 0 ? (
        <p className="empty">The DM hasn't added any Characters to the Party yet.</p>
      ) : (
        <ul className="chars">
          {s.lobby.map((c) => (
            <CharacterRow key={c.id} c={c} claiming={s.claiming} />
          ))}
        </ul>
      )}
      <Toast s={s} />
    </main>
  );
}

function CharacterRow({ c, claiming }: { c: LobbyCharacter; claiming: string | null }) {
  const mine = claiming === c.id;
  const disabled = c.claimed || claiming !== null;
  return (
    <li>
      <button
        type="button"
        className="char"
        disabled={disabled}
        aria-busy={mine}
        onClick={() => store.claim(c.id)}
      >
        <Avatar imageId={c.imageId} color={c.color} size="md" />
        <span className="char-name">{c.name}</span>
        {c.claimed ? (
          <span className="char-state">Taken</span>
        ) : mine ? (
          <span className="char-state">Joining…</span>
        ) : (
          <ChevronRight className="char-go" size={20} aria-hidden="true" />
        )}
      </button>
    </li>
  );
}

// ─── Play view ───────────────────────────────────────────────────────────────

function Play({ s, you }: { s: PlayerState; you: PlayCharacter }) {
  const barRef = useRef<HTMLElement>(null);
  const dockRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const update = () => {
      const top = barRef.current?.getBoundingClientRect().bottom ?? 0;
      const dock = dockRef.current?.getBoundingClientRect();
      const bottom = dock && dock.height > 0 ? window.innerHeight - dock.top : 0;
      store.view.setInsets(top, bottom);
    };
    update();
    const ro = new ResizeObserver(update);
    if (barRef.current) ro.observe(barRef.current);
    if (dockRef.current) ro.observe(dockRef.current);
    window.addEventListener("resize", update);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", update);
    };
  }, []);

  const scene = s.scene;
  const onMap = !!scene?.own;
  const live = s.online && s.dm !== false;
  const connLabel = !s.online ? "Reconnecting" : s.dm === false ? "DM offline" : "Connected";

  return (
    <>
      <header className="bar" ref={barRef}>
        <Avatar imageId={you.imageId} color={you.color} size="sm" />
        <div className="bar-who">
          <span className="bar-name">{you.name}</span>
          <span className="bar-conn">
            <span className={`dot ${live ? "dot-live" : !s.online ? "dot-wait" : "dot-off"}`} aria-hidden="true" />
            {connLabel}
          </span>
        </div>
        {!s.canMove && (
          <span className="chip" role="status">
            <Pause size={14} aria-hidden="true" />
            Moves paused
          </span>
        )}
      </header>

      {!s.online && <p className="banner">Connection lost. Reconnecting…</p>}
      {s.online && s.dm === false && <p className="banner">The DM's laptop went offline. Waiting for it to come back.</p>}

      {scene === null && (
        <div className="center-note">
          <p>Waiting for the DM to open a map.</p>
        </div>
      )}
      {scene === undefined && (
        <div className="center-note">
          <span className="spinner" aria-hidden="true" />
          <p>Loading the map…</p>
        </div>
      )}
      {scene && !onMap && (
        <div className="card-wrap">
          <div className="card" role="status">
            <Avatar imageId={you.imageId} color={you.color} size="md" />
            <div>
              {scene.offTable ? (
                <>
                  <h2>{you.name} is off the table right now</h2>
                  <p>The DM's table view doesn't include {you.name}. You can move again once it does.</p>
                </>
              ) : (
                <>
                  <h2>{you.name} isn't on this map yet</h2>
                  <p>The DM will place {you.name} when it's time. You can look around the table meanwhile.</p>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      <div className="dock" ref={dockRef}>
        <Toast s={s} />
        {onMap && (
          <button type="button" className="find" onClick={() => store.view.findMe()}>
            <LocateFixed size={18} aria-hidden="true" />
            Find {you.name}
          </button>
        )}
      </div>
    </>
  );
}

function Toast({ s }: { s: PlayerState }) {
  return (
    <div className="toast-slot" aria-live="polite">
      {s.toast && (
        <p className="toast" key={s.toast.id}>
          {s.toast.text}
        </p>
      )}
    </div>
  );
}

// iOS Safari ignores user-scalable=no; stop its page pinch so pinches only reach the map.
for (const type of ["gesturestart", "gesturechange", "gestureend"]) {
  document.addEventListener(type, (e) => e.preventDefault(), { passive: false });
}
// Stop double-tap zoom anywhere outside the map's own gestures.
let lastTouchEnd = 0;
document.addEventListener(
  "touchend",
  (e) => {
    const now = Date.now();
    if (now - lastTouchEnd < 350 && !(e.target instanceof HTMLElement && e.target.closest("button"))) e.preventDefault();
    lastTouchEnd = now;
  },
  { passive: false },
);

store.start();
// Dev-only handle for browser tests.
if (import.meta.env.DEV) (window as unknown as { __player: typeof store }).__player = store;
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
