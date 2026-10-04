/** Lower bound of a recorded study session in minutes. */
export const MIN_SESSION_MINUTES = 1;

/** Upper bound of a recorded study session in minutes (the client clock is untrusted). */
export const MAX_SESSION_MINUTES = 120;

/**
 * Converts client-measured elapsed milliseconds into session minutes, clamped
 * to 1–120: anything shorter rounds up to one minute, anything longer (an
 * abandoned tab, a faked value) is capped.
 */
export function minutesFromElapsed(elapsedMs: number): number {
  const minutes = Math.round(elapsedMs / 60_000);
  if (!Number.isFinite(minutes) || minutes < MIN_SESSION_MINUTES) {
    return MIN_SESSION_MINUTES;
  }
  return Math.min(minutes, MAX_SESSION_MINUTES);
}
