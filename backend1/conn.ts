import type { ErrorCode, ServerMessage } from "./protocol.ts";

export interface Conn {
  send(data: string): void;
  close(code?: number, reason?: string): void;
}

const ERROR_TEXT: Record<ErrorCode, string> = {
  bad_message: "That message could not be understood.",
  illegal_move: "That move is not legal.",
  not_your_turn: "It is not your turn.",
  no_game: "You are not in an active game.",
  already_seeking: "You are already looking for an opponent.",
  already_playing: "You are already in a game.",
  resume_failed: "That game has ended.",
  invite_not_found: "That invite is no longer available.",
};

/**
 * A socket can close at any moment, and the close event deals with that. A
 * failed send must not stop the other player from being told something.
 */
export function send(conn: Conn, message: ServerMessage): void {
  try {
    conn.send(JSON.stringify(message));
  } catch {
    // Already closed.
  }
}

export function sendError(conn: Conn, code: ErrorCode): void {
  send(conn, { type: "error", payload: { code, message: ERROR_TEXT[code] } });
}

export function close(conn: Conn, code: number, reason: string): void {
  try {
    conn.close(code, reason);
  } catch {
    // Already closed.
  }
}
