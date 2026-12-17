import { describe, expect, test } from "bun:test";
import { gameReducer, initialGameState, type GameAction, type GameState } from "./gameModel";
import type { ErrorCode, ServerMessage } from "./protocol";
import { onDrop, onMoveTimeout, onOpen, onServerMessage, resumeStage, type SessionEffect } from "./sessionLogic";

const run = (state: GameState, ...actions: GameAction[]) => actions.reduce(gameReducer, state);
const NOW = 5_000;

const searching = run(initialGameState, { type: "search_started", at: 1 });
const playing = run(searching, { type: "matched", color: "white", at: 2 });
const pending = run(playing, { type: "local_move", from: "e2", to: "e4" });
const resuming = run(initialGameState, { type: "resume_started" });
const paused = run(playing, { type: "connection_lost", canResume: true });
const over = run(playing, { type: "game_over", result: "white", reason: "resign" });

/** Apply only the state changes among the effects. */
const apply = (state: GameState, effects: SessionEffect[]) =>
  effects.reduce((s, e) => (e.type === "dispatch" ? gameReducer(s, e.action) : s), state);
const types = (effects: SessionEffect[]) => effects.map((e) => e.type);
const notices = (effects: SessionEffect[]) => effects.flatMap((e) => (e.type === "notify" ? [e.notice.kind] : []));
const error = (code: ErrorCode | null): ServerMessage => ({ type: "error", payload: { code, message: "text" } });

describe("init_game", () => {
  const match = (token?: string): ServerMessage => ({
    type: "init_game",
    payload: { color: "black", ...(token ? { token } : {}) },
  });

  test("starts the game and stores the token", () => {
    const effects = onServerMessage(searching, match("t"), NOW);
    expect(effects).toContainEqual({ type: "save_token", token: "t" });
    expect(apply(searching, effects)).toMatchObject({ phase: "playing", color: "b", matchedAt: NOW });
    expect(notices(effects)).toEqual(["matched"]);
  });

  test("an older server sends no token, so any stale one is removed", () => {
    expect(types(onServerMessage(searching, match(), NOW))).toContain("clear_token");
  });

  test("a match that crosses with Cancel is resigned instead of leaving the opponent waiting", () => {
    expect(onServerMessage(initialGameState, match("t"), NOW)).toEqual([{ type: "send", message: { type: "resign" } }]);
  });

  test("ignored during a game", () => expect(onServerMessage(playing, match("t"), NOW)).toEqual([]));
});

describe("game_over", () => {
  const message: ServerMessage = { type: "game_over", payload: { result: "draw", reason: "agreement" } };
  test("ends the game and forgets the token", () => {
    const effects = onServerMessage(playing, message, NOW);
    expect(types(effects)).toContain("clear_token");
    expect(apply(playing, effects).phase).toBe("over");
  });
  test("a stray one in the lobby or a search changes nothing", () => {
    expect(onServerMessage(initialGameState, message, NOW)).toEqual([]);
    expect(onServerMessage(searching, message, NOW)).toEqual([]);
  });
  test("abandon straight after state shows the result", () => {
    const state: ServerMessage = {
      type: "state",
      payload: { color: "white", moves: [], opponentConnected: false, drawOfferFrom: null },
    };
    const resumed = apply(resuming, onServerMessage(resuming, state, NOW));
    const ended = apply(
      resumed,
      onServerMessage(resumed, { type: "game_over", payload: { result: "white", reason: "abandon" } }, NOW),
    );
    expect(ended).toMatchObject({ phase: "over", outcome: { result: "white", reason: "abandon" } });
  });
});

describe("errors", () => {
  test.each(["illegal_move", "not_your_turn"] as const)("%s rolls the move back at once", (code) => {
    const effects = onServerMessage(pending, error(code), NOW);
    expect(apply(pending, effects).pending).toBeNull();
    expect(notices(effects)).toEqual(["move-rejected"]);
    expect(onServerMessage(playing, error(code), NOW)).toEqual([]);
  });

  test.each([
    ["no_game", playing],
    ["no_game", resuming],
    ["resume_failed", paused],
    ["resume_failed", resuming],
  ] as const)("%s means the game is gone", (code, state) => {
    const effects = onServerMessage(state, error(code), NOW);
    expect(types(effects)).toContain("clear_token");
    expect(apply(state, effects)).toEqual(initialGameState);
    expect(notices(effects)).toEqual(["game-ended"]);
  });

  test("no_game after the result arrived is ignored", () => {
    expect(onServerMessage(over, error("no_game"), NOW)).toEqual([]);
  });

  test("already_seeking is harmless", () => expect(onServerMessage(searching, error("already_seeking"), NOW)).toEqual([]));

  test("already_playing retries the search on a clean connection, but only while searching", () => {
    expect(onServerMessage(searching, error("already_playing"), NOW)).toEqual([{ type: "seek_on_new_connection" }]);
    expect(onServerMessage(playing, error("already_playing"), NOW)).toEqual([]);
  });

  test.each([null, "bad_message"] as const)("%p is shown", (code) => {
    expect(onServerMessage(playing, error(code), NOW)).toEqual([
      { type: "notify", notice: { kind: "server-error", message: "text" } },
    ]);
  });
});

