/** Timers given a longer delay than this fire immediately instead. */
const MAX_TIMER_MS = 2 ** 31 - 1;

/** A timer interval from an environment variable, or `fallback` if it is missing or unusable. */
export function intervalFromEnv(value: string | undefined, fallback: number): number {
  const ms = Number(value);
  return Number.isInteger(ms) && ms > 0 && ms <= MAX_TIMER_MS ? ms : fallback;
}
