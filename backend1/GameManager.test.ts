import { afterEach, beforeEach, describe, expect, jest, test } from "bun:test";
import { GameManager } from "./GameManager.ts";
import { CLOSE_REPLACED, FINISHED_MS, GRACE_MS, type ClientMessage } from "./protocol.ts";
import { FakeConn } from "./testConn.ts";

let manager: GameManager;

beforeEach(() => {
  jest.useFakeTimers();
  manager = new GameManager();
});

afterEach(() => {
  jest.clearAllTimers();
  jest.useRealTimers();
});

const send = (conn: FakeConn, message: ClientMessage) => manager.receive(conn, JSON.stringify(message));
const seek = (conn: FakeConn) => send(conn, { type: "init_game" });
const resume = (conn: FakeConn, token: string) => send(conn, { type: "resume", payload: { token } });
const move = (conn: FakeConn, from: string, to: string) =>
  send(conn, { type: "move", payload: { move: { from, to } } });
const tokenOf = (conn: FakeConn) => conn.payloads("init_game").at(-1)!.token;

function startGame(white = new FakeConn(), black = new FakeConn()) {
  seek(white);
  seek(black);
  const tokens = { white: tokenOf(white), black: tokenOf(black) };
  white.clear();
  black.clear();
  return { white, black, tokens };
}

/** The game's own clock is running, and no grace period. */
const expectOnlyClockTimer = () => expect(jest.getTimerCount()).toBe(1);

/** Only the timer that forgets a finished game is left, and it leaves nothing behind. */
function expectOnlyReleaseTimer() {
  expect(jest.getTimerCount()).toBe(1);
  jest.advanceTimersByTime(FINISHED_MS);
  expect(jest.getTimerCount()).toBe(0);
}

/** True if the token no longer opens a game. */
function isGone(token: string) {
  const probe = new FakeConn();
  resume(probe, token);
  return probe.errors().includes("resume_failed");
}

describe("bad input", () => {
  test.each([
    "null",
    "[]",
    "42",
    "{",
    '{"type":"move"}',
    '{"type":"move","payload":{}}',
    '{"type":"move","payload":{"move":null}}',
    '{"type":"move","payload":{"move":"--"}}',
    '{"type":"move","payload":{"move":"e4"}}',
    '{"type":"move","payload":{"move":{"from":"e2","to":"e9"}}}',
    '{"type":"move","payload":{"move":{"from":"e7","to":"e8","promotion":"k"}}}',
  ])("answers %s with bad_message and leaves the game alone", (raw) => {
    const { white, black } = startGame();
    manager.receive(white, raw);
    expect(white.errors()).toEqual(["bad_message"]);
    expect(black.messages).toEqual([]);
    move(white, "e2", "e4");
    expect(black.payloads("move")).toHaveLength(1);
  });

  test("10 000 random JSON values never throw", () => {
    // Seeded, so a failure can be reproduced.
    let seed = 20261216;
    const random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 2 ** 32;
    };
    const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)]!;
    const scalars = [
      null, true, false, 0, -1, 1e308, "", "e2", "e4", "e7", "e5", "q", "k", "--", "e4\n", "💥",
      "init_game", "cancel_seek", "resign", "offer_draw", "accept_draw", "decline_draw", "move", "resume", "ping",
      "create_invite", "join_invite",
    ] as const;
    const keys = ["type", "payload", "move", "from", "to", "promotion", "token", "toString", "__proto__"] as const;
    const value = (depth: number): unknown => {
      const roll = random();
      if (depth === 0 || roll < 0.4) return pick(scalars);
      const size = Math.floor(random() * 4);
      if (roll < 0.5) return Array.from({ length: size }, () => value(depth - 1));
      return Object.fromEntries(Array.from({ length: size + 1 }, () => [pick(keys), value(depth - 1)]));
    };
    const types = scalars.slice(-11);
    const squares = ["e2", "e4", "e7", "e5", "d1", "h5", "a9", null] as const;

    const conns = Array.from({ length: 4 }, () => new FakeConn());
    let rejected = 0;
    for (let i = 0; i < 10_000; i++) {
      const roll = random();
      // Purely random values are nearly all rejected, so mix in near-valid ones to reach the game code.
      const message =
        roll < 0.5
          ? value(4)
          : roll < 0.75
            ? { type: pick(types), payload: value(3) }
            : { type: "move", payload: { move: { from: pick(squares), to: pick(squares) } } };
      const conn = pick(conns);
      conn.clear();
      expect(() => manager.receive(conn, JSON.stringify(message))).not.toThrow();
      if (conn.errors().includes("bad_message")) rejected++;
    }
    expect(rejected).toBeGreaterThan(1_000);
    expect(rejected).toBeLessThan(10_000);
  });

  test.each(["move", "resign", "offer_draw", "accept_draw", "decline_draw"] as const)(
    "%s without a game gets no_game",
    (type) => {
      const conn = new FakeConn();
      if (type === "move") move(conn, "e2", "e4");
      else if (type === "accept_draw" || type === "decline_draw") send(conn, { type, payload: { ply: 0 } });
      else send(conn, { type });
      expect(conn.errors()).toEqual(["no_game"]);
    },
  );
});

