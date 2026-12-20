/**
 * server/weapons/settlement.ts
 *
 * Applies damage for missiles that have arrived. The engagement store decides
 * what is due; storage decides what a hit does to the plot. The attacker earns a
 * kill only for a hit that took influence, so shooting empty, owned-by-self or
 * floor plots cannot build badges.
 */
import type { IStorage } from "../storage/interface";
import type { Engagement, EngagementStore } from "./engagementStore";
import { getWeapon, greatCircleKm, type WeaponStats } from "@shared/weapons";

/** What a landed hit adds to the attacker's combat stats. */
function hitStats(e: Engagement): Partial<WeaponStats> {
  const spec = getWeapon(e.weaponSpecId)!;
  return {
    kills: 1,
    longRangeHits: greatCircleKm(e.from, e.to) > spec.rangeKm * 0.6 ? 1 : 0,
    precisionHits: spec.cepM <= 10 ? 1 : 0,
  };
}

/** Settle every due engagement. Returns how many plots lost influence. */
export async function settleDueImpacts(
  storage: Pick<IStorage, "applyWeaponDamage" | "addWeaponStats">,
  store: EngagementStore,
  now: number = Date.now(),
): Promise<number> {
  let damaged = 0;
  for (const { id } of store.due(now)) {
    // settle() claims the engagement before any await, so an overlapping sweep skips it.
    const settled = store.settle(id, now);
    if (!settled) continue;
    const { engagement, damage } = settled;
    try {
      if (!(await storage.applyWeaponDamage(engagement.targetParcelId, engagement.attackerId, damage))) {
        continue;
      }
      damaged++;
    } catch (error) {
      engagement.status = "in_flight"; // retry on the next sweep
      console.warn("[weapons] could not apply impact:", error instanceof Error ? error.message : error);
      continue;
    }
    try {
      await storage.addWeaponStats(engagement.attackerId, hitStats(engagement));
    } catch (error) {
      // No retry: that would apply the damage a second time.
      console.warn("[weapons] could not credit the kill:", error instanceof Error ? error.message : error);
    }
  }
  return damaged;
}
