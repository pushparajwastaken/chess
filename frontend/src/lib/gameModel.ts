import { Chess, DEFAULT_POSITION, type Color, type Move, type PieceSymbol, type Square } from "chess.js";
import type { Clocks } from "./gameClock";
import type { PromotionPiece, Reason, WireColor, WireMove } from "./protocol";

/**
 * Pure game state for the client.
 *
 * The server is authoritative. The client only:
 *  - replays moves the server broadcast (to render the position + SAN history),
 *  - shows the user's own move optimistically while waiting for the echo,
 *  - uses chess.js (same library the server uses) to *hint* legal moves.
 * Nothing here decides legality or results on the server's behalf.
 */

export type Phase = "idle" | "searching" | "playing" | "over";

export interface PendingMove {
  from: Square;
  to: Square;
  promotion?: PromotionPiece;
  /** Position to display while waiting for the server echo. */
  fen: string;
  move: Move;
  id: number;
}

export interface Outcome {
  result: WireColor | "draw";
  /** null when the server gave no reason (older backends). */
  reason: Reason | null;
}

/** A private game that has not started. */
export interface Invite {
  /** null until the server has created it. */
  code: string | null;
  host: boolean;
}

export interface GameState {
  phase: Phase;
  /** Set while "searching" means waiting for one particular friend. */
  invite: Invite | null;
  color: Color | null;
  /** fens[0] is the start position; fens[i] is the position after moves[i-1]. */
  fens: string[];
  moves: Move[];
  pending: PendingMove | null;
  /** The result exactly as reported by the server's game_over message. */
  outcome: Outcome | null;
  /** null until the server has sent the time, and for good with an older backend. */
  clocks: Clocks | null;
  opponentConnected: boolean;
  /** Client timestamp at which an absent opponent forfeits, if the server gave one. */
  graceEndsAt: number | null;
  drawOffer: "mine" | "theirs" | null;
  searchStartedAt: number | null;
  /** Client timestamp of the match; keys per-game UI state (the server sends no game id). */
  matchedAt: number | null;
  /** True when this page picked the game up part-way, e.g. after a reload. */
  resumed: boolean;
  /**
   * True from a dropped connection or page load until the server's `state`
   * arrives. The board is kept but moves are blocked. While phase is still
   * "idle" this means a stored game is being looked up.
   */
  awaitingState: boolean;
  /** True when the current resume attempt has gone unanswered for too long. */
  resumeStalled: boolean;
  /** Counts attempts, so that each one gets its own time limit. */
  resumeAttempt: number;
  /** True when the connection dropped during a game that has no resume token. */
  interrupted: boolean;
  /** True if a server move could not be replayed locally (board may be wrong). */
  desynced: boolean;
  /** Ply being previewed from the move list; null = live position. */
  viewPly: number | null;
  pendingCounter: number;
}

export type GameAction =
  | { type: "search_started"; at: number; invite?: Invite }
  | { type: "search_cancelled" }
  | { type: "invite_open"; code: string; host: boolean; at: number }
  | { type: "matched"; color: WireColor; at: number }
  | { type: "local_move"; from: Square; to: Square; promotion?: PromotionPiece }
  | { type: "server_move"; move: WireMove }
  | { type: "pending_expired"; id: number }
  | { type: "move_rejected" }
  | {
      type: "state_synced";
      color: WireColor;
      moves: WireMove[];
      opponentConnected: boolean;
      drawOfferFrom: WireColor | null;
      at: number;
    }
  | { type: "clock"; clocks: Clocks }
  | { type: "opponent_status"; connected: boolean; graceMs?: number; at: number }
  | { type: "draw_offer"; by: "mine" | "theirs" }
  | { type: "draw_cleared" }
  | { type: "game_over"; result: WireColor | "draw"; reason: Reason | null }
  | { type: "connection_lost"; canResume: boolean }
  | { type: "resume_started" }
  | { type: "resume_stalled" }
  | { type: "view_ply"; ply: number | null }
  | { type: "reset" };

export const initialGameState: GameState = {
  phase: "idle",
  invite: null,
  color: null,
  fens: [DEFAULT_POSITION],
  moves: [],
  pending: null,
  outcome: null,
  clocks: null,
  opponentConnected: true,
  graceEndsAt: null,
  drawOffer: null,
  searchStartedAt: null,
  matchedAt: null,
  resumed: false,
  awaitingState: false,
  resumeStalled: false,
  resumeAttempt: 0,
  interrupted: false,
  desynced: false,
  viewPly: null,
  pendingCounter: 0,
};

