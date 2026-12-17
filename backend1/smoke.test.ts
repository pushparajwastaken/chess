import { afterAll, afterEach, beforeAll, expect, test } from "bun:test";
import { connect as connectTcp, type Socket } from "node:net";
import {
  CLOSE_RATE_LIMITED,
  CLOSE_REPLACED,
  CLOSE_TOO_LARGE,
  MAX_MESSAGE_BYTES,
  RATE_BURST,
  type ClientMessage,
  type ServerMessage,
} from "./protocol.ts";

const children: Bun.Subprocess[] = [];
const clients: { close(): void }[] = [];

function freePort() {
  const probe = Bun.serve({ port: 0, fetch: () => new Response() });
  const { port } = probe;
  probe.stop(true);
  return port!;
}

async function startServer(args: string[], env: Record<string, string> = {}) {
  const port = freePort();
  const child = Bun.spawn([process.execPath, ...args], {
    cwd: import.meta.dir,
    env: { ...process.env, PORT: String(port), FRONTEND_ORIGIN: "http://allowed.test", ALLOWED_ORIGINS: "", HEARTBEAT_MS: "", ...env },
    stdin: "pipe",
    stdout: "ignore",
    stderr: "inherit",
  });
  children.push(child);
  for (let attempt = 0; attempt < 200; attempt++) {
    if (child.exitCode !== null) throw new Error(`Server exited with ${child.exitCode}`);
    try {
      if ((await fetch(`http://127.0.0.1:${port}/health`)).ok) return { port, child };
    } catch {
      // Not listening yet.
    }
    await Bun.sleep(25);
  }
  throw new Error("Server did not start");
}

class Client {
  private readonly socket: WebSocket;
  private readonly inbox: ServerMessage[] = [];
  private wake: () => void = () => {};
  readonly opened: Promise<void>;
  readonly closed: Promise<number>;

  constructor(port: number) {
    this.socket = new WebSocket(`ws://127.0.0.1:${port}`);
    this.opened = new Promise((resolve) => this.socket.addEventListener("open", () => resolve()));
    this.closed = new Promise((resolve) => this.socket.addEventListener("close", ({ code }) => resolve(code)));
    this.socket.addEventListener("message", ({ data }) => {
      const message: ServerMessage = JSON.parse(String(data));
      // Clock messages accompany most others; clock.test.ts covers them.
      if (message.type === "clock") return;
      this.inbox.push(message);
      this.wake();
    });
    clients.push(this);
  }

  raw(data: string) {
    this.socket.send(data);
  }

  send(message: ClientMessage) {
    this.raw(JSON.stringify(message));
  }

  close() {
    this.socket.close();
  }

  /** The next message, in order. Waits until the test times out. */
  async next(): Promise<ServerMessage> {
    while (this.inbox.length === 0) await new Promise<void>((resolve) => (this.wake = resolve));
    return this.inbox.shift()!;
  }
}

/** A WebSocket client that answers nothing by itself: neither pings nor the closing handshake. */
class RawClient {
  private readonly socket: Socket;
  private received = "";
  readonly closed: Promise<void>;

  constructor(port: number) {
    this.socket = connectTcp(port, "127.0.0.1");
    this.socket.on("data", (data) => (this.received += data.toString("latin1")));
    this.socket.on("error", () => {});
    this.closed = new Promise((resolve) => this.socket.once("close", () => resolve()));
    this.socket.write(
      "GET / HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n" +
        "Sec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n",
    );
    clients.push(this);
  }

  /** Send text frames in a single write, so they arrive together. */
  send(...messages: string[]) {
    const frames = messages.map((message) => {
      const body = Buffer.from(message);
      const length = body.length < 126 ? [0x80 | body.length] : [0x80 | 126, body.length >> 8, body.length & 0xff];
      // The mask is required, and an all-zero one leaves the body as it is.
      return Buffer.concat([Buffer.from([0x81, ...length, 0, 0, 0, 0]), body]);
    });
    this.socket.write(Buffer.concat(frames));
  }

