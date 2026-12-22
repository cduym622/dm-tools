import type { FromPlayer, LobbyCharacter, PlayerScene, ToPlayer } from "../shared/net";
import { ImageStore } from "./images";
import { PlayView, type PlayCharacter } from "./playView";
import { PlayerSocket, socketUrl } from "./socket";

/** Everything the Player Device UI shows. The map itself lives in PlayView. */
export interface PlayerState {
  /** Socket to the laptop is open. */
  online: boolean;
  /** Whether the DM Window is connected; null until the server says. */
  dm: boolean | null;
  lobby: LobbyCharacter[];
  /** undefined until the DM has answered hello. */
  you: PlayCharacter | null | undefined;
  /** Why the Player is back at the Character list, shown once above it. */
  notice: string | null;
  /** Character id this device just asked to claim. */
  claiming: string | null;
  canMove: boolean;
  /** undefined until the first scene arrives. */
  scene: PlayerScene | null | undefined;
  toast: { text: string; id: number } | null;
}

type Listener = () => void;

class Store {
  state: PlayerState = {
    online: false,
    dm: null,
    lobby: [],
    you: undefined,
    notice: null,
    claiming: null,
    canMove: true,
    scene: undefined,
    toast: null,
  };
  private listeners = new Set<Listener>();
  private toastTimer = 0;
  private toastId = 0;

  readonly socket: PlayerSocket;
  readonly images: ImageStore;
  readonly view: PlayView;

  constructor() {
    this.socket = new PlayerSocket(
      socketUrl(),
      (msg) => this.receive(msg),
      (open) => this.onSocket(open),
    );
    const send = (msg: FromPlayer) => this.socket.send(msg);
    this.images = new ImageStore(send);
    this.view = new PlayView(document.getElementById("stage")!, send, this.images);
    this.view.onToast = (text) => this.toast(text);
  }

  subscribe = (fn: Listener): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  get = (): PlayerState => this.state;

  private set(patch: Partial<PlayerState>): void {
    this.state = { ...this.state, ...patch };
    for (const fn of this.listeners) fn();
  }

  start(): void {
    this.socket.start();
    void this.view.init();
  }

  claim(id: string): void {
    if (!this.socket.send({ type: "claim", characterId: id })) {
      this.toast("Not connected. Reconnecting…");
      return;
    }
    this.set({ claiming: id, notice: null });
  }

  toast(text: string): void {
    clearTimeout(this.toastTimer);
    this.set({ toast: { text, id: ++this.toastId } });
    this.toastTimer = window.setTimeout(() => this.set({ toast: null }), 2800);
  }

  private onSocket(open: boolean): void {
    this.view.setOnline(open);
    if (open) {
      // hello was just sent; re-ask for anything still missing from before the drop.
      this.images.resendPending();
      this.set({ online: true });
    } else {
      this.set({ online: false, claiming: null });
    }
  }

  private receive(msg: ToPlayer): void {
    switch (msg.type) {
      case "dm-status": {
        const was = this.state.dm;
        this.set({ dm: msg.connected });
        // A DM Window that (re)joins may not know this device yet: say hello again.
        if (msg.connected && was === false) {
          this.socket.send({ type: "hello" });
          this.images.resendPending();
        }
        break;
      }
      case "lobby":
        this.set({ lobby: msg.characters });
        break;
      case "you": {
        const prev = this.state.you;
        const c = msg.character;
        this.view.setCharacter(c);
        let notice = this.state.notice;
        if (c) {
          notice = null;
        } else if (msg.reason === "taken") {
          const name = this.state.lobby.find((l) => l.id === this.state.claiming)?.name;
          notice = `${name ?? "That Character"} was just taken. Pick another.`;
        } else if (msg.reason === "released") {
          notice = "The DM released your Character. Pick one to keep playing.";
        } else if (msg.reason === "removed") {
          notice = `The DM removed ${prev?.name ?? "your Character"} from the Party. Pick another to keep playing.`;
        }
        if (c?.id !== prev?.id) clearTimeout(this.toastTimer);
        this.set({ you: c, notice, claiming: null, ...(c?.id !== prev?.id ? { toast: null } : {}) });
        break;
      }
      case "can-move":
        this.view.setCanMove(msg.on);
        this.set({ canMove: msg.on });
        break;
      case "scene":
        this.view.setScene(msg.scene);
        this.set({ scene: msg.scene });
        break;
      case "fog":
        this.view.applyFog(msg);
        break;
      case "image":
        void this.images.receive(msg.id, msg.dataUrl);
        break;
      case "move-result":
        this.view.moveResult(msg);
        break;
    }
  }
}

export const store = new Store();
