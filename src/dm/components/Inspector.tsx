import { useRef } from "react";
import { Crosshair, Eye, EyeOff, ImagePlus, Trash2, Unlink } from "lucide-react";
import { setState, useStore } from "../store";
import {
  applyFog,
  fitGridToImage,
  nextBadge,
  removeToken,
  setBackgroundImage,
  setDrawnSize,
  setGridSetup,
  releaseCharacter,
  setTokenSize,
  updateCharacter,
  updateDoc,
  updateToken,
} from "../actions";
import { useImageUrl } from "../useImageUrl";
import { colorCss } from "../../shared/party";
import type { Character, CreatureSize, MapDoc, TokenInstance } from "../../shared/types";
import { ColorPicker, StatusLabel, usePlayerStatus } from "./Party";
import { SIZE_OPTIONS } from "./TokenLibrary";
import { Select, Stepper, Switch } from "./ui";

export function Inspector() {
  const doc = useStore((s) => s.doc)!;
  const selectedId = useStore((s) => s.selectedTokenId);
  const selected = doc.tokens.find((t) => t.id === selectedId) ?? null;

  return (
    <aside className="float panel right" aria-label="Properties">
      <div className="panel-body">
        {selected && <TokenSection doc={doc} token={selected} />}
        <FogSection />
        <MapSection doc={doc} />
      </div>
    </aside>
  );
}

// ─── Selected Token ──────────────────────────────────────────────────────────

function TokenSection({ doc, token }: { doc: MapDoc; token: TokenInstance }) {
  const url = useImageUrl(token.imageId);
  const character = useStore((s) => (token.characterId ? s.party.find((c) => c.id === token.characterId) : undefined));
  return (
    <section className="section" aria-label={character ? "Selected Character" : "Selected token"}>
      <h3>
        {character ? (
          <>
            <span className="swatch sm" style={{ background: colorCss(character.color) }} aria-hidden />
            Character
          </>
        ) : (
          "Selected token"
        )}
      </h3>
      <div className="token-head">
        {url && (
          <img
            src={url}
            alt=""
            className={character ? "ringed" : undefined}
            style={character ? { ["--ring" as string]: colorCss(character.color) } : undefined}
          />
        )}
        <input
          className="input"
          aria-label={character ? "Character name" : "Token name"}
          defaultValue={token.name}
          key={token.id + token.name}
          onBlur={(e) => {
            const v = e.target.value.trim();
            if (!v || v === token.name) {
              e.target.value = token.name;
              return;
            }
            // A Character's name lives in the Party, so it stays the same on every Map.
            if (character) void updateCharacter(character.id, { name: v });
            else updateToken(token.id, { name: v });
          }}
          onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
        />
      </div>
      {character && <CharacterRows character={character} />}
      <div className="field">
        <span className="label">Size</span>
        <Select
          label="Creature size"
          value={token.size}
          options={SIZE_OPTIONS}
          onChange={(v) => {
            const size = v as CreatureSize;
            setTokenSize(token.id, size);
            if (character) void updateCharacter(character.id, { size });
          }}
        />
      </div>
      <div className="row">
        <Switch
          checked={token.badge !== null}
          onChange={(on) => updateToken(token.id, { badge: on ? nextBadge(doc, token) : null })}
        >
          Number badge
        </Switch>
        <span className="spacer" />
        {token.badge !== null && (
          <Stepper
            label="Badge number"
            value={token.badge}
            min={0}
            max={99}
            step={1}
            onChange={(n) => updateToken(token.id, { badge: n })}
          />
        )}
      </div>
      <div className="row">
        <span className="help">Arrow keys move it one Square.</span>
        <span className="spacer" />
        <button className="btn ghost sm danger" onClick={() => removeToken(token.id)}>
          <Trash2 size={14} aria-hidden />
          Remove
        </button>
      </div>
    </section>
  );
}

function CharacterRows({ character }: { character: Character }) {
  const status = usePlayerStatus(character.id);
  return (
    <>
      <div className="kv-row">
        Player
        <span className="row" style={{ gap: 4 }}>
          <StatusLabel status={status} />
          {status !== "unclaimed" && (
            <button
              className="btn ghost sm"
              onClick={() => releaseCharacter(character.id)}
              aria-label={`Release ${character.name}`}
              data-tip="Send that phone back to the Character list"
            >
              <Unlink size={14} aria-hidden />
              Release
            </button>
          )}
        </span>
      </div>
      <div className="field">
        <span className="label">Colour</span>
        <ColorPicker character={character} />
      </div>
    </>
  );
}

// ─── Fog of War ──────────────────────────────────────────────────────────────

