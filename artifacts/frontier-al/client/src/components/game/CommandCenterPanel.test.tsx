// An unclaimed plot is bought, not attacked: the button says what it will really do.
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { LandParcel, Player } from "@shared/schema";
import { CommandCenterPanel } from "./CommandCenterPanel";

const parcel = {
  id: "p1", plotId: 7, biome: "plains", ownerId: null, richness: 50, defenseLevel: 1,
  ironStored: 0, fuelStored: 0, crystalStored: 0, storageCapacity: 100, improvements: [],
  lastMineTs: 0, lastAscendClaimTs: 0, ascendAccumulated: 0, ascendPerDay: 1, activeBattleId: null,
} as unknown as LandParcel;
const player = { id: "me", iron: 0, fuel: 0, crystal: 0, ascend: 0, ownedParcels: [], totalAscendEarned: 0 } as unknown as Player;
const noop = () => {};

describe("CommandCenterPanel on an unclaimed plot", () => {
  it("offers the purchase with its price", () => {
    const html = renderToStaticMarkup(
      createElement(CommandCenterPanel, {
        player, parcels: [parcel], selectedParcel: parcel, claimLabel: "Buy for 0.1 LocalNet ALGO",
        onClaim: noop, onSelectParcel: noop, onCollectAll: noop, onMine: noop, onUpgrade: noop, onAttack: noop,
        isMining: false, isUpgrading: false, isCollecting: false,
      }),
    );
    expect(html).toContain("Buy for 0.1 LocalNet ALGO");
    expect(html).not.toContain("Claim Territory");
  });
});

describe("CommandCenterPanel mine cooldown", () => {
  it("uses the AI Lab cooldown reduction when enabling mining", () => {
    const now = Date.now();
    const ownedParcel = {
      ...parcel,
      ownerId: "me",
      lastMineTs: now - 275_000,
      improvements: [{ type: "ai_lab", level: 1 }],
    } as unknown as LandParcel;
    const ownedPlayer = { ...player, ownedParcels: [ownedParcel.id] } as Player;
    const html = renderToStaticMarkup(
      createElement(CommandCenterPanel, {
        player: ownedPlayer, parcels: [ownedParcel], selectedParcel: ownedParcel,
        claimLabel: "Buy for 0.1 LocalNet ALGO",
        onClaim: noop, onSelectParcel: noop, onCollectAll: noop, onMine: noop, onUpgrade: noop, onAttack: noop,
        isMining: false, isUpgrading: false, isCollecting: false,
      }),
    );

    expect(html).toContain("Mine For Resources");
    expect(html).not.toContain("Mine Cooldown Active");
  });
});
