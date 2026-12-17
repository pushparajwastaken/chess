import { CLOSE_REPLACED, parseServerMessage, type ClientMessage, type ServerMessage } from "./protocol";

/**
 * Connection status of the single WebSocket the app uses.
 *  - unconfigured: NEXT_PUBLIC_WS_URL missing/invalid at build time
 *  - connecting:   first attempt (or a manual reconnect) in progress
 *  - open:         ready
 *  - reconnecting: dropped unexpectedly; retrying with backoff
 *  - offline:      gave up after several attempts; user can retry
 *  - replaced:     another tab took over this game; never retried automatically,
 *                  or the two tabs would keep taking the game from each other
 */
export type ConnectionStatus = "unconfigured" | "connecting" | "open" | "reconnecting" | "offline" | "replaced";

export type Socket = Pick<WebSocket, "readyState" | "onopen" | "onmessage" | "onclose" | "send" | "close">;

export interface Clock {
  now(): number;
  /** Run `fn` after `ms`. Returns a function that cancels it. */
  after(ms: number, fn: () => void): () => void;
}

export const browserClock: Clock = {
  now: () => Date.now(),
  after: (ms, fn) => {
    const timer = setTimeout(fn, ms);
    return () => clearTimeout(timer);
  },
};

const OPEN = 1;
const MAX_RETRIES = 5;
const MAX_DELAY_MS = 10_000;
/** Browsers can take minutes to give up on a host that never answers. */
const CONNECT_TIMEOUT_MS = 10_000;
/** A connection must last this long before the retry count resets, so one that opens and drops at once still runs out of retries. */
const STABLE_AFTER_MS = 5_000;
const PING_EVERY_MS = 15_000;
const PONG_TIMEOUT_MS = 5_000;
/** Background tabs run timers up to a second late; anything beyond this means the page was throttled or asleep. */
const LATE_MS = 2_000;

export interface ConnectionOptions {
  url: string;
  createSocket?: (url: string) => Socket;
  clock?: Clock;
  onStatus: (status: ConnectionStatus) => void;
  onOpen: () => void;
  onMessage: (message: ServerMessage) => void;
  /** Every unexpected drop or failed attempt, but not reconnect() or stop(). */
  onDrop: () => void;
}

export interface GameConnection {
  start(): void;
  stop(): void;
  /** Replace the current socket with a fresh one and start the retries over. */
  reconnect(): void;
  /** False when there is no open socket. */
  send(message: ClientMessage): boolean;
  /** Find out now whether the link still works, e.g. when the page becomes visible. */
  check(): void;
}

type Timer = "connect" | "stable" | "retry" | "ping" | "pong";

/** Keeps one WebSocket open: retries with backoff and notices links that died silently. */
export function createGameConnection({
  url,
  createSocket = (address) => new WebSocket(address),
  clock = browserClock,
  onStatus,
  onOpen,
  onMessage,
  onDrop,
}: ConnectionOptions): GameConnection {
  let socket: Socket | null = null;
  let retries = 0;
  /** When the unanswered ping was sent, if there is one. */
  let pingedAt: number | null = null;
  const timers = new Map<Timer, () => void>();

  function cancel(name: Timer) {
    timers.get(name)?.();
    timers.delete(name);
  }

  function schedule(name: Timer, ms: number, fn: () => void) {
    cancel(name);
    timers.set(
      name,
      clock.after(ms, () => {
        timers.delete(name);
        fn();
      }),
    );
  }

  /** Let go of the socket first, so that nothing it does from here on is listened to. */
  function release() {
    for (const name of [...timers.keys()]) cancel(name);
    pingedAt = null;
    const old = socket;
    socket = null;
    old?.close();
  }

  function open() {
    const ws = createSocket(url);
    socket = ws;
    schedule("connect", CONNECT_TIMEOUT_MS, () => drop());

    ws.onopen = () => {
      if (socket !== ws) return;
      cancel("connect");
      schedule("stable", STABLE_AFTER_MS, () => {
        retries = 0;
      });
      schedule("ping", PING_EVERY_MS, ping);
      onStatus("open");
      onOpen();
    };
    ws.onmessage = (event) => {
      if (socket !== ws) return;
      if (pingedAt !== null) {
        pingedAt = null;
        cancel("pong");
        schedule("ping", PING_EVERY_MS, ping);
      }
      const message = parseServerMessage(event.data);
      if (message && message.type !== "pong") onMessage(message);
    };
    ws.onclose = (event) => {
      if (socket === ws) drop(event.code);
    };
  }

  function drop(code?: number) {
    release();
    onDrop();
    if (code === CLOSE_REPLACED) {
      onStatus("replaced");
      return;
    }
    if (retries >= MAX_RETRIES) {
      onStatus("offline");
      return;
    }
    const delay = Math.min(1000 * 2 ** retries, MAX_DELAY_MS);
    retries += 1;
    onStatus("reconnecting");
    schedule("retry", delay, open);
  }

  function ping() {
    if (!send({ type: "ping" })) return;
    const sentAt = clock.now();
    pingedAt = sentAt;
    cancel("ping");
    schedule("pong", PONG_TIMEOUT_MS, () => {
      // After a pause the answer may be waiting behind this timer, so ask again.
      if (clock.now() - sentAt > PONG_TIMEOUT_MS + LATE_MS) ping();
      else drop();
    });
  }

  function send(message: ClientMessage): boolean {
    if (!socket || socket.readyState !== OPEN) return false;
    socket.send(JSON.stringify(message));
    return true;
  }

  function reconnect() {
    release();
    retries = 0;
    onStatus("connecting");
    open();
  }

  return {
    start: reconnect,
    stop: release,
    reconnect,
    send,
    check() {
      // A ping already under way keeps its deadline, unless the page slept through it.
      if (pingedAt === null || clock.now() - pingedAt > PONG_TIMEOUT_MS) ping();
    },
  };
}
