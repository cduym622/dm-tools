import { useRef, useState, type KeyboardEvent } from "react";
import { Crosshair, Trash2, Unlink } from "lucide-react";
import { useStore, type State } from "../store";
import { placeCharacter, releaseCharacter, removeCharacter, updateCharacter } from "../actions";
import { useImageUrl } from "../useImageUrl";
import { CHARACTER_COLORS, colorCss } from "../../shared/party";
import type { Character, CreatureSize } from "../../shared/types";
import { CHARACTER_DRAG_TYPE, viewCenter } from "./MapCanvas";
import { SIZE_OPTIONS } from "./TokenLibrary";
import { Select, useDismiss } from "./ui";

// ─── Shared bits (also used by the Players dialog and the Inspector) ─────────

export type PlayerStatus = "unclaimed" | "connected" | "gone";

export const STATUS_LABEL: Record<PlayerStatus, string> = {
  unclaimed: "Unclaimed",
  connected: "Connected",
  gone: "Gone",
};

export function playerStatus(s: Pick<State, "claims" | "devices">, characterId: string): PlayerStatus {
  const device = s.claims[characterId];
  if (!device) return "unclaimed";
  return s.devices[device] ? "connected" : "gone";
}

export function usePlayerStatus(characterId: string): PlayerStatus {
  return useStore((s) => playerStatus(s, characterId));
}

/** Number of Player Devices connected right now. */
export function useConnectedDevices(): number {
  return useStore((s) => Object.values(s.devices).filter(Boolean).length);
}

const COLOR_NAMES: Record<number, string> = {
  0xf5a524: "Amber",
  0x3ea6ff: "Blue",
  0x4cd07d: "Green",
  0xff5c8a: "Pink",
  0xa78bfa: "Violet",
  0x2dd4bf: "Teal",
  0xff7a45: "Orange",
  0xe5e7eb: "White",
};

export function colorName(color: number): string {
  return COLOR_NAMES[color] ?? colorCss(color);
}

/** A Character's image inside a ring of its colour, like its Token on the map. */
export function CharacterAvatar({ character, size = 32 }: { character: Character; size?: number }) {
  const url = useImageUrl(character.imageId);
  return (
    <span className="avatar" style={{ width: size, height: size, ["--ring" as string]: colorCss(character.color) }} aria-hidden>
      {url ? <img src={url} alt="" /> : <span className="ph" />}
    </span>
  );
}

export function StatusLabel({ status }: { status: PlayerStatus }) {
  return (
    <span className={`status ${status}`}>
      <span className="status-dot" aria-hidden />
      {STATUS_LABEL[status]}
    </span>
  );
}

// ─── Party view (left panel) ─────────────────────────────────────────────────

export function PartyView() {
  const party = useStore((s) => s.party);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = party.find((c) => c.id === selectedId) ?? null;

  return (
    <>
      <div className="panel-body">
        {party.length === 0 ? (
          <div className="panel-empty">
            <p>
              The Party is the list of Characters your Players can pick on their phones. It is kept across Maps.
            </p>
            <p>
              To add one, open <b>Tokens</b>, pick a Token in the Token Library and choose <b>Add to Party</b>.
            </p>
          </div>
        ) : (
          <ul className="party-list" aria-label="Party">
            {party.map((c) => (
              <PartyRow
                key={c.id}
                character={c}
                selected={c.id === selectedId}
                onSelect={() => setSelectedId(c.id === selectedId ? null : c.id)}
              />
            ))}
          </ul>
        )}
        {selected && <CharacterDetails character={selected} onRemoved={() => setSelectedId(null)} />}
      </div>
      {party.length > 0 && !selected && (
        <p className="panel-foot">Drag a Character onto the map. Placing it again moves its Token.</p>
      )}
    </>
  );
}

function PartyRow({ character, selected, onSelect }: { character: Character; selected: boolean; onSelect: () => void }) {
  const status = usePlayerStatus(character.id);
  const onMap = useStore((s) => s.doc?.tokens.some((t) => t.characterId === character.id) ?? false);
  return (
    <li>
      <button
        className="party-row"
        aria-pressed={selected}
        draggable
        onClick={onSelect}
        onDoubleClick={() => placeCharacter(character.id, viewCenter())}
        onDragStart={(e) => {
          e.dataTransfer.setData(CHARACTER_DRAG_TYPE, character.id);
          e.dataTransfer.effectAllowed = "copyMove";
        }}
      >
        <CharacterAvatar character={character} />
        <span className="party-text">
          <span className="name">{character.name}</span>
          <span className="sub">
            <StatusLabel status={status} />
            {!onMap && <span className="faint"> · Not on this map</span>}
          </span>
        </span>
      </button>
    </li>
  );
}

