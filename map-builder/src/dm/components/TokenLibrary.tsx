import { useRef, useState, type KeyboardEvent } from "react";
import { ChevronDown, ChevronUp, ImagePlus, Search, Trash2 } from "lucide-react";
import { useStore } from "../store";
import { addCharacter, addToken, deleteLibraryToken, importTokens, notify, updateLibraryToken } from "../actions";
import { useImageUrl } from "../useImageUrl";
import { CREATURE_SIZES } from "../../shared/geometry";
import type { CreatureSize, LibraryToken } from "../../shared/types";
import { TOKEN_DRAG_TYPE, viewCenter } from "./MapCanvas";
import { Select } from "./ui";
import { PartyView } from "./Party";

export const SIZE_OPTIONS = CREATURE_SIZES.map((s) => ({
  value: s.value,
  label: s.label,
  hint: `${s.squares}×${s.squares}`,
}));

type LeftView = "tokens" | "party";
const VIEW_KEY = "map-builder:left-panel";

function savedView(): LeftView {
  try {
    return localStorage.getItem(VIEW_KEY) === "party" ? "party" : "tokens";
  } catch {
    return "tokens";
  }
}

/** The left floating panel: the Token Library, or the Party. */
export function TokenLibrary() {
  const library = useStore((s) => s.library);
  const partyCount = useStore((s) => s.party.length);
  const [view, setViewState] = useState<LeftView>(savedView);
  const setView = (v: LeftView) => {
    setViewState(v);
    try {
      localStorage.setItem(VIEW_KEY, v);
    } catch {
      /* per-viewer convenience only */
    }
  };
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [query, setQuery] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const selected = library.find((t) => t.id === selectedId) ?? null;
  const q = query.trim().toLowerCase();
  const shown = q ? library.filter((t) => t.name.toLowerCase().includes(q)) : library;

  return (
    <aside className={`float panel left ${collapsed ? "collapsed" : ""}`} aria-label={view === "party" ? "Party" : "Token library"}>
      <div className="panel-head">
        <ViewTabs
          view={view}
          onChange={(v) => {
            setView(v);
            setCollapsed(false);
          }}
          counts={{ tokens: library.length, party: partyCount }}
        />
        <span className="spacer" />
        {view === "tokens" && (
          <button
            className="btn ghost icon sm"
            aria-label="Import token images"
            data-tip="Import PNGs"
            onClick={() => fileRef.current?.click()}
          >
            <ImagePlus size={16} aria-hidden />
          </button>
        )}
        <button
          className="btn ghost icon sm"
          aria-label={collapsed ? "Expand panel" : "Collapse panel"}
          aria-expanded={!collapsed}
          onClick={() => setCollapsed((v) => !v)}
        >
          {collapsed ? <ChevronDown size={16} aria-hidden /> : <ChevronUp size={16} aria-hidden />}
        </button>
      </div>
      <input
        ref={fileRef}
        type="file"
        accept="image/png,image/webp,image/jpeg"
        multiple
        hidden
        onChange={async (e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = "";
          const created = await importTokens(files);
          if (created.length === 1) setSelectedId(created[0].id);
        }}
      />

      {!collapsed && view === "party" && (
        <div className="panel-view" role="tabpanel" id="left-party" aria-labelledby="left-tab-party">
          <PartyView />
        </div>
      )}

      {!collapsed && view === "tokens" && (
        <div className="panel-view" role="tabpanel" id="left-tokens" aria-labelledby="left-tab-tokens">
          <div className="panel-body">
            {library.length === 0 ? (
              <div className="panel-empty">
                <p>
                  Make tokens at{" "}
                  <a href="https://rolladvantage.com/tokenstamp/" target="_blank" rel="noreferrer">
                    TokenStamp
                  </a>{" "}
                  and save them as PNG. Import them here, or drop the files straight onto the map.
                </p>
                <button className="btn" onClick={() => fileRef.current?.click()}>
                  <ImagePlus size={16} aria-hidden />
                  Import PNGs
                </button>
              </div>
            ) : (
              <>
                {library.length > 9 && (
                  <div className="token-filter">
                    <label className="sr-only" htmlFor="token-filter">
                      Filter tokens
                    </label>
                    <div style={{ position: "relative" }}>
                      <Search
                        size={14}
                        aria-hidden
                        className="faint"
                        style={{ position: "absolute", left: 10, top: 9 }}
                      />
                      <input
                        id="token-filter"
                        className="input"
                        style={{ paddingLeft: 30, height: 30 }}
                        placeholder="Filter"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                      />
                    </div>
                  </div>
                )}
                <div className="token-grid">
                  {shown.map((t) => (
                    <LibraryTile
                      key={t.id}
                      token={t}
                      selected={t.id === selectedId}
                      onSelect={() => setSelectedId(t.id === selectedId ? null : t.id)}
                    />
                  ))}
                </div>
                {shown.length === 0 && <p className="panel-empty">No tokens match “{query}”.</p>}
              </>
            )}
            {selected && <LibraryDetails token={selected} onRemoved={() => setSelectedId(null)} />}
          </div>
          {library.length > 0 && !selected && (
            <p className="panel-foot">Drag a token onto the map, or double-click to drop it in the middle of your view.</p>
          )}
        </div>
      )}
    </aside>
  );
}

