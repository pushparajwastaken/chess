import { describe, expect, test } from "bun:test";
import { createGameConnection, type ConnectionStatus } from "./gameConnection";
import type { ServerMessage } from "./protocol";
import { FakeClock, fakeNetwork } from "./testSocket";

function setup() {
  const clock = new FakeClock();
  const net = fakeNetwork();
  const statuses: ConnectionStatus[] = [];
  const messages: ServerMessage[] = [];
  const seen = { opens: 0, drops: 0 };
  const connection = createGameConnection({
    url: "ws://test",
    createSocket: net.createSocket,
    clock,
    onStatus: (s) => statuses.push(s),
    onOpen: () => void (seen.opens += 1),
    onMessage: (m) => messages.push(m),
    onDrop: () => void (seen.drops += 1),
  });
  connection.start();
  return { clock, net, statuses, messages, seen, connection, status: () => statuses[statuses.length - 1] };
}

function opened() {
  const t = setup();
  t.net.latest.serverOpens();
  return t;
}

const pings = (socket: { sentTypes(): string[] }) => socket.sentTypes().filter((type) => type === "ping").length;

describe("connecting and retrying", () => {
  test("opens once and passes messages on", () => {
    const t = opened();
    t.net.latest.serverSends({ type: "move", payload: { from: "e2", to: "e4" } });
    t.net.latest.onmessage?.({ data: "{" });
    expect(t.status()).toBe("open");
    expect(t.seen).toEqual({ opens: 1, drops: 0 });
    expect(t.messages).toEqual([{ type: "move", payload: { from: "e2", to: "e4" } }]);
  });

  test("retries with growing delays, then gives up", () => {
    const t = setup();
    for (const delay of [1000, 2000, 4000, 8000, 10_000]) {
      const before = t.net.sockets.length;
      t.net.latest.serverCloses();
      expect(t.status()).toBe("reconnecting");
      t.clock.advance(delay - 1);
      expect(t.net.sockets).toHaveLength(before);
      t.clock.advance(1);
      expect(t.net.sockets).toHaveLength(before + 1);
    }
    t.net.latest.serverCloses();
    expect(t.status()).toBe("offline");
    t.clock.advance(600_000);
    expect(t.net.sockets).toHaveLength(6);
    expect(t.clock.pending).toBe(0);
  });

  test("a connection that opens and drops at once still runs out of retries", () => {
    const t = setup();
    for (let i = 0; i < 6; i++) {
      t.net.latest.serverOpens();
      t.net.latest.serverCloses();
      t.clock.advance(10_000);
      if (t.status() === "offline") break;
    }
    expect(t.status()).toBe("offline");
  });

  test("a connection that lasted starts the delays over", () => {
    const t = setup();
    t.net.latest.serverCloses();
    t.clock.advance(1000);
    t.net.latest.serverOpens();
    t.clock.advance(5000);
    t.net.latest.serverCloses();
    t.clock.advance(1000);
    expect(t.net.sockets).toHaveLength(3);
  });

  test("an attempt that never answers is dropped after 10 s", () => {
    const t = setup();
    t.clock.advance(9_999);
    expect(t.seen.drops).toBe(0);
    t.clock.advance(1);
    expect(t.status()).toBe("reconnecting");
    expect(t.net.sockets[0].closeCalls).toBe(1);
  });

  test("never reconnects by itself after 4001", () => {
    const t = opened();
    t.net.latest.serverCloses(4001);
    expect(t.status()).toBe("replaced");
    expect(t.seen.drops).toBe(1);
    t.clock.advance(600_000);
    t.connection.check();
    expect(t.net.sockets).toHaveLength(1);

    t.connection.reconnect();
    expect(t.net.sockets).toHaveLength(2);
    expect(t.status()).toBe("connecting");
  });
});

