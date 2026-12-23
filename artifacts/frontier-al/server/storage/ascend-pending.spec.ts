import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { MemStorage } from "./mem.js";
import { calculateAscendPerDay, type Player } from "@shared/schema";
import { INFLUENCE_YIELD_THRESHOLD } from "../engine/battle/tuning.js";

const DAY = 86_400_000;

// One authoritative "ASCEND ready to claim" figure: the game state reports what a
// claim would pay right now, in both storages, so no screen needs to re-accrue it.
describe("pending ASCEND in game state (MemStorage parity with DbStorage)", () => {
  const storage = new MemStorage();
  let player: Player;
  let parcelId: string;
  let n = 0;

  beforeAll(async () => { await storage.initialize(); });

  beforeEach(async () => {
    n += 1;
    player = await storage.getOrCreatePlayerByAddress(`ASCENDPENDING${String(n).padStart(39, "A")}`);
    const sale = (await storage.getGameState()).parcels.find(
      (p) => p.ownerId === null && p.purchasePriceAlgo !== null && p.biome !== "water",
    );
    await storage.purchaseLand({ playerId: player.id, parcelId: sale!.id });
    parcelId = sale!.id;
  });

  const stateParcel = async () => (await storage.getGameState()).parcels.find((p) => p.id === parcelId)!;

  it("includes accrual since the last claim, and reading it twice does not add it twice", async () => {
    const parcel = (await storage.getParcel(parcelId))!;
    parcel.ascendAccumulated = 0;
    parcel.lastAscendClaimTs = Date.now() - DAY;
    const perDay = calculateAscendPerDay(parcel.improvements);
    const first = (await stateParcel()).ascendAccumulated;
    const second = (await stateParcel()).ascendAccumulated;
    expect(first).toBeGreaterThan(perDay * 0.99);
    expect(first).toBeLessThan(perDay * 1.01);
    expect(second).toBeLessThan(perDay * 1.01);
  });

  it("the claim pays what the state reported", async () => {
    const parcel = (await storage.getParcel(parcelId))!;
    parcel.ascendAccumulated = 0;
    parcel.lastAscendClaimTs = Date.now() - 2 * DAY;
    const shown = (await stateParcel()).ascendAccumulated;
    const { amount } = await storage.claimAscend(player.id);
    expect(Math.abs(amount - shown)).toBeLessThan(0.05);
  });

  it("a plot below the influence threshold defers its ASCEND (not shown, not paid, not lost)", async () => {
    const parcel = (await storage.getParcel(parcelId))!;
    parcel.ascendAccumulated = 0;
    parcel.lastAscendClaimTs = Date.now() - DAY;
    parcel.influence = INFLUENCE_YIELD_THRESHOLD - 1;
    expect((await stateParcel()).ascendAccumulated).toBe(0);
    expect((await storage.claimAscend(player.id)).amount).toBe(0);
    parcel.influence = 100;
    expect((await stateParcel()).ascendAccumulated).toBeGreaterThan(calculateAscendPerDay(parcel.improvements) * 0.99);
  });
});
