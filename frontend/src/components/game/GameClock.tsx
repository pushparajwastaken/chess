import { useEffect, useState } from "react";
import { formatClock, LOW_TIME_MS, timeLeft, type Clocks } from "@/lib/gameClock";
import type { WireColor } from "@/lib/protocol";

/** One player's clock. It ticks on its own, so the board does not re-render with it. */
export function GameClock({ clocks, color, isYou }: { clocks: Clocks; color: WireColor; isYou: boolean }) {
  const running = clocks.running === color;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(timer);
  }, [running]);

  const left = timeLeft(clocks, color, now);
  const low = left < LOW_TIME_MS;
  const tone = running
    ? low
      ? "border-danger/50 bg-danger/15 text-danger"
      : "border-brass/40 bg-brass/12 text-brass"
    : low
      ? "border-line bg-raised text-danger"
      : "border-line bg-raised text-fg-muted";
  return (
    <>
      <span
        role="timer"
        aria-label={`${isYou ? "Your" : "Opponent's"} time left: ${formatClock(left)}`}
        className={`min-w-[4.5rem] shrink-0 rounded-control border px-2.5 py-1 text-center font-mono text-[1.05rem] font-semibold tabular transition-colors duration-200 ${tone}`}
      >
        {formatClock(left)}
      </span>
      {/* Says it once: the text only changes when the time first gets low. */}
      <span className="sr-only" aria-live="polite">
        {isYou && running && low && "Less than 30 seconds left."}
      </span>
    </>
  );
}
