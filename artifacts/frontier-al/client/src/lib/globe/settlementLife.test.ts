import { describe, expect, it } from "vitest";
import { emptyStock, type TerritoryOverview } from "@shared/territory";
import { fullStores } from "./settlementLife";

const land = (parcelId: string, iron: number, rate: number) => ({ parcelId, capacity: 100, rates: { ...emptyStock(), iron: rate }, base: { stock: { ...emptyStock(), iron } } });
describe("bases whose stores are full", () => {
  it("names only those that still make what no longer fits", () => {
    const overview = { territories: [land("full", 100, 2), land("room", 99, 2), land("idle", 100, 0)] } as unknown as TerritoryOverview;
    expect(fullStores(overview)).toEqual(["full"]);
    expect(fullStores(undefined)).toEqual([]);
  });
});
