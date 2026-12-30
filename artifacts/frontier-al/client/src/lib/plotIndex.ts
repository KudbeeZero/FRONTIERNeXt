import type { LandParcel } from "@shared/schema";

interface Plot { id: string; plotId: number }
export interface PlotLookup<P extends Plot> { byId: ReadonlyMap<string, P>; byPlotId: ReadonlyMap<number, P> }
const lookups = new WeakMap<readonly Plot[], PlotLookup<Plot>>();
/** Every plot by id and by number, made once for each world update however many layers and screens ask. Every update is a new list, so an old answer cannot be given. */
export function plotLookup<P extends Plot>(parcels: readonly P[]): PlotLookup<P> {
  let made = lookups.get(parcels) as PlotLookup<P> | undefined;
  if (!made) {
    const byId = new Map<string, P>(), byPlotId = new Map<number, P>();
    for (const p of parcels) { byId.set(p.id, p); byPlotId.set(p.plotId, p); }
    lookups.set(parcels, (made = { byId, byPlotId }));
  }
  return made;
}

export interface PlotIndex {
  get: (id: string | null | undefined) => LandParcel | null;
  /** The player's own plots, in the order of the whole list; the same list for as long as nothing changed. */
  own: LandParcel[];
}

/** One pass over the 21,000 plots, so a screen can look plots up while it draws instead of searching them all each time. */
export function plotIndex(parcels: readonly LandParcel[] | undefined, playerId: string | null | undefined): PlotIndex {
  const byId = parcels && plotLookup(parcels).byId, own: LandParcel[] = [];
  if (playerId) for (const p of parcels ?? []) if (p.ownerId === playerId) own.push(p);
  return { get: (id) => (id ? byId?.get(id) ?? null : null), own };
}
