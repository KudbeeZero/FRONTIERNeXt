/** What changed in a settlement between two answers from the server. */
import { BUILDING_TYPES, TERRITORY_RESOURCES, type BuildingType, type Buildings, type TerritoryOverview } from "@shared/territory";

export type Levels = Map<string, Buildings>;

/** Buildings whose level went up. A settlement seen for the first time was not just built. */
export function raisedLevels(before: Levels, now: Levels): { parcelId: string; building: BuildingType; level: number }[] {
  const out: { parcelId: string; building: BuildingType; level: number }[] = [];
  now.forEach((buildings, parcelId) => {
    const old = before.get(parcelId);
    if (!old) return;
    for (const building of BUILDING_TYPES) {
      const level = buildings[building] ?? 0;
      if (level > (old[building] ?? 0)) out.push({ parcelId, building, level });
    }
  });
  return out;
}

/** The player's own bases where something is made faster than it can be kept: they are worth a visit. */
export function fullStores(overview: Pick<TerritoryOverview, "territories"> | undefined): string[] {
  return (overview?.territories ?? []).filter((t) => TERRITORY_RESOURCES.some((r) => t.rates[r] > 0 && t.base.stock[r] >= t.capacity)).map((t) => t.parcelId);
}

/** Sent once the server has moved the goods; the detail is the parcel id. */
export const COLLECTED_EVENT = "frontier:collected";
export function announceCollected(parcelId: string): void {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent<string>(COLLECTED_EVENT, { detail: parcelId }));
}
