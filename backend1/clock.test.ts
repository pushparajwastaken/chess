import { afterEach, beforeEach, describe, expect, jest, spyOn, test } from "bun:test";
import { Game, type GameCommand } from "./Game.ts";
import { GameManager } from "./GameManager.ts";
import { CLOCK_INCREMENT_MS, CLOCK_INITIAL_MS, GRACE_MS } from "./protocol.ts";
import { FakeConn } from "./testConn.ts";

beforeEach(() => void jest.useFakeTimers());
afterEach(() => {
  jest.clearAllTimers();
  jest.useRealTimers();
});

function setup(fen?: string) {
  const white = new FakeConn();
  const black = new FakeConn();
  const game = new Game(white, black, { onFinish: () => {}, fen });
  return { white, black, game };
}

const move = (from: string, to: string): GameCommand => ({ type: "move", payload: { move: { from, to } } });
const START = CLOCK_INITIAL_MS;
const INC = CLOCK_INCREMENT_MS;

test("both players get the full time, and white's clock starts at once", () => {
  const { white, black } = setup();
  for (const conn of [white, black]) {
    expect(conn.clocks).toEqual([{ white: START, black: START, running: "white" }]);
    expect(conn.order).toEqual(["init_game", "clock"]);
  }
});

test("a move costs the time used, earns the increment and starts the other clock", () => {
  const { game, white, black } = setup();
  jest.advanceTimersByTime(20_000);
  game.handle("white", move("e2", "e4"));
  jest.advanceTimersByTime(3_000);
  game.handle("black", move("e7", "e5"));
  for (const conn of [white, black]) {
    expect(conn.clocks.slice(1)).toEqual([
      { white: START - 20_000 + INC, black: START, running: "black" },
      { white: START - 20_000 + INC, black: START - 3_000 + INC, running: "white" },
    ]);
    expect(conn.order.slice(2)).toEqual(["move", "clock", "move", "clock"]);
  }
});

test("a refused move changes nothing", () => {
  const { game, white } = setup();
  jest.advanceTimersByTime(5_000);
  game.handle("white", move("e2", "e5"));
  game.handle("black", move("e7", "e5"));
  expect(white.clocks).toHaveLength(1);
  jest.advanceTimersByTime(START - 5_000);
  expect(white.payloads("game_over")).toHaveLength(1);
});

describe("running out of time", () => {
  test("loses, exactly when the time is up", () => {
    const { game, white, black } = setup();
    jest.advanceTimersByTime(START - 1);
    expect(game.status).toBe("active");
    jest.advanceTimersByTime(1);
    for (const conn of [white, black]) {
      expect(conn.payloads("game_over")).toEqual([{ result: "black", reason: "timeout", winner: "black" }]);
      expect(conn.clocks.at(-1)).toEqual({ white: 0, black: START, running: null });
      expect(conn.order.slice(-2)).toEqual(["clock", "game_over"]);
    }
    expect(jest.getTimerCount()).toBe(0);
  });

  test("applies to black too, counting time saved by the increment", () => {
    const { game, white } = setup();
    game.handle("white", move("e2", "e4"));
    game.handle("black", move("e7", "e5"));
    game.handle("white", move("g1", "f3"));
    jest.advanceTimersByTime(START + INC - 1);
    expect(game.status).toBe("active");
    jest.advanceTimersByTime(1);
    expect(white.payloads("game_over")).toEqual([{ result: "white", reason: "timeout", winner: "white" }]);
  });

  test("a move that arrives late, before the timer has had a chance to run, does not count", () => {
    const { game, white, black } = setup();
    const late = performance.now() + START + 50;
    const now = spyOn(performance, "now").mockReturnValue(late);
    game.handle("white", move("e2", "e4"));
    now.mockRestore();
    expect(black.payloads("move")).toEqual([]);
    expect(white.payloads("game_over")).toEqual([{ result: "black", reason: "timeout", winner: "black" }]);
  });

  test("is a draw when the opponent has only a king", () => {
    const loneKingFlags = setup("4k3/8/8/8/8/8/8/QK6 b - - 0 1");
    const queenFlags = setup("4k3/8/8/8/8/8/8/QK6 w - - 0 1");
    jest.advanceTimersByTime(START);
    expect(loneKingFlags.white.payloads("game_over")).toEqual([
      { result: "white", reason: "timeout", winner: "white" },
    ]);
    expect(queenFlags.white.payloads("game_over")).toEqual([{ result: "draw", reason: "timeout" }]);
  });

  test("still happens to a player who is away, and to one whose opponent is away", () => {
    const first = setup();
    jest.advanceTimersByTime(START - 1_000);
    first.game.disconnect("white");
    jest.advanceTimersByTime(1_000);
    expect(first.black.payloads("game_over")).toEqual([{ result: "black", reason: "timeout", winner: "black" }]);
    expect(first.white.payloads("game_over")).toEqual([]);

    const second = setup();
    jest.advanceTimersByTime(START - 1_000);
    second.game.disconnect("black");
    jest.advanceTimersByTime(1_000);
    expect(second.white.payloads("game_over")).toEqual([{ result: "black", reason: "timeout", winner: "black" }]);
    expect(jest.getTimerCount()).toBe(0);
  });
});