/** Whether the server's word on an open invite is expected: it was asked for, or a stored token turned out to be one. */
export const awaitsInvite = (state: GameState) =>
  state.phase === "searching" ? state.invite !== null : state.phase === "idle" && state.awaitingState;

export const toColor = (c: WireColor): Color => (c === "white" ? "w" : "b");

function tryMove(fen: string, m: { from: string; to: string; promotion?: string }) {
  const chess = new Chess(fen);
  try {
    const move = chess.move({ from: m.from, to: m.to, promotion: m.promotion });
    return { move, fen: chess.fen() };
  } catch {
    return null;
  }
}

export function gameReducer(state: GameState, action: GameAction): GameState {
  switch (action.type) {
    case "search_started":
      return {
        ...initialGameState,
        phase: "searching",
        searchStartedAt: action.at,
        invite: action.invite ?? null,
      };

    case "invite_open":
      if (!awaitsInvite(state)) return state;
      return {
        ...initialGameState,
        phase: "searching",
        searchStartedAt: state.searchStartedAt ?? action.at,
        invite: { code: action.code, host: action.host },
      };

    case "search_cancelled":
      return state.phase === "searching" ? { ...initialGameState } : state;

    case "matched":
      // Only accept a match we asked for (guards against stray/duplicate init_game).
      if (state.phase !== "searching") return state;
      return { ...initialGameState, phase: "playing", color: toColor(action.color), matchedAt: action.at };

    case "local_move": {
      if (!isLive(state) || state.pending || state.color === null) return state;
      const live = state.fens[state.fens.length - 1];
      const result = tryMove(live, action);
      if (!result || result.move.color !== state.color) return state;
      const id = state.pendingCounter + 1;
      return {
        ...state,
        viewPly: null,
        pendingCounter: id,
        pending: { from: action.from, to: action.to, promotion: action.promotion, fen: result.fen, move: result.move, id },
      };
    }

    case "server_move": {
      if (state.phase !== "playing" && state.phase !== "over") return state;
      const live = state.fens[state.fens.length - 1];
      const result = tryMove(live, action.move);
      // The server accepted the move, so any draw offer has lapsed even if we can't show it.
      if (!result) return { ...state, pending: null, drawOffer: null, desynced: true };
      return {
        ...state,
        fens: [...state.fens, result.fen],
        moves: [...state.moves, result.move],
        pending: null,
        drawOffer: null,
      };
    }

    case "pending_expired":
      return state.pending?.id === action.id ? { ...state, pending: null } : state;

    case "move_rejected":
      return state.pending ? { ...state, pending: null } : state;

    case "state_synced": {
      if (state.phase === "over") return state;
      const sameGame = state.phase === "playing";
      const fens = [DEFAULT_POSITION];
      const moves: Move[] = [];
      let desynced = false;
      for (const wire of action.moves) {
        const result = tryMove(fens[fens.length - 1], wire);
        if (!result) {
          desynced = true;
          break;
        }
        fens.push(result.fen);
        moves.push(result.move);
      }
      return {
        ...initialGameState,
        phase: "playing",
        color: toColor(action.color),
        fens,
        moves,
        desynced,
        // Kept so they don't blink: the server's current ones follow straight after.
        clocks: sameGame ? state.clocks : null,
        opponentConnected: action.opponentConnected,
        drawOffer: action.drawOfferFrom === null ? null : action.drawOfferFrom === action.color ? "mine" : "theirs",
        matchedAt: sameGame ? state.matchedAt : action.at,
        resumed: sameGame ? state.resumed : true,
        viewPly: state.viewPly !== null && state.viewPly < moves.length ? state.viewPly : null,
        pendingCounter: state.pendingCounter,
      };
    }

    case "clock":
      return state.phase === "playing" ? { ...state, clocks: action.clocks } : state;

    case "opponent_status":
      if (state.phase !== "playing") return state;
      return {
        ...state,
        opponentConnected: action.connected,
        graceEndsAt: action.connected || action.graceMs === undefined ? null : action.at + action.graceMs,
      };

    case "draw_offer":
      return state.phase === "playing" ? { ...state, drawOffer: action.by } : state;

    case "draw_cleared":
      return state.drawOffer ? { ...state, drawOffer: null } : state;

    case "game_over":
      if (state.phase !== "playing") return state;
      return {
        ...state,
        phase: "over",
        outcome: { result: action.result, reason: action.reason },
        pending: null,
        drawOffer: null,
        graceEndsAt: null,
        awaitingState: false,
        resumeStalled: false,
      };

    case "connection_lost":
      if (state.phase === "searching") {
        // The server keeps an invite open, but not a place in the queue.
        return state.invite && action.canResume ? { ...state, awaitingState: true } : { ...initialGameState };
      }
      if (state.phase !== "playing" || state.awaitingState) return state;
      return {
        ...state,
        pending: null,
        graceEndsAt: null,
        // For a resumable game they keep running, as they do on the server.
        clocks: action.canResume ? state.clocks : null,
        awaitingState: action.canResume,
        interrupted: !action.canResume,
      };

    case "resume_started":
      if (state.phase === "over" || (state.phase === "searching" && !state.invite)) return state;
      return {
        ...state,
        pending: null,
        awaitingState: true,
        resumeStalled: false,
        resumeAttempt: state.resumeAttempt + 1,
      };

    case "resume_stalled":
      return state.awaitingState ? { ...state, resumeStalled: true } : state;

    case "view_ply": {
      const max = state.moves.length;
      if (action.ply === null || action.ply >= max) return { ...state, viewPly: null };
      return { ...state, viewPly: Math.max(0, action.ply) };
    }

    case "reset":
      return { ...initialGameState };
  }
}

