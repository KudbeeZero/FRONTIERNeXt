/** One set of resource numbers for the whole screen: in stores, waiting in bases, and coming in. */
import { TERRITORY_RESOURCES, type TerritoryOverview, type TerritoryResource } from "@shared/territory";

export interface ResourceRow {
  resource: TerritoryResource;
  /** Collected: can be spent now. */
  held: number;
  /** Produced and waiting in the bases. */
  waiting: number;
  perMinute: number;
  /** At least one base that makes this has no room left, so it has stopped. */
  full: boolean;
}

export function resourceRows(overview: TerritoryOverview): ResourceRow[] {
  return TERRITORY_RESOURCES.map((resource) => ({
    resource,
    held: Math.floor(overview.inventory[resource]),
    waiting: overview.territories.reduce((n, t) => n + Math.floor(t.base.stock[resource]), 0),
    perMinute: overview.territories.reduce((n, t) => n + t.rates[resource], 0),
    full: overview.territories.some((t) => t.rates[resource] > 0 && t.base.stock[resource] >= t.capacity),
  }));
}

export const shortNumber = (n: number): string =>
  n >= 1_000_000 ? `${(Math.floor(n / 100_000) / 10).toLocaleString("en-US")}M`
    : n >= 10_000 ? `${(Math.floor(n / 100) / 10).toLocaleString("en-US")}k`
      : Math.floor(n).toLocaleString("en-US");
