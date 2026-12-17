/**
 * The client's view of the WebSocket contract in backend1/protocol.ts.
 *
 * It is slightly looser than the server's: fields that an older backend leaves
 * out (the token, the result reason, the error code) are optional or null here.
 * protocol.test.ts checks this file against the server's types.
 */

export type WireColor = "white" | "black";
export type PromotionPiece = "q" | "r" | "b" | "n";

export interface WireMove {
  from: string;
  to: string;
  promotion?: PromotionPiece;
}

const REASONS = [
  "checkmate",
  "stalemate",
  "threefold",
  "insufficient",
  "fifty_move",
  "resign",
  "agreement",
  "abandon",
  "timeout",
] as const;
export type Reason = (typeof REASONS)[number];

const ERROR_CODES = [
  "bad_message",
  "illegal_move",
  "not_your_turn",
  "no_game",
  "already_seeking",
  "already_playing",
  "resume_failed",
  "invite_not_found",
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export type ServerMessage =
  | { type: "init_game"; payload: { color: WireColor; token?: string } }
  /** Waiting for the other side of an invite. `token` is private, `code` goes in the link. */
  | { type: "invite"; payload: { code: string; token: string; host: boolean } }
  | { type: "move"; payload: WireMove }
  | { type: "game_over"; payload: { result: WireColor | "draw"; reason: Reason | null } }
  | {
      type: "state";
      payload: {
        color: WireColor;
        moves: WireMove[];
        opponentConnected: boolean;
        drawOfferFrom: WireColor | null;
      };
    }
  /** Never sent by an older backend, whose games have no clocks. */
  | { type: "clock"; payload: { white: number; black: number; running: WireColor | null } }
  | { type: "opponent_status"; payload: { connected: boolean; graceMs?: number } }
  | { type: "draw_offered"; payload: { by: WireColor } }
  | { type: "draw_declined" }
  | { type: "pong" }
  | { type: "error"; payload: { code: ErrorCode | null; message: string } };

export type ClientMessage =
  | { type: "init_game" }
  | { type: "cancel_seek" }
  | { type: "create_invite" }
  | { type: "join_invite"; payload: { code: string } }
  | { type: "resign" }
  | { type: "offer_draw" }
  | { type: "accept_draw"; payload: { ply: number } }
  | { type: "decline_draw"; payload: { ply: number } }
  | { type: "move"; payload: { move: WireMove } }
  | { type: "resume"; payload: { token: string } }
  | { type: "ping" };

/** Close code: the same game was resumed on another connection. */
export const CLOSE_REPLACED = 4001;

const SQUARE = /^[a-h][1-8]$/;
const PROMOTION = /^[qrbn]$/;

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const isColor = (v: unknown): v is WireColor => v === "white" || v === "black";
const oneOf = <T extends string>(list: readonly T[], v: unknown): T | null => list.find((item) => item === v) ?? null;

function parseMove(v: unknown): WireMove | null {
  if (!isObject(v)) return null;
  const { from, to, promotion } = v;
  if (typeof from !== "string" || !SQUARE.test(from)) return null;
  if (typeof to !== "string" || !SQUARE.test(to)) return null;
  return typeof promotion === "string" && PROMOTION.test(promotion)
    ? { from, to, promotion: promotion as PromotionPiece }
    : { from, to };
}

/**
 * Defensive parse of an incoming frame. Unknown or malformed messages return
 * null so that a bad frame can never crash the UI.
 */
export function parseServerMessage(raw: unknown): ServerMessage | null {
  if (typeof raw !== "string") return null;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isObject(data)) return null;
  const payload = isObject(data.payload) ? data.payload : {};

  switch (data.type) {
    case "init_game": {
      const { color, token } = payload;
      if (!isColor(color)) return null;
      return {
        type: "init_game",
        payload: { color, ...(typeof token === "string" && token !== "" ? { token } : {}) },
      };
    }
    case "invite": {
      const { code, token, host } = payload;
      if (typeof code !== "string" || typeof token !== "string" || typeof host !== "boolean") return null;
      return { type: "invite", payload: { code, token, host } };
    }
    case "move": {
      const move = parseMove(payload);
      return move && { type: "move", payload: move };
    }
    case "game_over": {
      // An older backend sends only `winner`.
      const result = payload.result ?? payload.winner;
      if (result !== "draw" && !isColor(result)) return null;
      return { type: "game_over", payload: { result, reason: oneOf(REASONS, payload.reason) } };
    }
    case "state": {
      const { color, opponentConnected, drawOfferFrom } = payload;
      if (!isColor(color) || !Array.isArray(payload.moves) || typeof opponentConnected !== "boolean") return null;
      const moves: WireMove[] = [];
      for (const item of payload.moves) {
        const move = parseMove(item);
        if (!move) return null;
        moves.push(move);
      }
      return {
        type: "state",
        payload: { color, moves, opponentConnected, drawOfferFrom: isColor(drawOfferFrom) ? drawOfferFrom : null },
      };
    }
    case "clock": {
      const { white, black, running } = payload;
      if (typeof white !== "number" || typeof black !== "number" || white < 0 || black < 0) return null;
      return { type: "clock", payload: { white, black, running: isColor(running) ? running : null } };
    }
    case "opponent_status": {
      const { connected, graceMs } = payload;
      if (typeof connected !== "boolean") return null;
      return {
        type: "opponent_status",
        payload: { connected, ...(typeof graceMs === "number" && graceMs >= 0 ? { graceMs } : {}) },
      };
    }
    case "draw_offered":
      return isColor(payload.by) ? { type: "draw_offered", payload: { by: payload.by } } : null;
    case "draw_declined":
    case "pong":
      return { type: data.type };
    case "error":
      return {
        type: "error",
        payload: {
          code: oneOf(ERROR_CODES, payload.code),
          message: typeof payload.message === "string" ? payload.message : "Unknown server error",
        },
      };
    default:
      return null;
  }
}
