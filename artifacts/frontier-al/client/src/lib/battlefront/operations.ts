/**
 * What the Battlefront lists: the state of each battle in words, what happens next, and how well each plot is guarded.
 * Worked out from the server's own times and figures. A battle has only two states there, running and decided, so nothing
 * here can be "cancelled": an attack can be stopped during its countdown and never after.
 */
import { pillageOf, influenceDamage, type Readiness, type Stock } from "@shared/battlefront";
import type { Battle, LandParcel } from "@shared/schema";
import { fortLevels } from "./situation";
import { sideOf } from "./timeline";

export type OperationState = "defending" | "in_progress" | "awaiting" | "won" | "lost" | "decided";
export const OPERATION: Record<OperationState, { label: string; tone: string }> = {
  defending: { label: "Defending", tone: "border-rose-300/60 bg-rose-500/20 text-rose-100" },
  in_progress: { label: "In progress", tone: "border-sky-300/60 bg-sky-500/20 text-sky-100" },
  awaiting: { label: "Awaiting result", tone: "border-amber-200/60 bg-amber-400/15 text-amber-100" },
  won: { label: "Won", tone: "border-emerald-300/60 bg-emerald-500/15 text-emerald-100" },
  lost: { label: "Lost", tone: "border-rose-300/50 bg-rose-500/10 text-rose-200" },
  decided: { label: "Decided", tone: "border-white/25 bg-white/5 text-white/80" },
};

export function operationState(b: Battle, viewerId: string | null | undefined, now: number): OperationState {
  const side = sideOf(b, viewerId);
  if (b.status === "resolved") return side === "observer" ? "decided" : (side === "attacker") === (b.outcome === "attacker_wins") ? "won" : "lost";
  if (b.resolveTs <= now) return "awaiting";
  return side === "defender" ? "defending" : "in_progress";
}

/** This player's battles: the running ones by when they end, the decided ones newest first. */
export function ownBattles(battles: readonly Battle[], playerId: string) {
  const own = battles.filter((b) => b.attackerId === playerId || b.defenderId === playerId);
  return {
    running: own.filter((b) => b.status === "pending").sort((a, b) => a.resolveTs - b.resolveTs),
    decided: own.filter((b) => b.status === "resolved").sort((a, b) => b.resolveTs - a.resolveTs),
  };
}

export interface Upcoming { id: string; at: number; text: string; battleId?: string }

/** The next things that will really happen, soonest first. */
export function upcoming(input: { running: readonly Battle[]; readiness: Readiness | null; playerId: string; plotOf: (parcelId: string) => number | undefined; now: number }): Upcoming[] {
  const { running, readiness, playerId, plotOf, now } = input;
  const list: Upcoming[] = running.map((b) => ({
    id: b.id, at: b.resolveTs, battleId: b.id,
    text: b.defenderId === playerId ? `The raid on your plot #${plotOf(b.targetParcelId) ?? "?"} is decided` : `Your raid on plot #${plotOf(b.targetParcelId) ?? "?"} is decided`,
  }));
  for (const l of readiness?.leaders ?? []) if (l.readyAt) list.push({ id: l.id, at: l.readyAt, text: `${l.name} is free to lead again` });
  if (readiness?.cooldownUntil) list.push({ id: "cooldown", at: readiness.cooldownUntil, text: "Your attack cooldown ends" });
  if (readiness?.moraleUntil) list.push({ id: "morale", at: readiness.moraleUntil, text: "Morale recovers: attacks are back at full strength" });
  return list.filter((e) => e.at > now).sort((a, b) => a.at - b.at);
}

export interface Defence { parcel: LandParcel; level: number; works: number; underAttack: boolean; atRisk: Stock; influenceAtRisk: number }

/** A player's own plots, those under attack first and then the weakest. */
export function defences(owned: readonly LandParcel[], running: readonly Battle[]): Defence[] {
  const attacked = new Set(running.map((b) => b.targetParcelId));
  return owned.map((p) => ({
    parcel: p, level: p.defenseLevel, works: fortLevels(p) ?? 0, underAttack: attacked.has(p.id),
    atRisk: pillageOf({ iron: p.ironStored ?? 0, fuel: p.fuelStored ?? 0, crystal: p.crystalStored ?? 0 }),
    influenceAtRisk: influenceDamage(p.improvements ?? []),
  })).sort((a, b) => Number(b.underAttack) - Number(a.underAttack) || a.level - b.level || a.works - b.works || a.parcel.plotId - b.parcel.plotId);
}
