/** What first-level buildings would make on this plot, by the same rule the server uses. */
import type { LandParcel } from "@shared/schema";
import { ratesPerMinute, terrainOf } from "@shared/territory";

export function PlotOutput({ parcel }: { parcel: Pick<LandParcel, "biome" | "richness" | "yieldMultiplier"> }) {
  const r = ratesPerMinute({ headquarters: 1, mine: 1, farm: 1, power_plant: 1 }, terrainOf(parcel.biome, parcel.richness, parcel.yieldMultiplier));
  const rows = [["Mine", `${r.iron.toFixed(1)} iron, ${r.crystal.toFixed(1)} crystal`], ["Power Plant", `${r.fuel.toFixed(1)} fuel`], ["Farm", `${r.food.toFixed(1)} food`]];
  return (
    <div className="rounded-lg bg-muted/30 p-2.5 text-xs" data-testid="plot-output">
      <p className="mb-1 text-muted-foreground">Here, a level 1 building makes each minute:</p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
        {rows.map(([name, makes]) => <div key={name} className="contents"><dt className="text-muted-foreground">{name}</dt><dd className="tabular-nums">{makes}</dd></div>)}
      </dl>
    </div>
  );
}
