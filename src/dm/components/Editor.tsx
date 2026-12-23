import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  AlertTriangle,
  Brush,
  Check,
  ChevronRight,
  CircleAlert,
  Crosshair,
  Eraser,
  Keyboard,
  Maximize,
  Minus,
  MonitorUp,
  MousePointer2,
  Plus,
  Redo2,
  SquareDashed,
  SquareDashedMousePointer,
  Undo2,
  Users,
} from "lucide-react";
import { activeProfile, getState, useStore, type Tool } from "../store";
import {
  closeMap,
  finishPrintedCalibration,
  nudgeGrid,
  openTableWindow,
  pxPerInch,
  redo,
  removeToken,
  requestFit,
  selectToken,
  setBrushSquares,
  setFollow,
  setGridSetup,
  setPlayersCanMove,
  setTableInchesPerSquare,
  setTool,
  setTrueScale,
  undo,
  updateDoc,
  updateToken,
  zoomBy,
} from "../actions";
import { profileMatchesScreen } from "../../shared/geometry";
import { MapCanvas, centerTableViewOnCamera, isTyping } from "./MapCanvas";
import { TokenLibrary } from "./TokenLibrary";
import { Inspector } from "./Inspector";
import { PlayersDialog } from "./PlayersDialog";
import { useConnectedDevices } from "./Party";
import { Mark, MOD, IS_MAC, Stepper, Switch } from "./ui";

const TOOLS: { id: Tool; label: string; key: string; icon: ReactNode }[] = [
  { id: "select", label: "Select and move", key: "V", icon: <MousePointer2 size={18} aria-hidden /> },
  { id: "reveal", label: "Reveal brush", key: "E", icon: <Eraser size={18} aria-hidden /> },
  { id: "hide", label: "Fog brush", key: "B", icon: <Brush size={18} aria-hidden /> },
  { id: "revealRect", label: "Reveal area", key: "R", icon: <SquareDashedMousePointer size={18} aria-hidden /> },
  { id: "hideRect", label: "Fog area", key: "F", icon: <SquareDashed size={18} aria-hidden /> },
];

export function Editor() {
  const [help, setHelp] = useState(false);
  const [players, setPlayers] = useState(false);
  useEditorShortcuts(() => setHelp((v) => !v));
  const gridSetup = useStore((s) => s.gridSetup);

  return (
    <div className="editor">
      <AppBar onHelp={() => setHelp(true)} />
      <div className="stage">
        <MapCanvas />
        {gridSetup ? <GridSetupBar /> : <Toolbar />}
        <TokenLibrary />
        <Inspector />
        <ZoomBar />
        <TableBar onPlayers={() => setPlayers(true)} />
      </div>
      {help && <ShortcutSheet onClose={() => setHelp(false)} />}
      {players && <PlayersDialog onClose={() => setPlayers(false)} />}
    </div>
  );
}

// ─── App bar ─────────────────────────────────────────────────────────────────