  /** Waits until the test times out. */
  async receives(text: string) {
    while (!this.received.includes(text)) await Bun.sleep(5);
  }

  /** Hang up after everything sent so far has been delivered; close() may discard it. */
  end() {
    this.socket.end();
  }

  close() {
    this.socket.destroy();
  }
}

/** A game in which white is a RawClient. */
async function startGameWithRaw(port: number) {
  const raw = new RawClient(port);
  await raw.receives("101 ");
  raw.send('{"type":"init_game"}', '{"type":"init_game"}');
  await raw.receives("already_seeking");
  const opponent = await connect(port);
  opponent.send({ type: "init_game" });
  expect(await opponent.next()).toMatchObject({ type: "init_game", payload: { color: "black" } });
  return { raw, opponent };
}

async function connect(port: number) {
  const client = new Client(port);
  await client.opened;
  return client;
}

async function startGame(port: number) {
  const white = await connect(port);
  const black = await connect(port);
  white.send({ type: "init_game" });
  // The server's reply proves the first seek is in before the second is sent.
  white.send({ type: "init_game" });
  expect(await white.next()).toMatchObject({ payload: { code: "already_seeking" } });
  black.send({ type: "init_game" });

  const tokens: string[] = [];
  for (const [client, color] of [[white, "white"], [black, "black"]] as const) {
    const start = await client.next();
    if (start.type !== "init_game") throw new Error(`Expected init_game, got ${start.type}`);
    expect(start.payload.color).toBe(color);
    tokens.push(start.payload.token);
  }
  return { white, black, whiteToken: tokens[0]! };
}

let port: number;

beforeAll(async () => {
  ({ port } = await startServer(["run", "index.ts"]));
});

afterEach(() => {
  for (const client of clients.splice(0)) client.close();
});

afterAll(async () => {
  for (const child of children) child.kill();
  await Promise.all(children.map((child) => child.exited));
});

async function expectHealthy() {
  const response = await fetch(`http://127.0.0.1:${port}/health`);
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ ok: true });
}

test("GET /health", expectHealthy);

test("survives null and closes an oversized message with 1009", async () => {
  const client = await connect(port);
  client.raw("null");
  expect(await client.next()).toMatchObject({ type: "error", payload: { code: "bad_message" } });
  client.raw("x".repeat(10_000));
  expect(await client.closed).toBe(CLOSE_TOO_LARGE);
  await expectHealthy();
});

test("measures messages in bytes, not characters", async () => {
  const client = await connect(port);
  client.raw("x".repeat(MAX_MESSAGE_BYTES));
  expect(await client.next()).toMatchObject({ payload: { code: "bad_message" } });
  client.raw("é".repeat(MAX_MESSAGE_BYTES / 2 + 1));
  expect(await client.closed).toBe(CLOSE_TOO_LARGE);
});

test("closes a flooding connection with 1008 and ignores the rest", async () => {
  const client = await connect(port);
  for (let i = 0; i < 500; i++) client.raw("null");
  expect(await client.closed).toBe(CLOSE_RATE_LIMITED);
  let replies = 0;
  while (await Promise.race([client.next().then(() => true), Bun.sleep(50).then(() => false)])) replies++;
  expect(replies).toBeGreaterThanOrEqual(RATE_BURST);
  // A few tokens may refill while the flood is being read.
  expect(replies).toBeLessThan(100);
  await expectHealthy();
});

test("ignores what a connection sends after it was closed for abuse", async () => {
  const { raw, opponent } = await startGameWithRaw(port);
  raw.send("x".repeat(10_000));
  await raw.receives("Message too large");
  raw.send('{"type":"resign"}');
  raw.end();
  // Had the resignation been processed, the result would come first.
  expect(await opponent.next()).toMatchObject({ type: "opponent_status", payload: { connected: false } });
});

