// The phone plot card must say which money the purchase uses.
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { LandParcel } from "@shared/schema";
import { ParcelHUD } from "./GlobeHUD";

const parcel = {
  id: "p1", plotId: 7, biome: "plains", ownerId: null, ownerType: null, richness: 50, defenseLevel: 1,
  purchasePriceAlgo: 0.1, ascendPerDay: 0, ironStored: 0, fuelStored: 0, crystalStored: 0,
  storageCapacity: 100, improvements: [], influence: 100, activeBattleId: null, isSubdivided: false,
  lat: 0, lng: 0, lastMineTs: 0,
} as unknown as LandParcel;

describe("ParcelHUD on an unclaimed plot", () => {
  it("names the chain the ALGO is on", () => {
    const html = renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client: new QueryClient() },
        createElement(ParcelHUD, {
          parcel, currentPlayerId: "me", playerMap: new Map(), onParcelSelect: () => {},
          purchaseMode: { free: false, network: "localnet" },
        }),
      ),
    );
    expect(html).toContain("Buy for 0.1 LocalNet ALGO");
  });
});