function CharacterDetails({ character, onRemoved }: { character: Character; onRemoved: () => void }) {
  const status = usePlayerStatus(character.id);
  return (
    <section className="section" aria-label={`${character.name} in the Party`}>
      <label className="field">
        <span className="label">Name</span>
        <input
          className="input"
          defaultValue={character.name}
          key={character.id + character.name}
          onBlur={(e) => {
            const v = e.target.value.trim();
            if (v && v !== character.name) void updateCharacter(character.id, { name: v });
            else e.target.value = character.name;
          }}
          onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
        />
      </label>
      <div className="two-col">
        <div className="field">
          <span className="label">Creature Size</span>
          <Select
            label="Creature Size"
            value={character.size}
            options={SIZE_OPTIONS}
            onChange={(v) => void updateCharacter(character.id, { size: v as CreatureSize })}
          />
        </div>
        <div className="field">
          <span className="label">Colour</span>
          <ColorPicker character={character} />
        </div>
      </div>
      <div className="kv-row">
        Player
        <span className="row" style={{ gap: 6 }}>
          <StatusLabel status={status} />
          {status !== "unclaimed" && (
            <button
              className="btn ghost sm"
              onClick={() => releaseCharacter(character.id)}
              data-tip="Send that phone back to the Character list"
            >
              <Unlink size={14} aria-hidden />
              Release
            </button>
          )}
        </span>
      </div>
      <div className="row">
        <button className="btn" style={{ flex: 1 }} onClick={() => placeCharacter(character.id, viewCenter())}>
          <Crosshair size={14} aria-hidden />
          Place in view
        </button>
        <button
          className="btn ghost icon danger"
          aria-label={`Remove ${character.name} from the Party`}
          data-tip="Remove from Party"
          onClick={() => {
            if (!confirm(`Remove “${character.name}” from the Party? Its Tokens stay on maps as ordinary Tokens.`)) return;
            void removeCharacter(character.id);
            onRemoved();
          }}
        >
          <Trash2 size={16} aria-hidden />
        </button>
      </div>
    </section>
  );
}

// ─── Colour popover ──────────────────────────────────────────────────────────

export function ColorPicker({ character }: { character: Character }) {
  const party = useStore((s) => s.party);
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const swatches = useRef<(HTMLButtonElement | null)[]>([]);
  const close = () => setOpen(false);
  useDismiss(root, open, close);

  const choose = (color: number) => {
    if (color !== character.color) void updateCharacter(character.id, { color });
    setOpen(false);
    trigger.current?.focus();
  };

  const onKey = (e: KeyboardEvent, i: number) => {
    const n = CHARACTER_COLORS.length;
    const step: Record<string, number> = { ArrowRight: 1, ArrowDown: 4, ArrowLeft: -1, ArrowUp: -4 };
    let next = i;
    if (e.key in step) next = (i + step[e.key] + n) % n;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = n - 1;
    else return;
    e.preventDefault();
    // Radio groups check as focus moves; Enter, Space or a click closes the popover.
    if (CHARACTER_COLORS[next] !== character.color) void updateCharacter(character.id, { color: CHARACTER_COLORS[next] });
    swatches.current[next]?.focus();
  };

  return (
    <div className="color-picker" ref={root}>
      <button
        ref={trigger}
        type="button"
        className="select-trigger"
        aria-haspopup="true"
        aria-expanded={open}
        aria-label={`Colour: ${colorName(character.color)}`}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="swatch" style={{ background: colorCss(character.color) }} aria-hidden />
        <span>{colorName(character.color)}</span>
      </button>
      {open && (
        <div className="swatch-pop" role="radiogroup" aria-label={`Colour for ${character.name}`}>
          {CHARACTER_COLORS.map((color, i) => {
            const usedBy = party.find((p) => p.id !== character.id && p.color === color);
            const checked = color === character.color;
            return (
              <button
                key={color}
                ref={(el) => {
                  swatches.current[i] = el;
                }}
                type="button"
                role="radio"
                aria-checked={checked}
                aria-label={usedBy ? `${colorName(color)}, also used by ${usedBy.name}` : colorName(color)}
                title={usedBy ? `${colorName(color)} · also ${usedBy.name}` : colorName(color)}
                tabIndex={checked ? 0 : -1}
                autoFocus={checked}
                className={`swatch-btn ${usedBy ? "used" : ""}`}
                style={{ ["--swatch" as string]: colorCss(color) }}
                onClick={() => choose(color)}
                onKeyDown={(e) => onKey(e, i)}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}
