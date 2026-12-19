/**
 * server/weapons/settlement.ts
 *
 * Applies damage for missiles that have arrived. The engagement store decides
 * what is due; storage decides what a hit does to the plot.
 */
import type { IStorage } from "../storage/interface";
import type { EngagementStore } from "./engagementStore";

/** Settle every due engagement. Returns how many plots lost influence. */
export async function settleDueImpacts(
  storage: Pick<IStorage, "applyWeaponDamage">,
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
      if (await storage.applyWeaponDamage(engagement.targetParcelId, engagement.attackerId, damage)) {
        damaged++;
      }
    } catch (error) {
      engagement.status = "in_flight"; // retry on the next sweep
      console.warn("[weapons] could not apply impact:", error instanceof Error ? error.message : error);
    }
  }
  return damaged;
}
