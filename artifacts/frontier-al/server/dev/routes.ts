/**
 * Development control panel API. Registered only when devToolsEnabled():
 * APP_ENV=local, not a production build, LocalNet, database and chain on this
 * machine. It can grant resources, move time and wipe the world.
 */
import type { Express, Request, Response } from "express";
import algosdk from "algosdk";
import { eq, inArray, sql, desc } from "drizzle-orm";
import { db } from "../db";
import {
  parcels as parcelsTable,
  players as playersTable,
  plotNfts,
  plotReservations,
  purchaseIntents,
  battles as battlesTable,
  gameEvents as gameEventsTable,
  territoryBases,
  territoryPlayers,
} from "../db-schema";
import { storage } from "../storage";
import { devToolsEnabled, isLocalRequest } from "../config/environment";
import { signSession, setSessionCookie } from "../auth";
import { getAdminAddress, getAlgodClient } from "../services/chain/client";
import { holdsAsset, reconcilePurchases } from "../purchase/service";
import { ATTACK_BASE_COST } from "@shared/schema";
import { randomUUID } from "node:crypto";
import { authorizeEnemyStrike, enemyLaunchOptions, enemyToolEnabled } from "./enemy";
import { degreesBetween } from "../commander/session";
import { localAccounts } from "./wallets";
import { advancePlayerTimers } from "./playerTimers";
import { TERRITORY_RESOURCES } from "@shared/territory";

const account = (key: unknown) => {
  const found = localAccounts().find((a) => a.key === key);
  if (!found) throw new Error("Unknown local account");
  return found;
};

