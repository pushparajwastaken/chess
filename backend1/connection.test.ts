import { describe, expect, test } from "bun:test";
import { EventEmitter } from "node:events";
import { handleConnection } from "./connection.ts";
import { GameManager } from "./GameManager.ts";
import { CLOSE_RATE_LIMITED, CLOSE_REPLACED, CLOSE_TOO_LARGE, RATE_BURST, type ClientMessage } from "./protocol.ts";
import { FakeConn } from "./testConn.ts";

/**
 * Keeps delivering frames after close(), as the npm ws package does. Bun's
 * built-in ws does not, so a test over real sockets cannot cover this.
 */
class FakeSocket extends EventEmitter {
  readonly conn = new FakeConn();

  send(data: string) {
    this.conn.send(data);
  }

  close(code?: number) {
    this.conn.close(code);
  }

  receive(message: ClientMessage | string) {
    this.emit("message", Buffer.from(typeof message === "string" ? message : JSON.stringify(message)));
  }
}

function setup() {
  const manager = new GameManager();
  const connect = () => {
    const socket = new FakeSocket();
    handleConnection(socket, manager);
    return socket;
  };
  const white = connect();
  const black = connect();
  white.receive({ type: "init_game" });
  black.receive({ type: "init_game" });
  const token = white.conn.payloads("init_game")[0]!.token;
  white.conn.clear();
  black.conn.clear();
  return { connect, white, black, token };
}

describe("frames that arrive after the server closed the connection are ignored", () => {
  test("too large", () => {
    const { white, black } = setup();
    white.receive("x".repeat(10_000));
    expect(white.conn.closeCode).toBe(CLOSE_TOO_LARGE);
    white.receive({ type: "resign" });
    expect(white.conn.messages).toEqual([]);
    expect(black.conn.messages).toEqual([]);
    white.emit("close");
    expect(black.conn.messages.map((message) => message.type)).toEqual(["opponent_status"]);
    black.receive({ type: "resign" });
  });

  test("too many", () => {
    const { connect } = setup();
    const socket = connect();
    for (let i = 0; i < RATE_BURST * 2; i++) socket.receive({ type: "ping" });
    expect(socket.conn.closeCode).toBe(CLOSE_RATE_LIMITED);
    expect(socket.conn.payloads("pong").length).toBeLessThan(RATE_BURST * 2);
  });

  test("replaced by another tab", () => {
    const { connect, white, token } = setup();
    connect().receive({ type: "resume", payload: { token } });
    expect(white.conn.closeCode).toBe(CLOSE_REPLACED);
    white.receive({ type: "init_game" });
    white.receive({ type: "resume", payload: { token } });
    expect(white.conn.messages).toEqual([]);

    const seeker = connect();
    seeker.receive({ type: "init_game" });
    expect(seeker.conn.messages).toEqual([]);
  });
});
