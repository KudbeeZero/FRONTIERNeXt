/**
 * Recon drone lifecycle — CANDIDATE (Claude, 2026-12-22). Not application source. Pure; time is passed in.
 * Owner rule: a drone must deliver a report or not charge. This module decides; it moves no money.
 * The caller charges only when `planDeployment` returns ok, inside the same transaction (financial review separate).
 */
export const DRONE_COST_ASCEND = 20;          // shared/schema.ts:766
export const DRONE_SCOUT_MS = 15 * 60_000;    // shared/schema.ts:767
export const MAX_ACTIVE_DRONES = 5;           // shared/schema.ts:768

export type DroneStatus = "scouting" | "returned";
export interface Drone { id: string; deployedAt: number; targetParcelId: string; status: DroneStatus; report?: ScoutReport }
/** What a scout may reveal: public facts plus stores, read when the scout completes (privacy review: confirm the field list). */
export interface ScoutReport { parcelId: string; plotId: number; ownerName: string | null; biome: string; defenceLevel: number; structures: string[]; stores: { iron: number; fuel: number; crystal: number }; observedAt: number }
export interface TargetSnapshot { parcelId: string; plotId: number; ownerName: string | null; biome: string; defenceLevel: number; structures: string[]; stores: { iron: number; fuel: number; crystal: number } }

/** Drones still out (count toward the limit). Returned drones never block a new launch. */
export const activeDrones = (drones: Drone[], now: number) => drones.filter((d) => d.status === "scouting" && now < d.deployedAt + DRONE_SCOUT_MS);

export type Plan = { ok: true; chargeAscend: number; targetParcelId: string } | { ok: false; reason: string; chargeAscend: 0 };
/** Decide a deployment BEFORE any charge. No target or no slot → no charge. */
export function planDeployment(drones: Drone[], targetParcelId: string | null, balanceAscend: number, now: number): Plan {
  if (!targetParcelId) return { ok: false, reason: "No enemy territory to scout", chargeAscend: 0 };
  if (activeDrones(drones, now).length >= MAX_ACTIVE_DRONES) return { ok: false, reason: `Maximum ${MAX_ACTIVE_DRONES} drones in flight`, chargeAscend: 0 };
  if (balanceAscend < DRONE_COST_ASCEND) return { ok: false, reason: `Need ${DRONE_COST_ASCEND} ASCEND`, chargeAscend: 0 };
  return { ok: true, chargeAscend: DRONE_COST_ASCEND, targetParcelId };
}

/**
 * Complete every drone whose time is up, using the target's facts at completion time.
 * Called lazily on read and by the game loop; idempotent (a returned drone is never re-reported).
 * If the target cannot be read, the report says so instead of inventing numbers.
 */
export function completeDrones(drones: Drone[], now: number, read: (parcelId: string) => TargetSnapshot | null): Drone[] {
  return drones.map((d) => {
    if (d.status !== "scouting" || now < d.deployedAt + DRONE_SCOUT_MS) return d;
    const t = read(d.targetParcelId);
    const report: ScoutReport = t
      ? { ...t, observedAt: d.deployedAt + DRONE_SCOUT_MS }
      : { parcelId: d.targetParcelId, plotId: -1, ownerName: null, biome: "unknown", defenceLevel: -1, structures: [], stores: { iron: 0, fuel: 0, crystal: 0 }, observedAt: d.deployedAt + DRONE_SCOUT_MS };
    return { ...d, status: "returned", report };
  });
}

/** Keep the last N returned drones' reports; prune older ones so the list cannot grow without bound. */
export function pruneDrones(drones: Drone[], keepReturned = 10): Drone[] {
  const returned = drones.filter((d) => d.status === "returned").sort((a, b) => b.deployedAt - a.deployedAt).slice(0, keepReturned);
  return [...drones.filter((d) => d.status !== "returned"), ...returned];
}
