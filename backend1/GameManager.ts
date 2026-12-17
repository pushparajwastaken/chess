import { send, sendError, type Conn } from "./conn.ts";
import { Game } from "./Game.ts";
import { Invites } from "./invites.ts";
import { FINISHED_MS, parseClientMessage } from "./protocol.ts";

/**
 * Pairs players and routes their messages. `byConn` holds only connections
 * with a seat in an active game; `byToken` also keeps finished games for a
 * while, so that a player who was away can see the result.
 */
export class GameManager {
  private seeker: Conn | null = null;
  private readonly byConn = new Map<Conn, Game>();
  private readonly byToken = new Map<string, Game>();
  private readonly invites = new Invites((white, black) =>
    this.startGame(white.conn, black.conn, { white: white.token, black: black.token }),
  );

  receive(conn: Conn, raw: string): void {
    const message = parseClientMessage(raw);
    if (!message) {
      sendError(conn, "bad_message");
      return;
    }

    switch (message.type) {
      case "init_game":
        this.seek(conn);
        break;
      case "cancel_seek":
        this.cancelSeek(conn);
        this.invites.leave(conn);
        break;
      case "create_invite":
        if (this.isFree(conn)) this.invites.create(conn);
        break;
      case "join_invite":
        if (this.isFree(conn)) this.invites.join(conn, message.payload.code);
        break;
      case "resume":
        this.resume(conn, message.payload.token);
        break;
      case "ping":
        send(conn, { type: "pong" });
        break;
      default: {
        const game = this.byConn.get(conn);
        const color = game?.colorOf(conn);
        if (game && color) game.handle(color, message);
        else sendError(conn, "no_game");
      }
    }
  }

  disconnect(conn: Conn): void {
    this.cancelSeek(conn);
    this.invites.disconnect(conn);
    const game = this.byConn.get(conn);
    const color = game?.colorOf(conn);
    this.byConn.delete(conn);
    if (game && color) game.disconnect(color);
  }

  /** Whether the connection may start looking for a game. If not, it is told why. */
  private isFree(conn: Conn): boolean {
    if (this.byConn.has(conn)) sendError(conn, "already_playing");
    else if (this.seeker === conn || this.invites.has(conn)) sendError(conn, "already_seeking");
    else return true;
    return false;
  }

  private seek(conn: Conn): void {
    if (!this.isFree(conn)) return;
    if (this.seeker === null) {
      this.seeker = conn;
      return;
    }

    const white = this.seeker;
    this.seeker = null;
    this.startGame(white, conn);
  }

  private startGame(white: Conn, black: Conn, tokens?: Game["tokens"]): void {
    const game = new Game(white, black, { onFinish: (finished) => this.release(finished), tokens });
    this.byConn.set(white, game);
    this.byConn.set(black, game);
    this.byToken.set(game.tokens.white, game);
    this.byToken.set(game.tokens.black, game);
  }

  private cancelSeek(conn: Conn): void {
    if (this.seeker === conn) this.seeker = null;
  }

  private resume(conn: Conn, token: string): void {
    this.cancelSeek(conn);

    const current = this.byConn.get(conn);
    const currentColor = current?.colorOf(conn);
    if (current && currentColor && current.tokens[currentColor] !== token) {
      sendError(conn, "already_playing");
      return;
    }

    if (this.invites.resume(conn, token)) return;

    const game = this.byToken.get(token);
    if (!game) {
      sendError(conn, "resume_failed");
      return;
    }

    if (game.status === "active") {
      // Before game.resume, which can finish the game and so release the connection again.
      this.byConn.delete(game.connOf(game.tokens.white === token ? "white" : "black"));
      this.byConn.set(conn, game);
    }
    game.resume(token, conn);
  }

  private release(game: Game): void {
    this.byConn.delete(game.connOf("white"));
    this.byConn.delete(game.connOf("black"));
    if (game.hasResult) setTimeout(() => this.forget(game), FINISHED_MS).unref();
    else this.forget(game);
  }

  private forget(game: Game): void {
    this.byToken.delete(game.tokens.white);
    this.byToken.delete(game.tokens.black);
  }
}
