import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { MemStorage } from "./mem.js";
import { UPGRADE_COSTS, type Player } from "@shared/schema";
import { UPGRADE_LIMITS, checkPlotUpgrade } from "@shared/upgradeRules";

// Plot upgrades (Command Center "Upgrade Base" and the plot sheet) must never charge
// for an upgrade that does nothing, and must never lower what the player already has.
describe("plot upgrade limits (MemStorage)", () => {
  const storage = new MemStorage();
  let player: Player;
  let parcelId: string;
  let n = 0;

  beforeAll(async () => { await storage.initialize(); });

  beforeEach(async () => {
    n += 1;
    player = await storage.getOrCreatePlayerByAddress(`UPGRADELIMIT${String(n).padStart(40, "A")}`);
    const sale = (await storage.getGameState()).parcels.find(
      (p) => p.ownerId === null && p.purchasePriceAlgo !== null && p.biome !== "water",
    );
    await storage.purchaseLand({ playerId: player.id, parcelId: sale!.id });
    parcelId = sale!.id;
    const live = (await storage.getPlayer(player.id))!;
    live.iron = 10_000;
    live.fuel = 10_000;
  });

  const balance = async () => { const p = (await storage.getPlayer(player.id))!; return { iron: p.iron, fuel: p.fuel }; };

  it("refuses a defence upgrade at the cap without charging and without lowering defence", async () => {
    const parcel = (await storage.getParcel(parcelId))!;
    parcel.defenseLevel = 13; // turrets/fortress can lift defence above the upgrade cap
    const before = await balance();
    await expect(storage.upgradeBase({ playerId: player.id, parcelId, upgradeType: "defense" }))
      .rejects.toThrow(/maximum/i);
    expect(parcel.defenseLevel).toBe(13);
    expect(await balance()).toEqual(before);
  });

  it("still upgrades defence below the cap and charges exactly once", async () => {
    const parcel = (await storage.getParcel(parcelId))!;
    parcel.defenseLevel = 9;
    const before = await balance();
    await storage.upgradeBase({ playerId: player.id, parcelId, upgradeType: "defense" });
    expect(parcel.defenseLevel).toBe(10);
    expect(await balance()).toEqual({ iron: before.iron - UPGRADE_COSTS.defense.iron, fuel: before.fuel - UPGRADE_COSTS.defense.fuel });
  });

  it("refuses a mine (richness) upgrade at full richness without charging", async () => {
    const parcel = (await storage.getParcel(parcelId))!;
    parcel.richness = 100;
    const before = await balance();
    await expect(storage.upgradeBase({ playerId: player.id, parcelId, upgradeType: "mine" }))
      .rejects.toThrow(/maximum/i);
    expect(await balance()).toEqual(before);
  });

  it("caps the yield upgrade and keeps an existing multiplier above the cap", async () => {
    const parcel = (await storage.getParcel(parcelId))!;
    parcel.yieldMultiplier = UPGRADE_LIMITS.yieldMultiplierMax + 0.4; // bought before the cap existed
    const before = await balance();
    await expect(storage.upgradeBase({ playerId: player.id, parcelId, upgradeType: "yield" }))
      .rejects.toThrow(/maximum/i);
    expect(parcel.yieldMultiplier).toBeCloseTo(UPGRADE_LIMITS.yieldMultiplierMax + 0.4);
    expect(await balance()).toEqual(before);
  });

  it("yield steps are exact (no 1.2000000000000002 drift)", async () => {
    const parcel = (await storage.getParcel(parcelId))!;
    parcel.yieldMultiplier = 1;
    for (let i = 0; i < 3; i++) await storage.upgradeBase({ playerId: player.id, parcelId, upgradeType: "yield" });
    expect(parcel.yieldMultiplier).toBe(1.6);
  });

  it("caps the bunker (influence repair) upgrade", async () => {
    const parcel = (await storage.getParcel(parcelId))!;
    parcel.influenceRepairRate = UPGRADE_LIMITS.influenceRepairRateMax;
    const before = await balance();
    await expect(storage.upgradeBase({ playerId: player.id, parcelId, upgradeType: "bunker" }))
      .rejects.toThrow(/maximum/i);
    expect(await balance()).toEqual(before);
  });
});

describe("checkPlotUpgrade (shared rule used by server and menus)", () => {
  const base = { defenseLevel: 1, yieldMultiplier: 1, richness: 80, influenceRepairRate: 24 };
  const rich = { iron: 10_000, fuel: 10_000 };

  it("reports current, next and max for every upgrade type", () => {
    expect(checkPlotUpgrade(base, "defense", rich)).toMatchObject({ ok: true, current: 1, next: 2, max: UPGRADE_LIMITS.defenseLevelMax });
    expect(checkPlotUpgrade(base, "yield", rich)).toMatchObject({ ok: true, current: 1, next: 1.2 });
    expect(checkPlotUpgrade(base, "mine", rich)).toMatchObject({ ok: true, current: 80, next: 90, max: 100 });
    expect(checkPlotUpgrade(base, "bunker", rich)).toMatchObject({ ok: true, current: 24, next: 29 });
  });

  it("partial richness top-up is allowed and reported", () => {
    expect(checkPlotUpgrade({ ...base, richness: 95 }, "mine", rich)).toMatchObject({ ok: true, next: 100 });
  });

  it("gives the exact reason an upgrade is unavailable", () => {
    expect(checkPlotUpgrade({ ...base, defenseLevel: 10 }, "defense", rich)).toMatchObject({ ok: false, code: "at_max" });
    expect(checkPlotUpgrade(base, "defense", { iron: 10, fuel: 0 })).toMatchObject({
      ok: false, code: "insufficient", shortfall: { iron: UPGRADE_COSTS.defense.iron - 10, fuel: UPGRADE_COSTS.defense.fuel },
    });
    expect(checkPlotUpgrade(base, "teleporter", rich)).toMatchObject({ ok: false, code: "invalid" });
  });

  it("at-max wins over insufficient funds (no point telling a player to save up for nothing)", () => {
    expect(checkPlotUpgrade({ ...base, richness: 100 }, "mine", { iron: 0, fuel: 0 })).toMatchObject({ code: "at_max" });
  });
});
