/**
 * Commander briefing: a deterministic, read-only summary of one player's civilization.
 *
 * Privacy: the input is viewer-scoped state (scopeGameStateFor). Other players' economics are
 * redacted there, and this module never receives a player id from a caller. The viewer id comes
 * from a verified session token (see routes.ts), never from a request parameter.
 *
 * Determinism: no randomness and no wall-clock reads except the injected `now`, so the same state
 * always yields the same briefing. Anything the scoped state cannot tell us is reported as pending
 * rather than estimated.
 */
import type { GameState } from "@shared/schema";
import { ATTACK_BASE_COST } from "@shared/schema";
import { scopeGameStateFor } from "../stateScope";

/** Troop cap per attack, as the Commander panel enforces it. */
export const MAX_TROOPS_PER_ATTACK = 10;
/** A plot at or below this defence level is flagged for attention (a rule, not a balance value). */
export const LOW_DEFENSE_LEVEL = 1;
/** Default look-back window for "what happened while I was offline". */
export const HOUR_MS = 60 * 60 * 1000;
export const DEFAULT_SINCE_MS = 24 * HOUR_MS;
const MIN_HOURS = 1;
const MAX_HOURS = 30 * 24;

export interface CommanderBriefing {
  generatedAt: number;
  owned: { parcels: number; averageDefense: number; byBiome: Record<string, number> };
  economy: { iron: number; fuel: number; crystal: number; ascend: number };
  affordable: { troops: number; limitedBy: "iron" | "fuel" | "cap" | null };
  activeCommander: { id: string; tier: string; attackBonus: number; lockedUntil: number | null } | null;
  attention: Array<{ parcelId: string; plotId: number; reason: string }>;
  upgrades: Array<{ parcelId: string; plotId: number; suggestion: string }>;
  threats: Array<{ battleId: string; targetParcelId: string; attackerName: string; resolvesAt: number }>;
  offline: {
    since: number;
    /** False when the events in the state do not reach back to `since`, so the window may be incomplete. */
    complete: boolean;
    /** Oldest event the state carries, or null when it carries none. */
    coveredFrom: number | null;
    byType: Record<string, number>;
    /** Structured only: no free text, so battle reports cannot leak another player's amounts. */
    recent: Array<{ type: string; timestamp: number; plotId: number | null }>;
  };
  production: { status: "pending"; note: string };
}

export interface BriefingInput {
  state: GameState;
  viewerId: string;
  now: number;
  since: number;
}

export function buildCommanderBriefing({ state, viewerId, now, since }: BriefingInput): CommanderBriefing {
  const scoped = scopeGameStateFor(state, viewerId);
  const me = scoped.players.find((p) => p.id === viewerId);
  if (!me) throw new Error("Viewer has no player record in this world");

  const owned = scoped.parcels.filter((p) => p.ownerId === viewerId).sort((a, b) => a.plotId - b.plotId);
  const byBiome: Record<string, number> = {};
  for (const p of owned) byBiome[p.biome] = (byBiome[p.biome] ?? 0) + 1;
  const averageDefense = owned.length
    ? Math.round((owned.reduce((s, p) => s + (p.defenseLevel ?? 0), 0) / owned.length) * 10) / 10
    : 0;

  const byIron = Math.floor(me.iron / ATTACK_BASE_COST.iron);
  const byFuel = Math.floor(me.fuel / ATTACK_BASE_COST.fuel);
  const troops = Math.max(0, Math.min(byIron, byFuel, MAX_TROOPS_PER_ATTACK));
  const limitedBy: "iron" | "fuel" | "cap" | null =
    troops === 0 ? (byIron <= byFuel ? "iron" : "fuel") :
    troops === MAX_TROOPS_PER_ATTACK && Math.min(byIron, byFuel) >= MAX_TROOPS_PER_ATTACK ? "cap" :
    byIron <= byFuel ? "iron" : "fuel";

  const commander = me.commander ?? null;
  // Deployment locks the matching entry in player.commanders; the singular field is the selection.
  const listed = commander ? (me.commanders ?? []).find((c) => c.id === commander.id) : undefined;
  const activeCommander = commander
    ? {
        id: commander.id,
        tier: commander.tier,
        attackBonus: commander.attackBonus,
        // When the list has the Commander, only its lock counts.
        lockedUntil: listed ? (listed.lockedUntil ?? null) : (commander.lockedUntil ?? null),
      }
    : null;

  const attention: CommanderBriefing["attention"] = [];
  for (const p of owned) {
    if (p.activeBattleId) attention.push({ parcelId: p.id, plotId: p.plotId, reason: "under attack now" });
    else if ((p.defenseLevel ?? 0) <= LOW_DEFENSE_LEVEL) {
      attention.push({ parcelId: p.id, plotId: p.plotId, reason: `defence level ${p.defenseLevel ?? 0}` });
    }
  }

  const upgrades = [...owned]
    .sort((a, b) => (a.defenseLevel ?? 0) - (b.defenseLevel ?? 0) || a.plotId - b.plotId)
    .slice(0, 3)
    .map((p) => ({
      parcelId: p.id,
      plotId: p.plotId,
      suggestion: `raise defence on plot ${p.plotId} (${p.biome}, level ${p.defenseLevel ?? 0})`,
    }));

  const nameOf = new Map(scoped.players.map((p) => [p.id, p.name]));
  const threats = scoped.battles
    .filter((b) => b.defenderId === viewerId && b.status === "pending" && b.resolveTs > now)
    .sort((a, b) => a.resolveTs - b.resolveTs || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((b) => ({
      battleId: b.id,
      targetParcelId: b.targetParcelId,
      attackerName: nameOf.get(b.attackerId) ?? "unknown attacker",
      resolvesAt: b.resolveTs,
    }));

  const mine = scoped.events
    .filter((e) => e.playerId === viewerId && e.timestamp > since && e.timestamp <= now)
    .sort((a, b) => b.timestamp - a.timestamp || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const byType: Record<string, number> = {};
  for (const e of mine) byType[e.type] = (byType[e.type] ?? 0) + 1;
  const plotOf = new Map(scoped.parcels.map((p) => [p.id, p.plotId]));
  const oldest = scoped.events.reduce<number | null>((min, e) => (min === null || e.timestamp < min ? e.timestamp : min), null);

  return {
    generatedAt: now,
    owned: { parcels: owned.length, averageDefense, byBiome },
    economy: { iron: me.iron, fuel: me.fuel, crystal: me.crystal, ascend: me.ascend },
    affordable: { troops, limitedBy },
    activeCommander,
    attention,
    upgrades,
    threats,
    offline: {
      since,
      complete: oldest !== null && oldest <= since,
      coveredFrom: oldest,
      byType,
      recent: mine.slice(0, 10).map((e) => ({
        type: e.type,
        timestamp: e.timestamp,
        plotId: e.parcelId ? plotOf.get(e.parcelId) ?? null : null,
      })),
    },
    production: {
      status: "pending",
      note: "Per-parcel yield is not part of the viewer-scoped state; production is not estimated.",
    },
  };
}


/** Clamp the requested look-back window to [1 h, 30 days]; anything unparseable uses the default. */
export function parseSinceHours(raw: unknown): number {
  const value = typeof raw === "string" ? Number(raw) : NaN;
  if (!Number.isFinite(value)) return DEFAULT_SINCE_MS / HOUR_MS;
  return Math.min(MAX_HOURS, Math.max(MIN_HOURS, value));
}

