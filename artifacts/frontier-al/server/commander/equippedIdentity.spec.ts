import { describe, expect, it, vi } from "vitest";
import type { CommanderAvatar, Player } from "@shared/schema";
import type { IStorage } from "../storage/interface";
import type { CommanderDnaProfileV1 } from "@shared/commanderGenesis";
import { resolveEquippedCommanderIdentity } from "./equippedIdentity";

const commander: CommanderAvatar = {
  id: "8b06066e-29a4-4d31-b8bd-27c4f4cb9661",
  tier: "sentinel",
  name: "Preview Commander",
  attackBonus: 10,
  defenseBonus: 10,
  specialAbility: "Fortify",
  mintedAt: 1,
  totalKills: 0,
};

const profile: CommanderDnaProfileV1 = {
  generatorVersion: 1,
  archetype: "sentinel",
  dna: [50, 62, 42, 58, 46, 50, 54, 42, 58, 38],
  dnaHash: "0".repeat(64),
};

describe("equipped Commander identity", () => {
  it("resolves the active legacy Commander and its owner's Genesis doctrine", async () => {
    const getPlayer = vi.fn(async () => ({ id: "player-1", commander } as Player));
    const getCommanderGenesis = vi.fn(async () => profile);
    const storage = { getPlayer, getCommanderGenesis } as unknown as Pick<IStorage, "getPlayer" | "getCommanderGenesis">;

    const result = await resolveEquippedCommanderIdentity("player-1", storage);

    expect(getPlayer).toHaveBeenCalledWith("player-1");
    expect(getCommanderGenesis).toHaveBeenCalledWith("player-1", commander.id);
    expect(result).toEqual({
      identity: {
        id: commander.id,
        name: commander.name,
        tier: commander.tier,
        archetype: "sentinel",
        specialization: "Bastion Ward",
      },
      archetype: "sentinel",
    });
  });

  it("keeps legacy Commanders without a Genesis profile identifiable", async () => {
    const getCommanderGenesis = vi.fn(async () => null);
    const storage = {
      getPlayer: async () => ({ id: "player-1", commander } as Player),
      getCommanderGenesis,
    } as unknown as Pick<IStorage, "getPlayer" | "getCommanderGenesis">;

    const result = await resolveEquippedCommanderIdentity("player-1", storage);

    expect(result.identity).toEqual({
      id: commander.id,
      name: commander.name,
      tier: commander.tier,
      archetype: null,
      specialization: null,
    });
    expect(result.archetype).toBeNull();
  });

  it("returns an empty identity when the player has no active Commander", async () => {
    const getCommanderGenesis = vi.fn();
    const storage = {
      getPlayer: async () => ({ commander: null } as unknown as Player),
      getCommanderGenesis,
    } as unknown as Pick<IStorage, "getPlayer" | "getCommanderGenesis">;

    await expect(resolveEquippedCommanderIdentity("player-1", storage)).resolves.toEqual({
      identity: null,
      archetype: null,
    });
    expect(getCommanderGenesis).not.toHaveBeenCalled();
  });
});