test("heartbeat drops a client that never answers pings and keeps one that does", async () => {
  const heartbeatMs = 250;
  const { port } = await startServer(["run", "index.ts"], { HEARTBEAT_MS: String(heartbeatMs) });
  const { raw, opponent } = await startGameWithRaw(port);

  await raw.closed;
  expect(await opponent.next()).toMatchObject({ type: "opponent_status", payload: { connected: false } });

  const outcome = await Promise.race([opponent.closed, Bun.sleep(heartbeatMs * 5).then(() => "still open")]);
  expect(outcome).toBe("still open");
  opponent.send({ type: "ping" });
  expect(await opponent.next()).toEqual({ type: "pong" });
}, 10_000);

test("refuses an origin that is not allowed", async () => {
  const upgrade = (origin: string) =>
    fetch(`http://127.0.0.1:${port}/`, {
      headers: {
        Origin: origin,
        Connection: "Upgrade",
        Upgrade: "websocket",
        "Sec-WebSocket-Version": "13",
        "Sec-WebSocket-Key": "dGhlIHNhbXBsZSBub25jZQ==",
      },
    });
  expect((await upgrade("http://evil.test")).status).toBe(403);
});

test("a game over real sockets: move, drop, resume, take over, resign", async () => {
  const { white, black, whiteToken } = await startGame(port);

  white.send({ type: "move", payload: { move: { from: "e2", to: "e4" } } });
  const played: ServerMessage = { type: "move", payload: { from: "e2", to: "e4" } };
  expect(await white.next()).toEqual(played);
  expect(await black.next()).toEqual(played);

  white.close();
  expect(await black.next()).toEqual({ type: "opponent_status", payload: { connected: false, graceMs: 30_000 } });

  const returned = await connect(port);
  returned.send({ type: "resume", payload: { token: whiteToken } });
  const state: ServerMessage = {
    type: "state",
    payload: { color: "white", moves: [{ from: "e2", to: "e4" }], opponentConnected: true, drawOfferFrom: null },
  };
  expect(await returned.next()).toEqual(state);
  expect(await black.next()).toEqual({ type: "opponent_status", payload: { connected: true } });

  const tab = await connect(port);
  tab.send({ type: "resume", payload: { token: whiteToken } });
  expect(await tab.next()).toEqual(state);
  expect(await returned.closed).toBe(CLOSE_REPLACED);

  // Black's next message being the result shows the takeover was not reported as a disconnect.
  tab.send({ type: "resign" });
  const result: ServerMessage = { type: "game_over", payload: { result: "black", reason: "resign", winner: "black" } };
  expect(await tab.next()).toEqual(result);
  expect(await black.next()).toEqual(result);
});

test("remembering a finished game does not keep the process alive", async () => {
  const child = Bun.spawn(
    [
      process.execPath,
      "-e",
      `import { GameManager } from "./GameManager.ts";
      const manager = new GameManager();
      let results = 0;
      const conn = () => ({ send: (data) => { if (data.includes("game_over")) results++; }, close() {} });
      const white = conn();
      manager.receive(white, '{"type":"init_game"}');
      manager.receive(conn(), '{"type":"init_game"}');
      manager.receive(white, '{"type":"resign"}');
      process.exitCode = results === 2 ? 0 : 1;`,
    ],
    { cwd: import.meta.dir, stdout: "ignore", stderr: "inherit" },
  );
  children.push(child);
  // Otherwise the process would stay up for FINISHED_MS and the test would time out.
  expect(await child.exited).toBe(0);
});

test("SIGTERM closes open sockets and exits, even with a grace period running", async () => {
  // Windows cannot deliver SIGTERM to a child, so the child raises the event on itself.
  const { port, child } = await startServer([
    "-e",
    'import "./index.ts"; process.stdin.once("data", () => process.emit("SIGTERM"));',
  ]);
  const { white, black } = await startGame(port);
  white.close();
  expect(await black.next()).toMatchObject({ type: "opponent_status" });

  const stdin = child.stdin as Bun.FileSink;
  stdin.write("stop\n");
  stdin.flush();
  expect(await black.closed).toBe(1001);
  expect(await child.exited).toBe(0);
}, 10_000);
