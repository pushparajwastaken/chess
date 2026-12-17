export function Spinner({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={`animate-spin ${className}`} aria-hidden fill="none">
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.2" strokeWidth="2.5" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  );
}

/** Inline loading message with a spinner — used for connecting states. */
export function LoadingState({ label, detail }: { label: string; detail?: string }) {
  return (
    <div role="status" className="flex items-center gap-3 text-fg-muted">
      <Spinner className="h-4 w-4 text-brass" />
      <div>
        <p className="text-label text-fg">{label}</p>
        {detail && <p className="text-caption">{detail}</p>}
      </div>
    </div>
  );
}
