import { WS_PATH, type FromPlayer, type ToPlayer } from "../shared/net";
import { deviceId } from "./device";

/**
 * WebSocket link to the laptop server with automatic reconnect.
 *
 * The URL is `ws(s)://<page host>/ws?role=player&device=<id>`. For testing against a separate
 * server, `?ws=ws://host:port/ws` on the page URL overrides the base address.
 */
export function socketUrl(): string {
  const params = new URLSearchParams(location.search);
  const override = params.get("ws");
  let base: string;
  if (override && /^wss?:\/\//.test(override)) {
    base = override;
  } else {
    const proto = location.protocol === "https:" ? "wss:" : "ws:";
    base = `${proto}//${location.host}${WS_PATH}`;
  }
  const url = new URL(base);
  url.searchParams.set("role", "player");
  url.searchParams.set("device", deviceId());
  return url.toString();
}

const MIN_DELAY = 400;
const MAX_DELAY = 8000;

export class PlayerSocket {
  private ws: WebSocket | null = null;
  private attempt = 0;
  private timer = 0;
  open = false;

  constructor(
    private url: string,
    private onMessage: (msg: ToPlayer) => void,
    private onState: (open: boolean) => void,
  ) {
    // Phones suspend pages; reconnect straight away when the page comes back or the network returns.
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") this.kick();
    });
    window.addEventListener("online", () => this.kick());
    window.addEventListener("pageshow", () => this.kick());
  }

  start(): void {
    this.connect();
  }

  send(msg: FromPlayer): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    this.ws.send(JSON.stringify(msg));
    return true;
  }

  /** Reconnect now if the socket is down (skipping the backoff wait). */
  private kick(): void {
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) return;
    clearTimeout(this.timer);
    this.attempt = 0;
    this.connect();
  }

  private connect(): void {
    clearTimeout(this.timer);
    let ws: WebSocket;
    try {
      ws = new WebSocket(this.url);
    } catch {
      this.scheduleReconnect();
      return;
    }
    this.ws = ws;
    ws.onopen = () => {
      if (this.ws !== ws) return;
      this.attempt = 0;
      this.open = true;
      this.onState(true);
      this.send({ type: "hello" });
    };
    ws.onmessage = (e) => {
      if (this.ws !== ws || typeof e.data !== "string") return;
      let msg: ToPlayer;
      try {
        msg = JSON.parse(e.data) as ToPlayer;
      } catch {
        return;
      }
      this.onMessage(msg);
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      if (this.open) {
        this.open = false;
        this.onState(false);
      }
      this.scheduleReconnect();
    };
    ws.onerror = () => {
      // onclose follows and handles the retry.
    };
  }

  private scheduleReconnect(): void {
    clearTimeout(this.timer);
    const base = Math.min(MAX_DELAY, MIN_DELAY * 2 ** this.attempt);
    this.attempt++;
    const delay = base * (0.75 + Math.random() * 0.5);
    this.timer = window.setTimeout(() => this.connect(), delay);
  }
}