const VIEWS: { id: LeftView; label: string }[] = [
  { id: "tokens", label: "Tokens" },
  { id: "party", label: "Party" },
];

function ViewTabs({
  view,
  onChange,
  counts,
}: {
  view: LeftView;
  onChange: (v: LeftView) => void;
  counts: Record<LeftView, number>;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const onKey = (e: KeyboardEvent, i: number) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const next = (i + 1) % VIEWS.length;
    onChange(VIEWS[next].id);
    refs.current[next]?.focus();
  };
  return (
    <div className="segmented view-tabs" role="tablist" aria-label="Left panel">
      {VIEWS.map((v, i) => (
        <button
          key={v.id}
          ref={(el) => {
            refs.current[i] = el;
          }}
          id={`left-tab-${v.id}`}
          role="tab"
          aria-selected={view === v.id}
          aria-controls={`left-${v.id}`}
          tabIndex={view === v.id ? 0 : -1}
          onClick={() => onChange(v.id)}
          onKeyDown={(e) => onKey(e, i)}
        >
          {v.label}
          {counts[v.id] > 0 && <span className="count num">{counts[v.id]}</span>}
        </button>
      ))}
    </div>
  );
}

function LibraryTile({ token, selected, onSelect }: { token: LibraryToken; selected: boolean; onSelect: () => void }) {
  const url = useImageUrl(token.imageId);
  return (
    <button
      className="token-tile"
      aria-pressed={selected}
      draggable
      title={token.name}
      onClick={onSelect}
      onDoubleClick={() => addToken(token, viewCenter())}
      onDragStart={(e) => {
        e.dataTransfer.setData(TOKEN_DRAG_TYPE, token.id);
        e.dataTransfer.effectAllowed = "copy";
      }}
    >
      {url ? <img src={url} alt="" /> : <span className="ph" />}
      <span>{token.name}</span>
    </button>
  );
}

function LibraryDetails({ token, onRemoved }: { token: LibraryToken; onRemoved: () => void }) {
  return (
    <section className="section" aria-label={`${token.name} in the library`}>
      <label className="field">
        <span className="label">Name</span>
        <input
          className="input"
          defaultValue={token.name}
          key={token.id}
          onBlur={(e) => {
            const v = e.target.value.trim();
            if (v && v !== token.name) void updateLibraryToken(token.id, { name: v });
          }}
          onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
        />
      </label>
      <div className="field">
        <span className="label">Default size</span>
        <Select
          label="Default size"
          value={token.size}
          options={SIZE_OPTIONS}
          onChange={(v) => void updateLibraryToken(token.id, { size: v as CreatureSize })}
        />
      </div>
      <div className="row wrap">
        <button className="btn" style={{ flex: "1 1 auto" }} onClick={() => addToken(token, viewCenter())}>
          Place in view
        </button>
        <button
          className="btn"
          style={{ flex: "1 1 auto" }}
          onClick={async () => {
            const c = await addCharacter(token);
            notify(`${c.name} joined the Party. Find it under Party to place it.`);
          }}
          data-tip="A Character Players can pick on their phones"
        >
          Add to Party
        </button>
      </div>
      <div className="row">
        <p className="help" style={{ flex: 1 }}>Removing it from the library leaves copies already on maps.</p>
        <button
          className="btn ghost icon danger"
          aria-label={`Remove ${token.name} from the library`}
          data-tip="Remove from library"
          onClick={() => {
            void deleteLibraryToken(token.id);
            onRemoved();
          }}
        >
          <Trash2 size={16} aria-hidden />
        </button>
      </div>
    </section>
  );
}