function AppBar({ onHelp }: { onHelp: () => void }) {
  const name = useStore((s) => s.doc?.name ?? "");
  const canUndo = useStore((s) => s.past.length > 0);
  const canRedo = useStore((s) => s.future.length > 0);
  const saveState = useStore((s) => s.saveState);
  const redoKeys = IS_MAC ? "⇧⌘Z" : "Ctrl+Y";

  return (
    <header className="appbar">
      <span className="wordmark">
        <Mark />
        <span className="hide-sm">Map Builder</span>
      </span>
      <span className="crumb-sep" aria-hidden>
        /
      </span>
      <button className="crumb" onClick={() => void closeMap()}>
        Maps
      </button>
      <ChevronRight size={14} className="faint" aria-hidden />
      <input
        className="title-input"
        aria-label="Map name"
        defaultValue={name}
        key={name}
        onBlur={(e) => {
          const v = e.target.value.trim();
          if (v && v !== name) updateDoc({ name: v });
          else e.target.value = name;
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          if (e.key === "Escape") {
            (e.target as HTMLInputElement).value = name;
            (e.target as HTMLInputElement).blur();
          }
        }}
      />
      <span className={`save-state ${saveState === "error" ? "error" : ""}`} aria-live="polite">
        {saveState === "saving" ? (
          "Saving…"
        ) : saveState === "error" ? (
          <>
            <CircleAlert size={13} aria-hidden /> Not saved
          </>
        ) : (
          <>
            <Check size={13} aria-hidden /> Saved
          </>
        )}
      </span>
      <span className="spacer" />
      <button
        className="btn ghost icon"
        aria-label={`Undo (${MOD}+Z)`}
        data-tip={`Undo  ${IS_MAC ? "⌘Z" : "Ctrl+Z"}`}
        disabled={!canUndo}
        onClick={undo}
      >
        <Undo2 size={16} aria-hidden />
      </button>
      <button
        className="btn ghost icon"
        aria-label={`Redo (${redoKeys})`}
        data-tip={`Redo  ${redoKeys}`}
        disabled={!canRedo}
        onClick={redo}
      >
        <Redo2 size={16} aria-hidden />
      </button>
      <span className="bar-divider" />
      <button className="btn ghost icon" aria-label="Keyboard shortcuts (?)" data-tip="Shortcuts  ?" onClick={onHelp}>
        <Keyboard size={16} aria-hidden />
      </button>
    </header>
  );
}

// ─── Toolbar ─────────────────────────────────────────────────────────────────

function Toolbar() {
  const tool = useStore((s) => s.tool);
  const brush = useStore((s) => s.brushSquares);
  const brushing = tool === "reveal" || tool === "hide";
  return (
    <div className="float toolbar" role="toolbar" aria-label="Tools">
      {TOOLS.slice(0, 1).map((t) => (
        <ToolButton key={t.id} tool={t} pressed={tool === t.id} />
      ))}
      <span className="sep" />
      <span className="group-label" aria-hidden>
        Fog
      </span>
      {TOOLS.slice(1).map((t) => (
        <ToolButton key={t.id} tool={t} pressed={tool === t.id} />
      ))}
      {brushing && (
        <>
          <span className="sep" />
          <Stepper
            label="Brush size"
            value={brush}
            min={0.25}
            max={8}
            step={0.25}
            bigStep={1}
            format={(v) => v.toFixed(2).replace(/\.?0+$/, "")}
            unit="sq"
            onChange={setBrushSquares}
          />
        </>
      )}
    </div>
  );
}

function ToolButton({ tool, pressed }: { tool: (typeof TOOLS)[number]; pressed: boolean }) {
  return (
    <button
      className="tool"
      aria-pressed={pressed}
      aria-label={`${tool.label} (${tool.key})`}
      data-tip={`${tool.label}  ${tool.key}`}
      onClick={() => setTool(tool.id)}
    >
      {tool.icon}
    </button>
  );
}

// ─── Lining up a Printed Grid ────────────────────────────────────────────────

