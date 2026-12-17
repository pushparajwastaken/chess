"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { TIME_CONTROL } from "@/lib/gameClock";
import type { ConnectionStatus } from "@/lib/gameConnection";
import type { Invite } from "@/lib/gameModel";
import { InvitePanel } from "./InvitePanel";

interface MatchmakingPanelProps {
  phase: "idle" | "searching";
  connection: ConnectionStatus;
  searchStartedAt: number | null;
  /** The invite this player is waiting on. */
  invite: Invite | null;
  /** True when the page was opened from a friend's link. */
  invited: boolean;
  onPlay: () => void;
  onInvite: () => void;
  onJoin: () => void;
  onDismissInvite: () => void;
  onCancel: () => void;
  onRetryConnection: () => void;
}

const SLOW_SEARCH_S = 30;

function useElapsedSeconds(since: number | null) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (since === null) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [since]);
  return since === null ? 0 : Math.max(0, Math.floor((now - since) / 1000));
}

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

/** Lobby panel: Play → searching (elapsed time, cancel, slow-search hint). */
export function MatchmakingPanel({
  phase,
  connection,
  searchStartedAt,
  invite,
  invited,
  onPlay,
  onInvite,
  onJoin,
  onDismissInvite,
  onCancel,
  onRetryConnection,
}: MatchmakingPanelProps) {
  const elapsed = useElapsedSeconds(phase === "searching" ? searchStartedAt : null);
  const connected = connection === "open";

  if (connection === "unconfigured") {
    return (
      <div className="space-y-2 rounded-panel border border-danger/30 bg-danger/5 p-5">
        <h2 className="text-heading font-semibold text-fg">Game server not configured</h2>
        <p className="text-label text-fg-muted">
          This build has no valid <code className="font-mono text-fg">NEXT_PUBLIC_WS_URL</code>. Set it to the
          backend&apos;s <code className="font-mono text-fg">ws://</code> or <code className="font-mono text-fg">wss://</code>{" "}
          address and rebuild the frontend.
        </p>
      </div>
    );
  }

  if (phase === "searching" && invite) return <InvitePanel invite={invite} onCancel={onCancel} />;

  if (phase === "searching") {
    return (
      <div className="animate-fade-in space-y-6">
        <div className="space-y-1.5">
          <p className="text-caption font-medium uppercase tracking-[0.14em] text-brass">Matchmaking</p>
          <div aria-live="polite">
            <h2 className="font-display text-title font-medium text-fg">Looking for an opponent…</h2>
          </div>
        </div>

        <div className="space-y-2">
          <div className="relative h-1 overflow-hidden rounded-full bg-raised" aria-hidden>
            <div className="absolute inset-y-0 left-0 w-1/4 animate-sweep rounded-full bg-gradient-to-r from-transparent via-brass to-transparent" />
          </div>
          <div className="flex items-center justify-between text-caption text-fg-muted">
            <span>{connected ? `In queue · Casual · ${TIME_CONTROL}` : "Connecting to server…"}</span>
            <span className="font-mono tabular" aria-label={`Searching for ${elapsed} seconds`}>
              {mmss(elapsed)}
            </span>
          </div>
        </div>

        <div>
          {/* Always mounted: screen readers only announce text added to a live region that already exists. */}
          <div aria-live="polite">
            {elapsed >= SLOW_SEARCH_S && (
              <p className="mb-6 animate-fade-in rounded-control border border-line bg-raised px-3 py-2.5 text-label text-fg-muted">
                Taking longer than usual — few players are searching right now. Keep this tab open; you&apos;ll be paired
                with the next person who presses Play.
              </p>
            )}
          </div>

          <Button
            variant="secondary"
            size="lg"
            className="w-full"
            onClick={() => {
              // The second click of a double-clicked "Play" lands here; ignore it.
              if (searchStartedAt !== null && Date.now() - searchStartedAt < 600) return;
              onCancel();
            }}
          >
            Cancel search
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="animate-fade-in space-y-6">
      <div className="space-y-1.5">
        <p className="text-caption font-medium uppercase tracking-[0.14em] text-brass">
          {invited ? "Private game" : "Casual"} · {TIME_CONTROL}
        </p>
        <h2 className="font-display text-title font-medium text-fg">
          {invited ? "A friend invited you to play" : "Ready when you are"}
        </h2>
        <p className="text-label text-fg-muted">
          {invited
            ? "The game starts as soon as you're both here, and White's clock starts with it. "
            : "Press Play to be paired with the next player looking for a game. Colours are assigned by the server: whoever waited longest plays White. "}
          Each player has 10 minutes, plus 5 seconds for every move.
        </p>
      </div>

      <div className="space-y-2">
        <Button
          variant="primary"
          size="lg"
          className="w-full"
          onClick={invited ? onJoin : onPlay}
          loading={connection === "connecting" || connection === "reconnecting"}
          disabled={!connected}
        >
          {connected
            ? invited
              ? "Join game"
              : "Play"
            : connection === "offline"
              ? "Server unreachable"
              : "Connecting…"}
        </Button>
        {invited ? (
          <Button variant="ghost" className="w-full" onClick={onDismissInvite}>
            Not now
          </Button>
        ) : (
          <Button className="w-full" onClick={onInvite} disabled={!connected}>
            Invite a friend
          </Button>
        )}
      </div>

      {connection === "offline" && (
        <p className="text-label text-fg-muted">
          Couldn&apos;t reach the game server.{" "}
          <button type="button" className="font-medium text-brass hover:text-brass-hover" onClick={onRetryConnection}>
            Try again
          </button>
        </p>
      )}
    </div>
  );
}