describe("the clock stops when the game ends", () => {
  test("by checkmate", () => {
    const { game, white } = setup("6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1");
    jest.advanceTimersByTime(10_000);
    game.handle("white", move("a1", "a8"));
    expect(white.order.slice(2)).toEqual(["move", "clock", "game_over"]);
    expect(white.clocks.at(-1)).toEqual({ white: START - 10_000 + INC, black: START, running: null });
    expect(jest.getTimerCount()).toBe(0);
  });

  test("by resignation, keeping the time already used", () => {
    const { game, white } = setup();
    jest.advanceTimersByTime(7_000);
    game.handle("black", { type: "resign" });
    expect(white.clocks.at(-1)).toEqual({ white: START - 7_000, black: START, running: null });
    jest.advanceTimersByTime(START * 2);
    expect(white.payloads("game_over")).toHaveLength(1);
    expect(jest.getTimerCount()).toBe(0);
  });

  test("by both players leaving", () => {
    const { game } = setup();
    game.disconnect("white");
    game.disconnect("black");
    jest.advanceTimersByTime(GRACE_MS);
    expect(game.status).toBe("finished");
    expect(jest.getTimerCount()).toBe(0);
  });
});

describe("resuming", () => {
  function start() {
    const manager = new GameManager();
    const [white, black] = [new FakeConn(), new FakeConn()];
    for (const conn of [white, black]) manager.receive(conn, '{"type":"init_game"}');
    const token = white.payloads("init_game")[0]!.token;
    const resume = () => {
      const conn = new FakeConn();
      manager.receive(conn, JSON.stringify({ type: "resume", payload: { token } }));
      return conn;
    };
    return { manager, white, resume };
  }

  test("shows the time as it is now: the clock ran on while the player was away", () => {
    const { manager, white, resume } = start();
    jest.advanceTimersByTime(4_000);
    manager.disconnect(white);
    jest.advanceTimersByTime(6_000);
    const back = resume();
    expect(back.order).toEqual(["state", "clock"]);
    expect(back.clocks).toEqual([{ white: START - 10_000, black: START, running: "white" }]);
  });

  test("a finished game shows the final times", () => {
    const { manager, white, resume } = start();
    jest.advanceTimersByTime(4_000);
    manager.receive(white, '{"type":"resign"}');
    jest.advanceTimersByTime(9_000);
    const back = resume();
    expect(back.order).toEqual(["state", "clock", "game_over"]);
    expect(back.clocks).toEqual([{ white: START - 4_000, black: START, running: null }]);
  });
});