function GridSetupBar() {
  const gs = useStore((s) => s.gridSetup)!;
  const calibrated = useStore((s) => s.doc?.gridCalibrated ?? false);
  const grid = useStore((s) => s.doc?.grid);
  const [across, setAcross] = useState("");
  const [down, setDown] = useState("");
  const [error, setError] = useState<string | null>(null);
  const stepIndex = { pickA: 0, pickB: 1, count: 2, fine: 3 }[gs.step];

  const titles = ["Click a grid corner", "Click a second corner", "Count the Squares", "Fine-tune the grid"];

  return (
    <section className="float modebar" aria-label="Line up the grid">
      <div className="modebar-head">
        <Crosshair size={16} aria-hidden />
        <h2>{titles[stepIndex]}</h2>
        <span className="progress" aria-label={`Step ${stepIndex + 1} of 4`}>
          {[0, 1, 2, 3].map((i) => (
            <span key={i} data-on={i <= stepIndex} />
          ))}
        </span>
        <span className="spacer" />
        {gs.step !== "pickA" && gs.step !== "fine" && (
          <button className="btn ghost sm" onClick={() => setGridSetup({ step: "pickA" })}>
            Start over
          </button>
        )}
        {calibrated && gs.step !== "fine" && (
          <button className="btn ghost sm" onClick={() => setGridSetup(null)}>
            Cancel
          </button>
        )}
        {gs.step === "fine" && (
          <button className="btn primary sm" onClick={() => setGridSetup(null)}>
            Done
          </button>
        )}
      </div>

      {gs.step === "pickA" && (
        <p>
          Click exactly where two printed grid lines cross, near one edge of the map. Zoom in first ({MOD} + scroll, or
          pinch) to click precisely.
        </p>
      )}
      {gs.step === "pickB" && (
        <p>Now click another crossing as far away as you can, ideally diagonally across the map. More Squares between the two makes the fit more accurate.</p>
      )}
      {gs.step === "count" && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setError(finishPrintedCalibration(gs.a, gs.b, Number(across) || 0, Number(down) || 0));
          }}
        >
          <label className="field">
            <span className="label">Squares across</span>
            <input
              className="input num"
              style={{ width: 96 }}
              type="number"
              min={0}
              autoFocus
              value={across}
              onChange={(e) => setAcross(e.target.value)}
            />
          </label>
          <label className="field">
            <span className="label">Squares down</span>
            <input className="input num" style={{ width: 96 }} type="number" min={0} value={down} onChange={(e) => setDown(e.target.value)} />
          </label>
          <button type="submit" className="btn primary">
            Fit grid
          </button>
          <span className="faint" style={{ fontSize: "var(--text-xs)", flexBasis: "100%" }}>
            Leave one blank if the corners are in a straight line.
          </span>
          {error && (
            <div className="callout" role="alert" style={{ flexBasis: "100%" }}>
              <AlertTriangle size={16} aria-hidden />
              {error}
            </div>
          )}
        </form>
      )}
      {gs.step === "fine" && grid && (
        <>
          <p>
            Check the lines sit on the printed ones across the whole map. <kbd>←</kbd> <kbd>→</kbd> <kbd>↑</kbd> <kbd>↓</kbd>{" "}
            move the grid (<kbd>⇧</kbd> for bigger steps), <kbd>Alt</kbd> + <kbd>←</kbd> <kbd>→</kbd> changes the Square size.
          </p>
          <div className="kv">
            <span>
              Square <b>{grid.size.toFixed(2)} px</b>
            </span>
            <span>
              Offset{" "}
              <b>
                {grid.offsetX.toFixed(2)}, {grid.offsetY.toFixed(2)}
              </b>
            </span>
          </div>
        </>
      )}
    </section>
  );
}

// ─── Zoom ────────────────────────────────────────────────────────────────────

function ZoomBar() {
  const zoom = useStore((s) => s.camera.zoom);
  const gridSize = useStore((s) => s.doc?.grid.size ?? 100);
  // Show zoom as pixels per Square, which means the same thing for both kinds of Map.
  const pxPerSquare = Math.round(zoom * gridSize);
  return (
    <div className="float zoombar" role="group" aria-label="Zoom">
      <button className="btn ghost icon sm" aria-label="Zoom out" data-tip="Zoom out" data-tip-side="top" onClick={() => zoomBy(1 / 1.25)}>
        <Minus size={14} aria-hidden />
      </button>
      <button className="value" onClick={requestFit} aria-label={`${pxPerSquare} pixels per Square. Fit map to window`} data-tip="Fit map  0" data-tip-side="top">
        {pxPerSquare} px/sq
      </button>
      <button className="btn ghost icon sm" aria-label="Zoom in" data-tip="Zoom in" data-tip-side="top" onClick={() => zoomBy(1.25)}>
        <Plus size={14} aria-hidden />
      </button>
      <button className="btn ghost icon sm" aria-label="Fit map to window" data-tip="Fit map  0" data-tip-side="top" onClick={requestFit}>
        <Maximize size={14} aria-hidden />
      </button>
    </div>
  );
}

