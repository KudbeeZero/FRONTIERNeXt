/**
 * Gathers the commander's facts from the game's own services and keeps the
 * terminal history. It reads; it never changes game state.
 */
import { randomUUID } from "node:crypto";
import { desc, eq, and, lt } from "drizzle-orm";
import { db } from "../db";
import { commanderMessages, gameEvents, territoryPlayers } from "../db-schema";
import { storage } from "../storage";
import { BUILDING_INFO, terrainOf } from "@shared/territory";
import type {
  BattleIntel,
  CommanderContext,
  CommanderMessage,
  NeighborIntel,
  SelectedPlotIntel,
  TerminalPrefs,
} from "@shared/commander";
import { getOverview } from "../territory/service";
import type { TerritoryStore } from "../territory/store";
import { NEIGHBOR_DEGREES } from "./engine";

const HISTORY_KEPT = 200;
const HISTORY_SENT = 40;

/** Angle between two points on the globe, in degrees of arc. */
export function degreesBetween(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = Math.PI / 180;
  const cos =
    Math.sin(a.lat * rad) * Math.sin(b.lat * rad) +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.cos((a.lng - b.lng) * rad);
  return Math.acos(Math.max(-1, Math.min(1, cos))) / rad;
}

/**
 * The part of the world the Commander reads: ids, names, plot positions, owners and battles. The shared in-memory
 * world state (StateFeed) satisfies it, so a question needs no database read of all 21,000 parcels.
 * Read-only: callers must never return anything from it to a client (it is not viewer-scoped).
 */
export interface CommanderWorld {
  parcels: ReadonlyArray<{ id: string; plotId: number; lat: number; lng: number; ownerId: string | null }>;
  players: ReadonlyArray<{ id: string; name: string }>;
  battles: ReadonlyArray<import("@shared/schema").Battle>;
}

export async function gatherContext(
  store: TerritoryStore,
  playerId: string,
  options: {
    selectedParcelId?: string | null; lastSeenAt: number | null; now: number; starterEnabled: boolean;
    /** Source of the world. Default: a fresh database read (slow); the routes pass the shared cached world. */
    loadWorld?: () => Promise<CommanderWorld>;
  },
): Promise<CommanderContext> {
  const { now, lastSeenAt, starterEnabled } = options;
  const [player, overview, world, fought] = await Promise.all([
    storage.getPlayer(playerId),
    getOverview(store, playerId, now, starterEnabled),
    (options.loadWorld ?? (() => storage.getSlimGameState()))(),
    storage.getPlayerBattles(playerId),
  ]);
  if (!player) throw new Error("Player not found");

  const names = new Map(world.players.map((p) => [p.id, p.name]));
  const parcels = new Map(world.parcels.map((p) => [p.id, p]));

  const neighbors = new Map<string, NeighborIntel>();
  const others = world.parcels.filter((p) => p.ownerId && p.ownerId !== playerId);
  for (const mine of overview.territories.slice(0, 25)) {
    for (const p of others) {
      if (Math.abs(p.lat - mine.lat) > NEIGHBOR_DEGREES) continue;
      const degrees = degreesBetween(mine, p);
      if (degrees > NEIGHBOR_DEGREES) continue;
      const seen = neighbors.get(p.id);
      if (!seen || degrees < seen.degrees) {
        neighbors.set(p.id, { parcelId: p.id, plotId: p.plotId, ownerName: names.get(p.ownerId!) ?? "Unknown", nearPlotId: mine.plotId, degrees });
      }
    }
  }

  // Running battles against your plots come from the live world state.
  const all = new Map([...fought, ...world.battles].map((b) => [b.id, b]));
  const battles: BattleIntel[] = Array.from(all.values())
    .filter((b) => b.attackerId === playerId || b.defenderId === playerId)
    .sort((a, b) => b.resolveTs - a.resolveTs)
    .slice(0, 10)
    .map((b) => {
      const role = b.attackerId === playerId ? ("attacker" as const) : ("defender" as const);
      const opponentId = role === "attacker" ? b.defenderId : b.attackerId;
      return {
        parcelId: b.targetParcelId,
        plotId: parcels.get(b.targetParcelId)?.plotId ?? null,
        opponent: (opponentId && names.get(opponentId)) || "an unclaimed plot",
        role,
        resolveTs: b.resolveTs,
        won: b.status === "resolved" ? (b.outcome === "attacker_wins") === (role === "attacker") : null,
      };
    });

  let selected: SelectedPlotIntel | null = null;
  if (options.selectedParcelId) {
    const p = await storage.getParcel(options.selectedParcelId);
    if (p) {
      selected = {
        parcelId: p.id,
        plotId: p.plotId,
        terrain: terrainOf(p.biome, p.richness, p.yieldMultiplier),
        owner: !p.ownerId ? "unclaimed" : p.ownerId === playerId ? "you" : "other",
        ownerName: p.ownerId ? (names.get(p.ownerId) ?? "Unknown") : null,
        defenseLevel: p.defenseLevel,
        influence: p.influence,
        priceAlgo: p.purchasePriceAlgo,
        underAttack: !!p.activeBattleId,
      };
    }
  }

  const completed: string[] = [];
  const snap = await store.snapshot(playerId);
  // What is actually on record: the game's event log, the free claim and running construction.
  const logged = await db
    .select({ ts: gameEvents.ts, text: gameEvents.description })
    .from(gameEvents)
    .where(eq(gameEvents.playerId, playerId))
    .orderBy(desc(gameEvents.ts))
    .limit(8);
  const [record] = await db
    .select({ claimedAt: territoryPlayers.starterClaimedAt })
    .from(territoryPlayers)
    .where(eq(territoryPlayers.playerId, playerId));
  const events = [
    ...logged,
    ...(record?.claimedAt ? [{ ts: record.claimedAt, text: "Claimed your free starter plot" }] : []),
    ...snap.plots.flatMap(({ plot, base }) => {
      const c = base?.ownerId === playerId ? base.state.construction : null;
      return c ? [{ ts: c.startedAt, text: `Started ${BUILDING_INFO[c.type].name} level ${c.level} on plot #${plot.plotId}` }] : [];
    }),
  ].sort((a, b) => b.ts - a.ts);
  if (lastSeenAt !== null) {
    for (const { plot, base } of snap.plots) {
      const c = base?.ownerId === playerId ? base.state.construction : null;
      if (c && c.completesAt > lastSeenAt && c.completesAt <= now) {
        completed.push(`${BUILDING_INFO[c.type].name} level ${c.level} on plot #${plot.plotId}`);
      }
    }
  }

  return {
    now,
    playerName: player.name,
    faction: player.playerFactionId ?? null,
    overview,
    selected,
    neighbors: Array.from(neighbors.values()),
    battles,
    awayMs: lastSeenAt === null ? null : now - lastSeenAt,
    completed,
    starterEnabled,
    events,
    focus: (await getPrefs(playerId)).focus,
  };
}

