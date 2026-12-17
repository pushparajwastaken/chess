import type { ConnectionStatus } from "@/lib/gameConnection";

const STATES: Record<ConnectionStatus, { label: string; dot: string; pulse?: boolean }> = {
  open: { label: "Connected", dot: "bg-success" },
  connecting: { label: "Connecting…", dot: "bg-brass", pulse: true },
  reconnecting: { label: "Reconnecting…", dot: "bg-warning", pulse: true },
  offline: { label: "Offline", dot: "bg-danger" },
  replaced: { label: "Open in another tab", dot: "bg-warning" },
  unconfigured: { label: "Server not configured", dot: "bg-danger" },
};

interface ConnectionIndicatorProps {
  status: ConnectionStatus;
  onRetry?: () => void;
}

export function ConnectionIndicator({ status, onRetry }: ConnectionIndicatorProps) {
  const s = STATES[status];
  return (
    <div className="flex items-center gap-2" role="status" aria-live="polite">
      <span className="relative flex h-2 w-2" aria-hidden>
        {s.pulse && <span className={`absolute inset-0 animate-ping rounded-full opacity-60 ${s.dot}`} />}
        <span className={`relative h-2 w-2 rounded-full ${s.dot}`} />
      </span>
      <span className="text-caption text-fg-muted">{s.label}</span>
      {status === "offline" && onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="rounded px-1.5 py-0.5 text-caption font-medium text-brass transition-colors hover:bg-raised hover:text-brass-hover"
        >
          Retry
        </button>
      )}
    </div>
  );
}