describe("draw messages", () => {
  test("an offer belongs to whoever the server names, a refusal clears ours", () => {
    const offer = (by: "white" | "black") =>
      apply(playing, onServerMessage(playing, { type: "draw_offered", payload: { by } }, NOW)).drawOffer;
    expect(offer("white")).toBe("mine");
    expect(offer("black")).toBe("theirs");
    const offered = run(playing, { type: "draw_offer", by: "mine" });
    const effects = onServerMessage(offered, { type: "draw_declined" }, NOW);
    expect(apply(offered, effects).drawOffer).toBeNull();
    expect(notices(effects)).toEqual(["draw-declined"]);
  });
});

describe("opponent_status", () => {
  const status = (connected: boolean): ServerMessage => ({ type: "opponent_status", payload: { connected } });
  test("announces a return, but only after an absence", () => {
    const away = apply(playing, onServerMessage(playing, status(false), NOW));
    expect(away.opponentConnected).toBe(false);
    expect(notices(onServerMessage(away, status(true), NOW))).toEqual(["opponent-returned"]);
    expect(notices(onServerMessage(playing, status(true), NOW))).toEqual([]);
  });
});

describe("onOpen", () => {
  test("a stored token is resumed before anything else", () => {
    const effects = onOpen(initialGameState, "t", { type: "init_game" });
    expect(effects.filter((e) => e.type === "send")).toEqual([
      { type: "send", message: { type: "resume", payload: { token: "t" } } },
    ]);
    expect(apply(initialGameState, effects).awaitingState).toBe(true);
  });
  test("a queued search is sent", () =>
    expect(onOpen(searching, null, { type: "init_game" })).toEqual([{ type: "send", message: { type: "init_game" } }]));
  test("nothing to do in the lobby", () => expect(onOpen(initialGameState, null, null)).toEqual([]));
  test("waiting for a game whose token has vanished returns to the lobby", () => {
    expect(apply(paused, onOpen(paused, null, null))).toEqual(initialGameState);
  });
});

describe("onDrop", () => {
  test("with a token the game waits quietly", () => {
    const effects = onDrop(playing, true);
    expect(apply(playing, effects).awaitingState).toBe(true);
    expect(notices(effects)).toEqual([]);
  });
  test("without one the player is told once", () => {
    const effects = onDrop(playing, false);
    expect(notices(effects)).toEqual(["connection-lost-playing"]);
    expect(notices(onDrop(apply(playing, effects), false))).toEqual([]);
  });
  test("a failed retry keeps waiting", () => {
    expect(apply(paused, onDrop(paused, true))).toEqual(paused);
    expect(apply(resuming, onDrop(resuming, true))).toEqual(resuming);
  });
  test("a search is cancelled", () => expect(notices(onDrop(searching, false))).toEqual(["connection-lost-searching"]));
});

describe("onMoveTimeout", () => {
  const id = pending.pending!.id;
  test("asks the server for its version when the game can be resumed", () => {
    const effects = onMoveTimeout(pending, id, true);
    expect(apply(pending, effects)).toMatchObject({ pending: null, awaitingState: true });
    expect(types(effects)).toContain("reconnect");
  });
  test("otherwise just takes the move back", () => {
    const effects = onMoveTimeout(pending, id, false);
    expect(apply(pending, effects)).toMatchObject({ pending: null, awaitingState: false });
    expect(types(effects)).not.toContain("reconnect");
  });
  test("does nothing if the move was settled", () => expect(onMoveTimeout(playing, id, true)).toEqual([]));
});

describe("resumeStage", () => {
  const stalled = run(paused, { type: "resume_stalled" });
  test("null when there is nothing to resume", () => {
    expect(resumeStage(playing, "open")).toBeNull();
    expect(resumeStage(initialGameState, "offline")).toBeNull();
  });
  test.each([
    ["connecting", "waiting"],
    ["reconnecting", "waiting"],
    ["open", "waiting"],
    ["offline", "unreachable"],
    ["unconfigured", "unreachable"],
    ["replaced", "replaced"],
  ] as const)("%s → %s", (connection, stage) => expect(resumeStage(paused, connection)).toBe(stage));
  test("an open connection that never answers is reported", () => {
    expect(resumeStage(stalled, "open")).toBe("no-reply");
    expect(resumeStage(stalled, "reconnecting")).toBe("waiting");
  });
});