export async function addMessage(playerId: string, message: Omit<CommanderMessage, "id">): Promise<CommanderMessage> {
  const id = randomUUID();
  await db.insert(commanderMessages).values({ id, playerId, ...message });
  const [oldestKept] = await db
    .select({ ts: commanderMessages.ts })
    .from(commanderMessages)
    .where(eq(commanderMessages.playerId, playerId))
    .orderBy(desc(commanderMessages.ts))
    .limit(1)
    .offset(HISTORY_KEPT - 1);
  if (oldestKept) {
    await db.delete(commanderMessages).where(and(eq(commanderMessages.playerId, playerId), lt(commanderMessages.ts, oldestKept.ts)));
  }
  return { id, ...message };
}

export async function history(playerId: string): Promise<CommanderMessage[]> {
  const rows = await db
    .select()
    .from(commanderMessages)
    .where(eq(commanderMessages.playerId, playerId))
    .orderBy(desc(commanderMessages.ts))
    .limit(HISTORY_SENT);
  return rows.reverse().map((r) => ({
    id: r.id,
    ts: r.ts,
    role: r.role as CommanderMessage["role"],
    lines: r.lines,
    actions: r.actions as CommanderMessage["actions"],
  }));
}

export async function getPrefs(playerId: string): Promise<TerminalPrefs> {
  const [row] = await db.select({ prefs: territoryPlayers.prefs }).from(territoryPlayers).where(eq(territoryPlayers.playerId, playerId));
  return { typing: true, sound: false, focus: "balanced", ...(row?.prefs as Partial<TerminalPrefs> | null) };
}

export async function savePrefs(playerId: string, prefs: TerminalPrefs): Promise<void> {
  await db
    .insert(territoryPlayers)
    .values({ playerId, prefs })
    .onConflictDoUpdate({ target: territoryPlayers.playerId, set: { prefs } });
}