export function registerDevRoutes(app: Express, deps: { markDirty(): void }): void {
  if (!db || !devToolsEnabled()) return;
  console.log("[dev-tools] development control panel enabled");

  const handle = (run: (req: Request, res: Response) => Promise<unknown>, changes = false) =>
    async (req: Request, res: Response) => {
      try {
        // Re-checked per request: never serve these if the environment changes.
        const local = isLocalRequest({
          remoteAddress: req.socket.remoteAddress, host: req.headers.host, origin: req.headers.origin,
        });
        if (!devToolsEnabled() || !local) return res.status(404).end();
        res.json(await run(req, res));
        if (changes) deps.markDirty();
      } catch (error) {
        res.status(400).json({ error: (error as Error).message });
      }
    };

  app.get("/api/dev/tools/state", handle(async () => {
    const algod = getAlgodClient();
    const accounts = await Promise.all(localAccounts().map(async (a) => {
      const info: any = await algod.accountInformation(a.address).do().catch(() => null);
      const player = await storage.getOrCreatePlayerByAddress(a.address);
      return {
        key: a.key, name: a.name, address: a.address, playerId: player.id,
        algo: info ? Number(info.amount) / 1e6 : null,
        plots: player.ownedParcels.length,
        faction: player.playerFactionId ?? null,
      };
    }));
    return { accounts, adminAddress: getAdminAddress() };
  }));

  app.post("/api/dev/tools/login", handle(async (req, res) => {
    const a = account(req.body?.account);
    const player = await storage.getOrCreatePlayerByAddress(a.address);
    await storage.updatePlayerName(player.id, a.name);
    const token = signSession({ address: a.address, playerId: player.id });
    setSessionCookie(res, token);
    return { token, address: a.address, playerId: player.id };
  }));

  /** Sign with a LocalNet test wallet, only for transactions it is the sender of. */
  app.post("/api/dev/tools/sign", handle(async (req) => {
    const a = account(req.body?.account);
    const key = algosdk.mnemonicToSecretKey(a.mnemonic);
    const txns = (req.body?.txns ?? []) as string[];
    return {
      signed: txns.map((encoded) => {
        const txn = algosdk.decodeUnsignedTransaction(new Uint8Array(Buffer.from(encoded, "base64")));
        if (txn.sender.toString() !== a.address) throw new Error("That transaction is not from this wallet");
        return Buffer.from(txn.signTxn(key.sk)).toString("base64");
      }),
    };
  }));

  app.post("/api/dev/tools/grant", handle(async (req) => {
    const playerId = String(req.body?.playerId);
    const amount = Math.min(10_000, Math.max(0, Number(req.body?.amount ?? 500)));
    await db.update(playersTable).set({
      iron: sql`${playersTable.iron} + ${amount}`,
      fuel: sql`${playersTable.fuel} + ${amount}`,
      crystal: sql`${playersTable.crystal} + ${amount}`,
    }).where(eq(playersTable.id, playerId));
    await db.insert(territoryPlayers).values({ playerId, food: amount, research: amount }).onConflictDoUpdate({
      target: territoryPlayers.playerId,
      set: { food: sql`${territoryPlayers.food} + ${amount}`, research: sql`${territoryPlayers.research} + ${amount}` },
    });
    return { granted: amount, resources: TERRITORY_RESOURCES };
  }, true));

  /** Move every running clock back, as if this many minutes had passed. */
  app.post("/api/dev/tools/advance", handle(async (req) => {
    const minutes = Math.min(7 * 24 * 60, Math.max(1, Number(req.body?.minutes ?? 10)));
    const ms = Math.round(minutes * 60_000);
    await db.transaction(async (tx) => {
      for (const row of await tx.select().from(territoryBases).for("update")) {
        const c = row.construction as { startedAt: number; completesAt: number } | null;
        await tx.update(territoryBases).set({
          accruedAt: row.accruedAt - ms,
          construction: c ? { ...c, startedAt: c.startedAt - ms, completesAt: c.completesAt - ms } : null,
        }).where(eq(territoryBases.parcelId, row.parcelId));
      }
      await tx.update(battlesTable).set({ resolveTs: sql`${battlesTable.resolveTs} - ${ms}` }).where(eq(battlesTable.status, "pending"));
      await tx.update(parcelsTable).set({ lastMineTs: sql`GREATEST(0, ${parcelsTable.lastMineTs} - ${ms})` }).where(sql`${parcelsTable.lastMineTs} > 0`);
      await tx.update(territoryPlayers).set({ lastSeenAt: sql`${territoryPlayers.lastSeenAt} - ${ms}` }).where(sql`${territoryPlayers.lastSeenAt} IS NOT NULL`);
      await advancePlayerTimers(tx, ms);
      // Officers: time in a post, and a course that is running. Each stretch keeps its own start, so nothing is counted twice.
      await tx.execute(sql`UPDATE officer_posts SET since = since - ${ms}`);
      await tx.execute(sql`UPDATE officer_records SET duty_since = duty_since - ${ms}, duty_ended_at = duty_ended_at - ${ms},
        training = CASE WHEN training IS NULL THEN NULL ELSE jsonb_set(jsonb_set(training, '{startedAt}', to_jsonb((training->>'startedAt')::bigint - ${ms})), '{endsAt}', to_jsonb((training->>'endsAt')::bigint - ${ms})) END`);
    });
    return { advancedMinutes: minutes };
  }, true));

  app.post("/api/dev/tools/finish-construction", handle(async (req) => {
    const playerId = String(req.body?.playerId);
    const rows = await db.select().from(territoryBases).where(eq(territoryBases.ownerId, playerId));
    let finished = 0;
    for (const row of rows) {
      const c = row.construction as { completesAt: number } | null;
      if (!c) continue;
      await db.update(territoryBases).set({ construction: { ...c, completesAt: Date.now() } }).where(eq(territoryBases.parcelId, row.parcelId));
      finished++;
    }
    return { finished };
  }, true));

  /**
   * An AI faction takes a neighbouring plot, and optionally attacks yours. Off unless DEV_ENEMY_TOOL=1 (404 otherwise,
   * like every disabled dev route). A strike is authorized by the AI governance rules and is paid for from the faction's
   * own stock; it is never credited. See ./enemy.ts.
   */
  app.post("/api/dev/tools/enemy", (_req, res, next) => (enemyToolEnabled() ? next() : res.status(404).end()), handle(async (req, res) => {
    const playerId = String(req.body?.playerId);
    const attack = req.body?.attack === true;
    const mine = await db.select().from(parcelsTable).where(eq(parcelsTable.ownerId, playerId));
    if (!mine.length) throw new Error("This player has no territory yet");
    // A plot already under attack cannot be struck again: aim at one that is not.
    const target = mine.find((p) => !p.activeBattleId) ?? mine[0];
    const [ai] = await db.select().from(playersTable).where(eq(playersTable.isAi, true)).limit(1);
    if (!ai) throw new Error("No AI faction exists");

    const strikeAt = Date.now();
    if (attack) {
      const aiPlayers = await db.select({ id: playersTable.id, name: playersTable.name }).from(playersTable).where(eq(playersTable.isAi, true));
      const { verdict } = await authorizeEnemyStrike(db, {
        now: strikeAt,
        ai: { id: ai.id, name: ai.name, iron: ai.iron, fuel: ai.fuel },
        aiPlayers,
        target: { parcelId: target.id, ownerId: playerId, ownerType: target.ownerType },
      });
      if (!verdict.ok) {
        // Refused before anything is written: no plot settled, no resources, no battle.
        res.status(409);
        return { error: `Refused by AI governance: ${verdict.reason}`, faction: ai.name, reason: verdict.reason, allFailures: verdict.allFailures };
      }
    }

    const nearby = (await db.select().from(parcelsTable).where(sql`abs(${parcelsTable.lat} - ${target.lat}) < 4`))
      .filter((p) => !p.ownerId && !p.activeBattleId && p.purchasePriceAlgo !== null && p.biome !== "water")
      .sort((a, b) => degreesBetween(a, target) - degreesBetween(b, target));
    let settled: number | null = null;
    if (nearby[0]) {
      await db.update(parcelsTable).set({ ownerId: ai.id, ownerType: "ai", purchasePriceAlgo: null, lastAscendClaimTs: Date.now() })
        .where(eq(parcelsTable.id, nearby[0].id));
      settled = nearby[0].plotId;
    }
    let battleId: string | null = null;
    if (attack) {
      // No credit: the faction pays the cost from its own stock (deployAttack deducts it and refuses if it cannot).
      const battle = await storage.deployAttack({
        attackerId: ai.id, targetParcelId: target.id, troopsCommitted: 1,
        resourcesBurned: { iron: ATTACK_BASE_COST.iron, fuel: ATTACK_BASE_COST.fuel },
      }, enemyLaunchOptions(strikeAt)); // AI_LAUNCH_ATOMIC: the same atomic path as the engine; undefined (unchanged) when off
      battleId = battle.id;
      // The engine records its strikes as ai_action events; say where this one came from.
      await db.insert(gameEventsTable).values({
        id: randomUUID(), type: "ai_action", playerId: ai.id, parcelId: target.id, battleId: battle.id,
        description: `[dev tool] ${ai.name} strike on plot #${target.plotId} (DEV_ENEMY_TOOL)`, ts: strikeAt,
      });
    }
    return { faction: ai.name, settledPlot: settled, attackedPlot: attack ? target.plotId : null, battleId };
  }, true));

  app.get("/api/dev/tools/nfts", handle(async (req) => {
    const playerId = String(req.query.playerId);
    const [player] = await db.select().from(playersTable).where(eq(playersTable.id, playerId));
    const mine = await db.select({ plotId: parcelsTable.plotId }).from(parcelsTable).where(eq(parcelsTable.ownerId, playerId));
    const records = mine.length ? await db.select().from(plotNfts).where(inArray(plotNfts.plotId, mine.map((m) => m.plotId))) : [];
    const byPlot = new Map(records.map((r) => [r.plotId, r.assetId]));
    const nfts = await Promise.all(mine.map(async ({ plotId }) => {
      const assetId = byPlot.get(plotId) ?? null;
      return {
        plotId, assetId,
        heldOnChain: assetId && player && algosdk.isValidAddress(player.address) ? await holdsAsset(player.address, assetId) : false,
      };
    }));
    return { nfts };
  }));

  app.get("/api/dev/tools/transactions", handle(async () => ({
    purchases: await db.select().from(purchaseIntents).orderBy(desc(purchaseIntents.updatedAt)).limit(15),
    reservations: (await db.select().from(plotReservations)).map(({ adminSigned: _omit, ...r }) => r),
  })));

  app.post("/api/dev/tools/reconcile", handle(() => reconcilePurchases(), true));

  app.post("/api/dev/tools/reset", handle(async (req) => {
    if (req.body?.confirm !== "RESET") throw new Error('Type RESET to confirm');
    const tables = await db.execute(sql`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename NOT IN ('schema_migrations', 'environment_stamp')`);
    const names = (tables.rows as { tablename: string }[]).map((r) => `"${r.tablename}"`).join(", ");
    await db.execute(sql.raw(`TRUNCATE ${names} RESTART IDENTITY CASCADE`));
    storage.resetInitState();
    await storage.initialize();
    return { reset: true };
  }, true));
}
