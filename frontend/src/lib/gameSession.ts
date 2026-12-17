import type { Square } from "chess.js";
import {
  browserClock,
  createGameConnection,
  type Clock,
  type ConnectionOptions,
  type ConnectionStatus,
} from "./gameConnection";
import { gameReducer, initialGameState, isLive, type GameAction, type GameState, type Invite } from "./gameModel";
import { isInviteCode } from "./inviteLink";
import type { ClientMessage, PromotionPiece } from "./protocol";
import * as resumeToken from "./resumeToken";
import {
  onDrop,
  onMoveTimeout,
  onOpen,
  onServerMessage,
  type SessionEffect,
  type SessionNotice,
} from "./sessionLogic";

/** How long to wait for the server to confirm or reject our move. */
const PENDING_TIMEOUT_MS = 5_000;
/** How long one resume attempt may take before the player is offered a way out. */
const RESUME_TIMEOUT_MS = 10_000;
/** Ignores a double click on Offer draw. Only a time limit, so a lost answer cannot block the button. */
const OFFER_GUARD_MS = 2_000;

export interface SessionSnapshot {
  state: GameState;
  connection: ConnectionStatus;
}

interface SessionOptions {
  /** null when the build has no valid server address. */
  url: string | null;
  createSocket?: ConnectionOptions["createSocket"];
  clock?: Clock;
  token?: Pick<typeof resumeToken, "load" | "save" | "clear">;
}

/** A timer that restarts when its key changes and stops when the key is null. */
function keyedTimer(clock: Clock, ms: number, fire: (key: number) => void) {
  let current: number | null = null;
  let cancel = () => {};
  return (key: number | null) => {
    if (key === current) return;
    cancel();
    current = key;
    cancel = key === null ? () => {} : clock.after(ms, () => fire(key));
  };
}

/**
 * Owns the game state and its connection, and exposes intent-level actions to
 * the UI. What each network event means is decided in sessionLogic.
 */