// ─── Table bar: everything about what the players see ────────────────────────

function TableBar({ onPlayers }: { onPlayers: () => void }) {
  const doc = useStore((s) => s.doc)!;
  const follow = useStore((s) => s.follow);
  const profile = useStore((s) => activeProfile(s));
  const info = useStore((s) => s.table.info);
  const connected = useStore((s) => s.table.connected);
  const ppi = profile?.pxPerInch ?? pxPerInch();
  const inches = doc.trueScale ? 1 : (doc.view.zoom * doc.grid.size) / ppi;
  const mismatch = connected && info && profile && !profileMatchesScreen(profile, info);
  const zoomOff = mismatch && Math.abs(info.devicePixelRatio - profile.devicePixelRatio) > 0.01 && info.screenWidth === profile.screenWidth;

  return (
    <>
      {mismatch && (
        <div className="float table-warning" role="alert">
          <AlertTriangle size={16} aria-hidden />
          <span>
            {zoomOff
              ? `The Table Window's browser zoom isn't 100%, so sizes on the table are off. Click the Table Window and press ${MOD}+0.`
              : `The Table Window isn't on “${profile.name}”, so sizes on the table will be wrong. Move it to the table monitor, or change screen from the Maps page.`}
          </span>
        </div>
      )}
      <div className="float tablebar" role="group" aria-label="Table">
        <span className="who">
          <span className={`dot ${connected ? "live" : ""}`} aria-hidden />
          Table
          <small>{connected ? (info?.fullscreen ? "Live" : "Not full screen") : "Closed"}</small>
        </span>
        {!connected ? (
          <button className="btn table sm" onClick={openTableWindow}>
            <MonitorUp size={14} aria-hidden />
            Open Table Window
          </button>
        ) : (
          <>
            <span className="sep" />
            <Switch tone="table" checked={doc.trueScale} onChange={setTrueScale}>
              <span data-tip="1 Square = 1 inch on the table" data-tip-side="top">
                True Scale
              </span>
            </Switch>
            <Stepper
              label="Square size on the table"
              value={Math.round(Math.min(3, Math.max(0.2, inches)) * 20) / 20}
              min={0.2}
              max={3}
              step={0.05}
              bigStep={0.25}
              format={(v) => v.toFixed(2)}
              unit="in"
              disabled={doc.trueScale}
              onChange={setTableInchesPerSquare}
            />
            <span className="sep optional" />
            <Switch tone="table" className="optional" checked={follow} onChange={setFollow}>
              <span data-tip="The table shows what you're looking at" data-tip-side="top">
                Follow me
              </span>
            </Switch>
            <button
              className="btn ghost sm"
              disabled={follow}
              onClick={centerTableViewOnCamera}
              data-tip="Centre the table on your view"
              data-tip-side="top"
            >
              <Crosshair size={14} aria-hidden />
              <span className="optional">Show here</span>
            </button>
          </>
        )}
        <span className="sep" />
        <PlayersControls onPlayers={onPlayers} />
      </div>
    </>
  );
}

function PlayersControls({ onPlayers }: { onPlayers: () => void }) {
  const canMove = useStore((s) => s.playersCanMove);
  const serverUp = useStore((s) => s.net.connected);
  const replaced = useStore((s) => s.net.replaced);
  const count = useConnectedDevices();
  return (
    <>
      <Switch className="optional" checked={canMove} onChange={setPlayersCanMove}>
        <span data-tip="Off stops every Player moving their Character" data-tip-side="top">
          Players can move
        </span>
      </Switch>
      <button
        className="btn ghost sm players-btn"
        onClick={onPlayers}
        aria-label={serverUp ? `Players, ${count} connected` : replaced ? "Players, connected to another DM Window" : "Players, server not running"}
        data-tip="Join link, QR code and claims"
        data-tip-side="top"
      >
        <Users size={14} aria-hidden />
        Players
        {serverUp && <span className="count num">{count}</span>}
      </button>
    </>
  );
}

