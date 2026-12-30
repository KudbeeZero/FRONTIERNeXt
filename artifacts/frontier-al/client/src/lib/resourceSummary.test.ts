import { describe, expect, it } from "vitest";
import type { TerritoryOverview } from "@shared/territory";
import { resourceRows, shortNumber } from "./resourceSummary";

const zero = { iron: 0, fuel: 0, crystal: 0, food: 0, research: 0 };
const base = (stock: number, rate: number) => ({ base: { stock: { ...zero, iron: stock } }, rates: { ...zero, iron: rate }, capacity: 300 });

describe("resource summary", () => {
  it("keeps stores, base storage and production apart, over every base", () => {
    const overview = { inventory: { ...zero, iron: 120.9 }, territories: [base(10.7, 2), base(300, 3)] } as unknown as TerritoryOverview;
    const [iron, fuel] = resourceRows(overview);
    expect(iron).toEqual({ resource: "iron", held: 120, waiting: 310, perMinute: 5, full: true });
    expect(fuel).toMatchObject({ held: 0, waiting: 0, full: false });
  });
  it("shortens large numbers without rounding up", () => {
    expect([999.9, 9999, 12_390, 1_990_000].map(shortNumber)).toEqual(["999", "9,999", "12.3k", "1.9M"]);
  });
});
