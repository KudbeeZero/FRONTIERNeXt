import type { EquippedCommanderIdentity } from "@shared/commander";
import { ARCHETYPE_SPECIALIZATIONS, type Archetype } from "@shared/commanderGenesis";
import type { IStorage } from "../storage/interface";

export interface EquippedCommanderResolution {
  identity: EquippedCommanderIdentity | null;
  archetype: Archetype | null;
}

type CommanderIdentityStorage = Pick<IStorage, "getPlayer" | "getCommanderGenesis" | "getPersonalCommander">;

/**
 * Who speaks in the terminal: the equipped Officer (with its owner-scoped Genesis doctrine), or, for a player with
 * no Officer equipped, their free personal Commander once named. Never another player's Commander.
 */
export async function resolveEquippedCommanderIdentity(
  playerId: string,
  storage: CommanderIdentityStorage,
): Promise<EquippedCommanderResolution> {
  const player = await storage.getPlayer(playerId);
  const commander = player?.commander;
  if (!player) return { identity: null, archetype: null };
  if (!commander) {
    const personal = await storage.getPersonalCommander(player.id);
    if (!personal) return { identity: null, archetype: null };
    return {
      identity: {
        id: personal.id,
        name: personal.name,
        tier: "sentinel",
        archetype: personal.archetype,
        specialization: personal.archetype ? ARCHETYPE_SPECIALIZATIONS[personal.archetype] : null,
        kind: "personal",
      },
      archetype: personal.archetype,
    };
  }

  const profile = await storage.getCommanderGenesis(player.id, commander.id);
  const archetype = profile?.archetype ?? null;
  return {
    identity: {
      id: commander.id,
      name: commander.name,
      tier: commander.tier,
      archetype,
      specialization: archetype ? ARCHETYPE_SPECIALIZATIONS[archetype] : null,
      kind: "officer",
    },
    archetype,
  };
}