export function createGameSession({ url, createSocket, clock = browserClock, token = resumeToken }: SessionOptions) {
  let snapshot: SessionSnapshot = {
    state: initialGameState,
    connection: url === null ? "unconfigured" : "connecting",
  };
  let onNotice: (notice: SessionNotice) => void = () => {};
  /** The last request for a game, in case it has to be repeated on a new connection. */
  let request: ClientMessage = { type: "init_game" };
  let requestOnOpen = false;
  let offeredAt: number | null = null;
  const listeners = new Set<() => void>();

  const hasToken = () => token.load() !== null;

  const connection =
    url === null
      ? null
      : createGameConnection({
          url,
          createSocket,
          clock,
          onStatus: (status) => update({ ...snapshot, connection: status }),
          onMessage: (message) => run(onServerMessage(snapshot.state, message, clock.now())),
          onOpen: () => {
            const queued = requestOnOpen ? request : null;
            requestOnOpen = false;
            run(onOpen(snapshot.state, token.load(), queued));
          },
          onDrop: () => {
            requestOnOpen = false;
            run(onDrop(snapshot.state, hasToken()));
          },
        });

  const moveTimer = keyedTimer(clock, PENDING_TIMEOUT_MS, (id) => run(onMoveTimeout(snapshot.state, id, hasToken())));
  const resumeTimer = keyedTimer(clock, RESUME_TIMEOUT_MS, () => dispatch({ type: "resume_stalled" }));

  function update(next: SessionSnapshot) {
    if (next.state === snapshot.state && next.connection === snapshot.connection) return;
    snapshot = next;
    for (const listener of listeners) listener();
  }

  function dispatch(action: GameAction) {
    const state = gameReducer(snapshot.state, action);
    if (state.drawOffer !== snapshot.state.drawOffer) offeredAt = null;
    moveTimer(state.pending?.id ?? null);
    resumeTimer(state.awaitingState ? state.resumeAttempt : null);
    update({ ...snapshot, state });
  }

  function run(effects: SessionEffect[]) {
    for (const effect of effects) {
      switch (effect.type) {
        case "dispatch":
          dispatch(effect.action);
          break;
        case "notify":
          onNotice(effect.notice);
          break;
        case "save_token":
          token.save(effect.token);
          break;
        case "clear_token":
          token.clear();
          break;
        case "send":
          send(effect.message);
          break;
        case "reconnect":
          reconnect();
          break;
        case "seek_on_new_connection":
          seekOnNewConnection();
          break;
      }
    }
  }

  const send = (message: ClientMessage) => connection?.send(message) ?? false;
  const reconnect = () => connection?.reconnect();

  function seekOnNewConnection() {
    requestOnOpen = true;
    reconnect();
  }

  function lookForGame(message: ClientMessage, invite?: Invite) {
    const { phase, awaitingState, interrupted } = snapshot.state;
    if (phase === "searching" || awaitingState || (phase === "playing" && !interrupted)) return;
    token.clear();
    request = message;
    const sent = send(message);
    if (!sent && phase === "idle") {
      onNotice({ kind: "send-failed" });
      return;
    }
    dispatch({ type: "search_started", at: clock.now(), invite });
    if (!sent) seekOnNewConnection();
  }

  function sendInGame(message: ClientMessage): boolean {
    if (!isLive(snapshot.state)) return false;
    const sent = send(message);
    if (!sent) onNotice({ kind: "send-failed" });
    return sent;
  }

  return {
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    setNoticeHandler(handler: (notice: SessionNotice) => void) {
      onNotice = handler;
    },

    start() {
      // A token left by this tab before a reload: show "returning to your game"
      // before the socket opens, so Play is never offered in between.
      if (hasToken()) dispatch({ type: "resume_started" });
      connection?.start();
    },
    stop() {
      moveTimer(null);
      resumeTimer(null);
      connection?.stop();
    },
    /** Call when the page comes back into view or online. */
    checkConnection() {
      // Retries may have run out while the player was in another app, e.g. sending an invite.
      if (snapshot.connection === "offline" && snapshot.state.awaitingState) reconnect();
      else connection?.check();
    },

    /** Join the matchmaking queue. */
    findGame: () => lookForGame({ type: "init_game" }),

    /** Open a private game and wait for a friend to follow its link. */
    createInvite: () => lookForGame({ type: "create_invite" }, { code: null, host: true }),

    joinInvite(code: string) {
      if (isInviteCode(code)) lookForGame({ type: "join_invite", payload: { code } }, { code, host: false });
      else onNotice({ kind: "invite-gone" });
    },

    /** Stop searching, or withdraw from an invite. */
    cancelSearch() {
      requestOnOpen = false;
      token.clear();
      dispatch({ type: "search_cancelled" });
      // Without a connection to cancel on, closing the socket also leaves the queue.
      if (!send({ type: "cancel_seek" })) reconnect();
    },

    /** Return to the lobby from a finished game, or give up on one that can't be reached. */
    backToLobby() {
      const finished = snapshot.state.phase === "over";
      token.clear();
      dispatch({ type: "reset" });
      // An unfinished game may still be tied to this connection on the server.
      if (!finished) reconnect();
    },

    /** Try again now: after retries ran out, no answer, or another tab took over. */
    retryConnection() {
      if (snapshot.state.awaitingState) dispatch({ type: "resume_started" });
      reconnect();
    },

    makeMove(from: Square, to: Square, promotion?: PromotionPiece) {
      if (snapshot.state.pending) return;
      const move = { from, to, ...(promotion ? { promotion } : {}) };
      if (sendInGame({ type: "move", payload: { move } })) dispatch({ type: "local_move", from, to, promotion });
    },

    resign: () => void sendInGame({ type: "resign" }),

    /** Shown as offered only when the server says so: an offer can cross a move or the opponent's own offer. */
    offerDraw() {
      if (snapshot.state.drawOffer !== null) return;
      if (offeredAt !== null && clock.now() - offeredAt < OFFER_GUARD_MS) return;
      if (sendInGame({ type: "offer_draw" })) offeredAt = clock.now();
    },

    // Both answers name the position they were given in. The server ignores one
    // that a move has overtaken, and that move then clears the offer here too.
    acceptDraw() {
      if (snapshot.state.drawOffer !== "theirs") return;
      sendInGame({ type: "accept_draw", payload: { ply: snapshot.state.moves.length } });
    },
    declineDraw() {
      if (snapshot.state.drawOffer !== "theirs") return;
      if (sendInGame({ type: "decline_draw", payload: { ply: snapshot.state.moves.length } })) {
        dispatch({ type: "draw_cleared" });
      }
    },

    viewPly: (ply: number | null) => dispatch({ type: "view_ply", ply }),
  };
}
