import { Chess } from "chess.js";
import { ChessClock } from "./clock.ts";
import { close, send, sendError, type Conn } from "./conn.ts";
import {
  CLOSE_REPLACED,
  GRACE_MS,
  type ClientMessage,
  type Reason,
  type ServerMessage,
  type WireColor,
  type WireMove,
} from "./protocol.ts";

export type GameCommand = Extract<
  ClientMessage,
  { type: "move" | "resign" | "offer_draw" | "accept_draw" | "decline_draw" }
>;

interface GameOptions {
  /** Called once, when the game has ended or both players have abandoned it. */
  onFinish: (game: Game) => void;
  graceMs?: number;
  /** Tokens the players already hold, from waiting on an invite. */
  tokens?: Record<WireColor, string>;
  /** Starting position, for tests. */
  fen?: string;
}

/**
 * A player who drops is "away" until their grace period ends, then "expired".
 * An expired player has only lost once someone is there to win.
 */
type Presence =
  | { status: "here" }
  | { status: "away"; timer: ReturnType<typeof setTimeout>; endsAt: number }
  | { status: "expired" };

interface Seat {
  conn: Conn;
  presence: Presence;
}

const opponentOf = (color: WireColor): WireColor => (color === "white" ? "black" : "white");

export class Game {
  readonly tokens: Record<WireColor, string>;

  private readonly chess: Chess;
  private readonly seats: Record<WireColor, Seat>;
  private readonly moves: WireMove[] = [];
  private readonly onFinish: (game: Game) => void;
  private readonly graceMs: number;
  private readonly clock = new ChessClock((color) => this.flag(color));
  private drawOfferFrom: WireColor | null = null;
  private finished = false;
  private result: ServerMessage | null = null;

  constructor(white: Conn, black: Conn, opts: GameOptions) {
    this.tokens = opts.tokens ?? { white: crypto.randomUUID(), black: crypto.randomUUID() };
    this.chess = new Chess(opts.fen);
    this.seats = {
      white: { conn: white, presence: { status: "here" } },
      black: { conn: black, presence: { status: "here" } },
    };
    this.onFinish = opts.onFinish;
    this.graceMs = opts.graceMs ?? GRACE_MS;

    for (const color of ["white", "black"] as const) {
      this.tell(color, { type: "init_game", payload: { color, token: this.tokens[color] } });
    }
    this.clock.start(this.turn());
    this.tellClock();
  }

  get status(): "active" | "finished" {
    return this.finished ? "finished" : "active";
  }

  /** False while the game is active, and when both players abandoned it. */
  get hasResult(): boolean {
    return this.result !== null;
  }

  colorOf(conn: Conn): WireColor | null {
    if (this.seats.white.conn === conn) return "white";
    if (this.seats.black.conn === conn) return "black";
    return null;
  }

  connOf(color: WireColor): Conn {
    return this.seats[color].conn;
  }

  handle(color: WireColor, command: GameCommand): void {
    const opponent = opponentOf(color);
    if (this.finished) {
      sendError(this.seats[color].conn, "no_game");
      return;
    }

    switch (command.type) {
      case "move":
        this.move(color, command.payload.move);
        break;
      case "resign":
        this.finish(opponent, "resign");
        break;
      case "offer_draw":
        if (this.drawOfferFrom === opponent) {
          this.finish("draw", "agreement");
        } else {
          const isNew = this.drawOfferFrom === null;
          this.drawOfferFrom = color;
          this.tell(color, { type: "draw_offered", payload: { by: color } });
          if (isNew) this.tell(opponent, { type: "draw_offered", payload: { by: color } });
        }
        break;
      case "accept_draw":
        if (this.answersOffer(opponent, command.payload.ply)) this.finish("draw", "agreement");
        break;
      case "decline_draw":
        if (this.answersOffer(opponent, command.payload.ply)) {
          this.drawOfferFrom = null;
          this.tell(opponent, { type: "draw_declined" });
        }
        break;
    }
  }

  disconnect(color: WireColor): void {
    const seat = this.seats[color];
    if (this.finished || seat.presence.status !== "here") return;

    seat.presence = {
      status: "away",
      timer: setTimeout(() => this.expire(color), this.graceMs),
      endsAt: Date.now() + this.graceMs,
    };
    this.tell(opponentOf(color), {
      type: "opponent_status",
      payload: { connected: false, graceMs: this.graceMs },
    });
  }

