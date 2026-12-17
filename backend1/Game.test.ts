import { describe, expect, test } from "bun:test";
import { Game, type GameCommand } from "./Game.ts";
import type { PromotionPiece, WireColor } from "./protocol.ts";
import { FakeConn } from "./testConn.ts";

function setup(fen?: string) {
  const white = new FakeConn();
  const black = new FakeConn();
  const finished: Game[] = [];
  const game = new Game(white, black, { onFinish: (g) => finished.push(g), fen });
  const start = { white: [...white.messages], black: [...black.messages] };
  white.clear();
  black.clear();
  return { white, black, game, finished, start };
}

const move = (from: string, to: string, promotion?: PromotionPiece): GameCommand => ({
  type: "move",
  payload: { move: promotion ? { from, to, promotion } : { from, to } },
});

/** Play "e2e4 e7e5 ..." with alternating colours, starting with white. */
function play(game: Game, line: string) {
  line.split(" ").forEach((m, i) => {
    game.handle(i % 2 === 0 ? "white" : "black", move(m.slice(0, 2), m.slice(2, 4)));
  });
}

const accept = (ply: number): GameCommand => ({ type: "accept_draw", payload: { ply } });
const decline = (ply: number): GameCommand => ({ type: "decline_draw", payload: { ply } });

const KNIGHT_SHUFFLE= "g1f3 g8f6 f3g1 f6g8";

test("tells each player their colour and a token of their own", () => {
  const { game, start } = setup();
  expect(start.white).toEqual([{ type: "init_game", payload: { color: "white", token: game.tokens.white } }]);
  expect(start.black).toEqual([{ type: "init_game", payload: { color: "black", token: game.tokens.black } }]);
  expect(game.tokens.white).not.toBe(game.tokens.black);
});

test("colorOf identifies the players only", () => {
  const { game, white, black } = setup();
  expect(game.colorOf(white)).toBe("white");
  expect(game.colorOf(black)).toBe("black");
  expect(game.colorOf(new FakeConn())).toBeNull();
});

describe("endings on the board", () => {
  test("fool's mate", () => {
    const { game, white, black, finished } = setup();
    play(game, "f2f3 e7e5 g2g4 d8h4");
    for (const conn of [white, black]) {
      expect(conn.payloads("game_over")).toEqual([{ result: "black", reason: "checkmate", winner: "black" }]);
      expect(conn.messages.at(-1)?.type).toBe("game_over");
    }
    expect(game.status).toBe("finished");
    expect(finished).toEqual([game]);
  });

  test("white can win too", () => {
    const { game, black } = setup("6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1");
    game.handle("white", move("a1", "a8"));
    expect(black.payloads("game_over")).toEqual([{ result: "white", reason: "checkmate", winner: "white" }]);
  });

  test.each([
    ["stalemate", "7k/8/6K1/8/8/8/8/5Q2 w - - 0 1", "f1f7"],
    ["insufficient", "7k/8/8/8/8/8/4p3/4K3 w - - 0 1", "e1e2"],
    ["fifty_move", "7k/8/8/8/8/8/R7/4K3 w - - 99 80", "a2b2"],
    ["threefold", undefined, `${KNIGHT_SHUFFLE} ${KNIGHT_SHUFFLE}`],
  ] as const)("%s is a draw with no winner", (reason, fen, line) => {
    const { game, white, black } = setup(fen);
    play(game, line);
    for (const conn of [white, black]) {
      const results = conn.payloads("game_over");
      expect(results).toEqual([{ result: "draw", reason }]);
      expect(results[0]).not.toHaveProperty("winner");
    }
  });

  test("checkmate on the hundredth quiet half-move is checkmate, not a draw", () => {
    const { game, white } = setup("6k1/5ppp/8/8/8/8/8/R5K1 w - - 99 80");
    game.handle("white", move("a1", "a8"));
    expect(white.payloads("game_over")).toEqual([{ result: "white", reason: "checkmate", winner: "white" }]);
  });
});

