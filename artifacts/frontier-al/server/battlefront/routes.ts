/** GET /api/battlefront/*: read-only, for the signed-in player, never cached. Orders go through the existing action routes. */
import type { Express, Request, Response } from "express";
import { and, asc, desc, eq, gte, isNull, lte, or, sql } from "drizzle-orm";
import { BATTLEFRONT_CONTRACT, type BattleResult } from "@shared/battlefront";
import { buildBattleSequence } from "@shared/battle-sequence";
import type { BattleSnapshot } from "@shared/combatProfile";
import type { GameEvent, LandParcel } from "@shared/schema";
import { getAuth } from "../auth";
import { db, withDbRetry } from "../db";
import { battles, gameEvents, parcels } from "../db-schema";
import { storage } from "../storage";
import { rowToBattle, rowToEvent, rowToParcel } from "../storage/game-rules";
import { battleEventForViewer } from "./disclosure";
import { replayOf } from "./replay";
import { battleBriefing, fortificationSum, readiness, targetBriefing } from "./view";

const LISTED = 50;

/** The target list the game shares: rivals' plots not in battle, richest first. Also the only source of a rival's stores. */
function attackableParcels(viewerId: string, biome?: string) {
  return db.select({
    id: parcels.id, plotId: parcels.plotId, biome: parcels.biome, ownerId: parcels.ownerId, defenseLevel: parcels.defenseLevel, lat: parcels.lat, lng: parcels.lng,
    ironStored: parcels.ironStored, fuelStored: parcels.fuelStored, crystalStored: parcels.crystalStored, activeBattleId: parcels.activeBattleId,
  }).from(parcels)
    .where(sql`${parcels.ownerId} IS NOT NULL AND ${parcels.ownerId} != ${viewerId} AND ${parcels.activeBattleId} IS NULL ${biome ? sql`AND ${parcels.biome} = ${biome}` : sql``}`)
    .orderBy(sql`(${parcels.ironStored} + ${parcels.fuelStored} + ${parcels.crystalStored}) DESC`)
    .limit(LISTED);
}

async function readinessOf(playerId: string, now: number) {
  const [player, personal, [{ n }]] = await Promise.all([
    storage.getPlayer(playerId), storage.getPersonalCommander(playerId),
    db.select({ n: sql<number>`count(*)::int` }).from(battles).where(and(eq(battles.attackerId, playerId), eq(battles.status, "pending"))),
  ]);
  return player ? { player, readiness: readiness(player, personal, n, now) } : null;
}

async function battleFor(viewerId: string, battleId: string, now: number) {
  const [[row], me] = await Promise.all([db.select().from(battles).where(eq(battles.id, battleId)), readinessOf(viewerId, now)]);
  if (!row || !me) return null;
  const battle = rowToBattle(row);
  const [target, origin, attacker, defender, replay, own] = await Promise.all([
    storage.getParcel(battle.targetParcelId), battle.sourceParcelId ? storage.getParcel(battle.sourceParcelId) : undefined,
    storage.getPlayer(battle.attackerId), battle.defenderId ? storage.getPlayer(battle.defenderId) : undefined,
    battle.status === "resolved" ? storage.getPersistedBattleReplay(battleId) : null,
    db.select().from(parcels).where(eq(parcels.ownerId, viewerId)),
  ]);
  if (!target || !attacker) return null;
  const [ended] = battle.status === "resolved"
    ? await db.select({ ts: gameEvents.ts }).from(gameEvents).where(and(eq(gameEvents.battleId, battleId), eq(gameEvents.type, "battle_resolved"))).limit(1) : [];
  const until = ended?.ts ?? now;
  const facts = await db.select().from(gameEvents).where(or(
    eq(gameEvents.battleId, battleId),
    and(gte(gameEvents.ts, battle.startTs), lte(gameEvents.ts, until), or(
      eq(gameEvents.parcelId, battle.targetParcelId),
      battle.defenderId ? and(eq(gameEvents.playerId, battle.defenderId), or(
        and(eq(gameEvents.type, "mine"), isNull(gameEvents.parcelId)),
        // A counterattack is an attack on the attacker, not any attack of the defender's.
        and(eq(gameEvents.type, "attack"), sql`${gameEvents.battleId} IN (SELECT ${battles.id} FROM ${battles} WHERE ${battles.defenderId} = ${battle.attackerId})`),
      )) : undefined,
    )),
  )).orderBy(asc(gameEvents.ts)).limit(100);
  const launch = (row.battleSnapshot as BattleSnapshot | null)?.profile?.targetDefense;
  const outside = viewerId !== battle.attackerId && viewerId !== battle.defenderId;
  const spoils = replay && { iron: replay.pillagedIron, fuel: replay.pillagedFuel, crystal: replay.pillagedCrystal };
  const result: BattleResult | null = replay && {
    outcome: replay.outcome, resolvedAt: replay.resolvedAt, randFactor: replay.randFactor, attackerPower: replay.attackerPower, defenderPower: replay.defenderPower,
    spoils: outside ? null : spoils!, influenceDamage: outside ? null : battle.influenceDamage ?? 0,
    atLaunch: launch && !outside ? { defenceLevel: launch.defenseLevel, improvements: launch.improvements } : null, ownerChanged: false, log: outside ? [] : replay.log.map((l) => l.message),
    sequence: buildBattleSequence({
      battleId, plotId: replay.plotId, biome: replay.biome, source: origin ?? target, target, attackerName: replay.attackerName, defenderName: replay.defenderName,
      attackerPower: replay.attackerPower, defenderPower: replay.defenderPower, randFactor: replay.randFactor, outcome: replay.outcome,
      ...(outside ? { forcesHidden: true, troopsCommitted: 0 } : {
        troopsCommitted: battle.troopsCommitted, hasCommander: !!battle.commanderId, fortificationLevel: fortificationSum(launch?.improvements),
        pillagedIron: replay.pillagedIron, pillagedFuel: replay.pillagedFuel, pillagedCrystal: replay.pillagedCrystal,
      }),
    }),
  };
  return battleBriefing({
    battle, viewer: me.player, attacker, defender: defender ?? null, target, origin: origin ?? null, ownPlots: own.map(rowToParcel) as LandParcel[],
    readiness: me.readiness, events: facts.map((f) => battleEventForViewer(rowToEvent(f), battle, viewerId)) as GameEvent[], result, now,
  });
}