describe("matchmaking", () => {
  test("pairs two seekers, the first with white", () => {
    const a = new FakeConn();
    const b = new FakeConn();
    seek(a);
    expect(a.messages).toEqual([]);
    seek(b);
    expect(a.payloads("init_game")[0]?.color).toBe("white");
    expect(b.payloads("init_game")[0]?.color).toBe("black");
  });

  test("seeking twice does not match a player with themselves", () => {
    const conn = new FakeConn();
    seek(conn);
    seek(conn);
    expect(conn.errors()).toEqual(["already_seeking"]);
    expect(conn.messages).toHaveLength(1);
    const other = new FakeConn();
    seek(other);
    expect(conn.payloads("init_game")).toHaveLength(1);
  });

  test("seeking while playing is refused", () => {
    const { white } = startGame();
    seek(white);
    expect(white.errors()).toEqual(["already_playing"]);
    const next = new FakeConn();
    seek(next);
    expect(next.messages).toEqual([]);
  });

  test("a cancelled seek is not matched", () => {
    const a = new FakeConn();
    const b = new FakeConn();
    const c = new FakeConn();
    seek(a);
    send(a, { type: "cancel_seek" });
    seek(b);
    expect(a.messages).toEqual([]);
    expect(b.messages).toEqual([]);
    seek(c);
    expect(b.payloads("init_game")).toHaveLength(1);
  });

  test("cancelling does not remove someone else's seek", () => {
    const a = new FakeConn();
    const b = new FakeConn();
    seek(a);
    send(b, { type: "cancel_seek" });
    seek(b);
    expect(a.payloads("init_game")).toHaveLength(1);
  });

  test("a seeker who disconnects is not matched", () => {
    const a = new FakeConn();
    const b = new FakeConn();
    seek(a);
    manager.disconnect(a);
    seek(b);
    expect(a.messages).toEqual([]);
    expect(b.messages).toEqual([]);
  });

  test("the same connections can play two games in a row", () => {
    const first = startGame();
    send(first.white, { type: "resign" });
    const second = startGame(first.black, first.white);
    expect(second.tokens.white).not.toBe(first.tokens.black);
    move(second.white, "e2", "e4");
    expect(second.black.payloads("move")).toEqual([{ from: "e2", to: "e4" }]);
  });

  test("games do not affect each other", () => {
    const one = startGame();
    const two = startGame();
    move(one.white, "e2", "e4");
    send(one.black, { type: "resign" });
    expect(two.white.messages).toEqual([]);
    expect(two.black.messages).toEqual([]);
    move(two.white, "d2", "d4");
    expect(two.black.payloads("move")).toHaveLength(1);
  });
});

