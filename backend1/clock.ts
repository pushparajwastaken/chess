import { CLOCK_INCREMENT_MS, CLOCK_INITIAL_MS, type WireColor } from "./protocol.ts";

/** Both players' remaining time. Uses a steady clock, so changing the system time cannot cost anyone the game. */
export class ChessClock {
  private readonly left: Record<WireColor, number> = { white: CLOCK_INITIAL_MS, black: CLOCK_INITIAL_MS };
  private running: WireColor | null = null;
  private since = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;

  /** `onTimeUp` is called when the running player's time has run out. */
  constructor(private readonly onTimeUp: (color: WireColor) => void) {}

  start(color: WireColor): void {
    this.running = color;
    this.since = performance.now();
    this.timer = setTimeout(() => {
      // Timers may fire a fraction early; the time is up all the same.
      this.left[color] = 0;
      this.onTimeUp(color);
    }, this.left[color]);
  }

  /** The running player has moved: add their increment and start the other clock. */
  press(): void {
    const color = this.running;
    if (color === null) return;
    this.stop();
    this.left[color] += CLOCK_INCREMENT_MS;
    this.start(color === "white" ? "black" : "white");
  }

  stop(): void {
    clearTimeout(this.timer);
    this.left.white = this.remaining("white");
    this.left.black = this.remaining("black");
    this.running = null;
  }

  remaining(color: WireColor): number {
    const used = this.running === color ? performance.now() - this.since : 0;
    return Math.max(0, this.left[color] - used);
  }

  snapshot() {
    return {
      white: Math.round(this.remaining("white")),
      black: Math.round(this.remaining("black")),
      running: this.running,
    };
  }
}
