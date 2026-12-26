/** A battle as the player may see it: only the clock while it runs, only the server's record afterwards. Pure. */
import type { Battle } from "@shared/schema";

export function pendingState(battle: Battle, now: number) {
  const length = Math.max(1, battle.resolveTs - battle.startTs);
  const remainingMs = Math.max(0, battle.resolveTs - now);
  return { progress: Math.min(1, Math.max(0, 1 - remainingMs / length)), remainingMs, awaiting: remainingMs === 0 };
}

export interface ReplayFacts {
  outcome: "attacker_wins" | "defender_wins";
  pillagedIron: number; pillagedFuel: number; pillagedCrystal: number;
  log: { phase: string; message: string }[];
}
export type Side = "attacker" | "defender" | "observer";
export const sideOf = (battle: Battle, viewerId: string | null | undefined): Side =>
  viewerId === battle.attackerId ? "attacker" : viewerId && viewerId === battle.defenderId ? "defender" : "observer";

export function debriefFor(replay: ReplayFacts, battle: Battle, viewerId: string | null | undefined) {
  const side = sideOf(battle, viewerId), attackerWon = replay.outcome === "attacker_wins";
  const won = side === "observer" ? null : (side === "attacker") === attackerWon;
  const title = side === "attacker" ? (attackerWon ? "Raid successful" : "Raid repelled")
    : side === "defender" ? (attackerWon ? "Defences breached" : "Defence held")
    : attackerWon ? "Raiders broke through" : "Defence held";
  return {
    side, won, title,
    spoils: { iron: replay.pillagedIron, fuel: replay.pillagedFuel, crystal: replay.pillagedCrystal },
    influenceDamage: attackerWon ? battle.influenceDamage ?? null : null,
    lines: replay.log.map((e) => e.message),
  };
}
