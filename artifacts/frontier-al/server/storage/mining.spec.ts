import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { MemStorage } from "./mem.js";
import type { Player } from "@shared/schema";

describe("mining storage capacity", () => {
  const storage = new MemStorage();
  let player: Player;
  let parcelId: string;
  let sequence = 0;

  beforeAll(async () => {
    await storage.initialize();
  });

  beforeEach(async () => {
    sequence += 1;
    player = await storage.getOrCreatePlayerByAddress(`MINECAPACITY${String(sequence).padStart(40, "A")}`);
    const sale = (await storage.getGameState()).parcels.find(
      (parcel) => parcel.ownerId === null && parcel.purchasePriceAlgo !== null && parcel.biome !== "water",
    );
    expect(sale).toBeDefined();
    await storage.purchaseLand({ playerId: player.id, parcelId: sale!.id });
    parcelId = sale!.id;
  });

  it("does not start the mine cooldown when parcel storage is full", async () => {
    const parcel = (await storage.getParcel(parcelId))!;
    parcel.ironStored = parcel.storageCapacity;
    parcel.fuelStored = 0;
    parcel.crystalStored = 0;
    parcel.lastMineTs = Date.now() - 10 * 60_000;
    const previousLastMineTs = parcel.lastMineTs;

    await expect(storage.mineResources({ playerId: player.id, parcelId }))
      .rejects.toThrow(/storage is full/i);

    expect(parcel.lastMineTs).toBe(previousLastMineTs);
  });
});