describe("one player drops", () => {
  test("the opponent is told, with the grace period", () => {
    const { white, black } = startGame();
    manager.disconnect(white);
    expect(black.messages).toEqual([
      { type: "opponent_status", payload: { connected: false, graceMs: 30_000 } },
    ]);
  });

  test("the opponent wins when the grace period ends", () => {
    const { white, black, tokens } = startGame();
    manager.disconnect(white);
    black.clear();
    jest.advanceTimersByTime(GRACE_MS - 1);
    expect(black.messages).toEqual([]);
    jest.advanceTimersByTime(1);
    expect(black.messages).toEqual([
      { type: "game_over", payload: { result: "black", reason: "abandon", winner: "black" } },
    ]);
    seek(black);
    expect(black.errors()).toEqual([]);
    expectOnlyReleaseTimer();
    expect(isGone(tokens.white)).toBe(true);
  });

  test("disconnecting twice does not restart the grace period", () => {
    const { white, black } = startGame();
    manager.disconnect(white);
    jest.advanceTimersByTime(GRACE_MS - 1);
    manager.disconnect(white);
    jest.advanceTimersByTime(1);
    expect(black.payloads("opponent_status")).toHaveLength(1);
    expect(black.payloads("game_over")).toHaveLength(1);
  });

  test("the game ending while someone is away leaves no timer", () => {
    const { white, black } = startGame();
    manager.disconnect(white);
    send(black, { type: "resign" });
    expect(black.payloads("game_over")).toEqual([{ result: "white", reason: "resign", winner: "white" }]);
    expectOnlyReleaseTimer();
    expect(black.payloads("game_over")).toHaveLength(1);
  });

  test("resuming within the grace period restores the game", () => {
    const { white, black, tokens } = startGame();
    move(white, "e2", "e4");
    move(black, "e7", "e5");
    manager.disconnect(white);
    jest.advanceTimersByTime(GRACE_MS - 1);
    black.clear();

    const returned = new FakeConn();
    resume(returned, tokens.white);
    expect(returned.messages).toEqual([
      {
        type: "state",
        payload: {
          color: "white",
          moves: [{ from: "e2", to: "e4" }, { from: "e7", to: "e5" }],
          opponentConnected: true,
          drawOfferFrom: null,
        },
      },
    ]);
    expect(black.messages).toEqual([{ type: "opponent_status", payload: { connected: true } }]);

    jest.advanceTimersByTime(GRACE_MS * 2);
    expect(black.payloads("game_over")).toEqual([]);
    move(returned, "g1", "f3");
    expect(black.payloads("move")).toEqual([{ from: "g1", to: "f3" }]);
  });

  test("a second drop gets a full grace period", () => {
    const { white, black, tokens } = startGame();
    manager.disconnect(white);
    jest.advanceTimersByTime(GRACE_MS - 1);
    const returned = new FakeConn();
    resume(returned, tokens.white);
    manager.disconnect(returned);
    jest.advanceTimersByTime(GRACE_MS - 1);
    expect(black.payloads("game_over")).toEqual([]);
    jest.advanceTimersByTime(1);
    expect(black.payloads("game_over")).toHaveLength(1);
  });

  test("a move and a draw offer made while away are in the resumed state", () => {
    const { white, black, tokens } = startGame();
    manager.disconnect(black);
    move(white, "e2", "e4");
    send(white, { type: "offer_draw" });
    const returned = new FakeConn();
    resume(returned, tokens.black);
    expect(returned.payloads("state")).toEqual([
      { color: "black", moves: [{ from: "e2", to: "e4" }], opponentConnected: true, drawOfferFrom: "white" },
    ]);
    send(returned, { type: "accept_draw", payload: { ply: 1 } });
    expect(white.payloads("game_over")).toEqual([{ result: "draw", reason: "agreement" }]);
  });
});

describe("both players drop", () => {
  const ABANDONED_BY_WHITE = { result: "black" as const, reason: "abandon" as const, winner: "black" as const };

  test("one returns in time: the game goes on and the other's timer still applies", () => {
    const { white, black, tokens } = startGame();
    manager.disconnect(white);
    jest.advanceTimersByTime(10_000);
    manager.disconnect(black);
    jest.advanceTimersByTime(5_000);

    const returned = new FakeConn();
    resume(returned, tokens.black);
    expect(returned.messages).toEqual([
      { type: "state", payload: { color: "black", moves: [], opponentConnected: false, drawOfferFrom: null } },
      { type: "opponent_status", payload: { connected: false, graceMs: 15_000 } },
    ]);

    jest.advanceTimersByTime(14_999);
    expect(returned.payloads("game_over")).toEqual([]);
    jest.advanceTimersByTime(1);
    expect(returned.payloads("game_over")).toEqual([ABANDONED_BY_WHITE]);
    expectOnlyReleaseTimer();
  });

  test("both return: the game goes on", () => {
    const { white, black, tokens } = startGame();
    manager.disconnect(white);
    manager.disconnect(black);
    const white2 = new FakeConn();
    const black2 = new FakeConn();
    resume(white2, tokens.white);
    resume(black2, tokens.black);
    expect(white2.payloads("opponent_status").at(-1)).toEqual({ connected: true });
    expect(black2.payloads("opponent_status")).toEqual([]);
    expectOnlyClockTimer();
    move(white2, "e2", "e4");
    expect(black2.payloads("move")).toHaveLength(1);
  });

  test("returning after the other's grace has run out wins by abandonment", () => {
    const { white, black, tokens } = startGame();
    manager.disconnect(white);
    jest.advanceTimersByTime(10_000);
    manager.disconnect(black);
    jest.advanceTimersByTime(GRACE_MS - 10_000);

    const returned = new FakeConn();
    resume(returned, tokens.black);
    expect(returned.messages.map((message) => message.type)).toEqual(["state", "game_over"]);
    expect(returned.payloads("game_over")).toEqual([ABANDONED_BY_WHITE]);

    const late = new FakeConn();
    resume(late, tokens.white);
    expect(late.messages.map((message) => message.type)).toEqual(["state", "game_over"]);
    expect(late.payloads("game_over")).toEqual([ABANDONED_BY_WHITE]);

    seek(returned);
    expect(returned.errors()).toEqual([]);
    expectOnlyReleaseTimer();
  });

  test("the first to run out may still return while the other is away", () => {
    const { white, black, tokens } = startGame();
    manager.disconnect(white);
    jest.advanceTimersByTime(10_000);
    manager.disconnect(black);
    jest.advanceTimersByTime(GRACE_MS - 10_000);

    const returned = new FakeConn();
    resume(returned, tokens.white);
    expect(returned.payloads("opponent_status")).toEqual([{ connected: false, graceMs: 10_000 }]);
    jest.advanceTimersByTime(10_000);
    expect(returned.payloads("game_over")).toEqual([{ result: "white", reason: "abandon", winner: "white" }]);
  });

  test.each([0, 10_000])("neither returns (%d ms apart): the game is removed", (gap) => {
    const { white, black, tokens } = startGame();
    manager.disconnect(white);
    jest.advanceTimersByTime(gap);
    manager.disconnect(black);
    jest.advanceTimersByTime(GRACE_MS);
    expect(jest.getTimerCount()).toBe(0);
    expect(isGone(tokens.white)).toBe(true);
    expect(isGone(tokens.black)).toBe(true);
  });
});

