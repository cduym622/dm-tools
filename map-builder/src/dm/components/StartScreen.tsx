import { useEffect, useState } from "react";
import { AlertTriangle, Check, MonitorUp, Ruler, Trash2 } from "lucide-react";
import { useStore } from "../store";
import { chooseProfile, deleteProfile, notify, openTableWindow, saveProfile, setCalibrationLength } from "../actions";
import { profileMatchesScreen, suggestProfile } from "../../shared/geometry";
import type { CalibrationProfile, TableInfo } from "../../shared/types";
import { Mark, MOD } from "./ui";

/** Launch gate: open the Table Window, then choose (or create) the Calibration Profile for it. */
export function StartScreen() {
  const profiles = useStore((s) => s.profiles);
  const table = useStore((s) => s.table);
  const lastProfileId = useStore((s) => s.lastProfileId);
  const calibrationLength = useStore((s) => s.calibrationLength);
  const [selected, setSelected] = useState<string | null>(null);
  const [calibrating, setCalibrating] = useState<{ replace: CalibrationProfile | null } | null>(null);

  const suggested = suggestProfile(profiles, table.info, lastProfileId);
  const current = selected && profiles.some((p) => p.id === selected) ? selected : suggested;
  const chosen = profiles.find((p) => p.id === current) ?? null;
  const connected = table.connected && table.info !== null;

  return (
    <main className="page">
      <header className="appbar">
        <span className="wordmark">
          <Mark />
          Map Builder
        </span>
      </header>
      <div className="page-scroll">
        <div className="page-inner setup">
          <div>
            <div className="setup-intro">
              <h1>Set up the table</h1>
              <p>
                Map Builder shows the battle map on a monitor lying flat on the table. Connect it and tell Map Builder
                which screen it is, so a Square comes out the size you expect.
              </p>
            </div>

            <ol className="steps">
              <li className="step" data-state={connected ? "done" : "current"}>
                <span className="step-marker">{connected ? <Check size={14} aria-hidden /> : 1}</span>
                <div>
                  <h2>Open the Table Window</h2>
                  <div className="step-body">
                    {connected ? (
                      <p>
                        Connected on a <span className="num">{table.info!.screenWidth} × {table.info!.screenHeight}</span>{" "}
                        screen{table.info!.fullscreen ? ", full screen." : ". Click “Go full screen” inside it when it's on the table monitor."}
                      </p>
                    ) : (
                      <p>It opens as a separate window. Drag it onto the table monitor, then click “Go full screen” inside it.</p>
                    )}
                    <div className="row">
                      <button className={connected ? "btn" : "btn primary"} onClick={openTableWindow}>
                        <MonitorUp size={16} aria-hidden />
                        {connected ? "Bring Table Window forward" : "Open Table Window"}
                      </button>
                    </div>
                  </div>
                </div>
              </li>

              <li className="step" data-state={connected ? "current" : "todo"}>
                <span className="step-marker">2</span>
                <div>
                  <h2>{calibrating ? (calibrating.replace ? `Recalibrate “${calibrating.replace.name}”` : "Calibrate this screen") : "Choose the table screen"}</h2>
                  <div className="step-body">
                    {calibrating ? (
                      <Calibration
                        replace={calibrating.replace}
                        info={table.info}
                        connected={connected}
                        onDone={(p) => {
                          setCalibrating(null);
                          if (p) setSelected(p.id);
                        }}
                      />
                    ) : profiles.length === 0 ? (
                      <>
                        <p>
                          First time on this monitor? Calibrating takes about 30 seconds and a ruler. You only do it once
                          per screen.
                        </p>
                        <div className="row">
                          <button className="btn primary" disabled={!connected} onClick={() => setCalibrating({ replace: null })}>
                            <Ruler size={16} aria-hidden />
                            Calibrate this screen
                          </button>
                          {!connected && <span className="faint">Open the Table Window first.</span>}
                        </div>
                      </>
                    ) : (
                      <ProfileChooser
                        profiles={profiles}
                        info={table.info}
                        current={current}
                        chosen={chosen}
                        onSelect={setSelected}
                        onRecalibrate={(p) => setCalibrating({ replace: p })}
                        onNew={() => setCalibrating({ replace: null })}
                      />
                    )}
                  </div>
                </div>
              </li>
            </ol>
          </div>

          <MonitorFigure info={connected ? table.info : null} rulerPx={calibrating ? calibrationLength : null} />
        </div>
      </div>
    </main>
  );
}

