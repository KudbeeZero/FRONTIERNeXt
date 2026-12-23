import { describe, it, expect } from "vitest";
import { summarizeProduction } from "./production";
import type { TerritoryView } from "./territory";
import { REWARD_ROLL_MINUTES } from "./baseRewards";

const zero = { iron: 0, fuel: 0, crystal: 0, food: 0, research: 0 };
function view(over: Partial<Omit<TerritoryView, "rates">> & { stock?: Partial<typeof zero>; buildings?: TerritoryView["base"]["buildings"]; rates?: Partial<typeof zero>; reward?: number; construction?: TerritoryView["base"]["construction"] } = {}): TerritoryView {
  const buildings = over.buildings ?? { headquarters: 1, mine: 1, power_plant: 1 };
  return {
    parcelId: over.parcelId ?? "a", plotId: over.plotId ?? 1, lat: 0, lng: 0,
    terrain: { ore: 1, crystal: 1, fertility: 1, fuelMod: 1, richness: 100, yield: 1 } as never,
    influence: 100, defenseLevel: 1, underAttack: false,
    base: { buildings, construction: over.construction ?? null, stock: { ...zero, ...over.stock }, accruedAt: 0, rewardProgress: over.reward ?? 0 },
    rates: { ...zero, iron: 30, crystal: 3, fuel: 4, ...over.rates },
    capacity: over.capacity ?? 300,
    power: over.power ?? { supply: 35, demand: 8, efficiency: 1 },
    advice: { code: "wait", title: "", detail: "" },
  } as TerritoryView;
}

describe("summarizeProduction", () => {
  it("totals per-hour output and uncollected stock across bases", () => {
    const s = summarizeProduction([view({ stock: { iron: 100 } }), view({ parcelId: "b", plotId: 2, stock: { iron: 50, fuel: 10 } })]);
    expect(s.perHour.iron).toBe(30 * 60 * 2);
    expect(s.uncollected.iron).toBe(150);
    expect(s.uncollected.fuel).toBe(10);
    expect(s.bases).toHaveLength(2);
    expect(s.collectable).toBe(2);
  });

  it("time to full is minutes until the first producing store is full; null when nothing produces", () => {
    const s = summarizeProduction([view({ stock: { iron: 150 } })]);
    expect(s.bases[0].minutesToFull).toBeCloseTo((300 - 150) / 30); // iron fills first
    expect(summarizeProduction([view({ rates: { iron: 0, crystal: 0, fuel: 0 } })]).bases[0].minutesToFull).toBeNull();
  });

  it("names exactly why production is interrupted", () => {
    const cause = (v: TerritoryView) => summarizeProduction([v]).bases[0].status;
    expect(cause(view())).toBe("producing");
    expect(cause(view({ buildings: { headquarters: 1 }, rates: { iron: 0, crystal: 0, fuel: 0 } }))).toBe("no_mine");
    expect(cause(view({ stock: { iron: 300, crystal: 300, fuel: 300 }, capacity: 300 }))).toBe("storage_full");
    expect(cause(view({ power: { supply: 4, demand: 8, efficiency: 0.5 } }))).toBe("underpowered");
    expect(cause(view({ buildings: {}, rates: { iron: 0, crystal: 0, fuel: 0 } }))).toBe("no_hq");
  });

  it("a base with no Mine is told to build one, even if it is also underpowered", () => {
    const v = view({ buildings: { headquarters: 1, power_plant: 1 }, rates: { iron: 0, crystal: 0, fuel: 2 }, power: { supply: 4, demand: 8, efficiency: 0.5 } });
    expect(summarizeProduction([v]).bases[0].status).toBe("no_mine");
  });

  it("one full store while others fill is 'partly_full', naming the resource", () => {
    const b = summarizeProduction([view({ stock: { iron: 300 } })]).bases[0];
    expect(b.status).toBe("partly_full");
    expect(b.statusText).toMatch(/^Iron storage is full/);
    expect(b.minutesToFull).toBe(0);
  });

  it("no next-roll estimate once the rare bank is at its cap", () => {
    expect(summarizeProduction([view({ reward: 6 })]).bases[0].minutesToNextRoll).toBeNull();
  });

  it("underpowered outranks producing, and full storage outranks underpowered", () => {
    const v = view({ stock: { iron: 300, crystal: 300, fuel: 300 }, power: { supply: 4, demand: 8, efficiency: 0.5 } });
    expect(summarizeProduction([v]).bases[0].status).toBe("storage_full");
  });

  it("rare progress: rolls banked and minutes to the next roll, only while producing", () => {
    const s = summarizeProduction([view({ reward: 1.4 })]).bases[0];
    expect(s.rareRolls).toBeCloseTo(1.4);
    expect(s.minutesToNextRoll).toBeCloseTo(0.6 * REWARD_ROLL_MINUTES);
    const idle = summarizeProduction([view({ reward: 1.4, stock: { iron: 300, crystal: 300, fuel: 300 } })]).bases[0];
    expect(idle.minutesToNextRoll).toBeNull();
    expect(summarizeProduction([view({ buildings: { headquarters: 1 }, reward: 2, rates: { iron: 0, crystal: 0, fuel: 0 } })]).bases[0].minutesToNextRoll).toBeNull();
  });

  it("an empty list is a valid empty summary", () => {
    const s = summarizeProduction([]);
    expect(s.bases).toEqual([]);
    expect(s.collectable).toBe(0);
    expect(s.perHour.iron).toBe(0);
  });
});