function FogSection() {
  return (
    <section className="section" aria-label="Fog of war">
      <h3>Fog of war</h3>
      <div className="two-col">
        <button className="btn" onClick={() => applyFog({ t: "all", m: "reveal" })}>
          <Eye size={14} aria-hidden />
          Reveal all
        </button>
        <button className="btn" onClick={() => applyFog({ t: "all", m: "hide" })}>
          <EyeOff size={14} aria-hidden />
          Fog all
        </button>
      </div>
      <p className="help">Grey here is black on the table. Tokens whose centre is under fog are hidden from the players.</p>
    </section>
  );
}

// ─── Map settings ────────────────────────────────────────────────────────────

function MapSection({ doc }: { doc: MapDoc }) {
  const imageAdjust = useStore((s) => s.imageAdjust);
  const fileRef = useRef<HTMLInputElement>(null);
  const bgUrl = useImageUrl(doc.gridKind === "drawn" ? (doc.image?.id ?? null) : null);

  const gridLines = (
    <Switch
      checked={doc.showGridLines}
      disabled={!doc.gridCalibrated}
      onChange={(v) => updateDoc({ showGridLines: v })}
      hint={doc.gridKind === "printed" ? "Draws ours over the printed grid" : "Shown on the table too"}
    >
      Grid lines
    </Switch>
  );

  if (doc.gridKind === "printed") {
    return (
      <section className="section" aria-label="Map">
        <h3>Map · printed grid</h3>
        <div className="kv-row">
          Square size
          <b>{doc.gridCalibrated ? `${doc.grid.size.toFixed(1)} px` : "Not lined up"}</b>
        </div>
        <div className="two-col">
          <button className="btn" onClick={() => setGridSetup({ step: doc.gridCalibrated ? "fine" : "pickA" })}>
            <Crosshair size={14} aria-hidden />
            Adjust grid
          </button>
          <button className="btn ghost" disabled={!doc.gridCalibrated} onClick={() => setGridSetup({ step: "pickA" })}>
            Line up again
          </button>
        </div>
        {gridLines}
      </section>
    );
  }

  const size = doc.drawnSize!;
  return (
    <section className="section" aria-label="Map">
      <h3>Map · drawn grid</h3>
      <div className="two-col">
        <div className="field">
          <span className="label">Squares across</span>
          <Stepper full label="Squares across" value={size.cols} min={1} max={200} step={1} onChange={(v) => setDrawnSize(v, size.rows)} />
        </div>
        <div className="field">
          <span className="label">Squares down</span>
          <Stepper full label="Squares down" value={size.rows} min={1} max={200} step={1} onChange={(v) => setDrawnSize(size.cols, v)} />
        </div>
      </div>
      {gridLines}

      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void setBackgroundImage(f);
        }}
      />
      <div className="field">
        <span className="label">Background picture</span>
        {doc.image ? (
          <>
            <div className="bg-preview">
              {bgUrl && <img src={bgUrl} alt="" />}
              <span className="spacer" />
              <button className="btn sm" onClick={() => fileRef.current?.click()}>
                Replace
              </button>
              <button
                className="btn ghost icon sm danger"
                aria-label="Remove background picture"
                data-tip="Remove picture"
                onClick={() => void setBackgroundImage(null)}
              >
                <Trash2 size={14} aria-hidden />
              </button>
            </div>
            <Switch
              checked={imageAdjust}
              onChange={(v) => setState({ imageAdjust: v, tool: "select" })}
              hint="Drag the map to move the picture"
            >
              Adjust picture
            </Switch>
            {imageAdjust && (
              <>
                <div className="field">
                  <span className="label" id="img-scale">
                    Picture size <span className="num" style={{ color: "var(--fg)" }}>{Math.round(doc.image.scale * 100)}%</span>
                  </span>
                  <input
                    type="range"
                    min={-3}
                    max={3}
                    step={0.01}
                    value={Math.log2(doc.image.scale)}
                    aria-labelledby="img-scale"
                    onChange={(e) => {
                      const scale = 2 ** Number(e.target.value);
                      updateDoc((d) => {
                        if (!d.image) return {};
                        // Scale about the picture's centre.
                        const cx = d.image.x + (d.image.width * d.image.scale) / 2;
                        const cy = d.image.y + (d.image.height * d.image.scale) / 2;
                        return {
                          image: { ...d.image, scale, x: cx - (d.image.width * scale) / 2, y: cy - (d.image.height * scale) / 2 },
                        };
                      });
                    }}
                  />
                </div>
                <button className="btn" onClick={fitGridToImage}>
                  Fit grid to picture
                </button>
                <p className="help">Fitting the grid resizes the map and resets its fog and undo history.</p>
              </>
            )}
          </>
        ) : (
          <button className="btn" onClick={() => fileRef.current?.click()}>
            <ImagePlus size={14} aria-hidden />
            Add background picture
          </button>
        )}
      </div>
    </section>
  );
}