describe("moves", () => {
  test("a legal move reaches both players", () => {
    const { game, white, black } = setup();
    game.handle("white", move("e2", "e4"));
    const expected = [{ type: "move" as const, payload: { from: "e2", to: "e4" } }];
    expect(white.messages).toEqual(expected);
    expect(black.messages).toEqual(expected);
  });

  test("extra fields are never relayed", () => {
    const { game, black } = setup();
    const padded = { from: "e2", to: "e4", junk: "x".repeat(1_000) };
    game.handle("white", { type: "move", payload: { move: padded } });
    expect(black.payloads("move")).toEqual([{ from: "e2", to: "e4" }]);
  });

  test.each([
    ["not_your_turn", "black", "e7", "e5"],
    ["illegal_move", "white", "e2", "e5"],
  ] as const)("%s goes to the sender only", (code, color, from, to) => {
    const { game, white, black } = setup();
    const [sender, other] = color === "white" ? [white, black] : [black, white];
    game.handle(color, move(from, to));
    expect(sender.errors()).toEqual([code]);
    expect(sender.messages).toHaveLength(1);
    expect(other.messages).toEqual([]);
    expect(game.status).toBe("active");
  });

  test("a move after a threefold draw is refused", () => {
    const { game, white, black } = setup();
    play(game, `${KNIGHT_SHUFFLE} ${KNIGHT_SHUFFLE}`);
    white.clear();
    black.clear();
    game.handle("white", move("e2", "e4"));
    expect(white.errors()).toEqual(["no_game"]);
    expect(white.messages).toHaveLength(1);
    expect(black.messages).toEqual([]);
  });

  test.each(["q", "r", "b", "n"] as const)("promotes to %s", (piece) => {
    const { game, black } = setup("8/P6k/8/8/8/8/8/K7 w - - 0 1");
    game.handle("white", move("a7", "a8", piece));
    expect(black.payloads("move")).toEqual([{ from: "a7", to: "a8", promotion: piece }]);
  });

  test("a promotion without a chosen piece is illegal", () => {
    const { game, white, black } = setup("8/P6k/8/8/8/8/8/K7 w - - 0 1");
    game.handle("white", move("a7", "a8"));
    expect(white.errors()).toEqual(["illegal_move"]);
    expect(black.messages).toEqual([]);
  });
});

describe("resigning", () => {
  test.each([
    ["white", "black"],
    ["black", "white"],
  ] as const)("%s resigns on any turn", (loser, winner) => {
    const { game, white, black } = setup();
    game.handle(loser, { type: "resign" });
    for (const conn of [white, black]) {
      expect(conn.payloads("game_over")).toEqual([{ result: winner, reason: "resign", winner }]);
    }
  });

  test("both resigning back to back gives one result each", () => {
    const { game, white, black, finished } = setup();
    game.handle("white", { type: "resign" });
    game.handle("black", { type: "resign" });
    for (const conn of [white, black]) {
      expect(conn.payloads("game_over")).toEqual([{ result: "black", reason: "resign", winner: "black" }]);
    }
    expect(finished).toHaveLength(1);
  });

  test("resigning or accepting a draw just after checkmate changes nothing", () => {
    const { game, white, black, finished } = setup();
    play(game, "f2f3 e7e5 g2g4");
    game.handle("white", { type: "offer_draw" });
    game.handle("black", move("d8", "h4"));
    game.handle("white", { type: "resign" });
    game.handle("black", accept(4));
    for (const conn of [white, black]) {
      expect(conn.payloads("game_over")).toEqual([{ result: "black", reason: "checkmate", winner: "black" }]);
    }
    expect(finished).toHaveLength(1);
  });

  test("a resignation crossing an accepted draw leaves the draw", () => {
    const { game, white, black } = setup();
    game.handle("white", { type: "offer_draw" });
    game.handle("black", accept(0));
    game.handle("white", { type: "resign" });
    for (const conn of [white, black]) {
      expect(conn.payloads("game_over")).toEqual([{ result: "draw", reason: "agreement" }]);
    }
  });
});

