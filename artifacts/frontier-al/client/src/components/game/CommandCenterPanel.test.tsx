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
        onClaim: noop, onSelectParcel: noop, onCollectAll: noop, onOpenBase: noop, onOpenBaseFor: noop, onUpgrade: noop, onAttack: noop,
        isUpgrading: false, isCollecting: false,
      }),
    );
    expect(html).toContain("Buy for 0.1 LocalNet ALGO");
    expect(html).not.toContain("Claim Territory");
  });
});

describe("CommandCenterPanel mining", () => {
  it("does not offer plot mining: owned plots point to the base instead", () => {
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
        onClaim: noop, onSelectParcel: noop, onCollectAll: noop, onOpenBase: noop, onOpenBaseFor: noop, onUpgrade: noop, onAttack: noop,
        isUpgrading: false, isCollecting: false,
      }),
    );

    expect(html).toContain("Open base to produce and collect");
    expect(html).toContain(`data-testid="button-open-base-${ownedParcel.plotId}"`);
    for (const gone of ["Mine For Resources", "Mine Resources", "Mine Cooldown", "button-mine-cc", "Total Resources Extracted"]) {
      expect(html).not.toContain(gone);
    }
  });
});

// Upgrades are bought in one place (the plot upgrade panel). The Command Center
// shows each ladder's real state and a shortcut, and never sells an upgrade itself.
describe("CommandCenterPanel upgrade summary", () => {
  it("shows the shared-rule ladder, marks capped upgrades and offers no buy buttons", () => {
    const owned = { ...parcel, ownerId: "me", defenseLevel: 10, richness: 100, yieldMultiplier: 1.4 } as unknown as LandParcel;
    const rich = { ...player, iron: 10_000, fuel: 10_000, ownedParcels: [owned.id] } as Player;
    const html = renderToStaticMarkup(
      createElement(CommandCenterPanel, {
        player: rich, parcels: [owned], selectedParcel: owned, claimLabel: "",
        onClaim: noop, onSelectParcel: noop, onCollectAll: noop, onOpenBase: noop, onOpenBaseFor: noop, onAttack: noop,
        onManageUpgrades: noop, isCollecting: false,
      }),
    );
    expect(html).toContain('data-testid="cc-upgrade-summary"');
    expect(html).toMatch(/data-testid="cc-upgrade-defense"[\s\S]*?10 \/ 10[\s\S]*?max/);
    expect(html).toMatch(/data-testid="cc-upgrade-mine"[\s\S]*?max/);
    expect(html).toMatch(/data-testid="cc-upgrade-yield"[\s\S]*?ready/);
    expect(html).toContain('data-testid="button-manage-upgrades"');
    expect(html).not.toContain("Upgrade Base");
  });
});
