// Ownership or a listing changed: every cached view of sub-parcels must be re-read.
import { describe, expect, it } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import { refreshSubParcelData } from "./subParcelRefresh";

const GRID = ["/api/plots/7/sub-parcels"];
const COMMANDER = ["/api/plots", 9, "sub-parcels"];
const LISTINGS = ["/api/sub-parcels/listings"];
const GAME = ["/api/game/state"];
const OTHER = ["/api/battles/history", "p1"];

function cached() {
  const client = new QueryClient();
  for (const key of [GRID, COMMANDER, LISTINGS, GAME, OTHER]) client.setQueryData(key, {});
  const stale = (key: unknown[]) => client.getQueryState(key)?.isInvalidated;
  return { client, stale };
}

describe("refreshSubParcelData", () => {
  it("marks every plot's sub-parcels and the listings stale, and nothing else", async () => {
    const { client, stale } = cached();
    await refreshSubParcelData(client);
    expect([GRID, COMMANDER, LISTINGS].map(stale)).toEqual([true, true, true]);
    expect([GAME, OTHER].map(stale)).toEqual([false, false]);
  });

  it("also re-reads balances when this player traded", async () => {
    const { client, stale } = cached();
    await refreshSubParcelData(client, { balances: true });
    expect(stale(GAME)).toBe(true);
    expect(stale(OTHER)).toBe(false);
  });
});
