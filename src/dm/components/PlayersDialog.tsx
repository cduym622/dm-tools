import { useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import { Check, Copy, ServerOff, Unlink } from "lucide-react";
import { useStore } from "../store";
import { takeOverPlayers } from "../playerLink";
import { releaseCharacter, setPlayersCanMove } from "../actions";
import type { Character } from "../../shared/types";
import { CharacterAvatar, StatusLabel, useConnectedDevices, usePlayerStatus } from "./Party";
import { Switch } from "./ui";

/**
 * Join link, QR code and the Party's claims. Opened from the Table bar in the editor
 * and from the app bar on the Maps page.
 */
export function PlayersDialog({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const net = useStore((s) => s.net);
  const party = useStore((s) => s.party);
  const canMove = useStore((s) => s.playersCanMove);
  const inEditor = useStore((s) => s.screen === "editor");
  const connectedCount = useConnectedDevices();

  useEffect(() => {
    ref.current?.showModal();
  }, []);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && ref.current?.close()}
      aria-labelledby="players-title"
      className="players-dialog"
    >
      <div className="dialog-head">
        <h2 id="players-title">Players</h2>
        {net.connected && (
          <span className="count num faint">
            {connectedCount} {connectedCount === 1 ? "phone" : "phones"} connected
          </span>
        )}
        <span className="spacer" />
        <button className="btn ghost sm" onClick={() => ref.current?.close()}>
          Close
        </button>
      </div>
      <div className="dialog-body">
        {!net.connected && net.replaced ? (
          <div className="callout note" role="status">
            <ServerOff size={16} aria-hidden />
            <div>
              <b>Players are connected to another DM Window.</b> Map Builder is open in another tab or window, and
              that one is talking to the phones. Close it, or use this window instead.
              <div className="row" style={{ marginTop: 10 }}>
                <button className="btn sm" onClick={takeOverPlayers}>
                  Use this window
                </button>
              </div>
            </div>
          </div>
        ) : !net.connected ? (
          <div className="callout note" role="status">
            <ServerOff size={16} aria-hidden />
            <div>
              <b>Player server not running.</b> Phones can't join until it is. Start Map Builder with{" "}
              <code>npm run dev</code> or <code>npm start</code>, then open this window from the address it prints.
            </div>
          </div>
        ) : net.join ? (
          <JoinPanel url={net.join.url} addresses={net.join.addresses} />
        ) : (
          <div className="callout note" role="status">
            <ServerOff size={16} aria-hidden />
            <div>Looking for this laptop's Wi-Fi address…</div>
          </div>
        )}

        <section className="players-party" aria-labelledby="players-party-title">
          <div className="row">
            <h3 id="players-party-title">Party</h3>
            <span className="spacer" />
            <Switch checked={canMove} onChange={setPlayersCanMove}>
              Players can move
            </Switch>
          </div>
          {party.length === 0 ? (
            <p className="help">
              No Characters yet. {inEditor ? "" : "Open a map, then "}pick a Token in the Token Library and choose{" "}
              <b>Add to Party</b>. Players pick from this list when they join.
            </p>
          ) : (
            <ul className="claim-list">
              {party.map((c) => (
                <ClaimRow key={c.id} character={c} />
              ))}
            </ul>
          )}
        </section>
      </div>
    </dialog>
  );
}

function ClaimRow({ character }: { character: Character }) {
  const status = usePlayerStatus(character.id);
  return (
    <li>
      <CharacterAvatar character={character} size={28} />
      <span className="name">{character.name}</span>
      <span className="spacer" />
      <StatusLabel status={status} />
      <button
        className="btn ghost sm"
        disabled={status === "unclaimed"}
        aria-label={`Release ${character.name}`}
        onClick={() => releaseCharacter(character.id)}
        style={status === "unclaimed" ? { visibility: "hidden" } : undefined}
      >
        <Unlink size={14} aria-hidden />
        Release
      </button>
    </li>
  );
}

// ─── QR code and link ────────────────────────────────────────────────────────

/* QR modules are always black on white, whatever the theme, so phone cameras read them. */
// slop-lint-disable-next-line hardcoded-color -- QR codes need true black on white to scan
const QR_DARK = "#000000";
// slop-lint-disable-next-line hardcoded-color -- QR codes need true black on white to scan
const QR_LIGHT = "#ffffff";

function JoinPanel({ url, addresses }: { url: string; addresses: string[] }) {
  const [svg, setSvg] = useState<string | null>(null);
  const others = otherLinks(url, addresses);

  useEffect(() => {
    let alive = true;
    QRCode.toString(url, { type: "svg", margin: 4, errorCorrectionLevel: "M", color: { dark: QR_DARK, light: QR_LIGHT } })
      .then((s) => alive && setSvg(s))
      .catch(() => alive && setSvg(null));
    return () => {
      alive = false;
    };
  }, [url]);

  return (
    <div className="join">
      <div className="qr" role="img" aria-label={`QR code for ${url}`}>
        {/* The SVG comes from the qrcode package, built from our own URL. */}
        {svg && <span dangerouslySetInnerHTML={{ __html: svg }} />}
      </div>
      <div className="join-text">
        <p>Players scan this with their phone camera, on the same Wi-Fi as this laptop, then pick their Character.</p>
        <CopyField value={url} label="Join link" />
        {others.length > 0 && (
          <details className="other-links">
            <summary>Phones can't open it?</summary>
            <p className="help">This laptop has more than one address. Try one of these instead:</p>
            {others.map((u) => (
              <CopyField key={u} value={u} label="Other join link" />
            ))}
          </details>
        )}
      </div>
    </div>
  );
}

function otherLinks(url: string, addresses: string[]): string[] {
  try {
    const base = new URL(url);
    return addresses
      .filter((a) => a !== base.hostname)
      .map((a) => {
        const u = new URL(url);
        u.hostname = a;
        return u.toString();
      });
  } catch {
    return [];
  }
}

function CopyField({ value, label }: { value: string; label: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");

  useEffect(() => {
    if (state !== "copied") return;
    const t = window.setTimeout(() => setState("idle"), 2000);
    return () => window.clearTimeout(t);
  }, [state]);

  async function copy() {
    const el = input.current;
    // The Clipboard API only exists on secure pages; a LAN address over plain HTTP isn't one.
    if (window.isSecureContext && navigator.clipboard) {
      try {
        await navigator.clipboard.writeText(value);
        setState("copied");
        return;
      } catch {
        /* fall through */
      }
    }
    if (el) {
      el.focus();
      el.select();
      try {
        if (document.execCommand("copy")) {
          setState("copied");
          return;
        }
      } catch {
        /* fall through */
      }
    }
    setState("failed");
  }

  return (
    <div className="copy-field">
      <div className="row" style={{ gap: 6 }}>
        <input
          ref={input}
          className="input mono"
          readOnly
          value={value}
          aria-label={label}
          onFocus={(e) => e.target.select()}
        />
        <button className="btn" onClick={() => void copy()} aria-live="polite">
          {state === "copied" ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}
          {state === "copied" ? "Copied" : "Copy"}
        </button>
      </div>
      {state === "failed" && (
        <p className="help" role="status">
          This browser won't copy here. Select and copy the link yourself.
        </p>
      )}
    </div>
  );
}
