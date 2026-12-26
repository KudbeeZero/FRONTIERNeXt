/**
 * What a raid would cost and change, from the rules the server settles with (@shared/battlefront).
 * It says nothing about who will win: that comes from the server's forecast before launch and its record after.
 */
import { influenceDamage as damageTo, pillageOf, type Stock } from "@shared/battlefront";
import { CASCADE_DEFENSE_PENALTY, type LandParcel } from "@shared/schema";

const DEFENSIVE = new Set(["turret", "shield_gen", "fortress"]);
/** The server's "nearby": plain distance in degrees. */
const CASCADE_DEGREES = 5;

// Null everywhere means the figure was not sent to this browser: unknown, not zero.
export const fortLevels = (p: LandParcel): number | null => p.improvements?.filter((i) => DEFENSIVE.has(i.type)).reduce((n, i) => n + (i.level ?? 1), 0) ?? null;
export const influenceDamage = (p: LandParcel): number | null => (p.improvements ? damageTo(p.improvements) : null);
export type Haul = Stock;
const stock = (p: LandParcel): Stock | null => (p.ironStored == null || p.fuelStored == null || p.crystalStored == null ? null : { iron: p.ironStored, fuel: p.fuelStored, crystal: p.crystalStored });
export type StoreIntel = { id: string; ironStored: number; fuelStored: number; crystalStored: number };
/**
 * The plot with only the stores this viewer may know. Game state carries a rival's stores as 0 (server/stateScope.ts),
 * so those come from the target intel list, or are left out.
 */
export function withIntel(p: LandParcel, viewerId: string, intel: readonly StoreIntel[]): LandParcel {
  if (p.ownerId === viewerId) return p;
  const row = intel.find((r) => r.id === p.id);
  return { ...p, ironStored: row?.ironStored, fuelStored: row?.fuelStored, crystalStored: row?.crystalStored } as LandParcel;
}
export function plunder(p: LandParcel): Haul | null {
  const held = stock(p);
  return held && pillageOf(held);
}
/** "" when there is nothing to take. */
export const haulText = (h: Haul | null) => (h ? (["iron", "fuel", "crystal"] as const).filter((r) => h[r] > 0).map((r) => `${h[r]} ${r}`).join(", ") : "hidden");

/** If the attacker wins, on today's figures. Ownership never changes. */
export function consequences(target: LandParcel, parcels: readonly LandParcel[]) {
  const damage = influenceDamage(target), influence = target.influence ?? null;
  return {
    haul: plunder(target),
    defenseAfter: target.defenseLevel == null ? null : Math.max(1, Math.floor(target.defenseLevel / 2)),
    influenceAfter: influence === null || damage === null ? null : Math.max(0, influence - damage),
    influenceDamage: damage,
    neighbourDefenseLoss: CASCADE_DEFENSE_PENALTY,
    neighboursHit: target.ownerId
      ? parcels.filter((p) => p.ownerId === target.ownerId && p.id !== target.id && Math.hypot(p.lat - target.lat, p.lng - target.lng) < CASCADE_DEGREES).map((p) => p.plotId)
      : [],
  };
}