describe("intentional reconnect and stop", () => {
  test("reconnect replaces the socket without reporting a drop", () => {
    const t = opened();
    const old = t.net.latest;
    t.connection.reconnect();
    expect(old.closeCalls).toBe(1);
    expect(t.net.sockets).toHaveLength(2);
    expect(t.seen.drops).toBe(0);
    expect(t.status()).toBe("connecting");
  });

  test("late events from the old socket are ignored", () => {
    const t = opened();
    const old = t.net.latest;
    t.connection.reconnect();
    old.serverSends({ type: "draw_declined" });
    old.serverCloses(4001);
    old.serverOpens();
    expect(t.messages).toEqual([]);
    expect(t.seen).toEqual({ opens: 1, drops: 0 });
    expect(t.status()).toBe("connecting");
  });

  test("reconnect during a retry delay does not leave a second attempt behind", () => {
    const t = setup();
    t.net.latest.serverCloses();
    t.connection.reconnect();
    t.net.latest.serverOpens();
    t.clock.advance(14_000);
    expect(t.net.sockets).toHaveLength(2);
  });

  test("stop closes the socket and leaves no timers; start works again", () => {
    const t = opened();
    t.connection.stop();
    expect(t.net.latest.closeCalls).toBe(1);
    expect(t.clock.pending).toBe(0);
    expect(t.connection.send({ type: "resign" })).toBe(false);
    t.connection.start();
    t.net.latest.serverOpens();
    expect(t.seen).toEqual({ opens: 2, drops: 0 });
  });

  test("send reports whether the message could be sent", () => {
    const t = setup();
    expect(t.connection.send({ type: "init_game" })).toBe(false);
    t.net.latest.serverOpens();
    expect(t.connection.send({ type: "init_game" })).toBe(true);
    expect(t.net.latest.sentTypes()).toEqual(["init_game"]);
  });
});

describe("liveness", () => {
  test("pings every 15 s and stays open while answered", () => {
    const t = opened();
    for (let i = 1; i <= 4; i++) {
      t.clock.advance(15_000);
      expect(pings(t.net.latest)).toBe(i);
      t.net.latest.serverSends({ type: "pong" });
    }
    expect(t.status()).toBe("open");
    expect(t.messages).toEqual([]);
  });

  test("a silent link is dropped after 5 s and retried, without waiting for a close event", () => {
    const t = opened();
    const dead = t.net.latest;
    t.clock.advance(15_000);
    t.clock.advance(4_999);
    expect(t.status()).toBe("open");
    t.clock.advance(1);
    expect(t.status()).toBe("reconnecting");
    expect(t.seen.drops).toBe(1);
    expect(dead.closeCalls).toBe(1);
    dead.serverCloses();
    expect(t.seen.drops).toBe(1);
    t.clock.advance(1000);
    expect(t.net.sockets).toHaveLength(2);
  });

  test("any frame counts as an answer, even an unreadable one", () => {
    const t = opened();
    t.clock.advance(15_000);
    t.net.latest.onmessage?.({ data: "{" });
    t.clock.advance(10_000);
    expect(t.status()).toBe("open");
  });

  test("a late timer asks again instead of dropping", () => {
    const t = opened();
    t.clock.advance(15_000);
    t.clock.freeze(60_000);
    t.clock.advance(0);
    expect(t.status()).toBe("open");
    expect(pings(t.net.latest)).toBe(2);
    t.net.latest.serverSends({ type: "pong" });
    t.clock.advance(10_000);
    expect(t.status()).toBe("open");
  });

  test("a link that died during the freeze is still found", () => {
    const t = opened();
    t.clock.advance(15_000);
    t.clock.freeze(60_000);
    t.clock.advance(5_000);
    expect(t.status()).toBe("reconnecting");
  });

  test("check pings at once, and repeated checks do not postpone the verdict", () => {
    const t = opened();
    t.connection.check();
    expect(pings(t.net.latest)).toBe(1);
    t.clock.advance(3_000);
    t.connection.check();
    expect(pings(t.net.latest)).toBe(1);
    t.clock.advance(2_000);
    expect(t.status()).toBe("reconnecting");
  });

  test("check does nothing while connecting", () => {
    const t = setup();
    t.connection.check();
    expect(t.net.latest.sent).toEqual([]);
  });
});
