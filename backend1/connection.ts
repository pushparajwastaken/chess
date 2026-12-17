import type { RawData } from "ws";
import type { Conn } from "./conn.ts";
import type { GameManager } from "./GameManager.ts";
import {
  CLOSE_RATE_LIMITED,
  CLOSE_TOO_LARGE,
  MAX_MESSAGE_BYTES,
  RATE_BURST,
  RATE_PER_SECOND,
} from "./protocol.ts";
import { TokenBucket } from "./rateLimit.ts";

/** The part of a ws socket used here. */
interface Socket extends Conn {
  on(event: "message", listener: (data: RawData) => void): unknown;
  on(event: "close", listener: () => void): unknown;
}

const byteLength = (data: RawData | string) => {
  if (typeof data === "string") return Buffer.byteLength(data);
  if (Array.isArray(data)) return data.reduce((total, part) => total + part.byteLength, 0);
  return data.byteLength;
};

/** Pass a socket's messages to the game manager, within the size and rate limits. */
export function handleConnection(ws: Socket, gameManager: GameManager): void {
  const bucket = new TokenBucket(RATE_BURST, RATE_PER_SECOND);
  // Bun's built-in ws delivers nothing after close(), but the npm package does. Without
  // this, a connection closed for abuse or replaced by another tab could go on playing.
  let closing = false;
  const conn: Conn = {
    send: (data) => ws.send(data),
    close: (code, reason) => {
      closing = true;
      ws.close(code, reason);
    },
  };

  ws.on("message", (data) => {
    if (closing) return;
    // Bun's ws ignores maxPayload, so the size is checked here. By now Bun has already
    // buffered the whole message, up to its own default limit.
    if (byteLength(data) > MAX_MESSAGE_BYTES) {
      conn.close(CLOSE_TOO_LARGE, "Message too large");
      return;
    }
    if (!bucket.take()) {
      conn.close(CLOSE_RATE_LIMITED, "Too many messages");
      return;
    }
    gameManager.receive(conn, data.toString());
  });

  ws.on("close", () => gameManager.disconnect(conn));
}
