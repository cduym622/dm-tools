// @vitest-environment node
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { JOIN_INFO_PATH, WS_PATH, type JoinInfo } from "../src/shared/net";
import { attachRelay, joinInfo, joinInfoMiddleware, lanAddresses, type Relay } from "./relay";

/** A ws client that queues incoming JSON so tests can await the next message. */
class Client {
  readonly ws: WebSocket;
  private queue: unknown[] = [];
  private waiters: ((m: unknown) => void)[] = [];
  closed: Promise<number>;

  constructor(url: string) {
    this.ws = new WebSocket(url);
    this.ws.on("message", (data) => {
      const m = JSON.parse(String(data));
      const w = this.waiters.shift();
      if (w) w(m);
      else this.queue.push(m);
    });
    this.closed = new Promise((resolve) => this.ws.on("close", (code) => resolve(code)));
  }

  open(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.ws.once("open", () => resolve());
      this.ws.once("error", reject);
    });
  }

  next(timeoutMs = 1000): Promise<any> {
    const queued = this.queue.shift();
    if (queued !== undefined) return Promise.resolve(queued);
    return new Promise((resolve, reject) => {
      const waiter = (m: unknown) => {
        clearTimeout(t);
        resolve(m);
      };
      const t = setTimeout(() => {
        this.waiters = this.waiters.filter((w) => w !== waiter);
        reject(new Error("timed out waiting for a message"));
      }, timeoutMs);
      this.waiters.push(waiter);
    });
  }

  /** Resolves true if nothing arrives within the window. */
  async quiet(ms = 150): Promise<boolean> {
    try {
      await this.next(ms);
      return false;
    } catch {
      return true;
    }
  }

  send(v: unknown): void {
    this.ws.send(typeof v === "string" ? v : JSON.stringify(v));
  }
}

let server: Server;
let relay: Relay;
let base: string;
const clients: Client[] = [];

async function connect(query: string): Promise<Client> {
  const c = new Client(`ws://${base}${WS_PATH}?${query}`);
  clients.push(c);
  await c.open();
  return c;
}

