"use client";

import type { Color, Square } from "chess.js";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { ChessBoard } from "@/components/chess/ChessBoard";
import { Button, IconButton } from "@/components/ui/Button";
import { ListIcon, RefreshIcon } from "@/components/ui/icons";
import { Logo } from "@/components/ui/Logo";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { TIME_CONTROL } from "@/lib/gameClock";
import { blockedMoveHint, boardView, capturedSummary, colorName, isLive } from "@/lib/gameModel";
import { inviteFrom } from "@/lib/inviteLink";
import type { PromotionPiece } from "@/lib/protocol";
import * as resumeToken from "@/lib/resumeToken";
import { useGameSession, type SessionNotice } from "@/lib/useGameSession";
import { ConnectionIndicator } from "./ConnectionIndicator";
import { DrawOffer, GameControls, ResignDialog } from "./GameControls";
import { GameResult, summarizeResult } from "./GameResult";
import { MatchmakingPanel } from "./MatchmakingPanel";
import { MoveHistory, MoveNav } from "./MoveHistory";
import { DisconnectedStatus, PlayerPanel } from "./PlayerPanel";
import { ResumeNotice } from "./ResumeNotice";

/** Tailwind's `lg` breakpoint, where the side panel replaces the Moves dialog. */
const LG_QUERY = "(min-width: 64rem)";

const noSubscription = () => () => {};

