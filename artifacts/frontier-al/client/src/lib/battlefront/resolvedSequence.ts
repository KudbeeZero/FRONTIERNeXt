/** The sequence a finished battle plays: the server's own record first, else the stored replay. */
import type { Battle, LandParcel } from "@shared/schema";
import type { BattleResult } from "@shared/battlefront";
import { buildSequenceFromReplay } from "@/lib/battle/sequenceFromReplay";

export interface StoredReplay {
  attackerName?: string; defenderName?: string; plotId?: number; biome?: string;
  attackerPower: number; defenderPower: number; randFactor: number;
  outcome: "attacker_wins" | "defender_wins";
  pillagedIron: number | null; pillagedFuel: number | null; pillagedCrystal: number | null;
}

export function resolvedSequence(
  battle: Battle, replay: StoredReplay | null, result: BattleResult | null,
  names: { attacker: string; defender: string }, target?: LandParcel | null, source?: LandParcel | null,
) {
  if (result?.sequence) return result.sequence;
  if (!replay) return null;
  return buildSequenceFromReplay(
    { ...replay, battleId: battle.id, attackerName: replay.attackerName ?? names.attacker, defenderName: replay.defenderName ?? names.defender, biome: replay.biome ?? "unrecorded" },
    {
      troopsCommitted: battle.troopsCommitted,
      hasCommander: !!battle.commanderId,
      // Never the plot's present works: they may not have stood when this was fought.
      source: source ? { lat: source.lat, lng: source.lng } : undefined,
      target: target ? { lat: target.lat, lng: target.lng } : undefined,
    },
  );
}
