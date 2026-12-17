import { Button } from "@/components/ui/Button";
import { RefreshIcon } from "@/components/ui/icons";
import { Spinner } from "@/components/ui/LoadingState";
import type { ResumeStage } from "@/lib/sessionLogic";

const COPY: Record<ResumeStage, { title: string; detail: string; retry?: string }> = {
  waiting: {
    title: "Reconnecting…",
    detail: "Moves are paused until you're back in the game.",
  },
  "no-reply": {
    title: "No answer from the server",
    detail: "You're connected, but your game hasn't come back.",
    retry: "Try again",
  },
  unreachable: {
    title: "Connection lost",
    detail: "The game server can't be reached. Your game may still be running.",
    retry: "Try again",
  },
  replaced: {
    title: "This game is open in another tab",
    detail: "Only one tab can play at a time.",
    retry: "Play here instead",
  },
};

const INVITE_COPY: typeof COPY = {
  waiting: { title: "Reconnecting…", detail: "Getting your invite back." },
  "no-reply": {
    title: "No answer from the server",
    detail: "You're connected, but your invite hasn't come back.",
    retry: "Try again",
  },
  unreachable: {
    title: "Connection lost",
    detail: "The game server can't be reached. Your invite stays open for 30 minutes.",
    retry: "Try again",
  },
  replaced: {
    title: "This invite is open in another tab",
    detail: "Only one tab can wait at a time.",
    retry: "Wait here instead",
  },
};

interface ResumeNoticeProps {
  stage: ResumeStage;
  /** Returning to an invite rather than a game. */
  invite: boolean;
  /** The attempt is taking long enough to offer a way out. */
  stalled: boolean;
  /** Returning after a page load, with no board to show yet. */
  returning?: boolean;
  onRetry: () => void;
  onGiveUp: () => void;
}

/** Shown while a game is being resumed. Every stage either ends by itself or has a button. */
export function ResumeNotice({ stage, invite, stalled, returning = false, onRetry, onGiveUp }: ResumeNoticeProps) {
  const { title, detail, retry } = (invite ? INVITE_COPY : COPY)[stage];
  const waiting = stage === "waiting";
  // The other tab is still playing, so there is nothing to give up here.
  const canGiveUp = stage !== "replaced" && (!waiting || stalled);

  return (
    <div
      role={waiting ? "status" : "alert"}
      className={`animate-fade-in space-y-3 rounded-panel border bg-raised p-4 ${
        waiting ? "border-line" : stage === "replaced" ? "border-warning/40" : "border-danger/40"
      }`}
    >
      <div className="flex items-start gap-3">
        {waiting && <Spinner className="mt-0.5 h-4 w-4 shrink-0 text-brass" />}
        <div>
          <p className="text-label font-semibold text-fg">{waiting && returning ? "Returning to your game…" : title}</p>
          <p className="mt-1 text-caption text-fg-muted">
            {waiting && returning ? "Fetching the moves from the server." : detail}
            {canGiveUp && ` Going to the lobby gives up this ${invite ? "invite" : "game"}.`}
          </p>
        </div>
      </div>
      {(retry || canGiveUp) && (
        <div className="flex flex-wrap gap-2">
          {retry && (
            <Button variant="primary" size="sm" icon={<RefreshIcon width={16} height={16} />} onClick={onRetry}>
              {retry}
            </Button>
          )}
          {canGiveUp && (
            <Button variant="ghost" size="sm" onClick={onGiveUp}>
              Go to lobby
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
