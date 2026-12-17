import { describe, expect, test } from "bun:test";
import { DEFAULT_POSITION, type Square } from "chess.js";
import {
  blockedMoveHint,
  disconnectedLabel,
  gameReducer,
  initialGameState,
  type GameAction,
  type GameState,
} from "./gameModel";
import type { WireMove } from "./protocol";

const run = (state: GameState, ...actions: GameAction[]) => actions.reduce(gameReducer, state);
const mv = (text: string): WireMove => ({ from: text.slice(0, 2), to: text.slice(2, 4) });
const served = (text: string): GameAction => ({ type: "server_move", move: mv(text) });
const local = (text: string): GameAction => ({
  type: "local_move",
  from: text.slice(0, 2) as Square,
  to: text.slice(2, 4) as Square,
});
const synced = (moves: string[], extra: Partial<Extract<GameAction, { type: "state_synced" }>> = {}): GameAction => ({
  type: "state_synced",
  color: "white",
  moves: moves.map(mv),
  opponentConnected: true,
  drawOfferFrom: null,
  at: 999,
  ...extra,
});
const sans = (s: GameState) => s.moves.map((m) => m.san);

const playing = run(
  initialGameState,
  { type: "search_started", at: 1 },
  { type: "matched", color: "white", at: 100 },
);

describe("state_synced", () => {
  test("includes the pending move once when the server has it", () => {
    const s = run(playing, local("e2e4"), synced(["e2e4"]));
    expect(sans(s)).toEqual(["e4"]);
    expect(s.fens).toHaveLength(2);
    expect(s.pending).toBeNull();
  });

  test("drops the pending move when the server never got it", () => {
    const s = run(playing, local("e2e4"), synced([]));
    expect(s.moves).toEqual([]);
    expect(s.fens).toEqual([DEFAULT_POSITION]);
    expect(s.pending).toBeNull();
  });

  test("replaces local moves with the server's", () => {
    const s = run(playing, served("e2e4"), synced(["d2d4", "d7d5"]));
    expect(sans(s)).toEqual(["d4", "d5"]);
    expect(s.desynced).toBe(false);
  });

  test.each([
    ["idle", initialGameState],
    ["searching", run(initialGameState, { type: "search_started", at: 1 })],
    ["playing", playing],
  ])("starts play from %s", (_name, from) => {
    const s = run(from, synced(["e2e4"], { color: "black" }));
    expect(s.phase).toBe("playing");
    expect(s.color).toBe("b");
    expect(s.searchStartedAt).toBeNull();
  });

  test("keeps the game key and browsed move when resuming the same game", () => {
    const s = run(playing, served("e2e4"), served("e7e5"), { type: "view_ply", ply: 1 }, synced(["e2e4", "e7e5"]));
    expect(s.matchedAt).toBe(100);
    expect(s.viewPly).toBe(1);
    expect(run(initialGameState, synced([])).matchedAt).toBe(999);
  });

  test("takes connection and draw offer from the server", () => {
    expect(run(playing, synced([], { opponentConnected: false })).opponentConnected).toBe(false);
    expect(run(playing, synced([], { drawOfferFrom: "white" })).drawOffer).toBe("mine");
    expect(run(playing, synced([], { drawOfferFrom: "black" })).drawOffer).toBe("theirs");
  });

  test("ends the wait and clears earlier trouble", () => {
    const s = run({ ...playing, desynced: true }, { type: "connection_lost", canResume: true }, synced([]));
    expect(s).toMatchObject({ awaitingState: false, resumeStalled: false, interrupted: false, desynced: false });
  });

  test("flags a move list that cannot be replayed", () => {
    const s = run(playing, synced(["e2e4", "e2e4"]));
    expect(sans(s)).toEqual(["e4"]);
    expect(s.desynced).toBe(true);
  });

  test("is ignored once the game is over", () => {
    const over = run(playing, { type: "game_over", result: "white", reason: "resign" });
    expect(run(over, synced(["e2e4"]))).toBe(over);
  });
});

describe("pending moves", () => {
  test("move_rejected drops the move at once", () => {
    const s = run(playing, local("e2e4"));
    expect(s.pending?.move.san).toBe("e4");
    const after = run(s, { type: "move_rejected" });
    expect(after.pending).toBeNull();
    expect(after.moves).toEqual([]);
  });

  test("a later move gets a new id, so an old timer cannot expire it", () => {
    const first = run(playing, local("e2e4"));
    const second = run(first, { type: "move_rejected" }, local("d2d4"));
    expect(second.pending?.id).not.toBe(first.pending?.id);
    expect(run(second, { type: "pending_expired", id: first.pending!.id })).toBe(second);
  });
});