describe("draw offers", () => {
  const AGREED = [{ result: "draw" as const, reason: "agreement" as const }];

  test("offer then accept", () => {
    const { game, white, black } = setup();
    game.handle("white", { type: "offer_draw" });
    for (const conn of [white, black]) {
      expect(conn.messages).toEqual([{ type: "draw_offered", payload: { by: "white" } }]);
    }
    game.handle("black", accept(0));
    expect(white.payloads("game_over")).toEqual(AGREED);
    expect(black.payloads("game_over")).toEqual(AGREED);
  });

  test("offering back accepts the open offer", () => {
    const { game, white, black } = setup();
    game.handle("white", { type: "offer_draw" });
    game.handle("black", { type: "offer_draw" });
    expect(white.payloads("game_over")).toEqual(AGREED);
    expect(black.payloads("game_over")).toEqual(AGREED);
    expect(white.payloads("draw_offered")).toEqual([{ by: "white" }]);
    expect(black.payloads("draw_offered")).toEqual([{ by: "white" }]);
  });

  test("a repeated offer is confirmed to the offerer only", () => {
    const { game, white, black } = setup();
    game.handle("black", { type: "offer_draw" });
    white.clear();
    black.clear();
    game.handle("black", { type: "offer_draw" });
    expect(black.messages).toEqual([{ type: "draw_offered", payload: { by: "black" } }]);
    expect(white.messages).toEqual([]);
    expect(game.status).toBe("active");
  });

  test("an offer sent before the offerer's own move arrives is confirmed after that move", () => {
    const { game, white } = setup();
    game.handle("white", move("e2", "e4"));
    game.handle("white", { type: "offer_draw" });
    expect(white.messages.map((message) => message.type)).toEqual(["move", "draw_offered"]);
    game.handle("black", accept(1));
    expect(white.payloads("game_over")).toEqual(AGREED);
  });

  test.each([
    ["accept_draw", 0],
    ["accept_draw", 2],
    ["decline_draw", 0],
    ["decline_draw", 2],
  ] as const)("%s for ply %d does not answer the offer at ply 1", (type, ply) => {
    const { game, white, black } = setup();
    game.handle("white", { type: "offer_draw" });
    game.handle("white", move("e2", "e4"));
    game.handle("white", { type: "offer_draw" });
    white.clear();
    black.clear();
    game.handle("black", { type, payload: { ply } });
    expect(white.messages).toEqual([]);
    expect(black.messages).toEqual([]);
    game.handle("black", accept(1));
    expect(white.payloads("game_over")).toEqual(AGREED);
  });

  test("declining tells the offerer and clears the offer", () => {
    const { game, white, black } = setup();
    game.handle("white", { type: "offer_draw" });
    white.clear();
    black.clear();
    game.handle("black", decline(0));
    expect(white.messages).toEqual([{ type: "draw_declined" }]);
    expect(black.messages).toEqual([]);
    game.handle("black", accept(0));
    expect(game.status).toBe("active");
    game.handle("white", { type: "offer_draw" });
    expect(black.payloads("draw_offered")).toHaveLength(1);
  });

  test.each(["white", "black"] as const)("lapses when %s moves", (mover: WireColor) => {
    const { game } = setup();
    if (mover === "black") game.handle("white", move("e2", "e4"));
    game.handle("white", { type: "offer_draw" });
    game.handle(mover, mover === "white" ? move("e2", "e4") : move("e7", "e5"));
    // The current ply, so only the lapse itself can stop this.
    game.handle("black", accept(mover === "white" ? 1 : 2));
    expect(game.status).toBe("active");
  });

  test("survives a rejected move", () => {
    const { game } = setup();
    game.handle("white", { type: "offer_draw" });
    game.handle("white", move("e2", "e5"));
    game.handle("black", accept(0));
    expect(game.status).toBe("finished");
  });

  test("accepting or declining your own offer, or no offer, is ignored", () => {
    const { game, white, black } = setup();
    game.handle("white", accept(0));
    game.handle("black", decline(0));
    expect(white.messages).toEqual([]);
    expect(black.messages).toEqual([]);
    game.handle("white", { type: "offer_draw" });
    white.clear();
    black.clear();
    game.handle("white", accept(0));
    game.handle("white", decline(0));
    expect(white.messages).toEqual([]);
    expect(black.messages).toEqual([]);
    expect(game.status).toBe("active");
  });
});

test("a connection that throws does not break the game for the other player", () => {
  const broken = {
    send() {
      throw new Error("closed");
    },
    close() {
      throw new Error("closed");
    },
  };
  const black = new FakeConn();
  let finishes = 0;
  const game = new Game(broken, black, { onFinish: () => finishes++ });
  game.handle("white", move("e2", "e4"));
  game.handle("black", { type: "resign" });
  expect(black.payloads("move")).toHaveLength(1);
  expect(black.payloads("game_over")).toHaveLength(1);
  expect(finishes).toBe(1);
});
