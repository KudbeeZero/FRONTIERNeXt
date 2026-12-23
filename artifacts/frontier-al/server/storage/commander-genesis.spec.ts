import { beforeAll, describe, expect, it } from "vitest";
import type { CommanderAvatar } from "@shared/schema";
import { MemStorage } from "./mem";

const ownerAddress = "GENESIS_OWNER_1";
const rivalAddress = "GENESIS_RIVAL_1";
const seededCommanderId = "8b06066e-29a4-4d31-b8bd-27c4f4cb9661";
const legacyCommanderId = "15b7a2df-07e5-4a93-a105-6e7adbf47508";

function commander(id: string, name: string): CommanderAvatar {
  return {
    id,
    tier: "sentinel",
    name,
    attackBonus: 13,
    defenseBonus: 11,
    specialAbility: "Fortify",
    mintedAt: 1_735_000_000_000,
    totalKills: 7,
  };
}

describe("Commander Genesis persistence in MemStorage", () => {
  const storage = new MemStorage();
  let ownerId = "";
  let rivalId = "";
  let legacyBefore = "";

  beforeAll(async () => {
    await storage.initialize();
    const owner = await storage.getOrCreatePlayerByAddress(ownerAddress);
    const rival = await storage.getOrCreatePlayerByAddress(rivalAddress);
    ownerId = owner.id;
    rivalId = rival.id;
    owner.commanders = [commander(seededCommanderId, "Sentinel #1"), commander(legacyCommanderId, "Sentinel #2")];
    owner.commander = owner.commanders[0];
    legacyBefore = JSON.stringify(owner.commanders);
  });

  it("leaves legacy Commanders unseeded until the owner explicitly starts Genesis", async () => {
    await expect(storage.getCommanderGenesis(ownerId, legacyCommanderId)).resolves.toBeNull();
    expect(JSON.stringify((await storage.getPlayer(ownerId))!.commanders)).toBe(legacyBefore);
  });

  it("creates exactly one profile for simultaneous requests and returns the same DNA", async () => {
    const results = await Promise.all([
      storage.beginCommanderGenesis(ownerId, seededCommanderId, "sentinel"),
      storage.beginCommanderGenesis(ownerId, seededCommanderId, "phantom"),
    ]);

    expect(results.filter((result) => result.created)).toHaveLength(1);
    expect(results[0].profile).toEqual(results[1].profile);
    expect(results[0].profile.generatorVersion).toBe(1);
    expect(results[0].profile.dna).toHaveLength(10);
    expect(results[0].profile.dna.reduce((sum, value) => sum + value, 0)).toBe(500);
    expect(results[0].profile).toHaveProperty("createdAt");
    expect(typeof (results[0].profile as unknown as { createdAt: unknown }).createdAt).toBe("number");
    expect(JSON.stringify(results)).not.toMatch(/"seed"|privateSeed/i);
  });

  it("keeps the first doctrine on retry, even when the retry asks for another", async () => {
    const initial = await storage.getCommanderGenesis(ownerId, seededCommanderId);
    const retried = await storage.beginCommanderGenesis(ownerId, seededCommanderId, "diplomat");
    expect(retried.created).toBe(false);
    expect(retried.profile).toEqual(initial);
  });

  it("rejects non-owned Commander IDs without revealing whether they are seeded", async () => {
    await expect(storage.getCommanderGenesis(rivalId, seededCommanderId)).rejects.toThrow("Commander not found");
    await expect(storage.beginCommanderGenesis(rivalId, seededCommanderId, "architect")).rejects.toThrow("Commander not found");
    await expect(storage.beginCommanderGenesis(ownerId, "not-a-commanders-id", "architect")).rejects.toThrow("Commander not found");
  });

  it("keeps private DNA and seed outside the legacy Player and Commander records", async () => {
    const playerJson = JSON.stringify(await storage.getPlayer(ownerId));
    const publicState = JSON.stringify(await storage.getGameState());
    expect(playerJson).not.toMatch(/"seed"|privateSeed|"dna"|dnaHash/i);
    expect(publicState).not.toMatch(/"seed"|privateSeed|"dna"|dnaHash/i);
    expect(JSON.stringify((await storage.getPlayer(ownerId))!.commanders)).toBe(legacyBefore);
  });
});
