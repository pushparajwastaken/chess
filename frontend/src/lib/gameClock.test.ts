import { describe, expect, test } from "bun:test";
import { CLOCK_INCREMENT_MS, CLOCK_INITIAL_MS } from "../../../backend1/protocol";
import { formatClock, TIME_CONTROL, timeLeft, type Clocks } from "./gameClock";
import { gameReducer, initialGameState, type GameAction, type GameState } from "./gameModel";
import { onServerMessage } from "./sessionLogic";

const run = (state: GameState, ...actions: GameAction[]) => actions.reduce(gameReducer, state);
const clocks: Clocks = { white: 60_000, black: 45_000, running: "white", at: 1_000 };
const playing = run(
  initialGameState,
  { type: "search_started", at: 1 },
  { type: "matched", color: "white", at: 2 },
  { type: "clock", clocks },
);

test("the advertised time control is the server's", () => {
  expect(TIME_CONTROL).toBe(`${CLOCK_INITIAL_MS / 60_000}+${CLOCK_INCREMENT_MS / 1_000}`);
});

describe("timeLeft", () => {
  test("only the running side counts down", () => {
    expect(timeLeft(clocks, "white", 11_000)).toBe(50_000);
    expect(timeLeft(clocks, "black", 11_000)).toBe(45_000);
  });
  test("stays between zero and what the server sent", () => {
    expect(timeLeft(clocks, "white", 999_000)).toBe(0);
    expect(timeLeft(clocks, "white", 500)).toBe(60_000);
  });
});

test.each([
  [600_000, "10:00"],
  [599_999, "9:59"],
  [61_000, "1:01"],
  [10_000, "0:10"],
  [9_999, "0:09.9"],
  [50, "0:00.0"],
  [0, "0:00.0"],
])("formats %d ms as %s", (ms, text) => expect(formatClock(ms)).toBe(text));

describe("clocks in the game state", () => {
  test("are stamped with the time the message arrived", () => {
    const message = { type: "clock", payload: { white: 5, black: 6, running: "black" } } as const;
    expect(onServerMessage(playing, message, 77)).toEqual([
      { type: "dispatch", action: { type: "clock", clocks: { white: 5, black: 6, running: "black", at: 77 } } },
    ]);
  });

  test("are ignored outside a game and kept once it is over", () => {
    expect(run(initialGameState, { type: "clock", clocks }).clocks).toBeNull();
    expect(run(playing, { type: "game_over", result: "black", reason: "timeout" }).clocks).toEqual(clocks);
  });

  test("survive a resumable drop and the resync, but not a lost game or a new search", () => {
    const back = run(
      playing,
      { type: "connection_lost", canResume: true },
      { type: "state_synced", color: "white", moves: [], opponentConnected: true, drawOfferFrom: null, at: 9 },
    );
    expect(back.clocks).toEqual(clocks);
    expect(run(playing, { type: "connection_lost", canResume: false }).clocks).toBeNull();
    expect(run(playing, { type: "search_started", at: 9 }).clocks).toBeNull();
  });
});