beforeEach(async () => {
  server = createServer((req, res) => joinInfoMiddleware(req, res, () => {
    res.statusCode = 404;
    res.end();
  }));
  relay = attachRelay(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  for (const c of clients.splice(0)) c.ws.terminate();
  relay.close();
  await new Promise((resolve) => server.close(resolve));
});

describe("relay", () => {
  it("routes DM envelopes and player messages, and reports devices", async () => {
    const a = await connect("role=player&device=phone-a");
    expect(await a.next()).toEqual({ type: "dm-status", connected: false });

    const dm = await connect("role=dm");
    expect(await dm.next()).toEqual({ type: "devices", deviceIds: ["phone-a"] });
    expect(await a.next()).toEqual({ type: "dm-status", connected: true });

    const b = await connect("role=player&device=phone-b");
    expect(await b.next()).toEqual({ type: "dm-status", connected: true });
    expect(await dm.next()).toEqual({ type: "device", deviceId: "phone-b", connected: true });

    // DM → one device
    dm.send({ to: "phone-b", msg: { type: "can-move", on: false } });
    expect(await b.next()).toEqual({ type: "can-move", on: false });
    expect(await a.quiet()).toBe(true);

    // DM → everyone
    dm.send({ to: "*", msg: { type: "lobby", characters: [] } });
    expect(await a.next()).toEqual({ type: "lobby", characters: [] });
    expect(await b.next()).toEqual({ type: "lobby", characters: [] });

    // Player → DM, tagged with the device
    a.send({ type: "move", seq: 3, col: 4, row: 5 });
    expect(await dm.next()).toEqual({ type: "from", deviceId: "phone-a", msg: { type: "move", seq: 3, col: 4, row: 5 } });

    // Malformed frames are ignored
    a.send("not json");
    a.send({ type: "move", seq: "x", col: 1, row: 1 });
    a.send({ type: "steal-everything" });
    dm.send({ msg: { type: "lobby" } });
    expect(await dm.quiet()).toBe(true);
    expect(await a.quiet()).toBe(true);

    // Device leaving
    b.ws.close();
    expect(await dm.next()).toEqual({ type: "device", deviceId: "phone-b", connected: false });

    // DM leaving
    dm.ws.close();
    expect(await a.next()).toEqual({ type: "dm-status", connected: false });
  });

  it("replaces an older player connection with the same deviceId", async () => {
    const dm = await connect("role=dm");
    expect(await dm.next()).toEqual({ type: "devices", deviceIds: [] });

    const first = await connect("role=player&device=phone-a");
    await first.next();
    expect(await dm.next()).toEqual({ type: "device", deviceId: "phone-a", connected: true });

    const second = await connect("role=player&device=phone-a");
    await second.next();
    expect(await first.closed).toBe(4000);
    expect(await dm.next()).toEqual({ type: "device", deviceId: "phone-a", connected: true });
    // The replaced socket closing must not report the device as gone.
    expect(await dm.quiet()).toBe(true);

    dm.send({ to: "phone-a", msg: { type: "can-move", on: true } });
    expect(await second.next()).toEqual({ type: "can-move", on: true });
  });

  it("replaces an older DM connection without telling players the DM left", async () => {
    const a = await connect("role=player&device=phone-a");
    await a.next();
    const dm1 = await connect("role=dm");
    await dm1.next();
    expect(await a.next()).toEqual({ type: "dm-status", connected: true });

    const dm2 = await connect("role=dm");
    expect(await dm2.next()).toEqual({ type: "devices", deviceIds: ["phone-a"] });
    expect(await dm1.closed).toBe(4000);
    expect(await a.quiet()).toBe(true);

    a.send({ type: "hello" });
    expect(await dm2.next()).toEqual({ type: "from", deviceId: "phone-a", msg: { type: "hello" } });
  });

  it("refuses bad roles and device ids, and leaves other upgrade paths alone", async () => {
    await expect(connect("role=player")).rejects.toThrow();
    await expect(connect("role=player&device=bad id!")).rejects.toThrow();
    await expect(connect("role=admin")).rejects.toThrow();
    let otherUpgrade = false;
    server.on("upgrade", (req, socket) => {
      if (req.url === "/other") {
        otherUpgrade = true;
        socket.destroy();
      }
    });
    const other = new WebSocket(`ws://${base}/other`);
    await new Promise((resolve) => other.on("error", resolve).on("close", resolve));
    expect(otherUpgrade).toBe(true);
  });

  it("drops oversized player frames", async () => {
    const dm = await connect("role=dm");
    await dm.next();
    const a = await connect("role=player&device=phone-a");
    await a.next();
    await dm.next();
    a.send({ type: "need-image", id: "x".repeat(100_000) });
    expect(await a.closed).toBe(1009); // Message Too Big
    expect(await dm.next()).toEqual({ type: "device", deviceId: "phone-a", connected: false });
  });
});

describe("join info", () => {
  it("serves JoinInfo JSON", async () => {
    const res = await fetch(`http://${base}${JOIN_INFO_PATH}`);
    expect(res.headers.get("content-type")).toContain("application/json");
    const info = (await res.json()) as JoinInfo;
    expect(Array.isArray(info.addresses)).toBe(true);
    expect(info.url).toMatch(/^http:\/\/[^/]+\/player\.html$/);
    const port = (server.address() as AddressInfo).port;
    expect(info.url).toContain(`:${port}/`);
  });

  it("prefers private Wi-Fi addresses and falls back to the Host header", () => {
    const iface = (address: string, internal = false) =>
      ({ address, family: "IPv4", internal, netmask: "", mac: "", cidr: null }) as const;
    const addrs = lanAddresses({
      lo0: [iface("127.0.0.1", true)],
      utun3: [iface("10.8.0.2")],
      bridge0: [iface("192.168.64.1")],
      en9: [iface("169.254.3.4")],
      en0: [iface("192.168.1.20")],
      en5: [iface("8.8.4.4")],
    });
    expect(addrs[0]).toBe("192.168.1.20");
    expect(addrs).not.toContain("127.0.0.1");
    expect(addrs.slice(-2)).toEqual(["8.8.4.4", "169.254.3.4"]);
    expect(joinInfo(5173, "laptop.local:5173", []).url).toBe("http://laptop.local:5173/player.html");
    expect(joinInfo(5173, "x", ["10.0.0.5"]).url).toBe("http://10.0.0.5:5173/player.html");
  });
});
