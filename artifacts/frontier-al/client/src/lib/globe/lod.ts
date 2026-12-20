/**
 * What to draw at which distance. The camera distance is measured from the
 * planet's centre, so the surface is at GLOBE_RADIUS.
 */
import { GLOBE_RADIUS } from "./globeConstants";

/** 0 at `from`, 1 at `to`, smooth in between; works in either direction. */
export function ramp(from: number, to: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
}

/** Full terrain material detail at the closest camera stop, faded out by orbit. */
export function terrainDetailAt(distanceRatio: number): number {
  return ramp(2.4, 1.45, distanceRatio);
}

export interface Detail {
  /** Dots on unclaimed plots: gone from far orbit, faint up close; only noise there. */
  unclaimedDots: number;
  /** Claimed tiles: solid from afar, faint up close so buildings and terrain show. */
  claimedFill: number;
  /** Size of buildings. Enlarged from orbit so a settlement can still be seen. */
  buildingScale: number;
  /** The soft light under a settlement, which carries it at long range. */
  settlementGlow: number;
  /** Clouds move out of the way when looking at the ground. */
  clouds: number;
  /** Size of battle rings and scars, which were drawn to be seen from orbit. */
  effects: number;
}

export function detailAt(distance: number): Detail {
  const d = distance / GLOBE_RADIUS;
  return {
    unclaimedDots: (1 - ramp(2.6, 4.2, d)) * (0.22 + 0.78 * ramp(1.35, 2.2, d)),
    claimedFill: 0.22 + 0.7 * ramp(1.5, 2.6, d),
    buildingScale: 1 + 1.6 * ramp(1.6, 3.8, d),
    settlementGlow: 0.35 + 0.65 * ramp(1.5, 2.8, d),
    clouds: 0.34 * ramp(1.7, 2.8, d),
    effects: 0.35 + 0.65 * ramp(1.35, 2.6, d),
  };
}

/** Dragging should move the ground under the pointer at a similar speed at any height. */
export function rotateSpeedAt(distance: number): number {
  return 0.08 + 0.4 * ramp(1.25, 3.2, distance / GLOBE_RADIUS);
}
