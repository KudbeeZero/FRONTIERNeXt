/** What a building does for a base now, and what its next level would change. Worked out with the server's own shared rules. */
import {
  MAX_BUILDING_LEVEL, TERRITORY_RESOURCES, capacityOf, powerOf, ratesPerMinute,
  type BuildingType, type Buildings, type Stock, type Terrain,
} from "@shared/territory";

const amount = (n: number) => (n >= 10 ? n.toFixed(0) : n.toFixed(1));
const list = (s: Stock) => TERRITORY_RESOURCES.filter((r) => s[r] >= 0.05).map((r) => `${amount(s[r])} ${r}`).join(", ");
const minus = (a: Stock, b: Stock): Stock => Object.fromEntries(TERRITORY_RESOURCES.map((r) => [r, a[r] - b[r]])) as Stock;

/** What the base has with this building at `level`, less what it has without it. */
function share(b: Buildings, type: BuildingType, terrain: Terrain, from: number, to: number) {
  const before = { ...b, [type]: from }, after = { ...b, [type]: to };
  const p0 = powerOf(before), p1 = powerOf(after);
  return {
    makes: list(minus(ratesPerMinute(after, terrain), ratesPerMinute(before, terrain))),
    supply: p1.supply - p0.supply, demand: p1.demand - p0.demand,
    storage: capacityOf(after) - capacityOf(before),
    efficiency: p1.efficiency, wasShort: p0.efficiency < 1,
  };
}

/** "Makes 7.0 iron, 0.9 crystal a minute", "Uses 8 power"… Empty for a building that is not there. */
export function buildingNow(b: Buildings, type: BuildingType, terrain: Terrain): string[] {
  const level = b[type] ?? 0;
  if (level === 0) return [];
  const own = powerOf({ [type]: level });
  // At the base's present power, so the figure matches the production table.
  const rates = ratesPerMinute(b, terrain);
  const mine: Partial<Record<BuildingType, (keyof Stock)[]>> = { mine: ["iron", "crystal"], farm: ["food"], power_plant: ["fuel"], research_facility: ["research"] };
  const makes = (mine[type] ?? []).filter((r) => rates[r] >= 0.05).map((r) => `${amount(rates[r])} ${r}`).join(", ");
  const storage = share(b, type, terrain, 0, level).storage;
  return [
    makes && `Makes ${makes} a minute`,
    own.supply > 0 && `Supplies ${own.supply} power`,
    own.demand > 0 && `Uses ${own.demand} power`,
    storage > 0 && `Holds ${storage} more of each resource`,
  ].filter((x): x is string => !!x);
}

export interface NextLevel { gains: string[]; warning: string | null }

export function buildingNext(b: Buildings, type: BuildingType, terrain: Terrain): NextLevel | null {
  const level = b[type] ?? 0;
  if (level >= MAX_BUILDING_LEVEL) return null;
  const d = share(b, type, terrain, level, level + 1);
  return {
    gains: [
      d.makes && `+${d.makes} a minute`,
      d.supply > 0 && `+${d.supply} power`,
      d.storage > 0 && `+${d.storage} storage`,
      type === "headquarters" && level > 0 && `other buildings up to level ${level + 1}`,
      d.demand > 0 && `uses ${d.demand} more power`,
    ].filter((x): x is string => !!x),
    warning: d.demand > 0 && d.efficiency < 1
      ? `${d.wasShort ? "Power is already short." : "The base would run short of power."} Powered buildings would work at ${Math.round(d.efficiency * 100)}%.`
      : null,
  };
}