describe("connection", () => {
  test("a resumable drop keeps the board but blocks moves until state arrives", () => {
    const s = run(playing, served("e2e4"), served("e7e5"), local("d2d4"), { type: "connection_lost", canResume: true });
    expect(s).toMatchObject({ phase: "playing", awaitingState: true, interrupted: false, pending: null });
    expect(sans(s)).toEqual(["e4", "e5"]);
    expect(run(s, local("d2d4"))).toBe(s);
    expect(run(s, synced(["e2e4", "e7e5"]), local("d2d4")).pending?.move.san).toBe("d4");
  });

  test("without a token the game is interrupted", () => {
    const s = run(playing, { type: "connection_lost", canResume: false });
    expect(s).toMatchObject({ phase: "playing", awaitingState: false, interrupted: true });
    expect(run(s, local("e2e4"))).toBe(s);
  });

  test("a drop cancels a search and leaves the lobby alone", () => {
    expect(run(initialGameState, { type: "search_started", at: 1 }, { type: "connection_lost", canResume: false }).phase).toBe(
      "idle",
    );
    expect(run(initialGameState, { type: "connection_lost", canResume: false })).toBe(initialGameState);
  });

  test("a stalled resume is flagged, and a new attempt clears the flag", () => {
    const stalled = run(initialGameState, { type: "resume_started" }, { type: "resume_stalled" });
    expect(stalled).toMatchObject({ phase: "idle", awaitingState: true, resumeStalled: true });
    const again = run(stalled, { type: "resume_started" });
    expect(again.resumeStalled).toBe(false);
    expect(again.resumeAttempt).toBeGreaterThan(stalled.resumeAttempt);
    expect(run(playing, { type: "resume_stalled" })).toBe(playing);
  });

  test("opponent_status sets and clears the countdown", () => {
    const away = run(playing, { type: "opponent_status", connected: false, graceMs: 30_000, at: 1_000 });
    expect(away).toMatchObject({ opponentConnected: false, graceEndsAt: 31_000 });
    expect(run(away, { type: "opponent_status", connected: true, at: 2_000 })).toMatchObject({
      opponentConnected: true,
      graceEndsAt: null,
    });
    expect(run(playing, { type: "opponent_status", connected: false, at: 1 }).graceEndsAt).toBeNull();
  });
});

describe("draw offers", () => {
  test.each(["mine", "theirs"] as const)("any confirmed move clears an offer (%s)", (by) => {
    const s = run(playing, { type: "draw_offer", by });
    expect(s.drawOffer).toBe(by);
    expect(run(s, served("e2e4")).drawOffer).toBeNull();
    expect(run(s, { type: "draw_cleared" }).drawOffer).toBeNull();
  });

  test("an unconfirmed move does not clear it", () => {
    expect(run(playing, { type: "draw_offer", by: "theirs" }, local("e2e4")).drawOffer).toBe("theirs");
  });

  test("ignored outside play", () => {
    expect(run(initialGameState, { type: "draw_offer", by: "theirs" })).toBe(initialGameState);
  });
});

describe("game_over", () => {
  test("records the outcome and clears live-only state", () => {
    const s = run(
      playing,
      local("e2e4"),
      { type: "draw_offer", by: "mine" },
      { type: "opponent_status", connected: false, graceMs: 10, at: 0 },
      { type: "game_over", result: "draw", reason: "agreement" },
    );
    expect(s).toMatchObject({
      phase: "over",
      outcome: { result: "draw", reason: "agreement" },
      pending: null,
      drawOffer: null,
      graceEndsAt: null,
      awaitingState: false,
    });
  });

  test("only the first result counts", () => {
    const s = run(playing, { type: "game_over", result: "white", reason: "resign" });
    expect(run(s, { type: "game_over", result: "draw", reason: "agreement" })).toBe(s);
  });
});

describe("blockedMoveHint", () => {
  const black = run(playing, served("e2e4"));

  test("opponent's turn", () => expect(blockedMoveHint(black)).toBe("It's your opponent's move."));

  test("browsing earlier moves, whoever is to move", () => {
    const hint = "You're viewing an earlier move. Go back to live to play.";
    expect(blockedMoveHint(run(black, { type: "view_ply", ply: 0 }))).toBe(hint);
    expect(blockedMoveHint(run(black, served("e7e5"), { type: "view_ply", ply: 0 }))).toBe(hint);
  });

  test("silent while a move is pending, on your turn, when paused and when over", () => {
    expect(blockedMoveHint(run(playing, local("e2e4")))).toBeNull();
    expect(blockedMoveHint(playing)).toBeNull();
    expect(blockedMoveHint(run(black, { type: "connection_lost", canResume: true }))).toBeNull();
    expect(blockedMoveHint(run(black, { type: "game_over", result: "white", reason: "resign" }))).toBeNull();
  });
});

describe("disconnectedLabel", () => {
  test.each([
    [31_000, 1_000, "Disconnected, 0:30"],
    [31_000, 4_200, "Disconnected, 0:27"],
    [91_000, 1_000, "Disconnected, 1:30"],
    [1_000, 5_000, "Disconnected, 0:00"],
    [null, 5_000, "Disconnected"],
  ])("%p at %p", (endsAt, now, text) => expect(disconnectedLabel(endsAt, now)).toBe(text));
});