describe("resuming", () => {
  test("a duplicated tab takes over and the old tab is closed, not counted as gone", () => {
    const { white, black, tokens } = startGame();
    const tab = new FakeConn();
    resume(tab, tokens.white);
    expect(white.closeCode).toBe(CLOSE_REPLACED);
    expect(tab.closeCode).toBeUndefined();
    expect(tab.payloads("state")).toHaveLength(1);

    move(white, "e2", "e4");
    expect(white.errors()).toEqual(["no_game"]);

    manager.disconnect(white);
    expect(black.messages).toEqual([]);
    expectOnlyClockTimer();
    move(tab, "e2", "e4");
    expect(black.payloads("move")).toHaveLength(1);
    expect(white.payloads("move")).toEqual([]);
  });

  test("a replaced connection that reports its close synchronously is not counted as gone", () => {
    const { white, black, tokens } = startGame();
    white.close = () => manager.disconnect(white);
    resume(new FakeConn(), tokens.white);
    expect(black.messages).toEqual([]);
    expectOnlyClockTimer();
  });

  test("on the connection that already holds the seat, only re-sends state", () => {
    const { white, black, tokens } = startGame();
    resume(white, tokens.white);
    expect(white.messages.map((message) => message.type)).toEqual(["state"]);
    expect(white.closeCode).toBeUndefined();
    expect(black.messages).toEqual([]);
    move(white, "e2", "e4");
    expect(black.payloads("move")).toHaveLength(1);
  });

  test("an unknown token fails and the connection can still seek", () => {
    const conn = new FakeConn();
    resume(conn, "nope");
    expect(conn.errors()).toEqual(["resume_failed"]);
    seek(conn);
    seek(new FakeConn());
    expect(conn.payloads("init_game")).toHaveLength(1);
  });


  test("drops the connection's open seek", () => {
    const { white, tokens } = startGame();
    manager.disconnect(white);
    const conn = new FakeConn();
    seek(conn);
    resume(conn, tokens.white);
    const other = new FakeConn();
    seek(other);
    expect(conn.payloads("init_game")).toEqual([]);
    expect(other.messages).toEqual([]);
  });

  test("is refused on a connection that is playing another game or the other seat", () => {
    const one = startGame();
    const two = startGame();
    resume(one.white, two.tokens.white);
    resume(one.white, one.tokens.black);
    expect(one.white.errors()).toEqual(["already_playing", "already_playing"]);
    expect(two.white.closeCode).toBeUndefined();
    expect(one.black.closeCode).toBeUndefined();
    move(one.white, "e2", "e4");
    expect(one.black.payloads("move")).toHaveLength(1);
  });
});