export function registerBattlefrontRoutes(app: Express): void {
  if (!db) return;
  const as = (run: (viewerId: string, req: Request, now: number) => Promise<unknown>) => async (req: Request, res: Response) => {
    res.setHeader("Cache-Control", "no-store");
    const viewerId = getAuth(req)?.playerId;
    if (!viewerId) return void res.status(401).json({ error: "Sign in to open the Battlefront" });
    try {
      const body = await run(viewerId, req, Date.now());
      return void (body ? res.json(body) : res.status(404).json({ error: "Not found" }));
    } catch (error) {
      console.error("[battlefront]", error);
      return void res.status(500).json({ error: "The Battlefront is not available right now" });
    }
  };

  app.get("/api/battlefront", as(async (viewerId, _req, now) => {
    const [me, mine] = await Promise.all([
      readinessOf(viewerId, now),
      db.select().from(battles).where(or(eq(battles.attackerId, viewerId), eq(battles.defenderId, viewerId))).orderBy(desc(battles.startTs)).limit(20),
    ]);
    return me && {
      contract: BATTLEFRONT_CONTRACT, serverTime: now, readiness: me.readiness,
      battles: mine.map((b) => ({ battleId: b.id, side: b.attackerId === viewerId ? "attacker" : "defender", status: b.status, parcelId: b.targetParcelId, startTs: b.startTs, resolveTs: b.resolveTs, outcome: b.outcome ?? null })),
    };
  }));

  app.get("/api/battlefront/targets/:parcelId", as(async (viewerId, req, now) => {
    const [viewer, target, listed] = await Promise.all([storage.getPlayer(viewerId), storage.getParcel(String(req.params.parcelId)), attackableParcels(viewerId)]);
    if (!viewer || !target) return null;
    const row = listed.find((p) => p.id === target.id);
    const holder = target.ownerId ? (await storage.getPlayer(target.ownerId)) ?? null : null;
    return targetBriefing({ viewer, target, holder, intel: row ? { iron: row.ironStored, fuel: row.fuelStored, crystal: row.crystalStored } : null, now });
  }));

  app.get("/api/battlefront/battles/:battleId", as((viewerId, req, now) => battleFor(viewerId, String(req.params.battleId), now)));

  // Experimental, and off unless switched on: then it answers as if there were no such record.
  app.get("/api/battlefront/battles/:battleId/replay", as(async (viewerId, req) => (process.env.BATTLE_REPLAY_ENABLED !== "true" ? null : replayOf(viewerId, String(req.params.battleId)))));

  // The War Room's list, and the map's before a briefing arrives. ?biome=forest narrows it. The caller's own plots are left out.
  app.get("/api/parcels/attackable", async (req, res) => {
    try {
      const biome = typeof req.query.biome === "string" ? req.query.biome : undefined;
      res.json({ parcels: await withDbRetry(() => attackableParcels(getAuth(req)?.playerId ?? "", biome), "getAttackableParcels") });
    } catch (error) {
      console.error("[/api/parcels/attackable]", error);
      res.status(500).json({ error: "Failed to fetch attackable parcels" });
    }
  });
}
