/**
 * Siege Barrage geographic targeting — CANDIDATE (Claude). Pure.
 *
 * Today (server/storage/db.ts executeSpecialAttack): the splash step loads `ownerId IS NOT NULL AND ownerId != attacker LIMIT 500`
 * in no particular order and then keeps those within 0.04 rad of the target. In a world with more than 500 owned plots (the
 * playtest world has 1,600+) the true neighbours are usually outside those 500 rows, so the splash silently finds nothing.
 *
 * Here: nearest-first by great-circle distance, deterministic tie-break by plotId, at most `max` plots, never the attacker's
 * own plots and never an ally's, and the target itself is excluded. The distance function is the server's own expression.
 */
export interface SplashPlot { id: string; ownerId: string | null; lat: number; lng: number; plotId: number }

export function sphereDistance(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = Math.PI / 180, dLat = (lat2 - lat1) * toRad, dLng = (lng2 - lng1) * toRad;
  const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export const SIEGE_SPLASH_RADIUS = 0.04; // radians (≈ 2.3°), unchanged from the live value
export const SIEGE_SPLASH_MAX = 3;

export function siegeSplash(target: { id: string; lat: number; lng: number }, plots: readonly SplashPlot[], attackerId: string, allies: readonly string[], radius = SIEGE_SPLASH_RADIUS, max = SIEGE_SPLASH_MAX): SplashPlot[] {
  return plots
    .filter((p) => p.id !== target.id && p.ownerId && p.ownerId !== attackerId && !allies.includes(p.ownerId))
    .map((p) => ({ p, d: sphereDistance(target.lat, target.lng, p.lat, p.lng) }))
    .filter((x) => x.d < radius)
    .sort((a, b) => a.d - b.d || a.p.plotId - b.p.plotId)
    .slice(0, max)
    .map((x) => x.p);
}
