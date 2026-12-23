/**
 * The territory lock-on indicator: corner brackets close in on a targeted plot, then a scanning arc
 * keeps turning. Pure, so it is tested without a renderer. Under reduced motion it is locked at once
 * and holds still.
 */
export const LOCK_SECONDS = 0.7;
/** How far out the brackets start, as a multiple of their locked size. */
const START_SCALE = 2.2;
const START_OPACITY = 0.35;
/** Radians per second of the scanning arc. */
const SWEEP_SPEED = 2.2;

export interface LockOnState {
  bracketScale: number;
  bracketOpacity: number;
  sweepAngle: number;
  /** Gentle pulse of the plot's own rings. */
  breathe: number;
  locked: boolean;
}

export function lockOn(elapsedSeconds: number, reduced: boolean): LockOnState {
  if (reduced) return { bracketScale: 1, bracketOpacity: 1, sweepAngle: 0, breathe: 1, locked: true };
  const t = Math.max(0, elapsedSeconds);
  const p = Math.min(1, t / LOCK_SECONDS);
  const eased = 1 - (1 - p) ** 3; // fast at first, settling onto the plot
  return {
    bracketScale: START_SCALE - (START_SCALE - 1) * eased,
    bracketOpacity: START_OPACITY + (1 - START_OPACITY) * eased,
    sweepAngle: t * SWEEP_SPEED,
    breathe: 1 + 0.08 * Math.sin(t * 3),
    locked: p >= 1,
  };
}
