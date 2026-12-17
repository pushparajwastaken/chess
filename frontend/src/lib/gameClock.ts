import type { WireColor } from "./protocol";

/** The server's time control, in minutes + seconds per move. gameClock.test.ts checks it against the server. */
export const TIME_CONTROL = "10+5";

/** The server's last word on the time left. Only the server decides when someone has run out. */
export interface Clocks {
  white: number;
  black: number;
  running: WireColor | null;
  /** Client timestamp of the message; the running side counts down from here. */
  at: number;
}

export const LOW_TIME_MS = 30_000;

export function timeLeft(clocks: Clocks, color: WireColor, now: number): number {
  const used = clocks.running === color ? Math.max(0, now - clocks.at) : 0;
  return Math.max(0, clocks[color] - used);
}

/** "9:58", or "0:07.4" in the last ten seconds. */
export function formatClock(ms: number): string {
  if (ms < 10_000) return `0:0${(Math.floor(ms / 100) / 10).toFixed(1)}`;
  const seconds = Math.floor(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}