function ProfileChooser({
  profiles,
  info,
  current,
  chosen,
  onSelect,
  onRecalibrate,
  onNew,
}: {
  profiles: CalibrationProfile[];
  info: TableInfo | null;
  current: string | null;
  chosen: CalibrationProfile | null;
  onSelect: (id: string) => void;
  onRecalibrate: (p: CalibrationProfile) => void;
  onNew: () => void;
}) {
  return (
    <>
      <div className="choice-list" role="radiogroup" aria-label="Calibrated screens">
        {profiles.map((p) => {
          const matches = info ? profileMatchesScreen(p, info) : false;
          return (
            <label key={p.id} className="choice-row">
              <input type="radio" name="profile" checked={p.id === current} onChange={() => onSelect(p.id)} />
              <span style={{ flex: 1, minWidth: 0 }}>
                <span className="row" style={{ gap: 8 }}>
                  <span className="title">{p.name}</span>
                  {matches && <span className="tag table">Matches this screen</span>}
                </span>
                <span className="meta num">
                  {p.screenWidth} × {p.screenHeight} at {p.devicePixelRatio}× · {p.pxPerInch.toFixed(1)} px per inch
                </span>
              </span>
              <button type="button" className="btn ghost sm" onClick={() => onRecalibrate(p)}>
                Recalibrate
              </button>
              <button
                type="button"
                className="btn ghost icon sm danger"
                aria-label={`Delete ${p.name}`}
                data-tip="Delete"
                onClick={() => {
                  if (confirm(`Delete the calibration for “${p.name}”?`)) void deleteProfile(p.id);
                }}
              >
                <Trash2 size={14} aria-hidden />
              </button>
            </label>
          );
        })}
      </div>
      {chosen && info && !profileMatchesScreen(chosen, info) && (
        <div className="callout" role="note">
          <AlertTriangle size={16} aria-hidden />
          <span>
            The Table Window is on a {info.screenWidth} × {info.screenHeight} screen at {info.devicePixelRatio}×, but “
            {chosen.name}” was calibrated at {chosen.screenWidth} × {chosen.screenHeight} at {chosen.devicePixelRatio}×.
            Check the window is on the right monitor and its browser zoom is 100% ({MOD}+0), or recalibrate.
          </span>
        </div>
      )}
      <div className="row wrap">
        <button className="btn primary lg" disabled={!chosen} onClick={() => chosen && chooseProfile(chosen.id)}>
          {chosen ? `Continue with “${chosen.name}”` : "Choose a screen"}
        </button>
        <button className="btn ghost" onClick={onNew}>
          <Ruler size={16} aria-hidden />
          Calibrate another screen
        </button>
      </div>
    </>
  );
}

