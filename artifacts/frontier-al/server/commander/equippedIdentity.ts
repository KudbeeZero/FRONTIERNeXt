import type { EquippedCommanderIdentity } from "@shared/commander";
import { ARCHETYPE_SPECIALIZATIONS, type Archetype } from "@shared/commanderGenesis";
import type { IStorage } from "../storage/interface";

export interface EquippedCommanderResolution {
  identity: EquippedCommanderIdentity | null;
  archetype: Archetype | null;
}

type CommanderIdentityStorage = Pick<IStorage, "getPlayer" | "getCommanderGenesis">;

/** Resolve the active legacy Commander and its private owner-scoped Genesis profile. */
export async function resolveEquippedCommanderIdentity(
  playerId: string,
  storage: CommanderIdentityStorage,
): Promise<EquippedCommanderResolution> {
  const player = await storage.getPlayer(playerId);
  const commander = player?.commander;
  if (!player || !commander) return { identity: null, archetype: null };

  const profile = await storage.getCommanderGenesis(player.id, commander.id);
  const archetype = profile?.archetype ?? null;
  return {
    identity: {
      id: commander.id,
      name: commander.name,
      tier: commander.tier,
      archetype,
      specialization: archetype ? ARCHETYPE_SPECIALIZATIONS[archetype] : null,
    },
    archetype,
  };
}
