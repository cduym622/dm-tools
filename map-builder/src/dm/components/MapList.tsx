import { useEffect, useRef, useState } from "react";
import { Download, FileUp, ImageUp, MonitorCog, MoreHorizontal, Pencil, Plus, Trash2, Users } from "lucide-react";
import { activeProfile, useStore } from "../store";
import {
  createMap,
  deleteMap,
  exportMap,
  importMapFile,
  notify,
  openMap,
  openTableWindow,
  renameMap,
  showStart,
} from "../actions";
import { MAP_FILE_EXTENSION } from "../mapFile";
import { useImageUrl } from "../useImageUrl";
import type { GridKind, MapSummary } from "../../shared/types";
import { Mark, Stepper, useDismiss } from "./ui";
import { PlayersDialog } from "./PlayersDialog";
import { useConnectedDevices } from "./Party";

const KINDS: { kind: GridKind; title: string; body: string }[] = [
  {
    kind: "drawn",
    title: "Drawn grid",
    body: "A blank 1-inch grid. Put any picture underneath it, or leave it plain.",
  },
  {
    kind: "printed",
    title: "Printed grid",
    body: "A map from a campaign book with its own grid. You'll line ours up with it.",
  },
];

export function MapList() {
  const maps = useStore((s) => s.maps);
  const connected = useStore((s) => s.table.connected);
  const fullscreen = useStore((s) => s.table.info?.fullscreen ?? false);
  const profile = useStore((s) => activeProfile(s));
  const [creating, setCreating] = useState<GridKind | null>(null);
  const [players, setPlayers] = useState(false);
  const serverUp = useStore((s) => s.net.connected);
  const replaced = useStore((s) => s.net.replaced);
  const playerCount = useConnectedDevices();
  const importRef = useRef<HTMLInputElement>(null);

  return (
    <main className="page">
      <header className="appbar">
        <span className="wordmark">
          <Mark />
          Map Builder
        </span>
        <span className="spacer" />
        {connected ? (
          <span className="table-pill live">
            <span className="dot live" aria-hidden />
            Table {fullscreen ? "live" : "open"} · {profile?.name}
          </span>
        ) : (
          <button className="table-pill" onClick={openTableWindow}>
            <span className="dot" aria-hidden />
            Table closed · Open
          </button>
        )}
        <button
          className="table-pill"
          onClick={() => setPlayers(true)}
          aria-label={serverUp ? `Players, ${playerCount} connected` : replaced ? "Players, connected to another DM Window" : "Players, server not running"}
        >
          <Users size={14} aria-hidden />
          Players
          {serverUp && <span className="num faint">{playerCount}</span>}
        </button>
        <button className="btn ghost sm" onClick={showStart}>
          <MonitorCog size={14} aria-hidden />
          <span className="hide-sm">Change screen</span>
        </button>
      </header>

      <div className="page-scroll">
        <div className="page-inner">
          <div className="page-head">
            <div>
              <h1>Maps</h1>
              {maps.length > 0 && (
                <p className="sub num">
                  {maps.length} {maps.length === 1 ? "map" : "maps"}, saved in this browser
                </p>
              )}
            </div>
            <span className="spacer" />
            <button className="btn" onClick={() => importRef.current?.click()}>
              <FileUp size={16} aria-hidden />
              Import {MAP_FILE_EXTENSION}
            </button>
            <button className="btn primary" onClick={() => setCreating("drawn")}>
              <Plus size={16} aria-hidden />
              New map
            </button>
            <input
              ref={importRef}
              type="file"
              accept={`${MAP_FILE_EXTENSION},application/zip`}
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void importMapFile(f);
                e.target.value = "";
              }}
            />
          </div>

          {maps.length === 0 ? (
            <div className="empty-library">
              <div>
                <h2>Start your first map</h2>
                <p>Pick the kind of map. You can add tokens and fog of war to either.</p>
              </div>
              <div className="kind-grid">
                {KINDS.map((k) => (
                  <button key={k.kind} className="kind-card" onClick={() => setCreating(k.kind)}>
                    <span className={`kind-art ${k.kind}`} aria-hidden />
                    <span>
                      <strong>{k.title}</strong>
                      <span>{k.body}</span>
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <ul className="map-grid">
              {maps.map((m) => (
                <MapCard key={m.id} map={m} />
              ))}
            </ul>
          )}
        </div>
      </div>
      {creating && <NewMapDialog initialKind={creating} onClose={() => setCreating(null)} />}
      {players && <PlayersDialog onClose={() => setPlayers(false)} />}
    </main>
  );
}

function MapCard({ map }: { map: MapSummary }) {
  const thumb = useImageUrl(map.thumbnailId);
  const [menu, setMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  useDismiss(menuRef, menu, () => setMenu(false));

  return (
    <li className="map-card">
      <button className="thumb" onClick={() => void openMap(map.id)} aria-label={`Open ${map.name}`}>
        {thumb ? <img src={thumb} alt="" /> : <div className="blank-thumb" />}
        <span className="kind-badge">{map.gridKind === "drawn" ? "Drawn grid" : "Printed grid"}</span>
      </button>
      <div className="meta-row">
        <div style={{ minWidth: 0, flex: 1 }}>
          <div className="name" title={map.name}>
            {map.name}
          </div>
          <div className="meta">{relativeTime(map.updatedAt)}</div>
        </div>
        <div style={{ position: "relative" }} ref={menuRef}>
          <button
            className="btn ghost icon sm"
            aria-label={`More actions for ${map.name}`}
            aria-haspopup="menu"
            aria-expanded={menu}
            onClick={() => setMenu((v) => !v)}
          >
            <MoreHorizontal size={16} aria-hidden />
          </button>
          {menu && (
            <div className="menu" role="menu">
              <button
                role="menuitem"
                autoFocus
                onClick={() => {
                  setMenu(false);
                  const name = prompt("Rename map", map.name);
                  if (name) void renameMap(map.id, name);
                }}
              >
                <Pencil size={14} aria-hidden /> Rename
              </button>
              <button
                role="menuitem"
                onClick={() => {
                  setMenu(false);
                  void exportMap(map.id);
                }}
              >
                <Download size={14} aria-hidden /> Export map file
              </button>
              <hr />
              <button
                role="menuitem"
                className="danger"
                onClick={() => {
                  setMenu(false);
                  if (confirm(`Delete “${map.name}”? Its tokens and fog go with it. This can't be undone.`)) void deleteMap(map.id);
                }}
              >
                <Trash2 size={14} aria-hidden /> Delete
              </button>
            </div>
          )}
        </div>
      </div>
    </li>
  );
}

function relativeTime(t: number): string {
  const s = (Date.now() - t) / 1000;
  if (s < 60) return "Edited just now";
  if (s < 3600) return `Edited ${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `Edited ${Math.floor(s / 3600)} h ago`;
  return `Edited ${new Date(t).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}`;
}

function NewMapDialog({ initialKind, onClose }: { initialKind: GridKind; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [kind, setKind] = useState<GridKind>(initialKind);
  const [name, setName] = useState("");
  const [cols, setCols] = useState(30);
  const [rows, setRows] = useState(20);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    ref.current?.showModal();
  }, []);

  useEffect(() => {
    if (!file) {
      setPreview(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const canCreate = !busy && (kind === "drawn" || file !== null);

  function pick(f: File | null | undefined) {
    if (!f) return;
    if (!f.type.startsWith("image/")) {
      notify("Choose a PNG, JPEG or WebP image.", "error");
      return;
    }
    setFile(f);
  }

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      await createMap({ name, kind, cols, rows, file });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  }

  return (
    <dialog ref={ref} onClose={onClose} aria-labelledby="new-map-title">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (canCreate) void submit();
        }}
      >
        <div className="dialog-head">
          <h2 id="new-map-title">New map</h2>
        </div>
        <div className="dialog-body">
          <div className="kind-grid" role="radiogroup" aria-label="Kind of map">
            {KINDS.map((k) => (
              <button
                key={k.kind}
                type="button"
                role="radio"
                aria-checked={kind === k.kind}
                className="kind-card"
                onClick={() => setKind(k.kind)}
              >
                <span className={`kind-art ${k.kind}`} aria-hidden />
                <span>
                  <strong>{k.title}</strong>
                  <span>{k.body}</span>
                </span>
              </button>
            ))}
          </div>

          <label className="field">
            <span className="label">Name</span>
            <input
              className="input lg"
              value={name}
              placeholder={file ? file.name.replace(/\.[^.]+$/, "") : "e.g. Goblin ambush"}
              onChange={(e) => setName(e.target.value)}
            />
          </label>

          {kind === "drawn" && (
            <div className="two-col">
              <div className="field">
                <span className="label">Squares across</span>
                <Stepper full label="Squares across" value={cols} min={1} max={200} step={1} onChange={setCols} />
              </div>
              <div className="field">
                <span className="label">Squares down</span>
                <Stepper full label="Squares down" value={rows} min={1} max={200} step={1} onChange={setRows} />
              </div>
            </div>
          )}

          <div className="field">
            <span className="label">{kind === "drawn" ? "Background picture (optional)" : "Map image"}</span>
            <label
              className={`dropzone ${over ? "over" : ""}`}
              onDragOver={(e) => {
                e.preventDefault();
                setOver(true);
              }}
              onDragLeave={() => setOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setOver(false);
                pick(e.dataTransfer.files[0]);
              }}
            >
              <input type="file" accept="image/*" onChange={(e) => pick(e.target.files?.[0])} />
              <span className="preview">{preview ? <img src={preview} alt="" /> : <ImageUp size={20} aria-hidden />}</span>
              <span className="text">
                {file ? (
                  <>
                    <span className="file-name">{file.name}</span>
                    <small>Click or drop to choose a different image</small>
                  </>
                ) : (
                  <>
                    <span>Drop an image here, or click to choose</span>
                    <small>PNG, JPEG or WebP. Very large images are scaled to 8192 px.</small>
                  </>
                )}
              </span>
            </label>
          </div>

          {error && (
            <div className="callout" role="alert">
              {error}
            </div>
          )}
        </div>
        <div className="dialog-foot">
          <button type="button" className="btn ghost" onClick={() => ref.current?.close()}>
            Cancel
          </button>
          <button type="submit" className="btn primary" disabled={!canCreate}>
            {busy ? "Creating…" : "Create map"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