/* ---------------------------------------------------------------------------
 * Derived view data
 * ------------------------------------------------------------------------- */

export const PIECE_VALUE: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const CAPTURE_ORDER: PieceSymbol[] = ["q", "r", "b", "n", "p"];

export interface BoardView {
  fen: string;
  lastMove: { from: Square; to: Square } | null;
  checkSquare: Square | null;
  turn: Color;
  isLive: boolean;
  ply: number;
}

export function boardView(state: GameState): BoardView {
  const livePly = state.moves.length;
  if (state.viewPly !== null && state.viewPly < livePly) {
    const ply = state.viewPly;
    const fen = state.fens[ply];
    const m = ply > 0 ? state.moves[ply - 1] : null;
    return { fen, ...positionFlags(fen), lastMove: m ? { from: m.from, to: m.to } : null, isLive: false, ply };
  }
  if (state.pending) {
    const fen = state.pending.fen;
    return {
      fen,
      ...positionFlags(fen),
      lastMove: { from: state.pending.from, to: state.pending.to },
      isLive: true,
      ply: livePly + 1,
    };
  }
  const fen = state.fens[livePly];
  const m = livePly > 0 ? state.moves[livePly - 1] : null;
  return { fen, ...positionFlags(fen), lastMove: m ? { from: m.from, to: m.to } : null, isLive: true, ply: livePly };
}

function positionFlags(fen: string): { checkSquare: Square | null; turn: Color } {
  const chess = new Chess(fen);
  const turn = chess.turn();
  if (!chess.inCheck()) return { checkSquare: null, turn };
  const [king] = chess.findPiece({ type: "k", color: turn });
  return { checkSquare: king ?? null, turn };
}

/** Pieces each side has captured (from confirmed moves), and the material balance. */
export function capturedSummary(moves: Move[], fen: string) {
  const byWhite: PieceSymbol[] = [];
  const byBlack: PieceSymbol[] = [];
  for (const m of moves) {
    if (!m.captured) continue;
    (m.color === "w" ? byWhite : byBlack).push(m.captured);
  }
  const sort = (list: PieceSymbol[]) =>
    [...list].sort((a, b) => CAPTURE_ORDER.indexOf(a) - CAPTURE_ORDER.indexOf(b));

  let material = 0;
  for (const row of new Chess(fen).board()) {
    for (const sq of row) {
      if (sq) material += (sq.color === "w" ? 1 : -1) * PIECE_VALUE[sq.type];
    }
  }
  return { byWhite: sort(byWhite), byBlack: sort(byBlack), whiteAdvantage: material };
}

/** A game in progress that the player can act in right now. */
export const isLive = (state: GameState) =>
  state.phase === "playing" && !state.interrupted && !state.awaitingState;

/** Why the player's own pieces can't be moved right now, or null if nothing needs saying. */
export function blockedMoveHint(state: GameState): string | null {
  if (!isLive(state) || state.pending) return null;
  const view = boardView(state);
  if (!view.isLive) return "You're viewing an earlier move. Go back to live to play.";
  return view.turn === state.color ? null : "It's your opponent's move.";
}

/** "Disconnected, 0:27", or no time when the server didn't say how long. */
export function disconnectedLabel(graceEndsAt: number | null, now: number): string {
  if (graceEndsAt === null) return "Disconnected";
  const seconds = Math.max(0, Math.ceil((graceEndsAt - now) / 1000));
  return `Disconnected, ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export const colorName = (c: Color) => (c === "w" ? "White" : "Black");