function Calibration({
  replace,
  connected,
  info,
  onDone,
}: {
  replace: CalibrationProfile | null;
  connected: boolean;
  info: TableInfo | null;
  onDone: (p: CalibrationProfile | null) => void;
}) {
  const [length, setLength] = useState(() => (replace ? replace.pxPerInch * 5 : 480));
  const [name, setName] = useState(replace?.name ?? "");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setCalibrationLength(length);
  }, [length]);
  useEffect(() => () => setCalibrationLength(null), []);

  const adjust = (d: number) => setLength((l) => Math.min(2400, Math.max(100, Math.round((l + d) * 10) / 10)));

  return (
    <div className="stack" style={{ gap: 16 }}>
      {!connected ? (
        <div className="callout" role="note">
          <AlertTriangle size={16} aria-hidden />
          <span>Open the Table Window and put it on the table monitor first. The ruler bar is drawn there.</span>
        </div>
      ) : (
        <p>Hold a ruler against the amber bar on the table monitor. Adjust it until it measures exactly 5 inches.</p>
      )}

      <div className="stack" style={{ gap: 10 }}>
        <div className="readout">
          <span className="big">{length.toFixed(1)} px</span>
          <span className="small">= 5 in · {(length / 5).toFixed(1)} px per inch</span>
        </div>
        <input
          type="range"
          min={100}
          max={2400}
          step={0.5}
          value={length}
          aria-label="Ruler bar length in pixels"
          onChange={(e) => setLength(Number(e.target.value))}
        />
        <div className="nudges" role="group" aria-label="Fine adjust">
          <button className="btn sm num" aria-label="Shorter by 1 pixel" onClick={() => adjust(-1)}>
            −1
          </button>
          <button className="btn sm num" aria-label="Shorter by 0.2 pixels" onClick={() => adjust(-0.2)}>
            −0.2
          </button>
          <button className="btn sm num" aria-label="Longer by 0.2 pixels" onClick={() => adjust(0.2)}>
            +0.2
          </button>
          <button className="btn sm num" aria-label="Longer by 1 pixel" onClick={() => adjust(1)}>
            +1
          </button>
        </div>
      </div>

      <label className="field">
        <span className="label">Screen name</span>
        <input className="input" value={name} placeholder="e.g. 24-inch table monitor" onChange={(e) => setName(e.target.value)} />
      </label>

      <div className="row">
        <button
          className="btn primary"
          disabled={!info || busy}
          onClick={async () => {
            if (!info) return;
            setBusy(true);
            try {
              const p = await saveProfile({ name, lengthPx: length, info, replaceId: replace?.id ?? null });
              onDone(p);
            } catch (err) {
              setBusy(false);
              notify(`Couldn't save the calibration: ${err instanceof Error ? err.message : String(err)}`, "error");
            }
          }}
        >
          {busy ? "Saving…" : "Save calibration"}
        </button>
        <button className="btn ghost" onClick={() => onDone(null)}>
          Cancel
        </button>
      </div>
    </div>
  );
}

/** A small live picture of the table monitor: off, connected, or showing the ruler bar. */
function MonitorFigure({ info, rulerPx }: { info: TableInfo | null; rulerPx: number | null }) {
  const width = info?.innerWidth ?? info?.screenWidth ?? 1920;
  const rulerPct = rulerPx ? Math.min(96, (rulerPx / width) * 100) : 0;
  return (
    <figure className="monitor-figure" style={{ margin: 0 }}>
      <div className="monitor" aria-hidden>
        <div className={`monitor-screen ${info ? "live" : ""}`}>
          {!info ? (
            <div className="monitor-empty">
              <MonitorUp size={22} />
              Table Window not open
            </div>
          ) : rulerPx ? (
            <div className="monitor-ruler" style={{ width: `${rulerPct}%` }}>
              <span>5 in</span>
            </div>
          ) : (
            <div className="monitor-empty">
              <Check size={22} />
              Ready for a map
            </div>
          )}
          {info && (
            <span className="monitor-res">
              {info.screenWidth}×{info.screenHeight} @{info.devicePixelRatio}×
            </span>
          )}
        </div>
      </div>
      <figcaption className="monitor-caption">
        <span className={`dot ${info ? "live" : ""}`} aria-hidden />
        {info
          ? info.fullscreen
            ? "Table Window is full screen"
            : "Table Window is open but not full screen yet"
          : "This shows what's on the table monitor"}
      </figcaption>
    </figure>
  );
}
