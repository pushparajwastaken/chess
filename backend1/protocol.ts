/**
 * The WebSocket contract between the server and its clients.
 *
 * Keep this file free of runtime imports: the frontend imports its types to
 * check that its own parser has not drifted.
 */

export type WireColor = "white" | "black";
export type PromotionPiece = "q" | "r" | "b" | "n";

export interface WireMove {
  from: string;
  to: string;
  promotion?: PromotionPiece;
}

export type Reason =
  | "checkmate"
  | "stalemate"
  | "threefold"
  | "insufficient"
  | "fifty_move"
  | "resign"
  | "agreement"
  | "abandon"
  /** With result "draw" when the player who still had time could never checkmate. */
  | "timeout";

export type ErrorCode =
  | "bad_message"
  | "illegal_move"
  | "not_your_turn"
  | "no_game"
  | "already_seeking"
  | "already_playing"
  | "resume_failed"
  | "invite_not_found";

export type ClientMessage =
  | { type: "init_game" }
  /** Leaves the queue, or an invite that has not become a game yet. */
  | { type: "cancel_seek" }
  | { type: "create_invite" }
  | { type: "join_invite"; payload: { code: string } }
  | { type: "resign" }
  | { type: "offer_draw" }
  /**
   * `ply` is the number of moves played when the player answered. An offer
   * always belongs to the current ply, so an answer that crosses a move cannot
   * reach a later offer.
   */
  | { type: "accept_draw"; payload: { ply: number } }
  | { type: "decline_draw"; payload: { ply: number } }
  | { type: "move"; payload: { move: WireMove } }
  | { type: "resume"; payload: { token: string } }
  /** Answered with `pong` in any state, so a client can tell that the connection is alive. */
  | { type: "ping" };

export type ServerMessage =
  | { type: "init_game"; payload: { color: WireColor; token: string } }
  /**
   * The player is waiting for the other side of an invite. `code` is for
   * sharing. `token` is private: it resumes the wait, and then the game.
   */
  | { type: "invite"; payload: { code: string; token: string; host: boolean } }
  | { type: "move"; payload: WireMove }
  | {
      type: "game_over";
      /** `winner` repeats a decisive `result` for clients that predate `result`. */
      payload: { result: WireColor | "draw"; reason: Reason; winner?: WireColor };
    }
  | {
      type: "state";
      payload: {
        color: WireColor;
        moves: WireMove[];
        opponentConnected: boolean;
        drawOfferFrom: WireColor | null;
      };
    }
  /**
   * Milliseconds each player has left at the moment of sending, and whose clock
   * is running (null once the game is over). Sent when the game starts, after
   * every move, after `state`, and before `game_over`.
   */
  | { type: "clock"; payload: { white: number; black: number; running: WireColor | null } }
  | { type: "opponent_status"; payload: { connected: boolean; graceMs?: number } }
  /** Sent to both players, so the offerer knows which side of a move the offer landed on. */
  | { type: "draw_offered"; payload: { by: WireColor } }
  | { type: "draw_declined" }
  | { type: "pong" }
  | { type: "error"; payload: { code: ErrorCode; message: string } };

/** Each player's thinking time for the whole game, and what they get back after each move. */
export const CLOCK_INITIAL_MS = 600_000;
export const CLOCK_INCREMENT_MS = 5_000;

export const GRACE_MS = 30_000;
/** How long a finished game's tokens still answer `resume` with the result. */
export const FINISHED_MS = 60_000;
/** How long an invite lasts with nobody connected to it, e.g. while its link is being sent from a phone. */
export const INVITE_IDLE_MS = 30 * 60_000;
export const HEARTBEAT_MS = 25_000;
export const MAX_MESSAGE_BYTES = 4_096;
export const RATE_BURST = 20;
export const RATE_PER_SECOND = 10;

export const CLOSE_RATE_LIMITED = 1008;
export const CLOSE_TOO_LARGE = 1009;
/** The player resumed this game on another connection. */
export const CLOSE_REPLACED = 4001;

const SQUARE = /^[a-h][1-8]$/;
const PROMOTION = /^[qrbn]$/;
const INVITE_CODE = /^[a-z0-9]{8}$/;
const MAX_TOKEN_LENGTH = 100;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Only {from, to, promotion?} objects are moves. chess.js also accepts text
 * ("e4") and null moves (null or "--", which pass the turn), so those must be
 * stopped here.
 */
function parseMove(value: unknown): WireMove | null {
  if (!isObject(value)) return null;
  const { from, to, promotion } = value;
  if (typeof from !== "string" || !SQUARE.test(from)) return null;
  if (typeof to !== "string" || !SQUARE.test(to)) return null;
  if (promotion === undefined) return { from, to };
  if (typeof promotion !== "string" || !PROMOTION.test(promotion)) return null;
  return { from, to, promotion: promotion as PromotionPiece };
}

/** Parse an incoming frame. Returns null for anything that is not a valid message. */
export function parseClientMessage(raw: string): ClientMessage | null {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isObject(data)) return null;

  switch (data.type) {
    case "init_game":
    case "cancel_seek":
    case "create_invite":
    case "resign":
    case "offer_draw":
    case "ping":
      return { type: data.type };
    case "join_invite": {
      const code = isObject(data.payload) ? data.payload.code : undefined;
      if (typeof code !== "string" || !INVITE_CODE.test(code)) return null;
      return { type: "join_invite", payload: { code } };
    }
    case "accept_draw":
    case "decline_draw": {
      const ply = isObject(data.payload) ? data.payload.ply : undefined;
      if (typeof ply !== "number" || !Number.isSafeInteger(ply) || ply < 0) return null;
      return { type: data.type, payload: { ply } };
    }
    case "move": {
      const move = isObject(data.payload) ? parseMove(data.payload.move) : null;
      return move && { type: "move", payload: { move } };
    }
    case "resume": {
      const token = isObject(data.payload) ? data.payload.token : undefined;
      if (typeof token !== "string" || token.length === 0 || token.length > MAX_TOKEN_LENGTH) return null;
      return { type: "resume", payload: { token } };
    }
    default:
      return null;
  }
}
