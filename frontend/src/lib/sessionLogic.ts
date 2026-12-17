import type { ConnectionStatus } from "./gameConnection";
import { awaitsInvite, toColor, type GameAction, type GameState } from "./gameModel";
import type { ClientMessage, ServerMessage } from "./protocol";

/**
 * Decides what each network event means for the session. Pure: it returns
 * effects, and gameSession carries them out in order.
 */

export type SessionNotice =
  | { kind: "matched"; color: "w" | "b" }
  | { kind: "move-unconfirmed"; resyncing: boolean }
  | { kind: "move-rejected" }
  | { kind: "draw-declined" }
  | { kind: "opponent-returned" }
  | { kind: "game-ended" }
  | { kind: "invite-gone" }
  | { kind: "server-error"; message: string }
  | { kind: "connection-lost-searching" }
  | { kind: "connection-lost-playing" }
  | { kind: "send-failed" };

export type SessionEffect =
  | { type: "dispatch"; action: GameAction }
  | { type: "notify"; notice: SessionNotice }
  | { type: "save_token"; token: string }
  | { type: "clear_token" }
  | { type: "send"; message: ClientMessage }
  | { type: "reconnect" }
  | { type: "seek_on_new_connection" };

const dispatch = (action: GameAction): SessionEffect => ({ type: "dispatch", action });
const notify = (notice: SessionNotice): SessionEffect => ({ type: "notify", notice });

const toLobby = (state: GameState): SessionEffect[] => [
  { type: "clear_token" },
  dispatch({ type: "reset" }),
  notify({ kind: state.invite ? "invite-gone" : "game-ended" }),
];

/** In a game, or looking one up after a page load. */
const expectsGame = (state: GameState) => state.phase === "playing" || state.awaitingState;

export function onServerMessage(state: GameState, message: ServerMessage, now: number): SessionEffect[] {
  switch (message.type) {
    case "init_game": {
      const { color, token } = message.payload;
      if (state.phase === "searching") {
        return [
          token ? { type: "save_token", token } : { type: "clear_token" },
          dispatch({ type: "matched", color, at: now }),
          notify({ kind: "matched", color: color === "white" ? "w" : "b" }),
        ];
      }
      // The match crossed with our Cancel. Resign rather than leave the opponent waiting.
      if (state.phase === "idle" && !state.awaitingState) return [{ type: "send", message: { type: "resign" } }];
      return [];
    }
    case "invite": {
      if (!awaitsInvite(state)) return [];
      const { code, token, host } = message.payload;
      return [{ type: "save_token", token }, dispatch({ type: "invite_open", code, host, at: now })];
    }
    case "move":
      return [dispatch({ type: "server_move", move: message.payload })];
    case "state":
      return [dispatch({ type: "state_synced", ...message.payload, at: now })];
    case "clock":
      return [dispatch({ type: "clock", clocks: { ...message.payload, at: now } })];
    case "game_over":
      if (state.phase === "playing") {
        return [{ type: "clear_token" }, dispatch({ type: "game_over", ...message.payload })];
      }
      return state.awaitingState ? toLobby(state) : [];
    case "opponent_status":
      return [
        dispatch({ type: "opponent_status", ...message.payload, at: now }),
        ...(state.phase === "playing" && message.payload.connected && !state.opponentConnected
          ? [notify({ kind: "opponent-returned" })]
          : []),
      ];
    case "draw_offered":
      return [dispatch({ type: "draw_offer", by: toColor(message.payload.by) === state.color ? "mine" : "theirs" })];
    case "draw_declined":
      return [dispatch({ type: "draw_cleared" }), notify({ kind: "draw-declined" })];
    case "pong":
      return [];
    case "error":
      switch (message.payload.code) {
        case "illegal_move":
        case "not_your_turn":
          return state.pending ? [dispatch({ type: "move_rejected" }), notify({ kind: "move-rejected" })] : [];
        case "no_game":
        case "resume_failed":
          return expectsGame(state) ? toLobby(state) : [];
        case "invite_not_found":
          return state.invite ? toLobby(state) : [];
        case "already_seeking":
          return [];
        case "already_playing":
          // The server ties this connection to a game we know nothing about.
          return state.phase === "searching" ? [{ type: "seek_on_new_connection" }] : [];
        default:
          return [notify({ kind: "server-error", message: message.payload.message })];
      }
  }
}

/** `queued` is a request for a game that had to wait for this connection. */
export function onOpen(state: GameState, token: string | null, queued: ClientMessage | null): SessionEffect[] {
  if (token !== null) {
    return [dispatch({ type: "resume_started" }), { type: "send", message: { type: "resume", payload: { token } } }];
  }
  if (state.awaitingState) return toLobby(state);
  return queued ? [{ type: "send", message: queued }] : [];
}

export function onDrop(state: GameState, hasToken: boolean): SessionEffect[] {
  const lost = dispatch({ type: "connection_lost", canResume: hasToken });
  if (state.phase === "searching" && !(state.invite && hasToken)) {
    return [lost, notify({ kind: "connection-lost-searching" })];
  }
  if (state.phase === "searching") return [lost];
  if (state.phase !== "playing" || state.interrupted) return [];
  // A resumable game shows its own "Reconnecting…" notice for as long as it lasts.
  return hasToken ? [lost] : [lost, notify({ kind: "connection-lost-playing" })];
}

/** A move went unanswered. The connection may be dead, so get the server's version of the game. */
export function onMoveTimeout(state: GameState, id: number, hasToken: boolean): SessionEffect[] {
  if (state.pending?.id !== id) return [];
  const rollback = dispatch({ type: "pending_expired", id });
  const notice = notify({ kind: "move-unconfirmed", resyncing: hasToken });
  return hasToken
    ? [rollback, dispatch({ type: "resume_started" }), { type: "reconnect" }, notice]
    : [rollback, notice];
}

export type ResumeStage = "waiting" | "no-reply" | "unreachable" | "replaced";

/** What to tell a player whose game is being resumed; null when no resume is under way. */
export function resumeStage(state: GameState, connection: ConnectionStatus): ResumeStage | null {
  if (!state.awaitingState) return null;
  if (connection === "replaced") return "replaced";
  if (connection === "offline" || connection === "unconfigured") return "unreachable";
  return connection === "open" && state.resumeStalled ? "no-reply" : "waiting";
}