export function PlayScreen() {
  const { toast } = useToast();

  const onNotice = useCallback(
    (n: SessionNotice) => {
      switch (n.kind) {
        case "matched":
          toast(`Match found — you play ${colorName(n.color)}`, "success");
          break;
        case "move-unconfirmed":
          toast(
            n.resyncing
              ? "The server didn't confirm that move. Checking the game with the server…"
              : "The server didn't confirm that move, so it was taken back.",
            "warning",
          );
          break;
        case "move-rejected":
          toast("The server didn't accept that move, so it was taken back.", "warning");
          break;
        case "draw-declined":
          toast("Your opponent declined the draw.");
          break;
        case "opponent-returned":
          toast("Your opponent is back.", "success");
          break;
        case "game-ended":
          toast("That game has ended.", "warning");
          break;
        case "invite-gone":
          toast("That invite is no longer open. A new link is needed.", "warning");
          break;
        case "server-error":
          toast(`Server error: ${n.message}`, "danger");
          break;
        case "connection-lost-searching":
          toast("Connection lost — your search was cancelled.", "warning");
          break;
        case "connection-lost-playing":
          toast("Connection to the server was lost.", "danger");
          break;
        case "send-failed":
          toast("Not connected to the server.", "danger");
          break;
      }
    },
    [toast],
  );

  const session = useGameSession(onNotice);
  const { state, connection, resumeStage } = session;
  const view = boardView(state);
  const live = isLive(state);
  const inGame = state.phase === "playing" || state.phase === "over";

  const linkedInvite = useSyncExternalStore(noSubscription, () => inviteFrom(window.location.search), () => null);
  const [inviteHandled, setInviteHandled] = useState(false);
  const inviteCode = inviteHandled ? null : linkedInvite;
  // The link works once, so take it out of the address: a reload should not offer it again.
  const finishInvite = () => {
    setInviteHandled(true);
    window.history.replaceState(null, "", window.location.pathname);
  };

  // Per-game UI state, keyed by the match so it resets for each new game.
  const gameKey = state.matchedAt ?? 0;
  const [flip, setFlip] = useState({ key: 0, flipped: false });
  const flipped = flip.key === gameKey && flip.flipped;
  const [resultDismissedFor, setResultDismissedFor] = useState<number | null>(null);
  const [movesOpen, setMovesOpen] = useState(false);
  const [resignAskedFor, setResignAskedFor] = useState<number | null>(null);
  const boardSectionRef = useRef<HTMLElement>(null);

  const baseOrientation: Color = state.color ?? "w";
  const orientation: Color = flipped ? (baseOrientation === "w" ? "b" : "w") : baseOrientation;
  const myColor = state.color;
  const opponentColor: Color | null = myColor ? (myColor === "w" ? "b" : "w") : null;

  const captured = useMemo(() => capturedSummary(state.moves, view.fen), [state.moves, view.fen]);
  const result = useMemo(() => state.outcome && summarizeResult(state.outcome, myColor), [state.outcome, myColor]);

  const myTurn = live && myColor !== null && view.turn === myColor;
  const interactive = myTurn && view.isLive && !state.pending;

  // A reload normally returns to the game, so only warn when it would not:
  // the browser blocks storage, or an older server sent no token.
  useEffect(() => {
    if (state.phase !== "playing" || state.interrupted) return;
    const handler = (e: BeforeUnloadEvent) => {
      if (!resumeToken.survivesReload()) e.preventDefault();
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [state.phase, state.interrupted]);

  // Someone waiting for a friend is often in another tab when the game starts.
  useEffect(() => {
    if (!myTurn) return;
    const title = document.title;
    document.title = "Your move · Nocturne";
    return () => {
      document.title = title;
    };
  }, [myTurn]);

  // Past this width the Moves dialog is hidden by CSS but would keep the page blocked.
  useEffect(() => {
    const query = window.matchMedia(LG_QUERY);
    const closeWhenWide = () => {
      if (query.matches) setMovesOpen(false);
    };
    query.addEventListener("change", closeWhenWide);
    return () => query.removeEventListener("change", closeWhenWide);
  }, []);

  const onMove = useCallback(
    (from: Square, to: Square, promotion?: PromotionPiece) => session.makeMove(from, to, promotion),
    [session],
  );
  const onBlocked = useCallback((hint: string) => toast(hint), [toast]);

  const lastConfirmed = state.moves[state.moves.length - 1];

  const statusLine = (() => {
    if (resumeStage === "replaced") return "Open in another tab";
    if (resumeStage === "waiting") return "Reconnecting…";
    if (resumeStage !== null || state.interrupted) return "Disconnected";
    if (state.phase === "over") return "Game over";
    if (state.pending) return "Sending move…";
    if (!view.isLive) return `Viewing move ${Math.ceil(view.ply / 2)}`;
    return myTurn ? "Your move" : "Opponent to move";
  })();

  const topPlayer = {
    name: "Opponent",
    subtitle: inGame
      ? "Anonymous"
      : state.invite
        ? "Your friend"
        : state.phase === "searching"
          ? "Searching…"
          : "Waiting for a game",
    color: opponentColor,
    isTurn: live && view.isLive && opponentColor !== null && view.turn === opponentColor && !state.pending,
    status: live && !state.opponentConnected && (
      <DisconnectedStatus key={state.graceEndsAt} graceEndsAt={state.graceEndsAt} />
    ),
    captured: opponentColor === "w" ? captured.byWhite : opponentColor === "b" ? captured.byBlack : [],
    advantage:
      opponentColor === null ? 0 : opponentColor === "w" ? captured.whiteAdvantage : -captured.whiteAdvantage,
  };
  const bottomPlayer = {
    name: "You",
    subtitle: myColor ? `Playing ${colorName(myColor)}` : "Anonymous",
    color: myColor,
    isTurn: interactive,
    captured: myColor === "w" ? captured.byWhite : myColor === "b" ? captured.byBlack : [],
    advantage: myColor === null ? 0 : myColor === "w" ? captured.whiteAdvantage : -captured.whiteAdvantage,
  };
  // When the board is flipped, the strips follow the pieces.
  const [stripTop, stripBottom] = flipped ? [bottomPlayer, topPlayer] : [topPlayer, bottomPlayer];

  const resumeNotice = resumeStage !== null && (
    <ResumeNotice
      stage={resumeStage}
      stalled={state.resumeStalled}
      invite={state.invite !== null}
      returning={!inGame && !state.invite}
      onRetry={session.retryConnection}
      onGiveUp={session.backToLobby}
    />
  );

  const interruptedBanner = state.interrupted && (
    <div role="alert" className="animate-fade-in space-y-3 rounded-panel border border-danger/40 bg-raised p-4">
      <div>
        <p className="text-label font-semibold text-fg">Connection lost</p>
        <p className="mt-1 text-caption text-fg-muted">This game can&apos;t be resumed.</p>
      </div>
      <Button
        variant="primary"
        size="sm"
        icon={<RefreshIcon width={16} height={16} />}
        onClick={session.findGame}
      >
        Find a new game
      </Button>
    </div>
  );

  const drawOffer = live && state.drawOffer === "theirs" && (
    <DrawOffer onAccept={session.acceptDraw} onDecline={session.declineDraw} returnFocusTo={boardSectionRef} />
  );

  // At most one at a time: the connection notices make a draw offer unanswerable.
  const urgentNotice = resumeNotice || interruptedBanner || drawOffer;

  const desyncBanner = state.desynced && (
    <p role="alert" className="rounded-control border border-warning/35 bg-warning/8 px-3 py-2 text-caption text-fg-muted">
      A move from the server couldn&apos;t be shown, so this board may be out of date. Reload the page to fetch the game
      again.
    </p>
  );

  const controls = {
    inProgress: state.phase === "playing" && !state.interrupted,
    canAct: live,
    drawOffer: state.drawOffer,
    onFlip: () => setFlip({ key: gameKey, flipped: !flipped }),
    onOfferDraw: session.offerDraw,
    onResign: () => setResignAskedFor(gameKey),
    onBackToLobby: session.backToLobby,
  };

  const overSummary = result && (
    <div className="animate-fade-in rounded-panel border border-line bg-raised p-4">
      <p className="text-caption uppercase tracking-[0.14em] text-fg-subtle">Result</p>
      <p className="mt-1 font-display text-heading font-medium text-fg">{result.title}</p>
      <p className="text-caption text-fg-muted">{result.detail}</p>
      <div className="mt-3 flex gap-2">
        <Button variant="primary" size="sm" onClick={session.findGame}>
          New game
        </Button>
        <Button variant="ghost" size="sm" onClick={() => setResultDismissedFor(null)}>
          Show result
        </Button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-dvh flex-col">
      {/* Header */}
      <header className="flex h-[var(--header-h)] shrink-0 items-center justify-between border-b border-line px-3 sm:px-6">
        <Logo />
        <ConnectionIndicator status={connection} onRetry={session.retryConnection} />
      </header>

      <main
        className={`flex flex-1 flex-col lg:flex-row lg:items-start lg:justify-center lg:gap-8 lg:px-8 lg:py-6 ${
          inGame ? "pb-[calc(64px+env(safe-area-inset-bottom))] lg:pb-6" : ""
        }`}
      >
        {/* Board column */}
        <section
          ref={boardSectionRef}
          tabIndex={-1}
          className="flex flex-col items-center sm:pt-4 lg:pt-0"
          aria-label="Game"
        >
          <div style={{ width: "var(--board-size)" }}>
            <PlayerPanel {...stripTop} clocks={state.clocks}isYou={stripTop === bottomPlayer} />

            <div className="relative">
              <ChessBoard
                fen={view.fen}
                orientation={orientation}
                interactive={interactive}
                playerColor={myColor}
                lastMove={view.lastMove}
                checkSquare={view.checkSquare}
                onMove={inGame ? onMove : undefined}
                blockedHint={blockedMoveHint(state)}
                onBlocked={onBlocked}
                label={
                  inGame
                    ? `Chessboard, you play ${myColor ? colorName(myColor) : ""}. ${statusLine}.`
                    : "Chessboard, starting position"
                }
              />

              {/* Lobby veil: the board is a preview until a game starts */}
              {!inGame && (
                <div
                  aria-hidden
                  className={`pointer-events-none absolute inset-0 rounded-board bg-canvas/35 transition-opacity duration-300 ${
                    state.phase === "searching" ? "opacity-100" : "opacity-60"
                  }`}
                />
              )}

              {/* Match-found badge */}
              {state.phase === "playing" && state.matchedAt && !state.resumed && state.moves.length === 0 && (
                <div
                  key={state.matchedAt}
                  className="pointer-events-none absolute left-1/2 top-1/2 z-30 animate-badge rounded-panel border border-line-strong bg-surface/95 px-6 py-4 text-center shadow-overlay"
                >
                  <p className="text-caption uppercase tracking-[0.14em] text-brass">Match found</p>
                  <p className="mt-1 font-display text-title font-medium text-fg">
                    You play {myColor ? colorName(myColor) : ""}
                  </p>
                </div>
              )}

              {/* History preview chip */}
              {inGame && !view.isLive && (
                <button
                  type="button"
                  onClick={() => session.viewPly(null)}
                  className="absolute bottom-3 left-1/2 z-30 -translate-x-1/2 animate-fade-in rounded-full border border-line-strong bg-surface/95 px-4 py-2 text-caption font-medium text-fg shadow-overlay transition-colors hover:bg-raised"
                >
                  Viewing move {Math.ceil(view.ply / 2)} · Back to live
                </button>
              )}
            </div>

            <PlayerPanel {...stripBottom} clocks={state.clocks}isYou={stripBottom === bottomPlayer} />
          </div>

          {/* Mobile / tablet: compact move strip + messages under the board */}
          {inGame && (
            <div className="w-full space-y-3 lg:hidden" style={{ maxWidth: "var(--board-size)" }}>
              <div className="border-y border-line sm:rounded-panel sm:border">
                <MoveHistory
                  layout="strip"
                  moves={state.moves}
                  shownPly={view.ply}
                  pending={state.pending?.move}
                  onSelect={session.viewPly}
                />
              </div>
              <div className="space-y-3 px-3 sm:px-0">
                {desyncBanner}
                {overSummary}
              </div>
            </div>
          )}
        </section>

        {/* Lobby panel (all sizes) */}
        {!inGame && (
          <aside
            className={`w-full px-4 py-6 sm:mx-auto sm:max-w-[var(--board-size)] sm:px-0 lg:mx-0 lg:w-[var(--side-panel-w)] lg:max-w-none lg:py-[var(--strip-h)] ${
              // On a phone the link and the Join button would be below the fold.
              state.invite || inviteCode !== null ? "order-first lg:order-none" : ""
            }`}
          >
            <div className="lg:rounded-panel lg:border lg:border-line lg:bg-surface lg:p-6">
              {resumeNotice && connection !== "unconfigured" ? (
                resumeNotice
              ) : (
                <MatchmakingPanel
                  phase={state.phase === "searching" ? "searching" : "idle"}
                  connection={connection}
                  searchStartedAt={state.searchStartedAt}
                  invite={state.invite}
                  invited={inviteCode !== null}
                  onPlay={session.findGame}
                  onInvite={session.createInvite}
                  onJoin={() => {
                    if (inviteCode !== null) session.joinInvite(inviteCode);
                    finishInvite();
                  }}
                  onDismissInvite={finishInvite}
                  onCancel={session.cancelSearch}
                  onRetryConnection={session.retryConnection}
                />
              )}
            </div>
          </aside>
        )}

        {/* Desktop game side panel */}
        {inGame && (
          <aside
            className="hidden w-[var(--side-panel-w)] flex-col overflow-hidden rounded-panel border border-line bg-surface lg:flex"
            style={{ height: "calc(var(--board-size) + 2 * var(--strip-h))" }}
            aria-label="Game panel"
          >
            <div className="border-b border-line px-4 py-3">
              <div className="flex items-center justify-between">
                <p className="text-caption uppercase tracking-[0.14em] text-fg-subtle">Casual · {TIME_CONTROL}</p>
                <span
                  className={`text-caption font-medium ${
                    statusLine === "Your move"
                      ? "text-brass"
                      : statusLine === "Disconnected"
                        ? "text-danger"
                        : "text-fg-muted"
                  }`}
                >
                  {statusLine}
                </span>
              </div>
              <p className="mt-1 text-label text-fg-muted">
                You are playing <span className="font-semibold text-fg">{myColor ? colorName(myColor) : "—"}</span>
              </p>
            </div>

            <MoveHistory moves={state.moves} shownPly={view.ply} pending={state.pending?.move} onSelect={session.viewPly} />

            <div className="space-y-3 border-t border-line p-4">
              {urgentNotice}
              {desyncBanner}
              {overSummary}
              <GameControls {...controls} />
            </div>
          </aside>
        )}
      </main>

      {/* Mobile bottom action bar. Notices that need an answer sit on top of it, because below the board they would be off screen. */}
      {inGame && (
        <div className="fixed inset-x-0 bottom-0 z-40 lg:hidden">
          {urgentNotice && <div className="mx-auto max-w-[var(--board-size)] px-2 pb-2">{urgentNotice}</div>}
          <nav
            aria-label="Game actions"
            className="flex items-center justify-around border-t border-line bg-surface/95 px-2 pb-[env(safe-area-inset-bottom)] pt-1 backdrop-blur-sm"
          >
            <MoveNav shownPly={view.ply} live={state.moves.length} onSelect={session.viewPly} />
            <IconButton label="All moves" onClick={() => setMovesOpen(true)} className="h-11 w-11">
              <ListIcon />
            </IconButton>
            <GameControls layout="bar" {...controls} />
          </nav>
        </div>
      )}

      <ResignDialog
        open={live && resignAskedFor === gameKey}
        onClose={() => setResignAskedFor(null)}
        onConfirm={() => {
          setResignAskedFor(null);
          session.resign();
        }}
      />

      <Modal open={movesOpen && inGame} onClose={() => setMovesOpen(false)} labelledBy="moves-title" className="lg:hidden">
        <div className="flex h-[min(70dvh,520px)] flex-col">
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <h2 id="moves-title" className="text-heading font-semibold">
              Moves
            </h2>
            <Button variant="ghost" size="sm" onClick={() => setMovesOpen(false)}>
              Close
            </Button>
          </div>
          <MoveHistory
            moves={state.moves}
            shownPly={view.ply}
            pending={state.pending?.move}
            onSelect={(ply) => {
              session.viewPly(ply);
            }}
          />
        </div>
      </Modal>

      {result && (
        <GameResult
          open={state.phase === "over" && resultDismissedFor !== gameKey}
          summary={result}
          moveCount={state.moves.length}
          onClose={() => setResultDismissedFor(gameKey)}
          onNewGame={session.findGame}
        />
      )}

      {/* Screen-reader move announcements */}
      <div className="sr-only" aria-live="polite">
        {lastConfirmed ? `${colorName(lastConfirmed.color)} played ${lastConfirmed.san}` : ""}
      </div>
      <div className="sr-only" aria-live="polite">
        {live && state.drawOffer === "theirs" && "Your opponent offers a draw. Accept or decline."}
        {live && state.drawOffer === "mine" && "Draw offered."}
      </div>
      {/* The countdown itself is left out, or it would be read every second. */}
      <div className="sr-only" aria-live="polite">
        {live && !state.opponentConnected && "Your opponent disconnected. You win if they don't return in time."}
      </div>
    </div>
  );
}