// ─── Shortcut sheet ──────────────────────────────────────────────────────────

const SHORTCUTS: [string, string[]][] = [
  ["Select and move", ["V"]],
  ["Reveal brush", ["E"]],
  ["Fog brush", ["B"]],
  ["Reveal area", ["R"]],
  ["Fog area", ["F"]],
  ["Brush size", ["[", "]"]],
  ["Move selected token", ["←", "↑", "↓", "→"]],
  ["Remove selected token", ["Delete"]],
  ["Undo", IS_MAC ? ["⌘", "Z"] : ["Ctrl", "Z"]],
  ["Redo", IS_MAC ? ["⇧", "⌘", "Z"] : ["Ctrl", "Y"]],
  ["Pan", ["Space", "drag"]],
  ["Zoom", [MOD, "scroll"]],
  ["Fit map to window", ["0"]],
  ["Deselect", ["Esc"]],
];

function ShortcutSheet({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && ref.current?.close()}
      aria-labelledby="keys-title"
      style={{ width: "min(640px, calc(100vw - 32px))" }}
    >
      <div className="dialog-head">
        <h2 id="keys-title">Keyboard shortcuts</h2>
        <span className="spacer" />
        <button className="btn ghost sm" onClick={() => ref.current?.close()}>
          Close
        </button>
      </div>
      <div className="dialog-body">
        <dl className="shortcuts">
          {SHORTCUTS.map(([label, keys]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>
                {keys.map((k) => (
                  <kbd key={k}>{k}</kbd>
                ))}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </dialog>
  );
}

// ─── Keyboard ────────────────────────────────────────────────────────────────

function useEditorShortcuts(toggleHelp: () => void) {
  const helpRef = useRef(toggleHelp);
  helpRef.current = toggleHelp;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e)) return;
      if (document.querySelector("dialog[open]")) return;
      const s = getState();
      const doc = s.doc;
      if (!doc) return;
      const mod = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();

      if (mod && key === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if (mod && key === "y") {
        e.preventDefault();
        redo();
        return;
      }
      if (mod) return;

      // Fine-tuning a Printed Grid: arrows move it, Alt+arrows resize it.
      if (s.gridSetup?.step === "fine" && e.key.startsWith("Arrow")) {
        e.preventDefault();
        const step = e.shiftKey ? 2 : 0.25;
        const dx = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
        const dy = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0;
        if (e.altKey) nudgeGrid(0, 0, (dx || -dy) * (e.shiftKey ? 0.5 : 0.05));
        else nudgeGrid(dx * step, dy * step, 0);
        return;
      }
      if (e.altKey) return;

      if (e.key === "?") {
        helpRef.current();
        return;
      }
      if (e.key === "0") {
        requestFit();
        return;
      }
      if (e.key === "Escape") {
        if (s.gridSetup && s.gridSetup.step !== "fine" && doc.gridCalibrated) setGridSetup(null);
        else selectToken(null);
        return;
      }

      const sel = doc.tokens.find((t) => t.id === s.selectedTokenId);
      if (sel && (e.key === "Delete" || e.key === "Backspace")) {
        e.preventDefault();
        removeToken(sel.id);
        return;
      }
      if (sel && e.key.startsWith("Arrow")) {
        e.preventDefault();
        const dx = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
        const dy = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0;
        updateToken(sel.id, { col: sel.col + dx, row: sel.row + dy });
        return;
      }

      const tool = TOOLS.find((t) => t.key.toLowerCase() === key);
      if (tool) {
        setTool(tool.id);
        return;
      }
      if (e.key === "[") setBrushSquares(s.brushSquares - 0.25);
      if (e.key === "]") setBrushSquares(s.brushSquares + 0.25);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}
