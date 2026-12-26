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

export type NextAction =
  | { kind: "rebuild"; label: string; plot: string }
  | { kind: "again"; label: string; plot: string; availableAt: number | null }
  | { kind: "planet"; label: string };

/** Only moves the game really has. `commanderBackAt` is when the committed commander can lead again. */
export function nextActions(input: { side: "attacker" | "defender" | "observer" | null; won: boolean | null; target: { id: string; plotId: number } | undefined; commanderBackAt: number | null }): NextAction[] {
  const { side, won, target, commanderBackAt } = input;
  const actions: NextAction[] = [];
  if (target && side === "defender" && won === false) actions.push({ kind: "rebuild", label: `Build up plot #${target.plotId}'s defences`, plot: target.id });
  if (target && side === "attacker") actions.push({ kind: "again", label: `Target plot #${target.plotId} again`, plot: target.id, availableAt: commanderBackAt });
  return [...actions, { kind: "planet", label: "Back to the planet" }];
}
