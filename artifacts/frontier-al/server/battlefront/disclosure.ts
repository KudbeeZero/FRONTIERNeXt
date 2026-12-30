/**
 * Who may know what about a battle. Every answer that carries a battle goes through here; hiding things on the screen is not enough.
 *
 *  - attacker, defender: both forces, what was spent and what was taken, as in the battle report. What one side did meanwhile stays its own.
 *  - everybody else: who, where, when and from which plot; once it is decided also the two strengths, the chance and the outcome
 *    (the fairness proof needs them). Never the troops, the spending, the officer or the haul, and no strengths while it runs.
 *
 * Pure. `viewer` is the player of the session, or null; it never comes from the request itself.
 */
import type { Battle, GameEvent } from "@shared/schema";

export const tookPart = (b: { attackerId: string; defenderId: string | null }, viewer: string | null | undefined): boolean =>
  !!viewer && (viewer === b.attackerId || viewer === b.defenderId);

export function battleForViewer(b: Battle, viewer: string | null): Battle {
  if (tookPart(b, viewer)) return b;
  const decided = b.status === "resolved";
  return {
    id: b.id, attackerId: b.attackerId, defenderId: b.defenderId, targetParcelId: b.targetParcelId, sourceParcelId: b.sourceParcelId,
    startTs: b.startTs, resolveTs: b.resolveTs, status: b.status, outcome: b.outcome,
    attackerPower: decided ? b.attackerPower : 0, defenderPower: decided ? b.defenderPower : 0, randFactor: decided ? b.randFactor : undefined,
    troopsCommitted: 0, resourcesBurned: { iron: 0, fuel: 0 },
    // The zeros above mean "not told". Screens must say so and never show them as facts.
    forcesHidden: true,
  };
}

/** The public part of a won raid's text ends before what was taken and what the loser suffers. */
const RAID_WON = /^(Raid won at plot #\d+\. The plot keeps its owner\.).+$/s;

/** An event as this viewer may read it. `battle` may be unknown when it is older than the list; then only the actor is told all. */
export function battleEventForViewer<E extends Pick<GameEvent, "type" | "playerId" | "description">>(e: E, battle: { attackerId: string; defenderId: string | null } | undefined, viewer: string | null): E {
  if (e.type !== "battle_resolved" || (battle ? tookPart(battle, viewer) : !!viewer && viewer === e.playerId)) return e;
  const open = RAID_WON.exec(e.description)?.[1];
  return open ? { ...e, description: open } : e;
}

export interface StoredReplay {
  battleId: string; attackerName: string; defenderName: string; attackerPower: number; defenderPower: number; randFactor: number;
  outcome: "attacker_wins" | "defender_wins"; plotId: number; biome: string; resolvedAt: number;
  pillagedIron: number; pillagedFuel: number; pillagedCrystal: number; log: { phase: string; message: string }[];
}
export type PublicReplay = Omit<StoredReplay, "pillagedIron" | "pillagedFuel" | "pillagedCrystal" | "log"> & {
  pillagedIron: null; pillagedFuel: null; pillagedCrystal: null; log: []; forcesHidden: true;
};
/** The stored replay: whole for the two sides; otherwise built field by field, so a field added later is not told by accident. */
export function storedReplayForViewer(r: StoredReplay, battle: { attackerId: string; defenderId: string | null } | null | undefined, viewer: string | null): StoredReplay | PublicReplay {
  if (battle && tookPart(battle, viewer)) return r;
  return {
    battleId: r.battleId, attackerName: r.attackerName, defenderName: r.defenderName, attackerPower: r.attackerPower, defenderPower: r.defenderPower,
    randFactor: r.randFactor, outcome: r.outcome, plotId: r.plotId, biome: r.biome, resolvedAt: r.resolvedAt,
    pillagedIron: null, pillagedFuel: null, pillagedCrystal: null, log: [], forcesHidden: true,
  };
}