describe("resuming a finished game", () => {
  function finishedGame() {
    const game = startGame();
    move(game.white, "e2", "e4");
    send(game.white, { type: "offer_draw" });
    send(game.white, { type: "resign" });
    game.white.clear();
    game.black.clear();
    return game;
  }

  const replay = (color: "white" | "black") => [
    {
      type: "state" as const,
      payload: { color, moves: [{ from: "e2", to: "e4" }], opponentConnected: true, drawOfferFrom: null },
    },
    { type: "game_over" as const, payload: { result: "black" as const, reason: "resign" as const, winner: "black" as const } },
  ];

  test.each(["white", "black"] as const)("%s gets the final state and result, as often as they ask", (color) => {
    const { white, black, tokens } = finishedGame();
    for (let i = 0; i < 2; i++) {
      const conn = new FakeConn();
      resume(conn, tokens[color]);
      expect(conn.messages).toEqual(replay(color));
      expect(conn.closeCode).toBeUndefined();
    }
    for (const conn of [white, black]) {
      expect(conn.messages).toEqual([]);
      expect(conn.closeCode).toBeUndefined();
    }
  });

  test("does not bind the connection: it has no game, can seek, and can drop unnoticed", () => {
    const { white, black, tokens } = finishedGame();
    const conn = new FakeConn();
    resume(conn, tokens.white);
    conn.clear();
    move(conn, "e7", "e5");
    expect(conn.errors()).toEqual(["no_game"]);
    seek(conn);
    seek(new FakeConn());
    expect(conn.payloads("init_game")).toHaveLength(1);

    const visitor = new FakeConn();
    resume(visitor, tokens.white);
    manager.disconnect(visitor);
    expect(white.messages).toEqual([]);
    expect(black.messages).toEqual([]);
  });

  test("the player who was abandoned as absent learns the result", () => {
    const { white, tokens } = startGame();
    manager.disconnect(white);
    jest.advanceTimersByTime(GRACE_MS);
    const returned = new FakeConn();
    resume(returned, tokens.white);
    expect(returned.messages).toEqual([
      { type: "state", payload: { color: "white", moves: [], opponentConnected: true, drawOfferFrom: null } },
      { type: "game_over", payload: { result: "black", reason: "abandon", winner: "black" } },
    ]);
  });

  test("works until the time is up, and asking does not extend it", () => {
    const { tokens } = finishedGame();
    jest.advanceTimersByTime(FINISHED_MS - 1);
    expect(isGone(tokens.white)).toBe(false);
    expect(isGone(tokens.black)).toBe(false);
    jest.advanceTimersByTime(1);
    expect(isGone(tokens.white)).toBe(true);
    expect(isGone(tokens.black)).toBe(true);
    expect(jest.getTimerCount()).toBe(0);

    const conn = new FakeConn();
    resume(conn, tokens.white);
    seek(conn);
    seek(new FakeConn());
    expect(conn.payloads("init_game")).toHaveLength(1);
  });

  test("is refused on a connection that is playing another game", () => {
    const { tokens, white } = finishedGame();
    const next = startGame(white, new FakeConn());
    resume(next.white, tokens.white);
    expect(next.white.errors()).toEqual(["already_playing"]);
    move(next.white, "d2", "d4");
    expect(next.black.payloads("move")).toHaveLength(1);
  });

  test("releasing an old game leaves its players' new game alone", () => {
    const { tokens, white, black } = finishedGame();
    const next = startGame(white, black);
    jest.advanceTimersByTime(FINISHED_MS);
    expect(isGone(tokens.white)).toBe(true);
    move(next.white, "d2", "d4");
    expect(next.black.payloads("move")).toHaveLength(1);
    const tab = new FakeConn();
    resume(tab, next.tokens.white);
    expect(tab.payloads("state")).toHaveLength(1);
  });
});

test("ping is answered in any state and changes nothing", () => {
  const ping = (conn: FakeConn) => {
    conn.clear();
    send(conn, { type: "ping" });
    expect(conn.messages).toEqual([{ type: "pong" }]);
  };
  const a = new FakeConn();
  const b = new FakeConn();
  ping(a);
  seek(a);
  ping(a);
  seek(b);
  expect(a.payloads("init_game")).toHaveLength(1);
  send(a, { type: "offer_draw" });
  b.clear();
  ping(a);
  expect(b.messages).toEqual([]);
  send(b, { type: "accept_draw", payload: { ply: 0 } });
  expect(a.payloads("game_over")).toHaveLength(1);
  ping(a);
});

test("errors never repeat a token or the client's input", () => {
  const { white, tokens } = startGame();
  manager.receive(white, '{"type":"secret-value"}');
  resume(white, "secret-value");
  send(white, { type: "resign" });
  jest.advanceTimersByTime(FINISHED_MS);
  resume(white, tokens.white);
  const text = JSON.stringify(white.payloads("error"));
  expect(white.errors()).toHaveLength(3);
  expect(text).not.toContain("secret-value");
  expect(text).not.toContain(tokens.white);
});