  /**
   * Give the seat that `token` belongs to to `conn`. Once the game has a
   * result, only show it to `conn`: there is no seat left to take. False if
   * the token does not open this game.
   */
  resume(token: string, conn: Conn): boolean {
    const color =
      token === this.tokens.white ? "white" : token === this.tokens.black ? "black" : null;
    if (color === null) return false;
    if (this.finished) {
      if (!this.result) return false;
      send(conn, {
        type: "state",
        payload: { color, moves: this.moves, opponentConnected: true, drawOfferFrom: null },
      });
      send(conn, { type: "clock", payload: this.clock.snapshot() });
      send(conn, this.result);
      return true;
    }

    const seat = this.seats[color];
    const opponent = opponentOf(color);
    const opponentPresence = this.seats[opponent].presence;
    const replaced = seat.conn;
    const wasHere = seat.presence.status === "here";

    if (seat.presence.status === "away") clearTimeout(seat.presence.timer);
    seat.conn = conn;
    seat.presence = { status: "here" };
    // Only after the seat has changed hands, so the old connection's close is not taken for the player leaving.
    if (wasHere && replaced !== conn) {
      close(replaced, CLOSE_REPLACED, "This game was opened on another connection");
    }

    this.tell(color, {
      type: "state",
      payload: {
        color,
        moves: this.moves,
        opponentConnected: opponentPresence.status === "here",
        drawOfferFrom: this.drawOfferFrom,
      },
    });
    this.tell(color, { type: "clock", payload: this.clock.snapshot() });
    if (opponentPresence.status === "expired") {
      this.finish(color, "abandon");
      return true;
    }
    if (opponentPresence.status === "away") {
      this.tell(color, {
        type: "opponent_status",
        payload: { connected: false, graceMs: Math.max(0, opponentPresence.endsAt - Date.now()) },
      });
    }
    if (!wasHere) this.tell(opponent, { type: "opponent_status", payload: { connected: true } });
    return true;
  }

  /** An answer that crossed a move was meant for an earlier offer, which has lapsed. */
  private answersOffer(offerer: WireColor, ply: number): boolean {
    return this.drawOfferFrom === offerer && ply === this.moves.length;
  }

  private move(color: WireColor, { from, to, promotion }: WireMove): void {
    const sender = this.seats[color].conn;
    if (this.turn() !== color) {
      sendError(sender, "not_your_turn");
      return;
    }
    // A busy server can handle a late move before the clock's own timer.
    if (this.clock.remaining(color) === 0) {
      this.flag(color);
      return;
    }

    let applied: WireMove;
    try {
      const result = this.chess.move({ from, to, promotion });
      // Rebuilt, so nothing else the client sent is passed on. chess.js ignores a promotion on other moves.
      applied = { from: result.from, to: result.to, ...(result.promotion && { promotion }) };
    } catch {
      sendError(sender, "illegal_move");
      return;
    }

    this.moves.push(applied);
    this.drawOfferFrom = null;
    this.clock.press();
    this.tell("white", { type: "move", payload: applied });
    this.tell("black", { type: "move", payload: applied });

    // Checkmate first: a mating move can also complete the fifty-move count.
    if (this.chess.isCheckmate()) this.finish(color, "checkmate");
    else if (this.chess.isStalemate()) this.finish("draw", "stalemate");
    else if (this.chess.isInsufficientMaterial()) this.finish("draw", "insufficient");
    else if (this.chess.isThreefoldRepetition()) this.finish("draw", "threefold");
    else if (this.chess.isDrawByFiftyMoves()) this.finish("draw", "fifty_move");
    else this.tellClock();
  }

  private turn(): WireColor {
    return this.chess.turn() === "w" ? "white" : "black";
  }

  /** `color` ran out of time. That only loses if the opponent has anything left to checkmate with. */
  private flag(color: WireColor): void {
    const opponent = opponentOf(color);
    const hasMoreThanKing = this.chess
      .board()
      .flat()
      .some((piece) => piece && piece.type !== "k" && piece.color === (opponent === "white" ? "w" : "b"));
    this.finish(hasMoreThanKing ? opponent : "draw", "timeout");
  }

  private expire(color: WireColor): void {
    const opponent = opponentOf(color);
    const opponentStatus = this.seats[opponent].presence.status;
    this.seats[color].presence = { status: "expired" };
    if (opponentStatus === "here") this.finish(opponent, "abandon");
    else if (opponentStatus === "expired") this.end();
  }

  private finish(result: WireColor | "draw", reason: Reason): void {
    if (this.finished) return;
    this.result = {
      type: "game_over",
      payload: { result, reason, ...(result !== "draw" && { winner: result }) },
    };
    this.end();
  }

  private end(): void {
    this.finished = true;
    this.clock.stop();
    for (const { presence } of Object.values(this.seats)) {
      if (presence.status === "away") clearTimeout(presence.timer);
    }
    if (this.result) {
      this.tellClock();
      this.tell("white", this.result);
      this.tell("black", this.result);
    }
    this.onFinish(this);
  }

  private tellClock(): void {
    const message: ServerMessage = { type: "clock", payload: this.clock.snapshot() };
    this.tell("white", message);
    this.tell("black", message);
  }

  private tell(color: WireColor, message: ServerMessage): void {
    const { conn, presence } = this.seats[color];
    if (presence.status === "here") send(conn, message);
  }
}
