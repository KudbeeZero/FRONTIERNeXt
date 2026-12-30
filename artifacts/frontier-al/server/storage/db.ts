import { applyGuideChange, readGuide, type GuideChange, type GuideProgress } from "@shared/onboarding";
import { randomUUID } from "crypto";
import { checkPlotUpgrade, applyPlotUpgrade } from "@shared/upgradeRules";
import { saveBattleReplay, type BattleReplayRecord } from "../services/redis";
import type {
  LandParcel,
  Player,
  Battle,
  GameEvent,
  GameState,
  BiomeType,
  MineAction,
  UpgradeAction,
  AttackAction,
  BuildAction,
  PurchaseAction,
  LeaderboardEntry,
  Improvement,
  MintAvatarAction,
  SpecialAttackAction,
  DeployDroneAction,
  DeploySatelliteAction,
  CommanderAvatar,
  ReconDrone,
  OrbitalSatellite,
  OrbitalEvent,
  OrbitalEffect,
  OrbitalEffectType,
  SlimGameState,
  SlimParcel,
  SlimPlayer,
  SpecialAttackRecord,
  CommanderTier,
} from "@shared/schema";
import {
  biomeBonuses,
  MINE_COOLDOWN_MS,
  BASE_YIELD,
  UPGRADE_COSTS,
  BATTLE_DURATION_MS,
  ATTACK_BASE_COST,
  DEFENSE_IMPROVEMENT_INFO,
  FACILITY_INFO,
  BASE_STORAGE_CAPACITY,
  LAND_PURCHASE_ALGO,
  TOTAL_PLOTS,
  ASCEND_TOTAL_SUPPLY,
  WELCOME_BONUS_ASCEND,
  COMMANDER_INFO,
  SPECIAL_ATTACK_INFO,
  DRONE_MINT_COST_ASCEND,
  MAX_DRONES,
  SATELLITE_DEPLOY_COST_ASCEND,
  SATELLITE_ORBIT_DURATION_MS,
  MAX_SATELLITES,
  SATELLITE_YIELD_BONUS,
  calculateAscendPerDay,
  CASCADE_DEFENSE_PENALTY,
  COMMANDER_LOCK_MS,
  ORBITAL_RESOURCE_BURST_BONUS,
  ORBITAL_RESOURCE_BURST_MS,
  ORBITAL_TILE_HAZARD_PENALTY,
  ORBITAL_TILE_HAZARD_MS,
  ORBITAL_IMPACT_CHANCE,
} from "@shared/schema";
import type { FacilityType, DefenseImprovementType, ImprovementType } from "@shared/schema";
import { defenceFor, leadFor } from "../officers/service";
import { resolveBattle, resolveBattleFromPowers } from "../engine/battle/resolve.js";
import { buildLaunchProfile } from "../engine/battle/profileAdapter.js";
import { serializeBattleSnapshotForStorage } from "../engine/battle/snapshotReplay.js";
import { buildReplayLog } from "../engine/battle/replayLog.js";
import type { BattleSnapshot } from "@shared/combatProfile";
import { hashSeed } from "../engine/battle/random.js";
import { commTerminalLevel } from "../engine/narrative/whispers.js";
import { CRYSTAL_POWER_FACTOR } from "../engine/battle/tuning.js";
import { isSubParcelAskPrice, SUB_PARCEL_FACILITY_COSTS, SUB_PARCEL_DEFENSE_COSTS, getBiomeUpgradeMultiplier, RARE_MINERAL_DROP_RATES, RARE_MINERAL_VAULT_CAP, isImprovementAllowedForArchetype, assignArchetypeSchema } from "@shared/schema";
import type { RareMineralType } from "@shared/schema";
import { resolveParcelFaction, type FactionOwnerLike } from "@shared/factionIdentity";
import { sphereDistance } from "../sphereUtils";
import {
  evaluateReconquest,
  shouldAbandonAfterCapture,
  type AiFactionState,
  type ContestedPlot,
} from "../engine/ai/reconquest.js";
import { INFLUENCE_YIELD_THRESHOLD } from "../engine/battle/tuning.js";
import { defenderPenalty, influenceDamage, pillageOf } from "@shared/battlefront";
import { eq, and, or, desc, lt, gt, gte, sql, sum, isNull, inArray } from "drizzle-orm";
import { db } from "../db";
import { ParcelRows } from "./parcelRows";
import {
  gameMeta,
  players as playersTable,
  parcels as parcelsTable,
  battles as battlesTable,
  battleReplays as battleReplaysTable,
  gameEvents as gameEventsTable,
  orbitalEvents as orbitalEventsTable,
  tradeOrders as tradeOrdersTable,
  subParcels as subParcelsTable,
  subParcelListings as subParcelListingsTable,
  seasons as seasonsTable,
  treasuryLedger as treasuryLedgerTable,
  predictionMarkets as predictionMarketsTable,
  marketPositions as marketPositionsTable,
  lootBoxInventory as lootBoxTable,
  commanderGenesisProfiles as commanderGenesisProfilesTable,
  personalCommanders as personalCommandersTable,
  type CommanderGenesisProfileRow,
  type TradeOrder,
  type InsertTradeOrder,
  redeemedPayments as redeemedPaymentsTable,
} from "../db-schema";
import {
  rowToParcel,
  rowToPlayer,
  rowToBattle,
  rowToEvent,
  WEAPON_HIT_HISTORY,
  weaponHitDescription,
  withWeaponHits,
  rowToSubParcel,
  rowToLootBox,
  computeLeaderboard,
  computeLiveAscendAccrued,
  canSubdivideParcel,
  buildSubParcelRows,
  computeSubParcelPrice,
  fromMicroASCEND,
  toMicroASCEND,
  canAssignArchetype,
  computeArchetypeFactionBonus,
  passiveRepairPoints,
  influenceAfterWeaponHit,
  PASSIVE_REPAIR_SWEEP_MS,
  assertMineStorageAvailable,
  type ParcelRow,
  type BattleRow,
} from "./game-rules";
import type { SubParcel, SubParcelListing, Season, PredictionMarket, MarketPosition, MarketOutcome, CreateMarketAction, ResolutionSource, SubParcelArchetype, EnergyAlignment, LootBoxTier, LootBoxRecord, OpenLootBoxResult, LootBoxReward } from "@shared/schema";
import { MARKET_FEE_RATE, LOOT_BOX_INVENTORY_CAP } from "@shared/schema";
import {
  GENERATOR_VERSION,
  canonicalArchetype,
  dnaSha256,
  validateDna,
  type BeginCommanderGenesisResult,
  type CommanderDnaProfileV1,
} from "@shared/commanderGenesis";
import { createPrivateCommanderGenesisMaterial } from "../services/commanderGenesis";
import { NO_COMMANDER_MESSAGE, commandAuthority, personalCommanderLockedMessage, type PersonalCommander } from "@shared/personalCommander";
import { resolveLootBoxOpen, rollLootBoxAward, MINERAL_TO_VAULT_FIELD } from "../engine/lootbox/open.js";
import { deriveOutcome, isResolvable, hashResolution, type ResolutionFact } from "../engine/markets/resolve.js";
import {
  SUB_PARCEL_HOLD_HOURS,
  SUB_PARCEL_FULL_CONTROL_BONUS,
  SUB_PARCEL_COUNT,
} from "@shared/schema";
import { seedDatabase } from "./seeder";
import { runAITurn as runAITurnFn } from "./ai-engine";
import { PaymentRedemptionError } from "../purchase/redemption";
import { AI_LAUNCH_ADVISORY_KEY, atomicLaunchEnabled, judgeAtomicLaunch, type AiLaunchOptions } from "../engine/ai/atomicLaunch";
import { buildBattleNote } from "../services/chain/battleNotes";
import { buildNarrative, detectMilestone } from "../engine/narrative/commentator";
import type { IStorage } from "./interface";
import { addStats, createDefaultProfile, recomputeDerived, type PlayerWeaponProfile, type WeaponStats } from "@shared/weapons";

type DB = typeof db;

function commanderGenesisProfileFromRow(row: CommanderGenesisProfileRow): CommanderDnaProfileV1 {
  if (row.generatorVersion !== GENERATOR_VERSION) throw new Error("Unsupported Commander Genesis version");
  const archetype = canonicalArchetype(row.archetype);
  const dna = validateDna(row.dna);
  const expectedHash = dnaSha256(dna);
  if (row.dnaHash !== expectedHash) throw new Error("Commander Genesis profile integrity check failed");
  return { generatorVersion: GENERATOR_VERSION, archetype, dna, dnaHash: expectedHash, createdAt: row.createdAt };
}

/** A listing counts only at a valid price, and only if it was made after the seller last acquired the subplot. */
function listingStands(listing: { askPriceAscend: number; createdAt: number }, acquiredAt: number | null): boolean {
  return isSubParcelAskPrice(listing.askPriceAscend) && listing.createdAt >= (acquiredAt ?? 0);
}

/** Run in the transaction that changes a subplot's owner: what the last owner offered ends with their ownership. */
async function closeListings(tx: Parameters<Parameters<DB["transaction"]>[0]>[0], subParcelId: string): Promise<void> {
  await tx.update(subParcelListingsTable).set({ status: "cancelled" })
    .where(and(eq(subParcelListingsTable.subParcelId, subParcelId), eq(subParcelListingsTable.status, "open")));
}

export class DbStorage implements IStorage {
  private readonly db: DB;
  /** In-process singleton guard so concurrent boot requests don't double-seed. */
  private initPromise: Promise<void> | null = null;
  private readonly parcelRows: ParcelRows;

  constructor() {
    if (!process.env.DATABASE_URL) {
      throw new Error("DATABASE_URL is required to use DbStorage. Set the env var or leave it unset to use MemStorage.");
    }
    this.db = db;
    this.parcelRows = new ParcelRows(db);
  }

  // ── initialization ─────────────────────────────────────────────────────────

  /** Lazily initialise the DB world (idempotent — checks game_meta.initialized). */
  async initialize(): Promise<void> {
    if (!this.initPromise) {
      this.initPromise = seedDatabase(this.db);
    }
    return this.initPromise;
  }

  /** Reset initialization state so seedDatabase runs again on next access. */
  resetInitState(): void {
    this.initPromise = null;
  }

  // ── Private helpers ────────────────────────────────────────────────────────

  /**
   * Hold these players' rows until the transaction ends, so that a balance
   * cannot change between being checked and being written. Call it before
   * reading them. Rows are always taken in id order to avoid deadlocks.
   */
  private async lockPlayers(
    tx: Parameters<Parameters<DB["transaction"]>[0]>[0],
    ...ids: (string | null | undefined)[]
  ): Promise<void> {
    const wanted = ids.filter((id): id is string => Boolean(id));
    await tx.select({ id: playersTable.id }).from(playersTable)
      .where(inArray(playersTable.id, wanted)).orderBy(playersTable.id).for("update");
  }

  /** Update game_meta.last_update_ts. Accepts an optional transaction. */
  private async bumpLastTs(ts: number, tx?: Parameters<Parameters<DB["transaction"]>[0]>[0]): Promise<void> {
    const runner = tx ?? this.db;
    await runner.update(gameMeta).set({ lastUpdateTs: ts }).where(eq(gameMeta.id, 1));
  }

  /** Insert a game event row. Accepts an optional transaction. */
  private async addEvent(
    event: Omit<GameEvent, "id"> & { id?: string },
    tx?: Parameters<Parameters<DB["transaction"]>[0]>[0]
  ): Promise<void> {
    const runner = tx ?? this.db;
    await runner.insert(gameEventsTable).values({
      id:          event.id ?? randomUUID(),
      type:        event.type,
      playerId:    event.playerId,
      parcelId:    event.parcelId,
      battleId:    event.battleId,
      description: event.description,
      ts:          event.timestamp,
    });
  }

  /** End of the window the last repair sweep covered; null until the first tick. */
  private lastRepairTs: number | null = null;

  /**
   * Passive influence repair for damaged, player-owned plots at
   * `influenceRepairRate` points per day. Runs from the game tick, at most once
   * per PASSIVE_REPAIR_SWEEP_MS. Only time since the previous sweep counts, so
   * nothing is owed for time the server was down.
   */
  private async repairInfluence(now: number): Promise<void> {
    const from = this.lastRepairTs;
    if (from === null) {
      this.lastRepairTs = now;
      return;
    }
    if (now - from < PASSIVE_REPAIR_SWEEP_MS) return;
    // Claimed before the first await so an overlapping tick cannot heal twice.
    this.lastRepairTs = now;

    try {
      // One transaction, so a retry after a failure cannot heal a plot twice.
      await this.db.transaction(async (tx) => {
        const damaged = await tx
          .select({ id: parcelsTable.id, rate: parcelsTable.influenceRepairRate })
          .from(parcelsTable)
          .where(
            and(
              eq(parcelsTable.ownerType, "player"),
              sql`${parcelsTable.influence} < 100`
            )
          );

        for (const row of damaged) {
          const points = passiveRepairPoints(row.rate, from, now);
          if (points === 0) continue;
          // Relative update: never overwrites a change made since the read.
          await tx
            .update(parcelsTable)
            .set({ influence: sql`LEAST(100, ${parcelsTable.influence} + ${points})` })
            .where(eq(parcelsTable.id, row.id));
        }
      });
    } catch (error) {
      this.lastRepairTs = from; // retry the same window next tick
      console.warn("[repairInfluence] failed:", error instanceof Error ? error.message : error);
    }
  }

  // ── Orbital Event Engine ─────────────────────────────────────────────────

  async getActiveOrbitalEvents(): Promise<OrbitalEvent[]> {
    await this.initialize();
    const now = Date.now();
    const rows = await this.db.select().from(orbitalEventsTable)
      .where(and(eq(orbitalEventsTable.resolved, false), sql`${orbitalEventsTable.endAt} > ${now}`));

    return rows.map((r) => ({
      id:            r.id,
      type:          r.type as OrbitalEvent["type"],
      cosmetic:      r.cosmetic,
      startAt:       Number(r.startAt),
      endAt:         Number(r.endAt),
      seed:          r.seed,
      intensity:     r.intensity,
      trajectory:    r.trajectory as OrbitalEvent["trajectory"],
      targetParcelId: r.targetParcelId ?? undefined,
      effects:       (r.effects ?? []) as OrbitalEffect[],
      resolved:      r.resolved,
    }));
  }

  async createOrbitalImpactEvent(
    type: OrbitalEvent["type"],
    targetParcelId?: string
  ): Promise<OrbitalEvent> {
    await this.initialize();
    const now = Date.now();
    const id = randomUUID();

    // Duration: impact events last 8–15 minutes
    const durationMs = Math.floor((8 + Math.random() * 7) * 60 * 1000);
    const intensity = 0.5 + Math.random() * 0.5;
    const seed = Math.floor(Math.random() * 0x7fffffff);

    // Trajectory: random strike angle
    const trajectory: OrbitalEvent["trajectory"] = {
      startLat: Math.random() * 180 - 90,
      startLng: Math.random() * 360 - 180,
      endLat:   Math.random() * 180 - 90,
      endLng:   Math.random() * 360 - 180,
    };

    // Build gameplay effects based on event type
    const effects: OrbitalEffect[] = [];
    if (type === "IMPACT_STRIKE") {
      effects.push({
        type:        "RESOURCE_BURST" as OrbitalEffectType,
        magnitude:   ORBITAL_RESOURCE_BURST_BONUS,
        durationMs:  ORBITAL_RESOURCE_BURST_MS,
        description: `+${Math.round(ORBITAL_RESOURCE_BURST_BONUS * 100)}% mining yield for affected parcel`,
      });
    } else if (type === "ATMOSPHERIC_BURST") {
      effects.push({
        type:        "TILE_HAZARD" as OrbitalEffectType,
        magnitude:   ORBITAL_TILE_HAZARD_PENALTY,
        durationMs:  ORBITAL_TILE_HAZARD_MS,
        description: `${Math.round(ORBITAL_TILE_HAZARD_PENALTY * 100)}% mining yield reduction (EMP storm)`,
      });
    }

    await this.db.insert(orbitalEventsTable).values({
      id,
      type,
      cosmetic:      false,
      startAt:       now,
      endAt:         now + durationMs,
      seed,
      intensity,
      trajectory,
      targetParcelId,
      effects,
      resolved:      false,
    });

    // Emit a game event so the activity feed shows it
    const systemPlayerId = "system";
    await this.addEvent({
      type:        "orbital_event",
      playerId:    systemPlayerId,
      parcelId:    targetParcelId,
      description: `ORBITAL WARNING: ${type.replace(/_/g, " ")} detected — ${effects[0]?.description ?? "area affected"}`,
      timestamp:   now,
    });

    const event: OrbitalEvent = {
      id, type, cosmetic: false,
      startAt: now, endAt: now + durationMs,
      seed, intensity, trajectory,
      targetParcelId, effects, resolved: false,
    };
    return event;
  }

  async resolveOrbitalEvent(eventId: string): Promise<void> {
    await this.initialize();
    const now = Date.now();
    const [row] = await this.db.select().from(orbitalEventsTable)
      .where(eq(orbitalEventsTable.id, eventId));
    if (!row || row.resolved) return;

    // Apply gameplay effects
    const effects = (row.effects ?? []) as OrbitalEffect[];
    if (row.targetParcelId && effects.length > 0) {
      for (const effect of effects) {
        const [parcelRow] = await this.db.select().from(parcelsTable)
          .where(eq(parcelsTable.id, row.targetParcelId));
        if (parcelRow) {
          // Apply yield multiplier delta (clamped to [0.1, 3.0])
          const current = parcelRow.yieldMultiplier ?? 1.0;
          const newYield = Math.max(0.1, Math.min(3.0, current + effect.magnitude));
          await this.db.update(parcelsTable)
            .set({ yieldMultiplier: newYield })
            .where(eq(parcelsTable.id, row.targetParcelId));
          console.log(
            `[ORBITAL-DEBUG] resolveOrbitalEvent | effect: ${effect.type} | parcel: ${row.targetParcelId} | yield: ${current} → ${newYield}`
          );
        }
      }
    }

    await this.db.update(orbitalEventsTable)
      .set({ resolved: true })
      .where(eq(orbitalEventsTable.id, eventId));
  }

  async triggerOrbitalCheck(): Promise<OrbitalEvent | null> {
    await this.initialize();

    // Roll for impact event
    if (Math.random() > ORBITAL_IMPACT_CHANCE) {
      return null;
    }

    // Pick a random impact type
    const impactTypes: OrbitalEvent["type"][] = ["IMPACT_STRIKE", "ATMOSPHERIC_BURST"];
    const type = impactTypes[Math.floor(Math.random() * impactTypes.length)];

    // Optionally target a random owned parcel
    const allParcels = await this.db.select({ id: parcelsTable.id })
      .from(parcelsTable)
      .where(sql`${parcelsTable.ownerId} IS NOT NULL`)
      .limit(200);

    const targetParcelId = allParcels.length > 0
      ? allParcels[Math.floor(Math.random() * allParcels.length)].id
      : undefined;

    console.log(
      `[ORBITAL-DEBUG] triggerOrbitalCheck | IMPACT triggered | type: ${type} | parcel: ${targetParcelId ?? "global"}`
    );

    return this.createOrbitalImpactEvent(type, targetParcelId);
  }

  async getOrCreatePlayerByAddress(address: string): Promise<Player> {
    await this.initialize();

    const trimmed = address.trim();
    const normalized = trimmed.toLowerCase();

    // Case-insensitive lookup so uppercase Algorand addresses match existing rows.
    const [existing] = await this.db
      .select()
      .from(playersTable)
      .where(sql`lower(${playersTable.address}) = ${normalized}`);

    if (existing) {
      const [ownedRows, lootRows] = await Promise.all([
        this.db.select({ id: parcelsTable.id }).from(parcelsTable).where(eq(parcelsTable.ownerId, existing.id)),
        this.db.select().from(lootBoxTable).where(eq(lootBoxTable.playerId, existing.id)).orderBy(lootBoxTable.awardedAt),
      ]);

      return rowToPlayer(existing, ownedRows.map(r => r.id), lootRows.map(rowToLootBox));
    }

    // Preserve original address case (Algorand addresses are uppercase base32).
    const displayName = `${trimmed.slice(0, 6)}...${trimmed.slice(-4)}`;

    // A new wallet's first requests arrive together. Creations wait for each other on the one game_meta row and look again
    // once they hold it, so a wallet never gets two players (its session would own one and the page would show the other).
    const player = await this.db.transaction(async (tx) => {
      await tx.select({ id: gameMeta.id }).from(gameMeta).where(eq(gameMeta.id, 1)).for("update");
      const [already] = await tx.select().from(playersTable).where(sql`lower(${playersTable.address}) = ${normalized}`);
      if (already) return already;
      const [created] = await tx.insert(playersTable).values({
        id: randomUUID(),
        address: trimmed,
        name: displayName,
        iron: 200,
        fuel: 150,
        crystal: 50,
        ascend: 0,
      }).returning();
      return created;
    });

    return rowToPlayer(player, []);
  }

  // ── IStorage – read ────────────────────────────────────────────────────────

  async getGameState(): Promise<GameState> {
    await this.initialize();
    await this.resolveBattles();

    const [allParcels, allPlayers, allBattles, recentEvents, weaponHits, [meta], allSubParcels, currentSeason] = await Promise.all([
      this.parcelRows.all(),
      this.db.select().from(playersTable),
      this.db.select().from(battlesTable),
      this.db.select().from(gameEventsTable).orderBy(desc(gameEventsTable.ts)).limit(50),
      this.db.select().from(gameEventsTable).where(eq(gameEventsTable.type, "weapon_hit"))
        .orderBy(desc(gameEventsTable.ts)).limit(WEAPON_HIT_HISTORY),
      this.db.select().from(gameMeta).where(eq(gameMeta.id, 1)),
      this.db.select({
        parentPlotId: subParcelsTable.parentPlotId,
        subIndex:     subParcelsTable.subIndex,
        ownerId:      subParcelsTable.ownerId,
        archetype:    subParcelsTable.archetype,
      }).from(subParcelsTable),
      this.getCurrentSeason(),
    ]);

    // Build sub-parcel maps: parentPlotId → array of 9 owner ids / archetypes
    const subParcelMap = new Map<number, (string | null)[]>();
    const subParcelArchetypeMap = new Map<number, (SubParcelArchetype | null)[]>();
    for (const sp of allSubParcels) {
      if (!subParcelMap.has(sp.parentPlotId)) {
        subParcelMap.set(sp.parentPlotId, new Array(9).fill(null));
        subParcelArchetypeMap.set(sp.parentPlotId, new Array(9).fill(null));
      }
      subParcelMap.get(sp.parentPlotId)![sp.subIndex] = sp.ownerId ?? null;
      subParcelArchetypeMap.get(sp.parentPlotId)![sp.subIndex] = (sp.archetype as SubParcelArchetype | null) ?? null;
    }

    // Build ownedParcels arrays from the parcel rows (avoids a separate join).
    const ownerMap = new Map<string, string[]>();
    for (const p of allParcels) {
      if (p.ownerId) {
        if (!ownerMap.has(p.ownerId)) ownerMap.set(p.ownerId, []);
        ownerMap.get(p.ownerId)!.push(p.id);
      }
    }

    // Canonical effective-faction map, keyed by owner id. Territory attribution
    // for every parcel is derived from this — never from the client.
    const playerFactionMap = new Map<string, FactionOwnerLike>();
    for (const p of allPlayers) {
      playerFactionMap.set(p.id, { isAi: p.isAi, name: p.name, playerFactionId: p.playerFactionId });
    }

    const claimedPlots = allParcels.filter((p) => p.ownerId !== null).length;
    const ascendCirculating = allPlayers.reduce((sum, p) => sum + fromMicroASCEND(p.ascendBalanceMicro), 0);
    const now = Date.now();

    return {
      parcels: allParcels.map(r => {
        const parcel = rowToParcel(r);
        // Overlay the live-computed accrual — the stored column is always
        // stale (see computeLiveAscendAccrued's doc comment) and would
        // otherwise make the client's "Claim ASCEND" button never appear.
        parcel.ascendAccumulated = computeLiveAscendAccrued(parcel, now);
        // Server-derived faction attribution from the parcel's canonical owner.
        parcel.effectiveFaction = resolveParcelFaction(parcel, playerFactionMap.get(r.ownerId ?? "") ?? null);
        const ownerIds = subParcelMap.get(r.plotId);
        if (ownerIds) {
          parcel.isSubdivided = true;
          parcel.subParcelOwnerIds = ownerIds;
          parcel.subParcelArchetypes = subParcelArchetypeMap.get(r.plotId);
        }
        return parcel;
      }),
      players:            allPlayers.map((r) => rowToPlayer(r, ownerMap.get(r.id) ?? [])),
      battles:            allBattles.map(rowToBattle),
      events:             withWeaponHits(recentEvents.map(rowToEvent), weaponHits.map(rowToEvent)),
      leaderboard:        computeLeaderboard(allPlayers, allParcels),
      currentTurn:        meta?.currentTurn ?? 1,
      lastUpdateTs:       Number(meta?.lastUpdateTs ?? 0),
      totalPlots:         TOTAL_PLOTS,
      claimedPlots,
      ascendTotalSupply: ASCEND_TOTAL_SUPPLY,
      ascendCirculating,
      currentSeason,
    };
  }

  async getSlimGameState(): Promise<SlimGameState> {
    await this.initialize();

    const [allParcels, allPlayers, pendingBattles, recentBattles, [meta]] = await Promise.all([
      this.db
        .select({
          id:             parcelsTable.id,
          plotId:         parcelsTable.plotId,
          lat:            parcelsTable.lat,
          lng:            parcelsTable.lng,
          biome:          parcelsTable.biome,
          ownerId:        parcelsTable.ownerId,
          activeBattleId: parcelsTable.activeBattleId,
        })
        .from(parcelsTable),
      this.db
        .select({
          id:      playersTable.id,
          name:    playersTable.name,
          address: playersTable.address,
          isAi:    playersTable.isAi,
        })
        .from(playersTable),
      this.db
        .select()
        .from(battlesTable)
        .where(eq(battlesTable.status, "pending")),
      this.db
        .select()
        .from(battlesTable)
        .where(eq(battlesTable.status, "resolved"))
        .orderBy(desc(battlesTable.resolveTs))
        .limit(20),
      this.db.select().from(gameMeta).where(eq(gameMeta.id, 1)),
    ]);

    const claimedPlots = allParcels.filter(p => p.ownerId !== null).length;
    const allPlayersFull = await this.db.select().from(playersTable);
    const ascendCirculating = allPlayersFull.reduce(
      (sum, p) => sum + fromMicroASCEND(p.ascendBalanceMicro), 0
    );

    const allSubParcels = await this.db.select({
      parentPlotId: subParcelsTable.parentPlotId,
      subIndex:     subParcelsTable.subIndex,
      ownerId:      subParcelsTable.ownerId,
    }).from(subParcelsTable);

    // Build map: parentPlotId → array of 9 owner ids (null if unowned)
    const subParcelMap = new Map<number, (string | null)[]>();
    for (const sp of allSubParcels) {
      if (!subParcelMap.has(sp.parentPlotId)) {
        subParcelMap.set(sp.parentPlotId, new Array(9).fill(null));
      }
      subParcelMap.get(sp.parentPlotId)![sp.subIndex] = sp.ownerId ?? null;
    }

    const slimParcels: SlimParcel[] = allParcels.map(r => {
      const ownerIds = subParcelMap.get(r.plotId);
      return {
        id:             r.id,
        plotId:         r.plotId,
        lat:            r.lat,
        lng:            r.lng,
        biome:          r.biome as BiomeType,
        ownerId:        r.ownerId ?? null,
        activeBattleId: r.activeBattleId ?? null,
        ...(ownerIds ? { isSubdivided: true, subParcelOwnerIds: ownerIds } : {}),
      };
    });

    const slimPlayers: SlimPlayer[] = allPlayers.map(r => ({
      id:      r.id,
      name:    r.name,
      address: r.address,
      isAI:    r.isAi,
    }));

    const battles = [...pendingBattles, ...recentBattles].map(rowToBattle);

    const allParcelsFull = await this.db.select().from(parcelsTable);
    const leaderboard = computeLeaderboard(allPlayersFull, allParcelsFull);

    // Include current season for countdown timer in HUD
    const currentSeason = await this.getCurrentSeason();

    return {
      parcels:            slimParcels,
      players:            slimPlayers,
      battles,
      leaderboard,
      claimedPlots,
      ascendCirculating,
      lastUpdateTs:       Number(meta?.lastUpdateTs ?? 0),
      seasonEndsAt:       currentSeason?.endsAt ?? null,
      seasonName:         currentSeason?.name ?? null,
    };
  }

  async getParcel(id: string): Promise<LandParcel | undefined> {
    await this.initialize();
    const [row] = await this.db.select().from(parcelsTable).where(eq(parcelsTable.id, id));
    return row ? rowToParcel(row) : undefined;
  }

  async getPlayer(id: string): Promise<Player | undefined> {
    await this.initialize();
    const [[row], ownedRows, lootRows] = await Promise.all([
      this.db.select().from(playersTable).where(eq(playersTable.id, id)),
      this.db.select({ id: parcelsTable.id }).from(parcelsTable).where(eq(parcelsTable.ownerId, id)),
      this.db.select().from(lootBoxTable).where(eq(lootBoxTable.playerId, id)).orderBy(lootBoxTable.awardedAt),
    ]);
    return row ? rowToPlayer(row, ownedRows.map((r) => r.id), lootRows.map(rowToLootBox)) : undefined;
  }

  private async personalCommanderRow(db: DB, playerId: string) {
    const [row] = await db.select().from(personalCommandersTable).where(eq(personalCommandersTable.playerId, playerId));
    return row ?? null;
  }

  async getPersonalCommander(playerId: string): Promise<PersonalCommander | null> {
    await this.initialize();
    const row = await this.personalCommanderRow(this.db, playerId);
    if (!row) return null;
    const [genesis] = await this.db.select({ archetype: commanderGenesisProfilesTable.archetype })
      .from(commanderGenesisProfilesTable).where(eq(commanderGenesisProfilesTable.commanderId, row.id));
    return {
      id: row.id, name: row.name, createdAt: row.createdAt, renamedAt: row.renamedAt,
      archetype: genesis ? canonicalArchetype(genesis.archetype) : null,
      lockedUntil: row.lockedUntil ?? null,
    };
  }

  async createPersonalCommander(playerId: string, name: string): Promise<{ commander: PersonalCommander; created: boolean }> {
    await this.initialize();
    const [player] = await this.db.select({ id: playersTable.id }).from(playersTable).where(eq(playersTable.id, playerId));
    if (!player) throw new Error("Player not found");
    // UNIQUE(player_id) makes the second of two simultaneous requests a no-op, not a second Commander.
    const [inserted] = await this.db.insert(personalCommandersTable)
      .values({ id: randomUUID(), playerId, name, createdAt: Date.now(), renamedAt: null })
      .onConflictDoNothing().returning({ id: personalCommandersTable.id });
    return { commander: (await this.getPersonalCommander(playerId))!, created: !!inserted };
  }

  async renamePersonalCommander(playerId: string, name: string): Promise<PersonalCommander> {
    await this.initialize();
    const [row] = await this.db.update(personalCommandersTable)
      .set({ name, renamedAt: Date.now() }).where(eq(personalCommandersTable.playerId, playerId)).returning();
    if (!row) throw new Error("Personal Commander not found");
    return (await this.getPersonalCommander(playerId))!;
  }

  /** Whose DNA is this? The caller's own personal Commander, or an Officer they currently own. Anything else: not found. */
  private async genesisSubject(db: DB, playerId: string, commanderId: string): Promise<"personal" | "officer"> {
    const personal = await this.personalCommanderRow(db, playerId);
    if (personal && personal.id === commanderId) return "personal";
    const [player] = await db.select({ commanders: playersTable.commanders }).from(playersTable).where(eq(playersTable.id, playerId));
    const commanders = Array.isArray(player?.commanders) ? player.commanders as CommanderAvatar[] : [];
    if (player && commanders.some((commander) => commander.id === commanderId)) return "officer";
    throw new Error("Commander not found");
  }

  async getCommanderGenesis(playerId: string, commanderId: string): Promise<CommanderDnaProfileV1 | null> {
    await this.initialize();
    const subject = await this.genesisSubject(this.db, playerId, commanderId);
    const [record] = await this.db.select().from(commanderGenesisProfilesTable)
      .where(eq(commanderGenesisProfilesTable.commanderId, commanderId));
    if (!record) return null;
    if (record.subjectKind !== subject) throw new Error("Commander not found");
    return commanderGenesisProfileFromRow(record);
  }

  async beginCommanderGenesis(playerId: string, commanderId: string, archetype: string): Promise<BeginCommanderGenesisResult> {
    await this.initialize();
    return this.db.transaction(async (tx) => {
      // Serialize same-player starts across server instances. The Commander id
      // primary key remains the final uniqueness guard if corrupt rows disagree.
      await this.lockPlayers(tx, playerId);
      const subject = await this.genesisSubject(tx as unknown as DB, playerId, commanderId);

      const [existing] = await tx.select().from(commanderGenesisProfilesTable)
        .where(eq(commanderGenesisProfilesTable.commanderId, commanderId));
      if (existing) {
        if (existing.subjectKind !== subject) throw new Error("Commander not found");
        return { profile: commanderGenesisProfileFromRow(existing), created: false };
      }

      const material = createPrivateCommanderGenesisMaterial(archetype);
      try {
        const [inserted] = await tx.insert(commanderGenesisProfilesTable).values({
          commanderId,
          playerId,
          subjectKind: subject,
          archetype: material.profile.archetype,
          generatorVersion: material.profile.generatorVersion,
          dna: [...material.profile.dna],
          dnaHash: material.profile.dnaHash,
          privateSeed: material.seed.toString("base64"),
          createdAt: Date.now(),
        }).onConflictDoNothing().returning();

        if (inserted) return { profile: commanderGenesisProfileFromRow(inserted), created: true };

        const [winner] = await tx.select().from(commanderGenesisProfilesTable)
          .where(eq(commanderGenesisProfilesTable.commanderId, commanderId));
        if (!winner || winner.subjectKind !== subject) throw new Error("Commander Genesis create conflicted");
        return { profile: commanderGenesisProfileFromRow(winner), created: false };
      } finally {
        material.seed.fill(0);
      }
    });
  }

  async getBattle(id: string): Promise<Battle | undefined> {
    await this.initialize();
    const [row] = await this.db.select().from(battlesTable).where(eq(battlesTable.id, id));
    return row ? rowToBattle(row) : undefined;
  }

  /** Pending battles whose resolveTs is still in the future — drives the battle_tick broadcast. */
  async getActiveBattles(): Promise<Battle[]> {
    await this.initialize();
    const now = Date.now();
    const rows = await this.db.select().from(battlesTable)
      .where(and(eq(battlesTable.status, "pending"), gt(battlesTable.resolveTs, now)));
    return rows.map(rowToBattle);
  }

  /** Resolved battles where the player was attacker or defender — for battle-stats aggregation. */
  async getPlayerBattles(playerId: string): Promise<Battle[]> {
    await this.initialize();
    const rows = await this.db.select().from(battlesTable)
      .where(and(
        eq(battlesTable.status, "resolved"),
        or(eq(battlesTable.attackerId, playerId), eq(battlesTable.defenderId, playerId)),
      ));
    return rows.map(rowToBattle);
  }

  /** Most recent resolved battles, newest first, bounded — for the global commander leaderboard. */
  async getRecentResolvedBattles(limit: number): Promise<Battle[]> {
    await this.initialize();
    const n = Math.max(1, Math.min(2000, Math.floor(limit) || 1));
    const rows = await this.db.select().from(battlesTable)
      .where(eq(battlesTable.status, "resolved"))
      .orderBy(desc(battlesTable.resolveTs))
      .limit(n);
    return rows.map(rowToBattle);
  }

  /** Durably store a battle replay (Postgres). Idempotent on battleId. The settlement passes its own transaction. */
  async persistBattleReplay(record: BattleReplayRecord, conn: Pick<DB, "insert"> = this.db): Promise<void> {
    await this.initialize();
    await conn.insert(battleReplaysTable).values({
      battleId:        record.battleId,
      attackerName:    record.attackerName,
      defenderName:    record.defenderName,
      attackerPower:   record.attackerPower,
      defenderPower:   record.defenderPower,
      randFactor:      record.randFactor,
      outcome:         record.outcome,
      plotId:          record.plotId,
      biome:           record.biome,
      pillagedIron:    record.pillagedIron,
      pillagedFuel:    record.pillagedFuel,
      pillagedCrystal: record.pillagedCrystal,
      resolvedAt:      record.resolvedAt,
      log:             record.log,
    }).onConflictDoNothing();
  }

  /** Read a durably-persisted battle replay, or null if none / before the migration is applied. */
  async getPersistedBattleReplay(battleId: string): Promise<BattleReplayRecord | null> {
    await this.initialize();
    let row;
    try {
      [row] = await this.db.select().from(battleReplaysTable)
        .where(eq(battleReplaysTable.battleId, battleId))
        .limit(1);
    } catch (e) {
      // Table not applied yet / transient error → behave as "no replay" (→ 404),
      // never a 500. Mirrors the fire-and-forget writer.
      console.error("[getPersistedBattleReplay] read failed (non-fatal)", e);
      return null;
    }
    if (!row) return null;
    return {
      battleId:        row.battleId,
      attackerName:    row.attackerName,
      defenderName:    row.defenderName,
      attackerPower:   row.attackerPower,
      defenderPower:   row.defenderPower,
      randFactor:      row.randFactor,
      outcome:         row.outcome as "attacker_wins" | "defender_wins",
      plotId:          row.plotId,
      biome:           row.biome,
      pillagedIron:    row.pillagedIron,
      pillagedFuel:    row.pillagedFuel,
      pillagedCrystal: row.pillagedCrystal,
      resolvedAt:      row.resolvedAt,
      log:             row.log,
    };
  }

  /** Comm Terminal ownership + max level across the player's plots (gates the whisper feed). */
  async getPlayerCommTerminal(playerId: string): Promise<{ owned: boolean; level: number }> {
    await this.initialize();
    const rows = await this.db
      .select({ ownerId: parcelsTable.ownerId, improvements: parcelsTable.improvements })
      .from(parcelsTable)
      .where(eq(parcelsTable.ownerId, playerId));
    return commTerminalLevel(rows as any, playerId);
  }

  async getLeaderboard(): Promise<LeaderboardEntry[]> {
    await this.initialize();
    const [allPlayers, allParcels] = await Promise.all([
      this.db.select().from(playersTable),
      this.db.select({ id: parcelsTable.id, ownerId: parcelsTable.ownerId }).from(parcelsTable),
    ]);
    return computeLeaderboard(allPlayers, allParcels as ParcelRow[]);
  }

  // ── IStorage – mutating ────────────────────────────────────────────────────

  async mineResources(action: MineAction): Promise<{ iron: number; fuel: number; crystal: number; mineralDrops: Partial<Record<RareMineralType, number>> }> {
    await this.initialize();
    return this.db.transaction(async (tx) => {
      await this.lockPlayers(tx, action.playerId);
      const [[parcelRow], [playerRow]] = await Promise.all([
        tx.select().from(parcelsTable).where(eq(parcelsTable.id, action.parcelId)),
        tx.select().from(playersTable).where(eq(playersTable.id, action.playerId)),
      ]);
      if (!parcelRow || !playerRow) throw new Error("Invalid parcel or player");

      const parcel = rowToParcel(parcelRow);
      const player = rowToPlayer(playerRow, []);
      if (parcel.ownerId !== player.id) throw new Error("You don't own this territory");

      const now = Date.now();
      // AI Lab reduces mine cooldown by 30s per level (max 90s reduction at level 3)
      const aiLab = parcel.improvements.find(i => i.type === "ai_lab");
      const cooldownReductionMs = aiLab ? aiLab.level * 30_000 : 0;
      const effectiveCooldownMs = Math.max(60_000, MINE_COOLDOWN_MS - cooldownReductionMs);
      if (now - parcel.lastMineTs < effectiveCooldownMs) throw new Error("Mining cooldown not complete");

      const playerSatellites = (playerRow.satellites ?? []) as OrbitalSatellite[];
      const activeSatellites = playerSatellites.filter(s => s.status === "active" && s.expiresAt > now);
      const satelliteMult = activeSatellites.length > 0 ? 1 + SATELLITE_YIELD_BONUS : 1;

      const biomeBonus   = biomeBonuses[parcel.biome];
      const richMult     = parcel.richness / 100;
      const influenceMult = (parcel.influence ?? 100) / 100;
      const ironYield    = Math.floor(BASE_YIELD.iron    * biomeBonus.ironMod    * richMult * influenceMult * parcel.yieldMultiplier * satelliteMult);
      const fuelYield    = Math.floor(BASE_YIELD.fuel    * biomeBonus.fuelMod    * richMult * influenceMult * parcel.yieldMultiplier * satelliteMult);
      const crystalYield = Math.floor(BASE_YIELD.crystal * biomeBonus.crystalMod * richMult * influenceMult * parcel.yieldMultiplier * satelliteMult);

      const totalStored = parcel.ironStored + parcel.fuelStored + parcel.crystalStored;
      const remaining   = parcel.storageCapacity - totalStored;
      assertMineStorageAvailable(remaining);
      const totalYield  = ironYield + fuelYield + crystalYield;
      const ratio       = remaining < totalYield ? remaining / totalYield : 1;

      const finalIron    = Math.floor(ironYield    * ratio);
      const finalFuel    = Math.floor(fuelYield    * ratio);
      const finalCrystal = Math.floor(crystalYield * ratio);

      // ── Rare mineral drops ────────────────────────────────────────────────
      const biomeDropRates = RARE_MINERAL_DROP_RATES[parcel.biome] ?? {};
      const mineralDrops: Partial<Record<RareMineralType, number>> = {};
      for (const [mineral, chance] of Object.entries(biomeDropRates) as [RareMineralType, number][]) {
        if (Math.random() < chance) {
          mineralDrops[mineral] = 1;
        }
      }

      // ── Richness depletes by 0.5 per mine (applied every other mine via floor).
      // Floor raised to 40 so depleted plots still feel worth mining.
      const newRichness = parcel.richness > 40
        ? Math.max(40, Math.floor(parcel.richness - 0.5))
        : parcel.richness;

      // Active influence repair: each mine restores +2 influence (capped at 100).
      const currentInfluence = parcel.influence ?? 100;
      const newInfluence = Math.min(100, currentInfluence + 2);

      await Promise.all([
        tx.update(parcelsTable)
          .set({
            ironStored:    parcel.ironStored    + finalIron,
            fuelStored:    parcel.fuelStored    + finalFuel,
            crystalStored: parcel.crystalStored + finalCrystal,
            lastMineTs:    now,
            richness:      newRichness,
            influence:     newInfluence,
          })
          .where(eq(parcelsTable.id, parcel.id)),
        tx.update(playersTable)
          .set({
            totalIronMined:    playerRow.totalIronMined    + finalIron,
            totalFuelMined:    playerRow.totalFuelMined    + finalFuel,
            totalCrystalMined: playerRow.totalCrystalMined + finalCrystal,
            ...(mineralDrops.xenorite    ? { xenoriteVault:   sql`LEAST(xenorite_vault + 1, ${RARE_MINERAL_VAULT_CAP})` }    : {}),
            ...(mineralDrops.void_shard  ? { voidShardVault:  sql`LEAST(void_shard_vault + 1, ${RARE_MINERAL_VAULT_CAP})` }  : {}),
            ...(mineralDrops.plasma_core ? { plasmaCoreVault: sql`LEAST(plasma_core_vault + 1, ${RARE_MINERAL_VAULT_CAP})` } : {}),
            ...(mineralDrops.dark_matter ? { darkMatterVault: sql`LEAST(dark_matter_vault + 1, ${RARE_MINERAL_VAULT_CAP})` } : {}),
          })
          .where(eq(playersTable.id, player.id)),
      ]);

      // ── Loot box award (mine_action trigger only — see plan; battle/orbital deferred)
      const awardTier = rollLootBoxAward("mine_action", hashSeed(player.id, parcel.id, now, "lootbox"));
      let lootBoxAwarded: LootBoxTier | undefined;
      if (awardTier && await this._awardLootBoxTx(tx, player.id, awardTier, now)) {
        lootBoxAwarded = awardTier;
      }

      const mineralDropLog = Object.keys(mineralDrops).length > 0
        ? ` minerals=${JSON.stringify(mineralDrops)}`
        : "";
      const lootLog = lootBoxAwarded ? ` lootBox=${lootBoxAwarded}` : "";
      console.log(`[mine] plotId=${parcel.plotId} iron=${finalIron} fuel=${finalFuel} crystal=${finalCrystal} stored${mineralDropLog}${lootLog}`);

      await this.addEvent({
        type:        "mine",
        playerId:    player.id,
        parcelId:    parcel.id,
        description: `${player.name} mined ${finalIron} iron, ${finalFuel} fuel, ${finalCrystal} crystal from plot #${parcel.plotId}`,
        timestamp:   now,
      }, tx);
      await this.bumpLastTs(now, tx);

      return { iron: finalIron, fuel: finalFuel, crystal: finalCrystal, mineralDrops, lootBoxAwarded };
    });
  }

  // ── Phase 2: Loot Boxes ─────────────────────────────────────────────────────

  /**
   * Insert a loot box for a player inside an existing transaction, enforcing
   * LOOT_BOX_INVENTORY_CAP on unopened boxes. Returns the record, or null if the
   * player is at cap (silently dropped — mirrors the vault LEAST(...) cap posture).
   * Shared by `mineResources` (in-tx award) and the public `awardLootBox`.
   */
  private async _awardLootBoxTx(
    tx: Parameters<Parameters<DB["transaction"]>[0]>[0],
    playerId: string,
    tier: LootBoxTier,
    awardedAt: number,
  ): Promise<LootBoxRecord | null> {
    const [{ count }] = await tx
      .select({ count: sql<number>`count(*)::int` })
      .from(lootBoxTable)
      .where(and(eq(lootBoxTable.playerId, playerId), isNull(lootBoxTable.openedAt)));
    if (count >= LOOT_BOX_INVENTORY_CAP) return null;

    const id = randomUUID();
    await tx.insert(lootBoxTable).values({ id, playerId, tier, awardedAt, openedAt: null });
    return { id, tier, awardedAt, openedAt: undefined };
  }

  async awardLootBox(playerId: string, tier: LootBoxTier, awardedAt: number): Promise<LootBoxRecord | null> {
    await this.initialize();
    return this.db.transaction((tx) => this._awardLootBoxTx(tx, playerId, tier, awardedAt));
  }

  async openLootBox(playerId: string, lootBoxId: string): Promise<OpenLootBoxResult> {
    await this.initialize();
    return this.db.transaction(async (tx) => {
      // Player-scoped lookup = ownership enforced at the data layer.
      const [box] = await tx
        .select()
        .from(lootBoxTable)
        .where(and(eq(lootBoxTable.id, lootBoxId), eq(lootBoxTable.playerId, playerId)))
        .for("update");
      if (!box) return { ok: false, reason: "not_found" } as const;
      if (box.openedAt != null) return { ok: false, reason: "already_opened" } as const;

      // Deterministic reward — stable per box (idempotent replay reproduces it).
      const reward: LootBoxReward = resolveLootBoxOpen(
        box.tier as LootBoxTier,
        hashSeed(lootBoxId, playerId),
      );

      // Conditional UPDATE is the real double-open guard: if a concurrent open
      // already set opened_at, this matches 0 rows and we bail without crediting.
      const marked = await tx
        .update(lootBoxTable)
        .set({ openedAt: Date.now() })
        .where(and(eq(lootBoxTable.id, lootBoxId), isNull(lootBoxTable.openedAt)));
      if ((marked.rowCount ?? 0) === 0) return { ok: false, reason: "already_opened" } as const;

      const field = MINERAL_TO_VAULT_FIELD[reward.mineral];
      const col = { xenoriteVault: "xenorite_vault", voidShardVault: "void_shard_vault", plasmaCoreVault: "plasma_core_vault", darkMatterVault: "dark_matter_vault" }[field];
      await tx
        .update(playersTable)
        .set({ [field]: sql`LEAST(${sql.raw(col)} + ${reward.amount}, ${RARE_MINERAL_VAULT_CAP})` } as any)
        .where(eq(playersTable.id, playerId));

      const [p] = await tx
        .select({
          xenoriteVault: playersTable.xenoriteVault,
          voidShardVault: playersTable.voidShardVault,
          plasmaCoreVault: playersTable.plasmaCoreVault,
          darkMatterVault: playersTable.darkMatterVault,
        })
        .from(playersTable)
        .where(eq(playersTable.id, playerId));

      return { ok: true, reward, vaults: p } as const;
    });
  }

  async collectAll(playerId: string): Promise<{ iron: number; fuel: number; crystal: number }> {
    await this.initialize();
    return this.db.transaction(async (tx) => {
      await this.lockPlayers(tx, playerId);
      const playerRows = await tx.select().from(playersTable).where(eq(playersTable.id, playerId));
      if (!playerRows.length) throw new Error("Player not found");
      const playerRow = playerRows[0];

      const ownedParcels = await tx.select().from(parcelsTable).where(eq(parcelsTable.ownerId, playerId));
      let totalIron = 0;
      let totalFuel = 0;
      let totalCrystal = 0;

      for (const parcel of ownedParcels) {
        totalIron += parcel.ironStored || 0;
        totalFuel += parcel.fuelStored || 0;
        totalCrystal += parcel.crystalStored || 0;
      }

      if (totalIron > 0 || totalFuel > 0 || totalCrystal > 0) {
        await Promise.all([
          tx.update(parcelsTable)
            .set({ ironStored: 0, fuelStored: 0, crystalStored: 0 })
            .where(eq(parcelsTable.ownerId, playerId)),
          tx.update(playersTable)
            .set({ iron: playerRow.iron + totalIron, fuel: playerRow.fuel + totalFuel, crystal: playerRow.crystal + totalCrystal })
            .where(eq(playersTable.id, playerId)),
        ]);

        const now = Date.now();
        await this.addEvent({
          type:        "mine",
          playerId,
          description: `${playerRow.name} collected ${totalIron} iron, ${totalFuel} fuel, ${totalCrystal} crystal from all territories`,
          timestamp:   now,
        }, tx);
        await this.bumpLastTs(now, tx);
      }

      return { iron: totalIron, fuel: totalFuel, crystal: totalCrystal };
    });
  }

  async updatePlayerAddress(playerId: string, address: string): Promise<void> {
    await this.initialize();
    await this.db.transaction(async (tx) => {
      const [row] = await tx.select().from(playersTable).where(eq(playersTable.id, playerId));
      if (!row) throw new Error("Player not found");
      if (row.isAi) throw new Error("Cannot update AI player address");
      await tx.update(playersTable).set({ address }).where(eq(playersTable.id, playerId));
    });
  }

  async updatePlayerName(playerId: string, name: string): Promise<void> {
    await this.initialize();
    await this.db.transaction(async (tx) => {
      const [row] = await tx.select().from(playersTable).where(eq(playersTable.id, playerId));
      if (!row) throw new Error("Player not found");
      if (row.isAi) throw new Error("Cannot rename AI player");
      await tx.update(playersTable).set({ name }).where(eq(playersTable.id, playerId));
    });
  }

  async updateTestnetProgress(playerId: string, completedMissions: string[]): Promise<void> {
    await this.initialize();
    await this.db
      .update(playersTable)
      .set({ testnetProgress: completedMissions })
      .where(eq(playersTable.id, playerId));
  }

  async getWeaponProfile(playerId: string): Promise<PlayerWeaponProfile> {
    await this.initialize();
    const [row] = await this.db
      .select({ weaponProfile: playersTable.weaponProfile })
      .from(playersTable)
      .where(eq(playersTable.id, playerId));
    if (!row) throw new Error("Player not found");
    return row.weaponProfile ? recomputeDerived(row.weaponProfile) : createDefaultProfile();
  }

  async updateWeaponProfile(
    playerId: string,
    patch: Partial<PlayerWeaponProfile>,
  ): Promise<PlayerWeaponProfile> {
    await this.initialize();
    return this.db.transaction(async (tx) => {
      const [row] = await tx
        .select({ weaponProfile: playersTable.weaponProfile })
        .from(playersTable)
        .where(eq(playersTable.id, playerId))
        .for("update"); // concurrent patches must not drop each other's fields
      if (!row) throw new Error("Player not found");
      const base = row.weaponProfile ?? createDefaultProfile();
      const merged = recomputeDerived({ ...base, ...patch, updatedAt: Date.now() });
      await tx
        .update(playersTable)
        .set({ weaponProfile: merged })
        .where(eq(playersTable.id, playerId));
      return merged;
    });
  }

  async addWeaponStats(playerId: string, delta: Partial<WeaponStats>): Promise<PlayerWeaponProfile> {
    await this.initialize();
    return this.db.transaction(async (tx) => {
      const [row] = await tx
        .select({ weaponProfile: playersTable.weaponProfile })
        .from(playersTable)
        .where(eq(playersTable.id, playerId))
        .for("update");
      if (!row) throw new Error("Player not found");
      const base = row.weaponProfile ?? createDefaultProfile();
      const merged = recomputeDerived({ ...base, stats: addStats(base.stats, delta), updatedAt: Date.now() });
      await tx
        .update(playersTable)
        .set({ weaponProfile: merged })
        .where(eq(playersTable.id, playerId));
      return merged;
    });
  }

  async getPassedCourses(playerId: string): Promise<string[]> {
    await this.initialize();
    const [row] = await this.db
      .select({ universityPassed: playersTable.universityPassed })
      .from(playersTable)
      .where(eq(playersTable.id, playerId));
    if (!row) throw new Error("Player not found");
    return row.universityPassed ?? [];
  }

  async markCoursePassed(playerId: string, moduleId: string): Promise<string[]> {
    await this.initialize();
    return this.db.transaction(async (tx) => {
      const [row] = await tx
        .select({ universityPassed: playersTable.universityPassed })
        .from(playersTable)
        .where(eq(playersTable.id, playerId))
        .for("update"); // the guide writes the same list
      if (!row) throw new Error("Player not found");
      const current = row.universityPassed ?? [];
      const next = current.includes(moduleId) ? current : [...current, moduleId];
      await tx
        .update(playersTable)
        .set({ universityPassed: next })
        .where(eq(playersTable.id, playerId));
      return next;
    });
  }

  async updateGuide(playerId: string, change: GuideChange): Promise<GuideProgress> {
    await this.initialize();
    return this.db.transaction(async (tx) => {
      const [row] = await tx
        .select({ universityPassed: playersTable.universityPassed })
        .from(playersTable)
        .where(eq(playersTable.id, playerId))
        .for("update");
      if (!row) throw new Error("Player not found");
      const next = applyGuideChange(row.universityPassed ?? [], change);
      await tx.update(playersTable).set({ universityPassed: next }).where(eq(playersTable.id, playerId));
      return readGuide(next);
    });
  }

  async spendAscend(playerId: string, amountAscend: number): Promise<void> {
    await this.initialize();
    await this.db.transaction(async (tx) => {
      await this.lockPlayers(tx, playerId);
      const [row] = await tx.select().from(playersTable).where(eq(playersTable.id, playerId));
      if (!row) throw new Error("Player not found");
      const micro = toMicroASCEND(amountAscend);
      if (row.ascendBalanceMicro < micro) {
        throw new Error(
          `Insufficient ASCEND. Need ${amountAscend}, have ${fromMicroASCEND(row.ascendBalanceMicro).toFixed(2)}`,
        );
      }
      await tx
        .update(playersTable)
        .set({
          ascendBalanceMicro: row.ascendBalanceMicro - micro,
          totalAscendBurned: row.totalAscendBurned + amountAscend,
        })
        .where(eq(playersTable.id, playerId));
    });
  }

  /** Returns true iff this call actually granted the bonus (false = already received). */
  async grantWelcomeBonus(playerId: string): Promise<boolean> {
    await this.initialize();
    return await this.db.transaction(async (tx) => {
      // Lock the row so a concurrent grant can't also pass the check below —
      // it blocks here, then re-reads welcomeBonusReceived=true after this
      // transaction commits and bails at the conditional UPDATE. Narrowed to
      // the columns actually read (mirrors fillTradeOrder/claimWinnings).
      const [row] = await tx
        .select({
          name:                 playersTable.name,
          ascendBalanceMicro:   playersTable.ascendBalanceMicro,
          totalAscendEarned:    playersTable.totalAscendEarned,
          welcomeBonusReceived: playersTable.welcomeBonusReceived,
        })
        .from(playersTable)
        .where(eq(playersTable.id, playerId))
        .for("update");
      if (!row) throw new Error("Player not found");
      if (row.welcomeBonusReceived) return false;

      const now = Date.now();
      // Conditional UPDATE (belt to the FOR UPDATE lock): only flips if still
      // unreceived. A concurrent grant that raced past the lock would find 0
      // rows here and bail BEFORE the caller enqueues a second on-chain transfer.
      const [granted] = await tx.update(playersTable)
        .set({
          ascendBalanceMicro:    row.ascendBalanceMicro    + toMicroASCEND(WELCOME_BONUS_ASCEND),
          totalAscendEarned:  row.totalAscendEarned + WELCOME_BONUS_ASCEND,
          welcomeBonusReceived: true,
        })
        .where(and(eq(playersTable.id, playerId), eq(playersTable.welcomeBonusReceived, false)))
        .returning({ id: playersTable.id });
      if (!granted) return false;

      await this.addEvent({
        type:        "claim_ascend",
        playerId,
        description: `${row.name} received ${WELCOME_BONUS_ASCEND} ASCEND welcome bonus!`,
        timestamp:   now,
      }, tx);
      await this.bumpLastTs(now, tx);
      return true;
    });
  }

  async claimAscend(playerId: string): Promise<{ amount: number }> {
    await this.initialize();
    return this.db.transaction(async (tx) => {
      await this.lockPlayers(tx, playerId);
      const [[playerRow], ownedRows] = await Promise.all([
        tx.select().from(playersTable).where(eq(playersTable.id, playerId)),
        tx.select().from(parcelsTable).where(eq(parcelsTable.ownerId, playerId)),
      ]);
      if (!playerRow) throw new Error("Player not found");

      const now   = Date.now();
      let total   = 0;

      for (const row of ownedRows) {
        const parcel  = rowToParcel(row);
        // Parcels below the influence threshold generate no ASCEND until repaired
        const influenceOk = (parcel.influence ?? 100) >= INFLUENCE_YIELD_THRESHOLD;
        if (!influenceOk) continue;
        // Calculate earned frontier from time elapsed since last claim
        const days = (now - parcel.lastAscendClaimTs) / (1000 * 60 * 60 * 24);
        const perDay = calculateAscendPerDay(parcel.improvements);
        const earned = perDay * days;
        const newAccum = parcel.ascendAccumulated + earned;
        total += newAccum;
        await tx.update(parcelsTable)
          .set({ ascendAccumulated: 0, lastAscendClaimTs: now, ascendPerDay: calculateAscendPerDay(parcel.improvements) })
          .where(eq(parcelsTable.id, row.id));
      }

      const microTotal = toMicroASCEND(total);
      const rounded = fromMicroASCEND(microTotal);
      if (microTotal > 0) {
        await tx.update(playersTable)
          .set({
            ascendBalanceMicro:   playerRow.ascendBalanceMicro   + microTotal,
            ascendClaimedMicro:   playerRow.ascendClaimedMicro   + microTotal,
            totalAscendEarned: playerRow.totalAscendEarned + rounded,
          })
          .where(eq(playersTable.id, playerId));

        await this.addEvent({
          type:        "claim_ascend",
          playerId,
          description: `${playerRow.name} claimed ${rounded.toFixed(2)} ASCEND tokens`,
          timestamp:   now,
        }, tx);
        await this.bumpLastTs(now, tx);
      }

      return { amount: rounded };
    });
  }

  async restoreAscend(playerId: string, amount: number): Promise<void> {
    await this.initialize();
    if (amount <= 0) return;
    await this.db.transaction(async (tx) => {
      await this.lockPlayers(tx, playerId);
      const [row] = await tx.select().from(playersTable).where(eq(playersTable.id, playerId));
      if (!row) return;
      const microAmount = toMicroASCEND(amount);
      await tx.update(playersTable)
        .set({
          ascendBalanceMicro:   row.ascendBalanceMicro   - microAmount,
          totalAscendEarned: row.totalAscendEarned - amount,
        })
        .where(eq(playersTable.id, playerId));
      console.log(`Restored ${amount} FRONTIER for player ${row.name} due to failed transfer`);
    });
  }

  async upgradeBase(action: UpgradeAction): Promise<LandParcel> {
    await this.initialize();
    return this.db.transaction(async (tx) => {
      await this.lockPlayers(tx, action.playerId);
      const [[parcelRow], [playerRow]] = await Promise.all([
        tx.select().from(parcelsTable).where(eq(parcelsTable.id, action.parcelId)),
        tx.select().from(playersTable).where(eq(playersTable.id, action.playerId)),
      ]);
      if (!parcelRow || !playerRow) throw new Error("Invalid parcel or player");

      const parcel = rowToParcel(parcelRow);
      const player = rowToPlayer(playerRow, []);
      if (parcel.ownerId !== player.id) throw new Error("You don't own this territory");

      // Shared rule (same as MemStorage): refuse without charging when invalid, at the cap, or unaffordable.
      // The balance is read under the player row lock taken above.
      const check = checkPlotUpgrade(parcel, action.upgradeType, player);
      if (!check.ok) throw new Error(check.reason);
      const cost = check.cost;

      const updates = applyPlotUpgrade(parcel, check.type) as Partial<typeof parcelRow>;

      const now = Date.now();
      await Promise.all([
        tx.update(parcelsTable).set(updates).where(eq(parcelsTable.id, parcel.id)),
        tx.update(playersTable)
          .set({ iron: playerRow.iron - cost.iron, fuel: playerRow.fuel - cost.fuel })
          .where(eq(playersTable.id, player.id)),
      ]);

      await this.addEvent({
        type:        "upgrade",
        playerId:    player.id,
        parcelId:    parcel.id,
        description: `${player.name} upgraded ${action.upgradeType} at plot #${parcel.plotId}`,
        timestamp:   now,
      }, tx);
      await this.bumpLastTs(now, tx);

      return rowToParcel({ ...parcelRow, ...updates });
    });
  }

  async buildImprovement(action: BuildAction): Promise<LandParcel> {
    await this.initialize();
    return this.db.transaction(async (tx) => {
      await this.lockPlayers(tx, action.playerId);
      const [[parcelRow], [playerRow]] = await Promise.all([
        tx.select().from(parcelsTable).where(eq(parcelsTable.id, action.parcelId)),
        tx.select().from(playersTable).where(eq(playersTable.id, action.playerId)),
      ]);
      if (!parcelRow || !playerRow) throw new Error("Invalid parcel or player");

      const parcel = rowToParcel(parcelRow);
      const player = rowToPlayer(playerRow, []);
      if (parcel.ownerId !== player.id) throw new Error("You don't own this territory");

      const isFacility = action.improvementType in FACILITY_INFO;
      const isDefense  = action.improvementType in DEFENSE_IMPROVEMENT_INFO;
      if (!isFacility && !isDefense) throw new Error("Invalid improvement type");

      const existing = parcel.improvements.find((i) => i.type === action.improvementType);
      const level    = existing ? existing.level + 1 : 1;

      let playerUpdates: Partial<typeof playerRow> = {};

      if (isFacility) {
        const info = FACILITY_INFO[action.improvementType as FacilityType];
        if (existing && existing.level >= info.maxLevel) throw new Error("Facility already at max level");
        if (info.prerequisite) {
          const hasPrereq = parcel.improvements.find((i) => i.type === info.prerequisite);
          if (!hasPrereq) throw new Error(`Requires ${FACILITY_INFO[info.prerequisite!].name} first`);
        }
        const cost = info.costAscend[level - 1];
        const microBalance = playerRow.ascendBalanceMicro;
        const microCost = toMicroASCEND(cost);
        if (microBalance < microCost) throw new Error(`Insufficient ASCEND (need ${cost})`);
        playerUpdates = {
          ascendBalanceMicro:   microBalance - microCost,
          totalAscendBurned: playerRow.totalAscendBurned + cost,
        };
      } else {
        const info = DEFENSE_IMPROVEMENT_INFO[action.improvementType as DefenseImprovementType];
        if (existing && existing.level >= info.maxLevel) throw new Error("Improvement already at max level");
        const cost = { iron: info.cost.iron * level, fuel: info.cost.fuel * level };
        if (player.iron < cost.iron || player.fuel < cost.fuel) throw new Error("Insufficient resources");
        playerUpdates = {
          iron: playerRow.iron - cost.iron,
          fuel: playerRow.fuel - cost.fuel,
        };
      }

      // Update improvements array
      const newImprovements = existing
        ? parcel.improvements.map((i) => i.type === action.improvementType ? { ...i, level } : i)
        : [...parcel.improvements, { type: action.improvementType, level: 1 }];

      // Apply side-effects on the parcel
      let newDefense   = parcel.defenseLevel;
      let newCapacity  = parcel.storageCapacity;
      let newYieldMult = parcel.yieldMultiplier;
      if      (action.improvementType === "turret")        newDefense   += 3;
      else if (action.improvementType === "shield_gen")    newDefense   += 5;
      else if (action.improvementType === "fortress")    { newDefense   += 8; newCapacity += 50; }
      else if (action.improvementType === "storage_depot") newCapacity  += 200;
      else if (action.improvementType === "data_centre")   newYieldMult += 0.05 * level;

      const newFpd = calculateAscendPerDay(newImprovements);

      const now = Date.now();
      await Promise.all([
        tx.update(parcelsTable)
          .set({ improvements: newImprovements, defenseLevel: newDefense, storageCapacity: newCapacity, yieldMultiplier: newYieldMult, ascendPerDay: newFpd })
          .where(eq(parcelsTable.id, parcel.id)),
        tx.update(playersTable).set(playerUpdates).where(eq(playersTable.id, player.id)),
      ]);

      const displayName = isFacility
        ? FACILITY_INFO[action.improvementType as FacilityType].name
        : DEFENSE_IMPROVEMENT_INFO[action.improvementType as DefenseImprovementType].name;

      await this.addEvent({
        type:        "build",
        playerId:    player.id,
        parcelId:    parcel.id,
        description: `${player.name} built ${displayName} (Lv${level}) at plot #${parcel.plotId}`,
        timestamp:   now,
      }, tx);
      await this.bumpLastTs(now, tx);

      return rowToParcel({ ...parcelRow, improvements: newImprovements, defenseLevel: newDefense, storageCapacity: newCapacity, yieldMultiplier: newYieldMult, ascendPerDay: newFpd });
    });
  }

  async purchaseLand(action: PurchaseAction, payment?: { txId: string }): Promise<LandParcel> {
    await this.initialize();
    return this.db.transaction(async (tx) => {
      await this.lockPlayers(tx, action.playerId);
      // The payment is claimed inside the grant, so a failure anywhere below leaves it unused.
      // A claim for this same player and plot with the plot still unowned is one a stopped server left behind.
      if (payment) {
        const claimed = await tx.insert(redeemedPaymentsTable)
          .values({ txId: payment.txId, purpose: "plot_purchase", refId: action.parcelId, playerId: action.playerId, redeemedAt: Date.now() })
          .onConflictDoNothing()
          .returning({ txId: redeemedPaymentsTable.txId });
        if (!claimed.length) {
          const [used] = await tx.select().from(redeemedPaymentsTable).where(eq(redeemedPaymentsTable.txId, payment.txId));
          const [now] = await tx.select({ ownerId: parcelsTable.ownerId }).from(parcelsTable).where(eq(parcelsTable.id, action.parcelId));
          const same = used?.purpose === "plot_purchase" && used.refId === action.parcelId && used.playerId === action.playerId;
          if (same && now?.ownerId === action.playerId) throw new PaymentRedemptionError("already_granted");
          if (!same || now?.ownerId) throw new PaymentRedemptionError("payment_used");
        }
      }
      const [[parcelRow], [playerRow]] = await Promise.all([
        tx.select().from(parcelsTable).where(eq(parcelsTable.id, action.parcelId)),
        tx.select().from(playersTable).where(eq(playersTable.id, action.playerId)),
      ]);
      if (!parcelRow || !playerRow) throw new Error("Invalid parcel or player");
      if (parcelRow.ownerId) throw new Error("Territory is already owned");
      if (parcelRow.purchasePriceAlgo === null) throw new Error("Territory is not for sale");
      // A battle on this parcel already has a locked outcome — selling it
      // mid-battle guarantees either the buyer or the attacker gets robbed
      // when resolution lands. Refuse up front; the purchase route releases
      // the payment claim so the buyer's ALGO stays redeemable.
      if (parcelRow.activeBattleId) throw new Error("Territory is under attack and cannot be purchased");

      const now      = Date.now();
      const ownerType = playerRow.isAi ? "ai" : "player";
      // Conditional claim: the ownership pre-check above read an unlocked
      // snapshot, so a concurrent purchase or battle resolution may have
      // taken the parcel since. Exactly one owner-write wins; losers roll
      // back rather than silently overwriting.
      const claimedParcel = await tx.update(parcelsTable)
        .set({ ownerId: playerRow.id, ownerType, purchasePriceAlgo: null, lastAscendClaimTs: now })
        .where(and(
          eq(parcelsTable.id, parcelRow.id),
          isNull(parcelsTable.ownerId),
          // also refuse if a deploy claimed the parcel since our pre-check
          isNull(parcelsTable.activeBattleId),
        ))
        .returning({ id: parcelsTable.id });
      if (claimedParcel.length === 0) throw new Error("Territory is no longer available for purchase");

      await tx.update(playersTable)
        .set({ territoriesCaptured: playerRow.territoriesCaptured + 1 })
        .where(eq(playersTable.id, playerRow.id));

      await this.addEvent({
        type:        "purchase",
        playerId:    playerRow.id,
        parcelId:    parcelRow.id,
        description: `${playerRow.name} purchased plot #${parcelRow.plotId} for ${LAND_PURCHASE_ALGO[parcelRow.biome as BiomeType]} ALGO`,
        timestamp:   now,
      }, tx);

      // ── Milestone detection (logging only) ──────────────────────────────
      try {
        const prev = playerRow.territoriesCaptured ?? 0;
        const next  = prev + 1;
        const milestone = detectMilestone(prev, next);
        if (milestone) {
          const milestoneNarrative = buildNarrative({
            type: "player_milestone",
            actorName: playerRow.name,
            territoriesHeld: milestone,
            worldPercent: (milestone / 21000) * 100,
          });
          if (milestoneNarrative) console.log("[narrative]", milestoneNarrative);
        }
      } catch { /* non-blocking */ }

      await this.bumpLastTs(now, tx);

      return rowToParcel({ ...parcelRow, ownerId: playerRow.id, ownerType, purchasePriceAlgo: null, lastAscendClaimTs: now });
    });
  }

  async deployAttack(action: AttackAction, aiLaunch?: AiLaunchOptions): Promise<Battle> {
    await this.initialize();
    const atomic = atomicLaunchEnabled();
    // Whether the attacker is an AI is read BEFORE the transaction (the column never changes), so that the launch lock can
    // be the very first statement inside it.
    let attackerIsAi = false;
    if (atomic) {
      const [who] = await this.db.select({ isAi: playersTable.isAi }).from(playersTable).where(eq(playersTable.id, action.attackerId));
      attackerIsAi = !!who?.isAi;
    }
    return this.db.transaction(async (tx) => {
      // ── AI-01 (AI_LAUNCH_ATOMIC): an AI launch is serialised, then judged from locked state ──────────────────────
      // Off, none of this runs and the AI keeps the exemptions below (main's behaviour). On: an AI attacker must carry
      // server-only launch options, a human must not, and an AI launch takes the one launch lock BEFORE any row lock
      // (lock order is always: launch lock, then rows), so two launches can never both count the same free slot.
      // Human attacks never take it.
      let launch: AiLaunchOptions | undefined;
      if (atomic) {
        if (attackerIsAi) {
          if (!aiLaunch) throw new Error("AI launches must carry launch options (AI_LAUNCH_ATOMIC)");
          launch = aiLaunch;
          await tx.execute(sql`SELECT pg_advisory_xact_lock(${AI_LAUNCH_ADVISORY_KEY})`);
        } else if (aiLaunch) {
          throw new Error("Launch options are server-only and apply to AI attackers only");
        }
      }
      const [[attackerRow], [targetRow]] = await Promise.all([
        tx.select().from(playersTable).where(eq(playersTable.id, action.attackerId)).for("update"),
        tx.select().from(parcelsTable).where(eq(parcelsTable.id, action.targetParcelId)),
      ]);
      if (!attackerRow || !targetRow) throw new Error("Invalid attacker or target");

      // The operation id is the battle id (a primary key), so a retried launch is a replay, not a second battle.
      // Checked under the launch lock and the attacker's row lock, before anything else is read or written.
      if (launch) {
        const [seen] = await tx.select().from(battlesTable).where(eq(battlesTable.id, launch.operationId));
        if (seen) {
          if (seen.attackerId !== attackerRow.id) throw new Error("Operation id already names another attacker's battle");
          // A replay must be the SAME launch: a reused id aimed at a different parcel is a caller bug, never a silent success.
          if (seen.targetParcelId !== action.targetParcelId) throw new Error("Operation id already names a launch against another target");
          return rowToBattle(seen);
        }
      }

      const attacker = rowToPlayer(attackerRow, []);
      const target   = rowToParcel(targetRow);
      if (target.ownerId === attacker.id) throw new Error("Cannot attack your own territory");
      if (target.activeBattleId) throw new Error("Territory is already under attack");

      // AI-01: the state-dependent rules (cooldown, faction cap, global cap) are judged here, from the LOCKED row and
      // counts taken inside the launch lock. The constitution's own verdict (authorizeAttack, narrowed to those rules).
      const launchNow = launch ? (launch.now ?? Date.now()) : 0;
      if (launch) {
        // "In flight" is what the engine counts (getActiveBattles): pending and not yet due. A row left pending past its
        // resolve time (a lagging or crashed resolver) must not pin a faction at its cap while the engine sees it free.
        const pending = and(eq(battlesTable.status, "pending"), gt(battlesTable.resolveTs, launchNow));
        const [[mine], [world]] = await Promise.all([
          tx.select({ n: sql<number>`count(*)::int` }).from(battlesTable).where(and(pending, eq(battlesTable.attackerId, attackerRow.id))),
          tx.select({ n: sql<number>`count(*)::int` }).from(battlesTable)
            .innerJoin(playersTable, eq(playersTable.id, battlesTable.attackerId)).where(and(pending, eq(playersTable.isAi, true))),
        ]);
        const verdict = judgeAtomicLaunch({
          now: launchNow, faction: attackerRow.name, cooldownUntil: attackerRow.attackCooldownUntil,
          factionInFlight: mine.n, aiInFlight: world.n,
        });
        if (!verdict.ok) throw new Error(`AI launch refused: ${verdict.allFailures.join(", ")}`);
      }

      // ── Attack cooldown (post-loss) ───────────────────────────────────────
      // Mirror the mem/AI paths: a player who recently lost a defense is on an
      // attack cooldown. Read from the row — rowToPlayer does not map this column.
      const attackCooldownUntil = attackerRow.attackCooldownUntil ?? 0;
      if (!attackerRow.isAi && attackCooldownUntil > 0 && Date.now() < attackCooldownUntil) {
        const secs = Math.ceil((attackCooldownUntil - Date.now()) / 1000);
        throw new Error(`On attack cooldown — wait ${secs}s before attacking again.`);
      }

      // ── Commander gate ────────────────────────────────────────────────────
      const attackerCommanders = (attackerRow.commanders ?? []) as CommanderAvatar[];
      // A purchased Officer OR a named personal Commander authorises the attack. Nothing else about the gate changed.
      const personalRow = attackerRow.isAi ? null : await this.personalCommanderRow(tx as unknown as DB, attackerRow.id);
      const attackAuthority = commandAuthority({
        isAI: !!attackerRow.isAi,
        officerCount: attackerCommanders.length,
        hasPersonalCommander: !!personalRow,
      });
      if (!attackAuthority.canAttack) throw new Error(NO_COMMANDER_MESSAGE);

      // ── Concurrent attack cap ─────────────────────────────────────────────
      if (!attackerRow.isAi) {
        const TIER_RANK: Record<string, number> = { sentinel: 1, phantom: 2, reaper: 3 };
        const highestTier = attackerCommanders.reduce((best, c) => {
          return (TIER_RANK[c.tier] ?? 0) > (TIER_RANK[best] ?? 0) ? c.tier : best;
        }, "sentinel" as string);
        const maxConcurrent = COMMANDER_INFO[highestTier as CommanderTier]?.maxConcurrentAttacks ?? 1;

        const [{ count }] = await tx
          .select({ count: sql<number>`count(*)::int` })
          .from(battlesTable)
          .where(
            and(
              eq(battlesTable.attackerId, attacker.id),
              eq(battlesTable.status, "pending")
            )
          );

        if (count >= maxConcurrent && attackAuthority.basedOnPersonalCommander) {
          throw new Error(`Attack limit reached. Your Commander leads ${maxConcurrent} attack at a time. Wait for the battle to resolve.`);
        }
        if (count >= maxConcurrent) {
          throw new Error(
            `Attack limit reached. Your ${highestTier} Commander allows ${maxConcurrent} simultaneous attack${maxConcurrent > 1 ? "s" : ""}. Wait for a battle to resolve.`
          );
        }
      }

      const { iron, fuel } = action.resourcesBurned;
      const crystal = action.crystalBurned ?? 0;
      if (attacker.iron < iron || attacker.fuel < fuel) throw new Error("Insufficient resources for attack");
      if (attacker.crystal < crystal) throw new Error("Insufficient crystal for attack");

      const now = Date.now();

      // Resolve commander: validate availability and apply attack bonus
      let commanderBonus = 0;
      let commanderId: string | undefined;
      const commanders = (attackerRow.commanders ?? []) as CommanderAvatar[];
      if (action.commanderId) {
        const cmdIdx = commanders.findIndex((c) => c.id === action.commanderId);
        if (cmdIdx === -1) throw new Error("Commander not found");
        const cmd = commanders[cmdIdx];
        if (cmd.lockedUntil && now < cmd.lockedUntil) throw new Error("Commander is currently deployed and unavailable");
        // Officer careers (off by default): read once, now. The battle keeps these figures whatever happens to the officer later.
        const lead = await leadFor(tx, attackerRow.id, cmd, now);
        if (lead.problem) throw new Error(lead.problem);
        commanderBonus = cmd.attackBonus + lead.total;
        commanderId = cmd.id;
        commanders[cmdIdx] = { ...cmd, lockedUntil: now + (lead.restMs || COMMANDER_LOCK_MS) };
      } else if (attackAuthority.basedOnPersonalCommander && personalRow) {
        // The personal Commander follows the Officer deployment rule: one deployment, then COMMANDER_LOCK_MS.
        if (personalRow.lockedUntil && now < personalRow.lockedUntil) throw new Error(personalCommanderLockedMessage(personalRow.lockedUntil, now));
        await tx.update(personalCommandersTable).set({ lockedUntil: now + COMMANDER_LOCK_MS }).where(eq(personalCommandersTable.id, personalRow.id));
      }

      const battleId = launch ? launch.operationId : randomUUID();

      // ── Battle launch adapter (Phase A) ────────────────────────────────────
      // The adapter wraps the legacy deployAttack() input construction in the
      // CombatProfile/BattleSnapshot contract. It produces:
      //   - an immutable CombatProfile + BattleSnapshot for the live state,
      //   - the EXACT same EngineBattleInput the legacy path built below
      //     (so resolveBattle() sees byte-identical inputs and the battle
      //     row written by this transaction is parity-safe), and
      //   - the legacy persisted battle-row values used by the insert below.
      // If the contract validation ever fails, we fall through to the legacy
      // inline path (preserves the immediate rollback contract).
      const hasRadar     = target.improvements.some(i => i.type === "radar");
      const moraleActive = !!(attacker.moraleDebuffUntil && now < attacker.moraleDebuffUntil);

      const defenseLevel = target.defenseLevel + await defenceFor(tx, { parcelId: target.id, ownerId: target.ownerId });
      const launchProfile = buildLaunchProfile(
        battleId,
        {
          attackerId:       action.attackerId,
          targetParcelId:   action.targetParcelId,
          troopsCommitted:  action.troopsCommitted,
          resourcesBurned:  { iron, fuel },
          crystalBurned:    crystal,
          sourceParcelId:   action.sourceParcelId ?? null,
          commanderId:      commanderId ?? null,
        },
        {
          id:                 attacker.id,
          name:               attacker.name,
          isAI:               !!attackerRow.isAi,
          commanderBonus:     commanderBonus,
          commanderId:        commanderId ?? null,
          moraleDebuffActive: moraleActive,
          factionLabel:       null,
        },
        {
          parcelId:     target.id,
          plotId:       target.plotId,
          biome:        target.biome,
          defenseLevel,
          ownerId:      target.ownerId,
          improvements: target.improvements,
          hasRadar:     hasRadar,
        },
        now,
      );
      const battleInput = launchProfile.legacyBattleInput;
      const deployResult = resolveBattle(battleInput);
      // Persist the pre-randFactor base power; resolveBattles applies the
      // deterministic randFactor exactly once at resolution time.
      const attackerPower = deployResult.attackerPower / (1 + deployResult.randFactor / 100);
      const defenderPower = deployResult.defenderPower;

      const battleValues = {
        id:               launchProfile.legacyPersistedFields.id,
        attackerId:       launchProfile.legacyPersistedFields.attackerId,
        defenderId:       launchProfile.legacyPersistedFields.defenderId,
        targetParcelId:   launchProfile.legacyPersistedFields.targetParcelId,
        attackerPower,
        defenderPower,
        troopsCommitted:  launchProfile.legacyPersistedFields.troopsCommitted,
        resourcesBurned:  launchProfile.legacyPersistedFields.resourcesBurned,
        crystalBurned:    launchProfile.legacyPersistedFields.crystalBurned,
        influenceDamage:  0,
        startTs:          launchProfile.legacyPersistedFields.startTs,
        resolveTs:        launchProfile.legacyPersistedFields.resolveTs,
        status:           "pending" as const,
        commanderId:      launchProfile.legacyPersistedFields.commanderId,
        sourceParcelId:   launchProfile.legacyPersistedFields.sourceParcelId,
        // Phase B — persist the immutable BattleSnapshot alongside the
        // battle row in the same transaction. JSONB-typed column. The
        // snapshot is the server-authoritative evidence for replay
        // verification. It is written INSIDE the existing transaction so
        // the battle row and snapshot commit together or roll back
        // together.
        battleSnapshot:   JSON.parse(serializeBattleSnapshotForStorage(launchProfile.snapshot)) as unknown,
      };

      const playerUpdates: Record<string, any> = { iron: attackerRow.iron - iron, fuel: attackerRow.fuel - fuel, crystal: attackerRow.crystal - crystal };
      if (commanderId) playerUpdates.commanders = commanders;
      // AI-01: the new cooldown commits with the debit and the battle, never after them (the engine writes none of its own).
      if (launch) playerUpdates.attackCooldownUntil = launchNow + launch.cooldownMs;

      // Atomically claim the parcel for this battle. The activeBattleId
      // pre-check above read an unlocked snapshot — two concurrent deploys can
      // both pass it. The conditional write lets exactly one through; the
      // loser's transaction rolls back (resources refunded implicitly).
      const claimedParcel = await tx.update(parcelsTable)
        .set({ activeBattleId: battleId })
        .where(and(
          eq(parcelsTable.id, target.id),
          isNull(parcelsTable.activeBattleId),
          // the battle's defenderId snapshot is only valid if ownership hasn't
          // changed since our read (e.g. a concurrent purchase)
          target.ownerId ? eq(parcelsTable.ownerId, target.ownerId) : isNull(parcelsTable.ownerId),
        ))
        .returning({ id: parcelsTable.id });
      if (claimedParcel.length === 0) throw new Error("Territory is already under attack");

      await Promise.all([
        tx.insert(battlesTable).values(battleValues),
        tx.update(playersTable).set(playerUpdates).where(eq(playersTable.id, attacker.id)),
      ]);

      await this.addEvent({
        type:        "attack",
        playerId:    attacker.id,
        parcelId:    target.id,
        battleId,
        description: `${attacker.name} launched an attack on plot #${target.plotId}`,
        timestamp:   now,
      }, tx);
      await this.bumpLastTs(now, tx);

      return rowToBattle({ ...battleValues, outcome: null, randFactor: null, commanderId: commanderId ?? null } as BattleRow);
    });
  }

  async mintAvatar(action: MintAvatarAction, payment?: { txId: string }): Promise<CommanderAvatar> {
    await this.initialize();
    return this.db.transaction(async (tx) => {
      await this.lockPlayers(tx, action.playerId);
      // Claimed here, so a failure anywhere below leaves the payment unused.
      if (payment) {
        const claimed = await tx.insert(redeemedPaymentsTable)
          .values({ txId: payment.txId, purpose: "commander_mint", refId: action.tier, playerId: action.playerId, redeemedAt: Date.now() })
          .onConflictDoNothing()
          .returning({ txId: redeemedPaymentsTable.txId });
        if (!claimed.length) {
          const [used] = await tx.select().from(redeemedPaymentsTable).where(eq(redeemedPaymentsTable.txId, payment.txId));
          const same = used?.purpose === "commander_mint" && used.refId === action.tier && used.playerId === action.playerId;
          throw new PaymentRedemptionError(same ? "already_granted" : "payment_used");
        }
      }
      const [row] = await tx.select().from(playersTable).where(eq(playersTable.id, action.playerId));
      if (!row) throw new Error("Player not found");

      const info = COMMANDER_INFO[action.tier];
      if (!info) throw new Error("Invalid commander tier");
      const microCost = toMicroASCEND(info.mintCostAscend);
      if (row.ascendBalanceMicro < microCost)
        throw new Error(`Insufficient ASCEND. Need ${info.mintCostAscend}, have ${fromMicroASCEND(row.ascendBalanceMicro).toFixed(2)}`);

      const commanders = (row.commanders ?? []) as CommanderAvatar[];
      const bonusRoll  = Math.random() * 0.3;
      const avatar: CommanderAvatar = {
        id:              randomUUID(),
        tier:            action.tier,
        name:            `${info.name} #${commanders.length + 1}`,
        attackBonus:     Math.floor(info.baseAttackBonus  * (1 + bonusRoll)),
        defenseBonus:    Math.floor(info.baseDefenseBonus * (1 + bonusRoll)),
        specialAbility:  info.specialAbility,
        mintedAt:        Date.now(),
        totalKills:      0,
      };

      const newCommanders  = [...commanders, avatar];
      const newActiveIndex = newCommanders.length - 1;

      const now = Date.now();
      await tx.update(playersTable)
        .set({
          ascendBalanceMicro:    row.ascendBalanceMicro   - microCost,
          totalAscendBurned:  row.totalAscendBurned + info.mintCostAscend,
          commanders:           newCommanders,
          activeCommanderIndex: newActiveIndex,
        })
        .where(eq(playersTable.id, action.playerId));

      await this.addEvent({
        type:        "mint_avatar",
        playerId:    action.playerId,
        description: `${row.name} minted a ${info.name} Commander (${action.tier.toUpperCase()}) for ${info.mintCostAscend} FRONTIER`,
        timestamp:   now,
      }, tx);
      await this.bumpLastTs(now, tx);

      return avatar;
    });
  }

  async executeSpecialAttack(action: SpecialAttackAction): Promise<{ damage: number; effect: string }> {
    await this.initialize();
    return this.db.transaction(async (tx) => {
      await this.lockPlayers(tx, action.playerId);
      const [[playerRow], [targetRow]] = await Promise.all([
        tx.select().from(playersTable).where(eq(playersTable.id, action.playerId)),
        tx.select().from(parcelsTable).where(eq(parcelsTable.id, action.targetParcelId)),
      ]);
      if (!playerRow) throw new Error("Player not found");

      const player  = rowToPlayer(playerRow, []);
      const target  = targetRow ? rowToParcel(targetRow) : null;

      if (!player.commander) throw new Error("Special attacks need an Officer. Your free Commander leads standard attacks.");
      if (!target) throw new Error("Target plot not found");
      if (target.ownerId === player.id) throw new Error("Cannot attack your own territory");

      const attackInfo = SPECIAL_ATTACK_INFO[action.attackType];
      if (!attackInfo) throw new Error("Invalid attack type");
      if (!attackInfo.requiredTier.includes(player.commander.tier))
        throw new Error(`${attackInfo.name} requires a ${attackInfo.requiredTier.join(" or ")} Commander`);
      const microCostSA = toMicroASCEND(attackInfo.costAscend);
      if (playerRow.ascendBalanceMicro < microCostSA)
        throw new Error(`Insufficient ASCEND. Need ${attackInfo.costAscend}, have ${fromMicroASCEND(playerRow.ascendBalanceMicro).toFixed(2)}`);

      const existing = player.specialAttacks.find((sa) => sa.type === action.attackType);
      if (existing) {
        const elapsed = Date.now() - existing.lastUsedTs;
        if (elapsed < attackInfo.cooldownMs) {
          const remaining = Math.ceil((attackInfo.cooldownMs - elapsed) / 60000);
          throw new Error(`${attackInfo.name} on cooldown. ${remaining} minutes remaining.`);
        }
      }

      let baseDamage       = player.commander.attackBonus * attackInfo.damageMultiplier;
      let effectDescription = attackInfo.effect;
      const targetUpdates: Partial<typeof targetRow> = {};

      if (action.attackType === "orbital_strike") {
        const defReduction = Math.floor(target.defenseLevel * 0.5);
        targetUpdates.defenseLevel = Math.max(1, target.defenseLevel - defReduction);
        baseDamage += defReduction * 5;
        effectDescription = `Orbital Strike reduced defense by ${defReduction}`;
      } else if (action.attackType === "emp_blast") {
        targetUpdates.defenseLevel = Math.max(1, target.defenseLevel - 2);
        (targetUpdates as any).empDebuffUntil = Date.now() + 10 * 60 * 1000;
        effectDescription = "EMP disabled turrets and shields — defense –2 for 10 min";
      } else if (action.attackType === "siege_barrage") {
        targetUpdates.defenseLevel = Math.max(1, target.defenseLevel - 1);
        // Splash nearby — fetch candidate enemy parcels, then filter by
        // sphereDistance in application code to find true neighbours.
        const allNearby = await tx.select().from(parcelsTable)
          .where(sql`${parcelsTable.ownerId} IS NOT NULL AND ${parcelsTable.ownerId} != ${player.id}`)
          .limit(500);
        let splashCount = 0;
        for (const np of allNearby) {
          if (splashCount >= 3) break;
          const dist = sphereDistance(target.lat, target.lng, np.lat, np.lng);
          if (dist < 0.04) {
            await tx.update(parcelsTable)
              .set({ defenseLevel: Math.max(1, np.defenseLevel - 1) })
              .where(eq(parcelsTable.id, np.id));
            splashCount++;
          }
        }
        effectDescription = `Siege Barrage damaged target + ${splashCount} nearby plots`;
      } else if (action.attackType === "sabotage") {
        targetUpdates.yieldMultiplier = Math.max(0.1, target.yieldMultiplier * 0.5);
        (targetUpdates as any).sabotageDebuffUntil = Date.now() + 30 * 60 * 1000;
        effectDescription = "Sabotage halved target mining yield for 30 min";
      }

      // Update commander kill count
      const newCommanders = player.commanders.map((c) =>
        c.id === player.commander!.id ? { ...c, totalKills: c.totalKills + 1 } : c
      );
      // Update specialAttacks cooldown
      const newSpecialAttacks = existing
        ? player.specialAttacks.map((sa) => sa.type === action.attackType ? { ...sa, lastUsedTs: Date.now() } : sa)
        : [...player.specialAttacks, { type: action.attackType, lastUsedTs: Date.now() }];

      const now = Date.now();
      await Promise.all([
        ...(Object.keys(targetUpdates).length > 0
          ? [tx.update(parcelsTable).set(targetUpdates).where(eq(parcelsTable.id, target.id))]
          : []),
        tx.update(playersTable)
          .set({
            ascendBalanceMicro:   playerRow.ascendBalanceMicro   - microCostSA,
            totalAscendBurned: playerRow.totalAscendBurned + attackInfo.costAscend,
            commanders:          newCommanders,
            specialAttacks:      newSpecialAttacks,
          })
          .where(eq(playersTable.id, player.id)),
      ]);

      await this.addEvent({
        type:        "special_attack",
        playerId:    player.id,
        parcelId:    target.id,
        description: `${player.name}'s ${player.commander.name} launched ${attackInfo.name} on plot #${target.plotId}!`,
        timestamp:   now,
      }, tx);
      await this.bumpLastTs(now, tx);

      return { damage: Math.floor(baseDamage), effect: effectDescription };
    });
  }

  async deployDrone(action: DeployDroneAction): Promise<ReconDrone> {
    await this.initialize();
    return this.db.transaction(async (tx) => {
      await this.lockPlayers(tx, action.playerId);
      const [row] = await tx.select().from(playersTable).where(eq(playersTable.id, action.playerId));
      if (!row) throw new Error("Player not found");

      const drones = (row.drones ?? []) as ReconDrone[];
      if (drones.length >= MAX_DRONES) throw new Error(`Maximum ${MAX_DRONES} drones allowed`);
      const microDroneCost = toMicroASCEND(DRONE_MINT_COST_ASCEND);
      if (row.ascendBalanceMicro < microDroneCost)
        throw new Error(`Insufficient ASCEND. Need ${DRONE_MINT_COST_ASCEND}, have ${fromMicroASCEND(row.ascendBalanceMicro).toFixed(2)}`);

      // Pick a random enemy target if none specified
      let targetId = action.targetParcelId ?? null;
      if (!targetId) {
        const [rand] = await tx.select({ id: parcelsTable.id })
          .from(parcelsTable)
          .where(and(sql`${parcelsTable.ownerId} IS NOT NULL`, sql`${parcelsTable.ownerId} != ${action.playerId}`))
          .orderBy(sql`RANDOM()`)
          .limit(1);
        targetId = rand?.id ?? null;
      }

      const bonus = Math.random();
      const drone: ReconDrone = {
        id:                  randomUUID(),
        deployedAt:          Date.now(),
        targetParcelId:      targetId,
        status:              targetId ? "scouting" : "idle",
        discoveredResources: targetId
          ? { iron: Math.floor(5 + bonus * 15), fuel: Math.floor(3 + bonus * 10), crystal: Math.floor(bonus * 5) }
          : { iron: 0, fuel: 0, crystal: 0 },
        scoutReportReady:    false,
      };

      const now = Date.now();
      await tx.update(playersTable)
        .set({
          ascendBalanceMicro:   row.ascendBalanceMicro   - microDroneCost,
          totalAscendBurned: row.totalAscendBurned + DRONE_MINT_COST_ASCEND,
          drones:              [...drones, drone],
        })
        .where(eq(playersTable.id, action.playerId));

      await this.addEvent({
        type:        "deploy_drone",
        playerId:    action.playerId,
        parcelId:    targetId ?? undefined,
        description: `${row.name} deployed a Recon Drone`,
        timestamp:   now,
      }, tx);
      await this.bumpLastTs(now, tx);

      return drone;
    });
  }

  async deploySatellite(action: DeploySatelliteAction): Promise<OrbitalSatellite> {
    await this.initialize();
    return this.db.transaction(async (tx) => {
      await this.lockPlayers(tx, action.playerId);
      const [row] = await tx.select().from(playersTable).where(eq(playersTable.id, action.playerId));
      if (!row) throw new Error("Player not found");

      const now = Date.now();
      const satellites = ((row.satellites ?? []) as OrbitalSatellite[]).map(s =>
        s.status === "active" && s.expiresAt <= now ? { ...s, status: "expired" as const } : s
      );
      const activeSatellites = satellites.filter(s => s.status === "active");
      if (activeSatellites.length >= MAX_SATELLITES)
        throw new Error(`Maximum ${MAX_SATELLITES} active satellites allowed`);
      const microSatCost = toMicroASCEND(SATELLITE_DEPLOY_COST_ASCEND);
      if (row.ascendBalanceMicro < microSatCost)
        throw new Error(`Insufficient ASCEND. Need ${SATELLITE_DEPLOY_COST_ASCEND}, have ${fromMicroASCEND(row.ascendBalanceMicro).toFixed(2)}`);

      const satellite: OrbitalSatellite = {
        id:          randomUUID(),
        deployedAt:  now,
        expiresAt:   now + SATELLITE_ORBIT_DURATION_MS,
        status:      "active",
      };

      await tx.update(playersTable)
        .set({
          ascendBalanceMicro:   row.ascendBalanceMicro   - microSatCost,
          totalAscendBurned: row.totalAscendBurned + SATELLITE_DEPLOY_COST_ASCEND,
          satellites:          [...satellites, satellite],
        })
        .where(eq(playersTable.id, action.playerId));

      await this.addEvent({
        type:        "deploy_satellite",
        playerId:    action.playerId,
        description: `${row.name} launched an Orbital Satellite — +${SATELLITE_YIELD_BONUS * 100}% mining yield for 1 hour`,
        timestamp:   now,
      }, tx);
      await this.bumpLastTs(now, tx);

      return satellite;
    });
  }

  async switchCommander(playerId: string, commanderIndex: number): Promise<CommanderAvatar> {
    await this.initialize();
    return this.db.transaction(async (tx) => {
      const [row] = await tx.select().from(playersTable).where(eq(playersTable.id, playerId));
      if (!row) throw new Error("Player not found");

      const commanders = (row.commanders ?? []) as CommanderAvatar[];
      if (commanderIndex < 0 || commanderIndex >= commanders.length)
        throw new Error("Invalid commander index");

      const newCommander = commanders[commanderIndex];
      const now = Date.now();

      await tx.update(playersTable)
        .set({ activeCommanderIndex: commanderIndex })
        .where(eq(playersTable.id, playerId));

      await this.addEvent({
        type:        "ai_action",
        playerId,
        description: `${row.name} switched to commander ${newCommander.name}`,
        timestamp:   now,
      }, tx);
      await this.bumpLastTs(now, tx);

      return newCommander;
    });
  }

  async applyWeaponDamage(parcelId: string, attackerId: string, damage: number): Promise<boolean> {
    await this.initialize();
    return this.db.transaction(async (tx) => {
      // Row lock so two missiles landing together both count.
      const [row] = await tx
        .select({
          plotId:       parcelsTable.plotId,
          ownerId:      parcelsTable.ownerId,
          influence:    parcelsTable.influence,
          improvements: parcelsTable.improvements,
        })
        .from(parcelsTable)
        .where(eq(parcelsTable.id, parcelId))
        .for("update");
      if (!row?.ownerId || row.ownerId === attackerId) return false;

      const influence = influenceAfterWeaponHit(row.influence, damage, (row.improvements ?? []) as { type: string; level?: number }[]);
      if (influence === row.influence) return false;

      await tx.update(parcelsTable).set({ influence }).where(eq(parcelsTable.id, parcelId));
      const [attacker] = await tx.select({ name: playersTable.name }).from(playersTable).where(eq(playersTable.id, attackerId));
      const now = Date.now();
      await this.addEvent({
        type:        "weapon_hit",
        playerId:    row.ownerId,
        parcelId,
        description: weaponHitDescription(row.plotId, attacker?.name ?? "an unknown attacker", row.influence, influence),
        timestamp:   now,
      }, tx);
      await this.bumpLastTs(now, tx);
      return true;
    });
  }

  async resolveBattles(): Promise<Battle[]> {
    await this.initialize();
    const now = Date.now();

    // Before the early return below: repair must not depend on a battle being due.
    await this.repairInfluence(now);

    // Fetch all pending battles whose resolveTs has passed.
    const pending = await this.db.select().from(battlesTable)
      .where(and(eq(battlesTable.status, "pending"), lt(battlesTable.resolveTs, now)));

    if (pending.length === 0) return [];

    // Pre-fetch AI players once for reconquest faction-name lookup
    const allAiPlayers = await this.db.select().from(playersTable).where(eq(playersTable.isAi, true));

    const resolved: Battle[] = [];

    for (const battleRow of pending) {
      let settled: { battle: Battle; replay: BattleReplayRecord } | null = null;
      await this.db.transaction(async (tx) => {
        await this.lockPlayers(tx, battleRow.attackerId, battleRow.defenderId);
        const [[targetRow], [attackerRow]] = await Promise.all([
          tx.select().from(parcelsTable).where(eq(parcelsTable.id, battleRow.targetParcelId)),
          tx.select().from(playersTable).where(eq(playersTable.id, battleRow.attackerId)),
        ]);

        if (!targetRow || !attackerRow) return;

        // ── Deterministic resolution via the battle engine (Pass B) ───────────
        // The matchup is locked at deploy time: deployAttack already ran the
        // engine and persisted the snapshot powers on the battle row. We resolve
        // from those stored powers via resolveBattleFromPowers() — the shared
        // engine resolution core — so the outcome is immune to any mid-battle
        // change in the target's defence. Seed matches deployAttack
        // (hashSeed(id, startTs)), so the same battle always resolves identically.
        const battleResult = resolveBattleFromPowers(
          battleRow.attackerPower,
          battleRow.defenderPower,
          hashSeed(battleRow.id, battleRow.startTs),
        );
        const randFactor   = battleResult.randFactor;
        const outcome      = battleResult.outcome;
        const attackerWins = outcome === "attacker_wins";

        // ── Influence damage calculation ──────────────────────────────────────
        const rawInfluenceDamage = attackerWins
          ? influenceDamage((targetRow.improvements ?? []) as { type: string; level?: number }[])
          : 0;
        const pillaged = attackerWins
          ? pillageOf({ iron: targetRow.ironStored, fuel: targetRow.fuelStored, crystal: targetRow.crystalStored })
          : { iron: 0, fuel: 0, crystal: 0 };
        const currentInfluence = (targetRow as any).influence ?? 100;
        const newInfluence = attackerWins
          ? Math.max(0, currentInfluence - rawInfluenceDamage)
          : currentInfluence;

        // ── Atomic claim ──────────────────────────────────────────────────────
        // The pending fetch above runs OUTSIDE any transaction, so the 15 s
        // interval, the admin /api/game/resolve-battles endpoint, and any
        // second server instance can all hold this same battle row. The
        // conditional status flip is the claim: exactly one resolver gets a
        // row back; everyone else skips ALL effects (no double pillage,
        // double defender penalties, or duplicated events). Worst case of a
        // lost claim is a no-op, never a double effect.
        const claimedBattle = await tx.update(battlesTable)
          .set({ status: "resolved", outcome, randFactor, influenceDamage: rawInfluenceDamage })
          .where(and(eq(battlesTable.id, battleRow.id), eq(battlesTable.status, "pending")))
          .returning({ id: battlesTable.id });
        if (claimedBattle.length === 0) return;

        await tx.update(parcelsTable)
          .set({ activeBattleId: null })
          .where(eq(parcelsTable.id, targetRow.id));

        if (attackerWins) {
          // ── Pillage stored resources ──────────────────────────────────────
          const { iron: pillagedIron, fuel: pillagedFuel, crystal: pillagedCrystal } = pillaged;

          // ── Apply morale/cooldown penalties to defender ───────────────────
          let defenderPenaltyMsg = "";
          if (battleRow.defenderId) {
            const [defenderRow] = await tx.select().from(playersTable)
              .where(eq(playersTable.id, battleRow.defenderId));
            if (defenderRow) {
              const penalty = defenderPenalty(defenderRow.consecutiveLosses ?? 0);

              await tx.update(playersTable)
                .set({
                  attacksLost:        sql`${playersTable.attacksLost} + 1`,
                  consecutiveLosses:  penalty.consecutiveLosses,
                  moraleDebuffUntil:  now + penalty.moraleMs,
                  attackCooldownUntil: now + penalty.cooldownMs,
                })
                .where(eq(playersTable.id, battleRow.defenderId));

              defenderPenaltyMsg = ` ${defenderRow.name} suffers morale debuff and attack cooldown.`;

              // ── Cascade vulnerability: adjacent defender parcels ──────────
              const allDefenderNearby = await tx.select().from(parcelsTable)
                .where(eq(parcelsTable.ownerId, battleRow.defenderId));
              for (const adj of allDefenderNearby) {
                if (adj.id === targetRow.id) continue;
                const dist = Math.sqrt(
                  Math.pow(adj.lat - targetRow.lat, 2) + Math.pow(adj.lng - targetRow.lng, 2)
                );
                if (dist < 5) { // ~5 degree proximity as rough equivalent
                  await tx.update(parcelsTable)
                    .set({ defenseLevel: Math.max(1, adj.defenseLevel - CASCADE_DEFENSE_PENALTY) })
                    .where(eq(parcelsTable.id, adj.id));
                }
              }
            }
          }

          // ── Commander totalKills increment ────────────────────────────────
          let updatedCommandersForWin = attackerRow.commanders ?? [];
          if (battleRow.commanderId) {
            updatedCommandersForWin = (attackerRow.commanders as any[] ?? []).map((c: any) =>
              c.id === battleRow.commanderId
                ? { ...c, totalKills: (c.totalKills ?? 0) + 1 }
                : c
            );
          }

          await Promise.all([
            tx.update(parcelsTable)
              .set({
                defenseLevel:         Math.max(1, Math.floor(targetRow.defenseLevel / 2)),
                ironStored:           targetRow.ironStored    - pillagedIron,
                fuelStored:           targetRow.fuelStored    - pillagedFuel,
                crystalStored:        targetRow.crystalStored - pillagedCrystal,
                influence:            newInfluence,
              })
              .where(eq(parcelsTable.id, targetRow.id)),
            tx.update(playersTable)
              .set({
                attacksWon:          sql`${playersTable.attacksWon} + 1`,
                consecutiveLosses:   0,
                iron:                attackerRow.iron + pillagedIron,
                fuel:                attackerRow.fuel + pillagedFuel,
                crystal:             attackerRow.crystal + pillagedCrystal,
                commanders:          updatedCommandersForWin,
              })
              .where(eq(playersTable.id, attackerRow.id)),
          ]);

          const pillageMsg = (pillagedIron > 0 || pillagedFuel > 0 || pillagedCrystal > 0)
            ? ` Pillaged: ${pillagedIron} iron, ${pillagedFuel} fuel, ${pillagedCrystal} crystal.`
            : "";

          await this.addEvent({
            type:        "battle_resolved",
            playerId:    attackerRow.id,
            parcelId:    targetRow.id,
            battleId:    battleRow.id,
            description: `Raid won at plot #${targetRow.plotId}. The plot keeps its owner.${pillageMsg}${defenderPenaltyMsg}`,
            timestamp:   now,
          }, tx);
        } else {
          await tx.update(playersTable)
            .set({ attacksLost: sql`${playersTable.attacksLost} + 1` })
            .where(eq(playersTable.id, attackerRow.id));
          if (battleRow.defenderId) {
            await tx.update(playersTable)
              .set({
                attacksWon:       sql`${playersTable.attacksWon} + 1`,
                // Successful defence resets the consecutive-loss streak
                consecutiveLosses: 0,
              })
              .where(eq(playersTable.id, battleRow.defenderId));
          }

          await this.addEvent({
            type:        "battle_resolved",
            playerId:    battleRow.defenderId ?? attackerRow.id,
            parcelId:    targetRow.id,
            battleId:    battleRow.id,
            description: `Defence held at plot #${targetRow.plotId}. ${attackerRow.name}'s attack was repelled.`,
            timestamp:   now,
          }, tx);
        }

        // ── Battle note (non-blocking, AI battle contexts only) ──────────
        try {
          const isAiBattle = attackerRow.isAi || (targetRow.ownerType === "ai");
          if (isAiBattle) {
            const humanAddr = !attackerRow.isAi ? (attackerRow as any).address ?? "" : "";
            const aiFactionName = attackerRow.isAi
              ? attackerRow.name
              : (allAiPlayers.find((ai: any) => ai.id === battleRow.defenderId)?.name ?? "Unknown");
            const battleNote = buildBattleNote({
              type: "battle_reward",
              plotId: targetRow.plotId,
              biome: targetRow.biome,
              outcome,
              humanAddr,
              factionName: aiFactionName,
              amount: 0,
            });
            console.log("[chain/battle] note:", new TextDecoder().decode(battleNote));
          }
        } catch { /* non-blocking */ }

        const [defender] = battleRow.defenderId
          ? await tx.select({ name: playersTable.name }).from(playersTable).where(eq(playersTable.id, battleRow.defenderId)) : [];

        // ── Narrative commentary (logging only) ──────────────────────────
        try {
          const defName = battleRow.defenderId ? (defender?.name ?? "Defender") : "Unowned";
          const narrativeText = buildNarrative({
            type: attackerWins ? "battle_won" : "battle_lost",
            actorName: attackerRow.name,
            targetName: defName,
            plotId: targetRow.plotId,
            biome: targetRow.biome as BiomeType,
            territoriesHeld: attackerRow.territoriesCaptured ?? 0,
          });
          if (narrativeText) console.log("[narrative]", narrativeText);
        } catch { /* non-blocking */ }

        // ── The replay ───────────────────────────────────────────────────
        const { iron: pillagedIron, fuel: pillagedFuel, crystal: pillagedCrystal } = pillaged;
        // The power was worked out from the defences and terrain at launch; what was built or terraformed since took no part.
        const atLaunch = (battleRow.battleSnapshot as BattleSnapshot | null)?.profile?.targetDefense;
        const foughtOn = atLaunch?.biome ?? targetRow.biome;
        const replayRecord: BattleReplayRecord = {
          battleId:       battleRow.id,
          attackerName:   attackerRow.name,
          defenderName:   battleRow.defenderId ? (defender?.name ?? "Defender") : "Unclaimed",
          attackerPower:  battleResult.attackerPower,
          defenderPower:  battleResult.defenderPower,
          randFactor,
          outcome:        outcome as "attacker_wins" | "defender_wins",
          plotId:         targetRow.plotId,
          biome:          foughtOn,
          pillagedIron,
          pillagedFuel,
          pillagedCrystal,
          resolvedAt:     now,
          // Deterministic, structured replay: attacker composition + defender/terrain
          // + the engine's resolution entries (battleResult.log) + aftermath. See
          // engine/battle/replayLog.ts. Built from persisted data only (no schema change).
          log: buildReplayLog({
            attackerName:          attackerRow.name,
            troopsCommitted:       battleRow.troopsCommitted,
            ironBurned:            battleRow.resourcesBurned.iron,
            fuelBurned:            battleRow.resourcesBurned.fuel,
            crystalBurned:         battleRow.crystalBurned,
            hasCommander:          !!battleRow.commanderId,
            attackerPowerSnapshot: battleRow.attackerPower,
            defenderPower:         battleRow.defenderPower,
            defenseLevel:          atLaunch?.defenseLevel ?? targetRow.defenseLevel,
            biome:                 foughtOn,
            improvements:          (atLaunch?.improvements ?? targetRow.improvements ?? []) as { type: string; level: number }[],
            plotId:                targetRow.plotId,
            attackerWins,
            pillagedIron,
            pillagedFuel,
            pillagedCrystal,
            resolutionLog:         battleResult.log,
          }),
        };
        // The lasting copy is part of the settlement: both are kept or neither is. Its own savepoint, so that a replay
        // that cannot be written (a missing table) never stops the battle from being settled.
        await tx.transaction((save) => this.persistBattleReplay(replayRecord, save as unknown as DB)).catch((e) =>
          console.error("[resolveBattles] persist replay failed (non-fatal)", e),
        );

        await this.bumpLastTs(now, tx);
        settled = { battle: rowToBattle({ ...battleRow, status: "resolved", outcome, randFactor }), replay: replayRecord };
      });
      // Only what the database has kept is announced and given to the fast copy.
      const kept = settled as { battle: Battle; replay: BattleReplayRecord } | null;
      if (kept) { resolved.push(kept.battle); saveBattleReplay(kept.replay).catch(() => {}); }
    }

    return resolved;
  }

  async runAITurn(): Promise<GameEvent[]> {
    if (process.env.AI_ENABLED !== 'true') return [];
    await this.initialize();
    return runAITurnFn(this.db, {
      mineResources:  (a) => this.mineResources(a),
      collectAll:     (id) => this.collectAll(id),
      purchaseLand:   (a) => this.purchaseLand(a),
      deployAttack:   (a, launch) => (launch ? this.deployAttack(a, launch) : this.deployAttack(a)),
      upgradeBase:    (a) => this.upgradeBase(a),
      addEvent:       (e) => this.addEvent(e),
      getActiveBattles: () => this.getActiveBattles(),
    });
  }

  // ── Trade Station ────────────────────────────────────────────────────────────

  async getOpenTradeOrders(): Promise<TradeOrder[]> {
    await this.initialize();
    return this.db
      .select()
      .from(tradeOrdersTable)
      .where(eq(tradeOrdersTable.status, "open"))
      .orderBy(desc(tradeOrdersTable.createdAt));
  }

  async createTradeOrder(order: InsertTradeOrder): Promise<TradeOrder> {
    await this.initialize();
    const [row] = await this.db
      .insert(tradeOrdersTable)
      .values(order)
      .returning();
    return row;
  }

  async cancelTradeOrder(
    orderId: string,
    playerId: string,
  ): Promise<{ success: boolean; error?: string }> {
    await this.initialize();
    const [order] = await this.db
      .select()
      .from(tradeOrdersTable)
      .where(eq(tradeOrdersTable.id, orderId));

    if (!order) return { success: false, error: "Order not found" };
    if (order.offererId !== playerId) return { success: false, error: "Not your order" };
    if (order.status !== "open") return { success: false, error: "Order is not open" };

    await this.db
      .update(tradeOrdersTable)
      .set({ status: "cancelled" })
      .where(eq(tradeOrdersTable.id, orderId));

    return { success: true };
  }

  async getTradeHistory(limit = 50): Promise<TradeOrder[]> {
    await this.initialize();
    return this.db
      .select()
      .from(tradeOrdersTable)
      .where(eq(tradeOrdersTable.status, "filled"))
      .orderBy(desc(tradeOrdersTable.filledAt))
      .limit(limit);
  }

  async getTradeLeaderboard(): Promise<{ playerId: string; name: string; tradesPosted: number; tradesFilled: number }[]> {
    await this.initialize();
    const allOrders = await this.db.select().from(tradeOrdersTable);

    const map = new Map<string, { name: string; tradesPosted: number; tradesFilled: number }>();

    for (const row of allOrders) {
      // Count as posted for the offerer
      if (!map.has(row.offererId)) {
        map.set(row.offererId, { name: row.offererName, tradesPosted: 0, tradesFilled: 0 });
      }
      map.get(row.offererId)!.tradesPosted += 1;

      // Count as filled for the filler (only for filled orders)
      if (row.status === "filled" && row.filledById) {
        if (!map.has(row.filledById)) {
          map.set(row.filledById, { name: row.filledByName ?? row.filledById, tradesPosted: 0, tradesFilled: 0 });
        } else if (row.filledByName && !map.get(row.filledById)!.name) {
          map.get(row.filledById)!.name = row.filledByName;
        }
        map.get(row.filledById)!.tradesFilled += 1;
      }
    }

    return Array.from(map.entries())
      .map(([playerId, v]) => ({ playerId, ...v }))
      .sort((a, b) => (b.tradesPosted + b.tradesFilled) - (a.tradesPosted + a.tradesFilled))
      .slice(0, 20);
  }

  async fillTradeOrder(
    orderId: string,
    fillerId: string,
  ): Promise<{ success: boolean; error?: string; trade?: TradeOrder }> {
    await this.initialize();
    let result: { success: boolean; error?: string; trade?: TradeOrder } = { success: false };

    await this.db.transaction(async (tx) => {
      // 1. Fetch and validate the order under a row lock. FOR UPDATE serializes
      //    concurrent fills of the SAME order: a second filler blocks here until
      //    the first commits, then re-reads status='filled' below and bails — so
      //    the resource transfer can never apply twice (the double-spend the
      //    unlocked read used to allow). Mirrors openLootBox's guard.
      const [order] = await tx
        .select()
        .from(tradeOrdersTable)
        .where(eq(tradeOrdersTable.id, orderId))
        .for("update");

      if (!order) { result = { success: false, error: "Order not found" }; return; }
      if (order.status !== "open") { result = { success: false, error: "Order is no longer open" }; return; }
      if (order.offererId === fillerId) { result = { success: false, error: "Cannot fill your own order" }; return; }

      await this.lockPlayers(tx, order.offererId, fillerId);

      // 2. Fetch both players — only the columns this method reads (id, name,
      //    and the four resource balances), not SELECT *.
      const playerCols = {
        id: playersTable.id, name: playersTable.name,
        iron: playersTable.iron, fuel: playersTable.fuel,
        crystal: playersTable.crystal, ascend: playersTable.ascend,
      } as const;
      const [offererRow] = await tx
        .select(playerCols)
        .from(playersTable)
        .where(eq(playersTable.id, order.offererId));
      const [fillerRow] = await tx
        .select(playerCols)
        .from(playersTable)
        .where(eq(playersTable.id, fillerId));

      if (!offererRow) { result = { success: false, error: "Offerer not found" }; return; }
      if (!fillerRow)  { result = { success: false, error: "Filler not found" };  return; }

      // 3. Verify balances — resource columns are iron/fuel/crystal/frontier (all integers)
      const resourceCols = { iron: playersTable.iron, fuel: playersTable.fuel, crystal: playersTable.crystal, ascend: playersTable.ascend } as const;
      type ResKey = keyof typeof resourceCols;
      const giveCol = resourceCols[order.giveResource as ResKey];
      const wantCol = resourceCols[order.wantResource as ResKey];

      const offererBalance = (offererRow as unknown as Record<string, number>)[order.giveResource] ?? 0;
      const fillerBalance  = (fillerRow  as unknown as Record<string, number>)[order.wantResource] ?? 0;

      if (offererBalance < order.giveAmount) {
        result = { success: false, error: "Offerer no longer has enough resources" };
        return;
      }
      if (fillerBalance < order.wantAmount) {
        result = { success: false, error: "Insufficient resources to fill this order" };
        return;
      }

      // 4. Claim the order FIRST with a conditional UPDATE — belt to the FOR
      //    UPDATE lock's suspenders. If a concurrent fill already flipped it to
      //    'filled', this matches 0 rows and we bail BEFORE moving any resources,
      //    so a resource transfer is impossible on a double-fill even in the
      //    (theoretical) event the lock is bypassed.
      const now = Date.now();
      const [filled] = await tx.update(tradeOrdersTable)
        .set({ status: "filled", filledById: fillerId, filledByName: fillerRow.name, filledAt: now })
        .where(and(eq(tradeOrdersTable.id, orderId), eq(tradeOrdersTable.status, "open")))
        .returning();
      if (!filled) { result = { success: false, error: "Order is no longer open" }; return; }

      // 5. Deduct giveResource from offerer, credit wantResource to offerer
      await tx.update(playersTable)
        .set({
          [order.giveResource]: sql`${giveCol} - ${order.giveAmount}`,
          [order.wantResource]: sql`${wantCol} + ${order.wantAmount}`,
        })
        .where(eq(playersTable.id, order.offererId));

      // 6. Deduct wantResource from filler, credit giveResource to filler
      await tx.update(playersTable)
        .set({
          [order.wantResource]: sql`${wantCol} - ${order.wantAmount}`,
          [order.giveResource]: sql`${giveCol} + ${order.giveAmount}`,
        })
        .where(eq(playersTable.id, fillerId));

      result = { success: true, trade: filled };
    });

    return result;
  }

  // ── Sub-Parcel Methods ─────────────────────────────────────────────────────

  async getSubParcels(parentPlotId: number): Promise<SubParcel[]> {
    await this.initialize();
    const rows = await this.db
      .select()
      .from(subParcelsTable)
      .where(eq(subParcelsTable.parentPlotId, parentPlotId));
    return rows.map(rowToSubParcel);
  }

  async isSubdivided(parentPlotId: number): Promise<boolean> {
    await this.initialize();
    const [row] = await this.db
      .select({ id: subParcelsTable.id })
      .from(subParcelsTable)
      .where(eq(subParcelsTable.parentPlotId, parentPlotId))
      .limit(1);
    return !!row;
  }

  async subdivideParcel(plotId: number, playerId: string): Promise<{ subParcels: SubParcel[]; error?: string }> {
    await this.initialize();

    // Load the parcel
    const [parcelRow] = await this.db
      .select()
      .from(parcelsTable)
      .where(eq(parcelsTable.plotId, plotId));
    if (!parcelRow) return { subParcels: [], error: "Plot not found" };

    const parcel = rowToParcel(parcelRow);
    const alreadySubdivided = await this.isSubdivided(plotId);
    const now = Date.now();

    const validationError = canSubdivideParcel(parcel, playerId, alreadySubdivided, now);
    if (validationError) return { subParcels: [], error: validationError };

    const rows = buildSubParcelRows(parcel, playerId, now);
    const inserted = await this.db
      .insert(subParcelsTable)
      .values(rows)
      .returning();

    // Log event
    await this.db.insert(gameEventsTable).values({
      id:          randomUUID(),
      type:        "build",
      playerId,
      parcelId:    parcelRow.id,
      description: `Plot #${plotId} subdivided into ${SUB_PARCEL_COUNT} sub-parcels`,
      narrativeText: `🏗️ A colonist subdivides Plot #${plotId} — ${SUB_PARCEL_COUNT - 1} sub-parcels now available for purchase!`,
      ts:          now,
    });

    return { subParcels: inserted.map(rowToSubParcel) };
  }

  async purchaseSubParcel(subParcelId: string, playerId: string): Promise<{ subParcel: SubParcel; error?: string }> {
    await this.initialize();
    return this.db.transaction(async (tx) => {
      // Everyone this sale credits, locked together so two sales cannot deadlock.
      const [sale] = await tx.select().from(subParcelsTable).where(eq(subParcelsTable.id, subParcelId));
      const [center] = sale ? await tx.select({ ownerId: subParcelsTable.ownerId }).from(subParcelsTable)
        .where(sql`${subParcelsTable.parentPlotId} = ${sale.parentPlotId} and ${subParcelsTable.subIndex} = 4`) : [];
      await this.lockPlayers(tx, playerId, center?.ownerId);

      const [row] = await tx
        .select()
        .from(subParcelsTable)
        .where(eq(subParcelsTable.id, subParcelId)).for("update");
      if (!row) return { subParcel: null as any, error: "Sub-parcel not found" };
      if (row.ownerId) return { subParcel: rowToSubParcel(row), error: "Sub-parcel already owned" };

      // Deduct FRONTIER from player
      const [playerRow] = await tx
        .select()
        .from(playersTable)
        .where(eq(playersTable.id, playerId));
      if (!playerRow) return { subParcel: null as any, error: "Player not found" };

      const playerAscend = fromMicroASCEND(playerRow.ascendBalanceMicro);
      if (playerAscend < row.purchasePriceAscend) {
        return { subParcel: null as any, error: `Insufficient ASCEND — need ${row.purchasePriceAscend}, have ${playerAscend.toFixed(2)}` };
      }

      const now = Date.now();
      const costMicro = toMicroASCEND(row.purchasePriceAscend);

      // 4-way revenue split:
      //   30% → protocol treasury
      //   20% → buyer's faction leader (AI player whose name = parcel.capturedFromFaction)
      //   30% → center sub-parcel (subIndex=4) owner as land tax
      //   20% → burned (not credited anywhere)
      const treasuryShareMicro = Math.floor(costMicro * 0.30);
      const factionShareMicro  = Math.floor(costMicro * 0.20);
      const landTaxMicro       = Math.floor(costMicro * 0.30);
      // remaining 20% is burned (costMicro - treasuryShareMicro - factionShareMicro - landTaxMicro)

      // Fetch parent macro-plot for faction info
      const [parcelRow] = await tx
        .select({ capturedFromFaction: parcelsTable.capturedFromFaction })
        .from(parcelsTable)
        .where(eq(parcelsTable.plotId, row.parentPlotId));
      const capturedFromFaction = parcelRow?.capturedFromFaction ?? null;

      // Look up faction leader (AI player matching the faction name)
      let factionLeaderId: string | null = null;
      if (capturedFromFaction) {
        const [factionRow] = await tx
          .select({ id: playersTable.id })
          .from(playersTable)
          .where(sql`lower(${playersTable.name}) = lower(${capturedFromFaction}) and ${playersTable.isAi} = true`)
          .limit(1);
        factionLeaderId = factionRow?.id ?? null;
      }

      // Look up center sub-parcel (subIndex=4) owner for land tax
      const [centerRow] = await tx
        .select({ ownerId: subParcelsTable.ownerId })
        .from(subParcelsTable)
        .where(sql`${subParcelsTable.parentPlotId} = ${row.parentPlotId} and ${subParcelsTable.subIndex} = 4`)
        .limit(1);
      const centerOwnerId = centerRow?.ownerId ?? null;

      const [updated] = await tx
        .update(subParcelsTable)
        .set({ ownerId: playerId, ownerType: "player", acquiredAt: now })
        .where(eq(subParcelsTable.id, subParcelId))
        .returning();
      await closeListings(tx, subParcelId);

      // Deduct full cost from buyer
      await tx
        .update(playersTable)
        .set({ ascendBalanceMicro: sql`${playersTable.ascendBalanceMicro} - ${costMicro}` })
        .where(eq(playersTable.id, playerId));

      // 30% → protocol treasury
      await this.recordTreasuryFee(treasuryShareMicro, playerId, "sub_parcel_purchase", tx);

      // 20% → faction leader (or treasury if none found)
      if (factionLeaderId) {
        await tx
          .update(playersTable)
          .set({ ascendBalanceMicro: sql`${playersTable.ascendBalanceMicro} + ${factionShareMicro}` })
          .where(eq(playersTable.id, factionLeaderId));
      } else {
        await this.recordTreasuryFee(factionShareMicro, playerId, "sub_parcel_purchase_no_faction", tx);
      }

      // 30% → center sub-parcel owner as land tax (skip/burn if no owner or buyer is center owner)
      if (centerOwnerId && centerOwnerId !== playerId) {
        await tx
          .update(playersTable)
          .set({ ascendBalanceMicro: sql`${playersTable.ascendBalanceMicro} + ${landTaxMicro}` })
          .where(eq(playersTable.id, centerOwnerId));
      }
      // remaining 20% is burned by omission

      return { subParcel: rowToSubParcel(updated) };
    });
  }

  async buildSubParcelImprovement(subParcelId: string, playerId: string, improvementType: ImprovementType): Promise<{ subParcel: SubParcel; error?: string }> {
    await this.initialize();
    return this.db.transaction(async (tx) => {
      await this.lockPlayers(tx, playerId);
      const [[spRow], [playerRow]] = await Promise.all([
        tx.select().from(subParcelsTable).where(eq(subParcelsTable.id, subParcelId)),
        tx.select().from(playersTable).where(eq(playersTable.id, playerId)),
      ]);
      if (!spRow) return { subParcel: null as any, error: "Sub-parcel not found" };
      if (!playerRow) return { subParcel: null as any, error: "Player not found" };
      if (spRow.ownerId !== playerId) return { subParcel: null as any, error: "You don't own this sub-parcel" };

      // Fetch parent plot biome for cost multiplier
      const [parcelRow] = await tx
        .select({ biome: parcelsTable.biome })
        .from(parcelsTable)
        .where(eq(parcelsTable.plotId, spRow.parentPlotId));
      const biome = (parcelRow?.biome ?? "plains") as BiomeType;
      const biomeMultiplier = getBiomeUpgradeMultiplier(biome, improvementType);

      const currentImprovements: Improvement[] = Array.isArray(spRow.improvements) ? (spRow.improvements as Improvement[]) : [];
      const existing = currentImprovements.find(i => i.type === improvementType);

      const isFacility = improvementType in FACILITY_INFO;
      const isDefense  = improvementType in DEFENSE_IMPROVEMENT_INFO;
      if (!isFacility && !isDefense) return { subParcel: null as any, error: "Invalid improvement type" };

      // Archetype gating — the assigned archetype determines buildable structures.
      if (!isImprovementAllowedForArchetype(spRow.archetype as SubParcelArchetype | null, improvementType)) {
        return { subParcel: null as any, error: `${improvementType} can't be built on a ${spRow.archetype} sub-parcel` };
      }

      const level = existing ? existing.level + 1 : 1;
      let playerUpdates: Partial<typeof playerRow> = {};

      if (isFacility) {
        const info = FACILITY_INFO[improvementType as FacilityType];
        if (existing && existing.level >= info.maxLevel) return { subParcel: null as any, error: "Facility already at max level" };
        if (info.prerequisite && !currentImprovements.find(i => i.type === info.prerequisite)) {
          return { subParcel: null as any, error: `Requires ${FACILITY_INFO[info.prerequisite!].name} first` };
        }
        const rawCost = SUB_PARCEL_FACILITY_COSTS[improvementType as FacilityType][level - 1];
        const cost = Math.ceil(rawCost * biomeMultiplier);
        const microCost = toMicroASCEND(cost);
        if (playerRow.ascendBalanceMicro < microCost) return { subParcel: null as any, error: `Insufficient ASCEND (need ${cost})` };
        playerUpdates = {
          ascendBalanceMicro:   playerRow.ascendBalanceMicro - microCost,
          totalAscendBurned: playerRow.totalAscendBurned + cost,
        };
      } else {
        const info = DEFENSE_IMPROVEMENT_INFO[improvementType as DefenseImprovementType];
        if (existing && existing.level >= info.maxLevel) return { subParcel: null as any, error: "Improvement already at max level" };
        const baseCost = { iron: SUB_PARCEL_DEFENSE_COSTS[improvementType as DefenseImprovementType].iron * level,
                           fuel: SUB_PARCEL_DEFENSE_COSTS[improvementType as DefenseImprovementType].fuel * level };
        const cost = { iron: Math.ceil(baseCost.iron * biomeMultiplier),
                       fuel: Math.ceil(baseCost.fuel * biomeMultiplier) };
        if (playerRow.iron < cost.iron || playerRow.fuel < cost.fuel) return { subParcel: null as any, error: "Insufficient resources" };
        playerUpdates = { iron: playerRow.iron - cost.iron, fuel: playerRow.fuel - cost.fuel };
      }

      const newImprovements = existing
        ? currentImprovements.map(i => i.type === improvementType ? { ...i, level } : i)
        : [...currentImprovements, { type: improvementType, level: 1 }];

      const [[updatedSp]] = await Promise.all([
        tx.update(subParcelsTable).set({ improvements: newImprovements }).where(eq(subParcelsTable.id, subParcelId)).returning(),
        tx.update(playersTable).set(playerUpdates).where(eq(playersTable.id, playerId)),
      ]);

      return { subParcel: rowToSubParcel(updatedSp) };
    });
  }

  // ── Sub-Parcel Archetype Assignment ──────────────────────────────────────────

  async assignSubParcelArchetype(
    subParcelId: string,
    playerId: string,
    archetype: SubParcelArchetype,
    archetypeLevel: number,
    energyAlignment?: EnergyAlignment
  ): Promise<{ subParcel: SubParcel; factionBonus: number; error?: string }> {
    await this.initialize();
    // Only what the game knows may be stored: an unknown value makes later builds on the sub-parcel fail.
    if (!assignArchetypeSchema.safeParse({ archetype, archetypeLevel, energyAlignment }).success) {
      return { subParcel: null as any, factionBonus: 0, error: "Unsupported archetype, level (1-3) or energy alignment" };
    }
    return this.db.transaction(async (tx) => {
      const [[spRow], [playerRow]] = await Promise.all([
        tx.select().from(subParcelsTable).where(eq(subParcelsTable.id, subParcelId)),
        tx.select().from(playersTable).where(eq(playersTable.id, playerId)),
      ]);
      if (!spRow) return { subParcel: null as any, factionBonus: 0, error: "Sub-parcel not found" };
      if (!playerRow) return { subParcel: null as any, factionBonus: 0, error: "Player not found" };

      // Load full grid for composition limit check
      const gridRows = await tx
        .select()
        .from(subParcelsTable)
        .where(eq(subParcelsTable.parentPlotId, spRow.parentPlotId));
      const grid = gridRows.map(rowToSubParcel);
      const sp   = rowToSubParcel(spRow);

      const err = canAssignArchetype(sp, grid, playerId, archetype, archetypeLevel, energyAlignment);
      if (err) return { subParcel: null as any, factionBonus: 0, error: err };

      const factionBonus = computeArchetypeFactionBonus(archetype, (playerRow as any).factionId ?? null);

      const [[updated]] = await Promise.all([
        tx.update(subParcelsTable)
          .set({
            archetype,
            archetypeLevel,
            energyAlignment: energyAlignment ?? null,
          })
          .where(eq(subParcelsTable.id, subParcelId))
          .returning(),
      ]);

      return { subParcel: rowToSubParcel(updated), factionBonus };
    });
  }

  // ── Sub-Parcel Battle & Listing Methods ─────────────────────────────────────

  /** Fetch a single sub-parcel by its UUID. */
  async getSubParcel(subParcelId: string): Promise<SubParcel | undefined> {
    await this.initialize();
    const [row] = await this.db.select().from(subParcelsTable).where(eq(subParcelsTable.id, subParcelId));
    return row ? rowToSubParcel(row) : undefined;
  }

  /** Return the biome string for a macro-plot (used by routes to fix "unknown" world events). */
  async getParcelBiomeByPlotId(plotId: number): Promise<string> {
    await this.initialize();
    const [row] = await this.db.select({ biome: parcelsTable.biome }).from(parcelsTable).where(eq(parcelsTable.plotId, plotId)).limit(1);
    return row?.biome ?? "plains";
  }

  /**
   * Resolve an attack on a single sub-parcel immediately (synchronous resolution,
   * no scheduled battle queue). Uses the same deterministic engine as plot battles.
   */
  async attackSubParcel(
    subParcelId: string,
    attackerId: string,
    params: {
      attackerParcelId: string;
      commanderId?: string;
      troops: number;
      iron: number;
      fuel: number;
      crystal: number;
    }
  ): Promise<{ outcome: "attacker_wins" | "defender_wins"; battleId: string; attackerPower: number; defenderPower: number; log: { phase: string; message: string }[]; warRecord?: import("@shared/subplotWar").SubplotWarRecord; error?: string }> {
    await this.initialize();
    return this.db.transaction(async (tx) => {
      await this.lockPlayers(tx, attackerId);

      const [spRow] = await tx.select().from(subParcelsTable).where(eq(subParcelsTable.id, subParcelId)).for("update");
      if (!spRow) return { outcome: "defender_wins", battleId: "", attackerPower: 0, defenderPower: 0, log: [], error: "Sub-parcel not found" };
      if (!spRow.ownerId) return { outcome: "defender_wins", battleId: "", attackerPower: 0, defenderPower: 0, log: [], error: "Sub-parcel is unowned — purchase it instead of attacking" };
      if (spRow.ownerId === attackerId) return { outcome: "defender_wins", battleId: "", attackerPower: 0, defenderPower: 0, log: [], error: "Cannot attack your own sub-parcel" };
      if (spRow.activeBattleId) return { outcome: "defender_wins", battleId: "", attackerPower: 0, defenderPower: 0, log: [], error: "Sub-parcel already has an active battle" };

      const [attackerRow] = await tx.select().from(playersTable).where(eq(playersTable.id, attackerId));
      if (!attackerRow) return { outcome: "defender_wins", battleId: "", attackerPower: 0, defenderPower: 0, log: [], error: "Attacker not found" };

      // Validate resources
      if (attackerRow.iron < params.iron) return { outcome: "defender_wins", battleId: "", attackerPower: 0, defenderPower: 0, log: [], error: "Insufficient iron" };
      if (attackerRow.fuel < params.fuel) return { outcome: "defender_wins", battleId: "", attackerPower: 0, defenderPower: 0, log: [], error: "Insufficient fuel" };
      if (attackerRow.crystal < params.crystal) return { outcome: "defender_wins", battleId: "", attackerPower: 0, defenderPower: 0, log: [], error: "Insufficient crystal" };

      // Validate & lock commander. A strike needs a Commander, exactly like a
      // territory attack; the client never offered one without, but the API did.
      const cmds: CommanderAvatar[] = Array.isArray(attackerRow.commanders) ? (attackerRow.commanders as CommanderAvatar[]) : [];
      const commanderIdx = params.commanderId ? cmds.findIndex(c => c.id === params.commanderId) : -1;
      // With no Officer at all, a named personal Commander may strike (no Officer bonus, nothing to lock).
      // A player who owns Officers must still name one, exactly as before.
      const strikePersonalRow = await this.personalCommanderRow(tx as unknown as DB, attackerId);
      const strikeAuthority = commandAuthority({
        isAI: false,
        officerCount: cmds.length,
        hasPersonalCommander: !!strikePersonalRow,
      });
      const strikeWithPersonalCommander = strikeAuthority.basedOnPersonalCommander && !params.commanderId;
      if (commanderIdx < 0 && !strikeWithPersonalCommander) {
        return { outcome: "defender_wins", battleId: "", attackerPower: 0, defenderPower: 0, log: [], error: cmds.length === 0 ? NO_COMMANDER_MESSAGE : "Choose an Officer to lead the strike" };
      }
      const cmd = commanderIdx >= 0 ? cmds[commanderIdx] : null;
      if (cmd && cmd.lockedUntil && Date.now() < cmd.lockedUntil) {
        return { outcome: "defender_wins", battleId: "", attackerPower: 0, defenderPower: 0, log: [], error: "Commander is locked (on cooldown)" };
      }
      // A strike led by the personal Commander takes the same deployment lock an Officer would.
      if (strikeWithPersonalCommander && strikePersonalRow?.lockedUntil && Date.now() < strikePersonalRow.lockedUntil) {
        return { outcome: "defender_wins", battleId: "", attackerPower: 0, defenderPower: 0, log: [], error: personalCommanderLockedMessage(strikePersonalRow.lockedUntil, Date.now()) };
      }
      const lead = cmd ? await leadFor(tx, attackerId, cmd, Date.now()) : null;
      if (lead?.problem) return { outcome: "defender_wins", battleId: "", attackerPower: 0, defenderPower: 0, log: [], error: lead.problem };
      const commanderBonus = cmd ? cmd.attackBonus + (lead?.total ?? 0) : 0;

      // Fetch parent plot biome
      const [parcelRow] = await tx.select({ biome: parcelsTable.biome }).from(parcelsTable).where(eq(parcelsTable.plotId, spRow.parentPlotId)).limit(1);
      const biome = parcelRow?.biome ?? "plains";

      // Same input builder as the read-only forecast (engine/battle/subParcelForecast).
      const { resolveBattle } = await import("../engine/battle/resolve.js");
      const { buildSubParcelBattleInput, subParcelDefenceImprovements } = await import("../engine/battle/subParcelForecast.js");
      const battleId = randomUUID();
      const now = Date.now();
      const input = buildSubParcelBattleInput({
        battleId,
        attackerId,
        defenderId: spRow.ownerId,
        parentPlotId: spRow.parentPlotId,
        plan: { troops: params.troops, iron: params.iron, fuel: params.fuel, crystal: params.crystal },
        commanderBonus,
        moraleActive: !!(attackerRow.moraleDebuffUntil && now < attackerRow.moraleDebuffUntil),
        biome,
        improvements: subParcelDefenceImprovements({ improvements: (spRow.improvements ?? []) as SubParcel["improvements"] }),
        randomSeed: now % 2147483647,
        garrison: await defenceFor(tx, { subParcelId, ownerId: spRow.ownerId }),
      });

      const result = resolveBattle(input);
      const attackerWins = result.outcome === "attacker_wins";

      // Deduct resources from attacker
      const newCommanders = (() => {
        const cmds: CommanderAvatar[] = Array.isArray(attackerRow.commanders) ? ([...attackerRow.commanders] as CommanderAvatar[]) : [];
        if (commanderIdx >= 0) {
          cmds[commanderIdx] = { ...cmds[commanderIdx], lockedUntil: now + (lead?.restMs || COMMANDER_LOCK_MS) };
        }
        return cmds;
      })();

      await tx.update(playersTable).set({
        iron:       attackerRow.iron    - params.iron,
        fuel:       attackerRow.fuel    - params.fuel,
        crystal:    attackerRow.crystal - params.crystal,
        commanders: newCommanders,
      }).where(eq(playersTable.id, attackerId));
      if (strikeWithPersonalCommander && strikePersonalRow) {
        await tx.update(personalCommandersTable).set({ lockedUntil: now + COMMANDER_LOCK_MS }).where(eq(personalCommandersTable.id, strikePersonalRow.id));
      }

      if (attackerWins) {
        // Transfer ownership
        await tx.update(subParcelsTable).set({
          ownerId:    attackerId,
          ownerType:  "player",
          acquiredAt: now,
          activeBattleId: null,
        }).where(eq(subParcelsTable.id, subParcelId));
        await closeListings(tx, subParcelId);
      }

      // Durable record for both sides, written in the same transaction as the outcome.
      const [parentRow] = await tx.select({ id: parcelsTable.id }).from(parcelsTable).where(eq(parcelsTable.plotId, spRow.parentPlotId)).limit(1);
      const [defenderRow] = await tx.select({ name: playersTable.name }).from(playersTable).where(eq(playersTable.id, spRow.ownerId)).limit(1);
      const { insertSubplotRecord } = await import("../war/subplotRecords.js");
      const warRecord = await insertSubplotRecord(tx as unknown as DB, {
        id: battleId, subParcelId, parentPlotId: spRow.parentPlotId, parentParcelId: parentRow?.id ?? "",
        subIndex: spRow.subIndex, attackerId, defenderId: spRow.ownerId,
        attackerName: attackerRow.name, defenderName: defenderRow?.name ?? "Unknown commander",
        outcome: result.outcome, ownershipChanged: attackerWins, ts: now,
      }, { attackerPower: result.attackerPower, defenderPower: result.defenderPower });

      await this.addEvent({
        type: "battle_resolved",
        playerId: attackerId,
        parcelId: parentRow?.id,
        battleId,
        description: attackerWins
          ? `${warRecord.attackerName} captured subplot ${spRow.subIndex + 1} of plot #${spRow.parentPlotId} from ${warRecord.defenderName}.`
          : `${warRecord.defenderName} held subplot ${spRow.subIndex + 1} of plot #${spRow.parentPlotId} against ${warRecord.attackerName}.`,
        timestamp: now,
      }, tx);

      return {
        outcome: result.outcome,
        battleId,
        attackerPower: result.attackerPower,
        defenderPower: result.defenderPower,
        log: result.log,
        warRecord,
      };
    });
  }

  // ── Terraforming ──────────────────────────────────────────────────────────────

  async terraformParcel(
    plotId: number,
    playerId: string,
    action: import("@shared/schema").TerraformAction["action"],
  ): Promise<{ parcel: LandParcel; error?: string }> {
    await this.initialize();

    const { TERRAFORM_COSTS, TERRAFORM_BIOME_MAP } = await import("@shared/schema");

    return this.db.transaction(async (tx) => {
      await this.lockPlayers(tx, playerId);
      const [[parcelRow], [playerRow]] = await Promise.all([
        tx.select().from(parcelsTable).where(eq(parcelsTable.plotId, plotId)).limit(1),
        tx.select().from(playersTable).where(eq(playersTable.id, playerId)).limit(1),
      ]);

      if (!parcelRow) return { parcel: null as any, error: "Plot not found" };
      if (!playerRow) return { parcel: null as any, error: "Player not found" };
      if (parcelRow.ownerId !== playerId) return { parcel: rowToParcel(parcelRow), error: "You do not own this plot" };

      const costAscend = TERRAFORM_COSTS[action.type] ?? 10;
      const playerAscend = fromMicroASCEND(playerRow.ascendBalanceMicro);
      if (playerAscend < costAscend) {
        return { parcel: rowToParcel(parcelRow), error: `Insufficient ASCEND — need ${costAscend}, have ${playerAscend.toFixed(2)}` };
      }

      const clamp = (v: number, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, v));

      let updates: Partial<typeof parcelRow> = {};
      let isVisualChange = false;

      switch (action.type) {
        case "convert_biome": {
          const mapped = TERRAFORM_BIOME_MAP[action.targetBiome] ?? action.targetBiome;
          if (mapped === parcelRow.biome) return { parcel: rowToParcel(parcelRow), error: "Plot already has that biome" };
          updates.biome     = mapped;
          updates.stability = clamp((parcelRow.stability ?? 100) - 5);
          isVisualChange    = true;
          break;
        }
        case "reduce_hazard":
          updates.hazardLevel = clamp((parcelRow.hazardLevel ?? 0) - action.amount);
          break;
        case "increase_stability":
          updates.stability = clamp((parcelRow.stability ?? 100) + action.amount);
          break;
        case "boost_resources":
          updates.yieldMultiplier = Number(((parcelRow.yieldMultiplier ?? 1) + action.amount).toFixed(4));
          break;
        case "corrupt_land":
          updates.hazardLevel = clamp((parcelRow.hazardLevel ?? 0) + action.amount);
          updates.stability   = clamp((parcelRow.stability   ?? 100) - action.amount);
          if (parcelRow.biome === "plains") { updates.biome = "volcanic"; isVisualChange = true; }
          break;
        default:
          return { parcel: rowToParcel(parcelRow), error: "Unknown terraform action" };
      }

      const now = Date.now();
      const prevTerraformLevel = (parcelRow as any).terraformLevel ?? 0;
      const prevMetadataVersion = (parcelRow as any).metadataVersion ?? 1;
      const prevVisualRevision = (parcelRow as any).visualStateRevision ?? 0;

      // Derive terraform status from hazard + stability after update.
      const newHazard    = (updates as any).hazardLevel  ?? (parcelRow as any).hazardLevel  ?? 0;
      const newStability = (updates as any).stability    ?? (parcelRow as any).stability    ?? 100;
      const newStatus: "none" | "active" | "degraded" =
        newHazard > 60 || newStability < 30 ? "degraded" : "active";

      // Attach terraform tracking fields to the same DB update.
      (updates as any).terraformStatus      = newStatus;
      (updates as any).terraformedAt        = now;
      (updates as any).terraformLevel       = prevTerraformLevel + 1;
      (updates as any).terraformType        = action.type;
      (updates as any).metadataVersion      = prevMetadataVersion + 1;
      (updates as any).visualStateRevision  = isVisualChange ? prevVisualRevision + 1 : prevVisualRevision;

      const costMicro = toMicroASCEND(costAscend);
      await Promise.all([
        tx.update(parcelsTable).set(updates).where(eq(parcelsTable.plotId, plotId)),
        tx.update(playersTable)
          .set({ ascendBalanceMicro: playerRow.ascendBalanceMicro - costMicro })
          .where(eq(playersTable.id, playerId)),
      ]);

      await this.addEvent({
        type:        "terraform",
        playerId,
        parcelId:    parcelRow.id,
        description: `Terraform action "${action.type}" applied to plot #${plotId} (level ${prevTerraformLevel + 1})`,
        timestamp:   now,
      }, tx);
      await this.bumpLastTs(now, tx);

      return { parcel: rowToParcel({ ...parcelRow, ...updates } as typeof parcelRow) };
    });
  }

  // ── Sub-Parcel Listings ──────────────────────────────────────────────────────

  async getOpenSubParcelListings(): Promise<SubParcelListing[]> {
    await this.initialize();
    // Only what can actually be bought: the seller still owns it and the price is valid.
    const found = await this.db.select({ listing: subParcelListingsTable, acquiredAt: subParcelsTable.acquiredAt }).from(subParcelListingsTable)
      .innerJoin(subParcelsTable, and(
        eq(subParcelsTable.id, subParcelListingsTable.subParcelId),
        eq(subParcelsTable.ownerId, subParcelListingsTable.sellerId),
      ))
      .where(eq(subParcelListingsTable.status, "open"));
    const rows = found.filter(f => listingStands(f.listing, f.acquiredAt)).map(f => f.listing);
    return rows.map(r => ({
      id:               r.id,
      subParcelId:      r.subParcelId,
      parentPlotId:     r.parentPlotId,
      subIndex:         r.subIndex,
      sellerId:         r.sellerId,
      sellerName:       r.sellerName,
      askPriceAscend: r.askPriceAscend,
      status:           r.status as SubParcelListing["status"],
      createdAt:        r.createdAt,
      buyerId:          r.buyerId ?? null,
      buyerName:        r.buyerName ?? null,
      soldAt:           r.soldAt ?? null,
    }));
  }

  async createSubParcelListing(sellerId: string, subParcelId: string, askPriceAscend: number): Promise<{ listing: SubParcelListing; error?: string }> {
    await this.initialize();
    if (!isSubParcelAskPrice(askPriceAscend)) return { listing: null as any, error: "Price must be a whole number from 1 to 100,000 ASCEND" };

    return this.db.transaction(async (tx) => {
      // The subplot row is the lock: two requests for one subplot cannot both find no open listing.
      const [spRow] = await tx.select().from(subParcelsTable).where(eq(subParcelsTable.id, subParcelId)).for("update");
      if (!spRow) return { listing: null as any, error: "Sub-parcel not found" };
      if (spRow.ownerId !== sellerId) return { listing: null as any, error: "You don't own this sub-parcel" };

      // Only a listing that could still be bought blocks a new one.
      const open = await tx.select({ askPriceAscend: subParcelListingsTable.askPriceAscend, createdAt: subParcelListingsTable.createdAt }).from(subParcelListingsTable).where(and(
        eq(subParcelListingsTable.subParcelId, subParcelId),
        eq(subParcelListingsTable.sellerId, sellerId),
        eq(subParcelListingsTable.status, "open"),
      ));
      if (open.some(l => listingStands(l, spRow.acquiredAt))) return { listing: null as any, error: "Sub-parcel is already listed for sale" };

      const [sellerRow] = await tx.select({ name: playersTable.name }).from(playersTable).where(eq(playersTable.id, sellerId));
      if (!sellerRow) return { listing: null as any, error: "Seller not found" };

      const now = Date.now();
      const [inserted] = await tx.insert(subParcelListingsTable).values({
        id:               randomUUID(),
        subParcelId,
        parentPlotId:     spRow.parentPlotId,
        subIndex:         spRow.subIndex,
        sellerId,
        sellerName:       sellerRow.name,
        askPriceAscend,
        status:           "open",
        createdAt:        now,
      }).returning();

      return {
        listing: {
          id: inserted.id, subParcelId: inserted.subParcelId,
          parentPlotId: inserted.parentPlotId, subIndex: inserted.subIndex,
          sellerId: inserted.sellerId, sellerName: inserted.sellerName,
          askPriceAscend: inserted.askPriceAscend,
          status: inserted.status as SubParcelListing["status"],
          createdAt: inserted.createdAt,
          buyerId: null, buyerName: null, soldAt: null,
        },
      };
    });
  }

  async cancelSubParcelListing(sellerId: string, listingId: string): Promise<{ error?: string }> {
    await this.initialize();
    const [row] = await this.db.select().from(subParcelListingsTable).where(eq(subParcelListingsTable.id, listingId));
    if (!row) return { error: "Listing not found" };
    if (row.sellerId !== sellerId) return { error: "Not your listing" };
    if (row.status !== "open") return { error: "Listing is not open" };
    // Conditional, so a sale that lands between the read and this write stays a sale.
    const cancelled = await this.db.update(subParcelListingsTable).set({ status: "cancelled" })
      .where(and(eq(subParcelListingsTable.id, listingId), eq(subParcelListingsTable.status, "open")))
      .returning({ id: subParcelListingsTable.id });
    return cancelled.length ? {} : { error: "Listing is not open" };
  }

  async buySubParcelListing(buyerId: string, listingId: string): Promise<{ listing: SubParcelListing; error?: string }> {
    await this.initialize();
    return this.db.transaction(async (tx) => {
      const [listing] = await tx.select().from(subParcelListingsTable).where(eq(subParcelListingsTable.id, listingId)).for("update");
      if (!listing) return { listing: null as any, error: "Listing not found" };
      if (listing.status !== "open") return { listing: null as any, error: "Listing is no longer available" };
      if (listing.sellerId === buyerId) return { listing: null as any, error: "Cannot buy your own listing" };
      if (!isSubParcelAskPrice(listing.askPriceAscend)) return { listing: null as any, error: "This listing has an invalid price and cannot be bought" };

      await this.lockPlayers(tx, buyerId, listing.sellerId);
      const [[buyerRow], [spRow], [sellerRow]] = await Promise.all([
        tx.select().from(playersTable).where(eq(playersTable.id, buyerId)),
        tx.select().from(subParcelsTable).where(eq(subParcelsTable.id, listing.subParcelId)),
        tx.select().from(playersTable).where(eq(playersTable.id, listing.sellerId)),
      ]);

      if (!buyerRow) return { listing: null as any, error: "Buyer not found" };
      if (!spRow || spRow.ownerId !== listing.sellerId || !listingStands(listing, spRow.acquiredAt)) return { listing: null as any, error: "Sub-parcel ownership changed — listing invalid" };

      const costMicro = toMicroASCEND(listing.askPriceAscend);
      if (buyerRow.ascendBalanceMicro < costMicro) return { listing: null as any, error: `Insufficient ASCEND — need ${listing.askPriceAscend}` };

      const now = Date.now();
      const buyerName = buyerRow.name;

      // Claim the subplot first, only if the seller still holds it. Nothing has been written when this refuses.
      const claimed = await tx.update(subParcelsTable).set({ ownerId: buyerId, ownerType: "player", acquiredAt: now })
        .where(and(
          eq(subParcelsTable.id, listing.subParcelId), eq(subParcelsTable.ownerId, listing.sellerId),
          sql`coalesce(${subParcelsTable.acquiredAt}, 0) <= ${listing.createdAt}`,
        ))
        .returning({ id: subParcelsTable.id });
      if (!claimed.length) return { listing: null as any, error: "Sub-parcel ownership changed — listing invalid" };

      await closeListings(tx, listing.subParcelId);

      // Transfer ASCEND buyer → seller
      await Promise.all([
        tx.update(playersTable).set({ ascendBalanceMicro: sql`${playersTable.ascendBalanceMicro} - ${costMicro}` }).where(eq(playersTable.id, buyerId)),
        tx.update(playersTable).set({ ascendBalanceMicro: sql`${playersTable.ascendBalanceMicro} + ${costMicro}` }).where(eq(playersTable.id, listing.sellerId)),
        // Mark listing sold
        tx.update(subParcelListingsTable).set({ status: "sold", buyerId, buyerName, soldAt: now }).where(eq(subParcelListingsTable.id, listingId)),
      ]);

      return {
        listing: {
          id: listing.id, subParcelId: listing.subParcelId,
          parentPlotId: listing.parentPlotId, subIndex: listing.subIndex,
          sellerId: listing.sellerId, sellerName: listing.sellerName,
          askPriceAscend: listing.askPriceAscend,
          status: "sold" as SubParcelListing["status"],
          createdAt: listing.createdAt,
          buyerId, buyerName, soldAt: now,
        },
      };
    });
  }

  // ── Treasury Methods ────────────────────────────────────────────────────────

  async recordTreasuryFee(
    amountMicro: number, fromPlayerId: string | null, eventType: string,
    runner: DB | Parameters<Parameters<DB["transaction"]>[0]>[0] = this.db,
  ): Promise<void> {
    await this.initialize();
    await runner.insert(treasuryLedgerTable).values({
      id:           randomUUID(),
      eventType,
      amountMicro,
      fromPlayerId: fromPlayerId ?? undefined,
      settled:      false,
      createdAt:    Date.now(),
    });
  }

  async getTreasuryBalance(): Promise<{ unsettledMicro: number; totalMicro: number }> {
    await this.initialize();
    const [unsettledRow] = await this.db
      .select({ total: sum(treasuryLedgerTable.amountMicro) })
      .from(treasuryLedgerTable)
      .where(eq(treasuryLedgerTable.settled, false));
    const [totalRow] = await this.db
      .select({ total: sum(treasuryLedgerTable.amountMicro) })
      .from(treasuryLedgerTable);
    return {
      unsettledMicro: Number(unsettledRow?.total ?? 0),
      totalMicro:     Number(totalRow?.total ?? 0),
    };
  }

  async getUnsettledTreasuryRows(): Promise<{ id: string; amountMicro: number }[]> {
    await this.initialize();
    return this.db
      .select({ id: treasuryLedgerTable.id, amountMicro: treasuryLedgerTable.amountMicro })
      .from(treasuryLedgerTable)
      .where(eq(treasuryLedgerTable.settled, false));
  }

  async markTreasurySettled(ids: string[], txId: string): Promise<void> {
    await this.initialize();
    if (ids.length === 0) return;
    for (const id of ids) {
      await this.db
        .update(treasuryLedgerTable)
        .set({ settled: true, settleTxId: txId })
        .where(eq(treasuryLedgerTable.id, id));
    }
  }

  // ── Season Methods ─────────────────────────────────────────────────────────

  async getCurrentSeason(): Promise<Season | null> {
    await this.initialize();
    const [row] = await this.db
      .select()
      .from(seasonsTable)
      .where(eq(seasonsTable.status, "active"))
      .orderBy(desc(seasonsTable.number))
      .limit(1);
    if (!row) return null;
    return {
      id:             row.id,
      number:         row.number,
      name:           row.name,
      startedAt:      Number(row.startedAt),
      endsAt:         Number(row.endsAt),
      status:         row.status as Season["status"],
      winnerId:       row.winnerId ?? null,
      totalPlotsAtEnd: row.totalPlotsAtEnd ?? null,
      rewardPool:     row.rewardPool,
    };
  }

  async startSeason(name: string, daysLen = 90): Promise<Season> {
    await this.initialize();

    // Ensure no active season
    const existing = await this.getCurrentSeason();
    if (existing) throw new Error("A season is already active");

    // Determine next season number
    const [lastRow] = await this.db
      .select({ number: seasonsTable.number })
      .from(seasonsTable)
      .orderBy(desc(seasonsTable.number))
      .limit(1);
    const number = (lastRow?.number ?? 0) + 1;

    const now = Date.now();
    const endsAt = now + daysLen * 24 * 60 * 60 * 1000;

    const [row] = await this.db
      .insert(seasonsTable)
      .values({ id: randomUUID(), number, name, startedAt: now, endsAt, status: "active", rewardPool: 0, leaderboardSnapshot: [] })
      .returning();

    return {
      id: row.id, number: row.number, name: row.name,
      startedAt: Number(row.startedAt), endsAt: Number(row.endsAt),
      status: "active", winnerId: null, totalPlotsAtEnd: null, rewardPool: row.rewardPool,
    };
  }

  async settleCurrentSeason(): Promise<Season | null> {
    await this.initialize();
    const current = await this.getCurrentSeason();
    if (!current) return null;

    const allPlayersFull = await this.db.select().from(playersTable);
    const allParcelsFull = await this.db.select().from(parcelsTable);
    const leaderboard = computeLeaderboard(allPlayersFull, allParcelsFull);
    const claimedPlots = allParcelsFull.filter(p => p.ownerId).length;
    const winnerId = leaderboard[0]?.playerId ?? null;

    const [row] = await this.db
      .update(seasonsTable)
      .set({
        status: "complete",
        winnerId,
        totalPlotsAtEnd: claimedPlots,
        leaderboardSnapshot: leaderboard.slice(0, 10) as object[],
      })
      .where(eq(seasonsTable.id, current.id))
      .returning();

    return {
      id: row.id, number: row.number, name: row.name,
      startedAt: Number(row.startedAt), endsAt: Number(row.endsAt),
      status: "complete", winnerId: row.winnerId ?? null,
      totalPlotsAtEnd: row.totalPlotsAtEnd ?? null, rewardPool: row.rewardPool,
    };
  }

  async getSeasonHistory(): Promise<Season[]> {
    await this.initialize();
    const rows = await this.db
      .select()
      .from(seasonsTable)
      .orderBy(seasonsTable.number);
    return rows.map(row => ({
      id: row.id, number: row.number, name: row.name,
      startedAt: Number(row.startedAt), endsAt: Number(row.endsAt),
      status: row.status as Season["status"],
      winnerId: row.winnerId ?? null, totalPlotsAtEnd: row.totalPlotsAtEnd ?? null, rewardPool: row.rewardPool,
    }));
  }

  // ── Prediction Markets ─────────────────────────────────────────────────────

  private rowToMarket(row: typeof predictionMarketsTable.$inferSelect): PredictionMarket {
    return {
      id: row.id,
      title: row.title,
      description: row.description,
      category: row.category as PredictionMarket["category"],
      resolutionCriteria: row.resolutionCriteria,
      outcomeALabel: row.outcomeALabel,
      outcomeBLabel: row.outcomeBLabel,
      tokenPoolA: row.tokenPoolA,
      tokenPoolB: row.tokenPoolB,
      status: row.status as PredictionMarket["status"],
      resolvesAt: Number(row.resolvesAt),
      resolvedAt: row.resolvedAt ? Number(row.resolvedAt) : null,
      winningOutcome: (row.winningOutcome as MarketOutcome) ?? null,
      createdBy: row.createdBy,
      relatedEventId: row.relatedEventId ?? null,
      createdAt: Number(row.createdAt),
      resolutionSource: (row.resolutionSource as ResolutionSource | null) ?? null,
      resolutionCutoffTs: row.resolutionCutoffTs != null ? Number(row.resolutionCutoffTs) : null,
      resolvedInputs: (row.resolvedInputs as Record<string, unknown> | null) ?? null,
      resolutionHash: row.resolutionHash ?? null,
    };
  }

  private rowToPosition(row: typeof marketPositionsTable.$inferSelect): MarketPosition {
    return {
      id: row.id,
      marketId: row.marketId,
      playerId: row.playerId,
      outcome: row.outcome as MarketOutcome,
      amountWagered: row.amountWagered,
      claimed: row.claimed,
      createdAt: Number(row.createdAt),
    };
  }

  async getOpenMarkets(): Promise<PredictionMarket[]> {
    await this.initialize();
    const rows = await this.db
      .select()
      .from(predictionMarketsTable)
      .where(eq(predictionMarketsTable.status, "open"))
      .orderBy(desc(predictionMarketsTable.resolvesAt));
    return rows.map(r => this.rowToMarket(r));
  }

  async getAllMarkets(limit = 50): Promise<PredictionMarket[]> {
    await this.initialize();
    const rows = await this.db
      .select()
      .from(predictionMarketsTable)
      .orderBy(desc(predictionMarketsTable.createdAt))
      .limit(limit);
    return rows.map(r => this.rowToMarket(r));
  }

  async getMarket(id: string): Promise<PredictionMarket | undefined> {
    await this.initialize();
    const [row] = await this.db
      .select()
      .from(predictionMarketsTable)
      .where(eq(predictionMarketsTable.id, id));
    return row ? this.rowToMarket(row) : undefined;
  }

  async createMarket(action: CreateMarketAction, createdBy = "admin"): Promise<PredictionMarket> {
    await this.initialize();
    const now = Date.now();
    const [row] = await this.db
      .insert(predictionMarketsTable)
      .values({
        id: randomUUID(),
        title: action.title,
        description: action.description,
        category: action.category,
        resolutionCriteria: action.resolutionCriteria,
        outcomeALabel: action.outcomeALabel ?? "Yes",
        outcomeBLabel: action.outcomeBLabel ?? "No",
        tokenPoolA: 0,
        tokenPoolB: 0,
        status: "open",
        resolvesAt: action.resolvesAt,
        relatedEventId: action.relatedEventId ?? null,
        createdBy,
        createdAt: now,
        // Provably-fair: source is recorded at creation and never changes.
        resolutionSource: action.resolutionSource,
        resolutionCutoffTs: action.resolutionCutoffTs,
      })
      .returning();
    return this.rowToMarket(row);
  }

  async placeBet(
    marketId: string,
    playerId: string,
    outcome: MarketOutcome,
    amount: number,
  ): Promise<{ position: MarketPosition; market: PredictionMarket } | { error: string }> {
    await this.initialize();

    // Everything runs in ONE transaction. Previously this ran bare statements
    // with no txn: the balance debit was a read-then-write (`ascend:
    // playerRow.ascend - amount`) and so was the pool credit — two concurrent
    // bets (same player racing themselves, or two players on the same
    // market/outcome) could both read the same starting value and one
    // update's result got clobbered by the other (a lost update), so a
    // player could place two bets while only ever being charged for one, and
    // a market's pool total could drift out of sync with the sum of its
    // positions. Mirrors claimWinnings/fillTradeOrder/grantWelcomeBonus:
    // FOR UPDATE locks taken BEFORE any mutation (so the checks below are
    // authoritative), then conditional relative updates as a belt to the lock.
    return await this.db.transaction(async (tx) => {
      const [marketRow] = await tx
        .select({
          status:             predictionMarketsTable.status,
          resolvesAt:         predictionMarketsTable.resolvesAt,
          resolutionCutoffTs: predictionMarketsTable.resolutionCutoffTs,
        })
        .from(predictionMarketsTable)
        .where(eq(predictionMarketsTable.id, marketId))
        .for("update");
      if (!marketRow) return { error: "Market not found" };
      if (marketRow.status !== "open") return { error: "Market is not open for betting" };
      if (Number(marketRow.resolvesAt) <= Date.now()) return { error: "Market has expired" };
      // Provably-fair: staking MUST close at the resolution cutoff (before the resolving
      // fact is knowable), so no one can bet on a known/derivable outcome. Without this,
      // a player could stake in the window after a battle resolves but before the
      // automated resolver fires — the exact front-running hole the design forbids.
      if (marketRow.resolutionCutoffTs != null && Date.now() >= Number(marketRow.resolutionCutoffTs)) {
        return { error: "Staking is closed (resolution cutoff passed)" };
      }

      const [playerRow] = await tx
        .select({ id: playersTable.id, ascend: playersTable.ascend, isAi: playersTable.isAi })
        .from(playersTable)
        .where(eq(playersTable.id, playerId))
        .for("update");
      if (!playerRow) return { error: "Player not found" };
      if (playerRow.isAi) return { error: "AI players cannot place bets" };
      if (playerRow.ascend < amount) return { error: "Insufficient ASCEND balance" };

      // Both rows are locked and freshly validated above, so this can't lose
      // an update or under-draw — the `gte` re-check is defensive (belt to
      // the lock), matching the conditional-update idiom used elsewhere.
      const [debited] = await tx
        .update(playersTable)
        .set({ ascend: sql`${playersTable.ascend} - ${amount}` })
        .where(and(eq(playersTable.id, playerId), gte(playersTable.ascend, amount)))
        .returning({ id: playersTable.id });
      if (!debited) return { error: "Insufficient ASCEND balance" };

      const poolField = outcome === "a"
        ? { tokenPoolA: sql`${predictionMarketsTable.tokenPoolA} + ${amount}` }
        : { tokenPoolB: sql`${predictionMarketsTable.tokenPoolB} + ${amount}` };
      const [updatedMarket] = await tx
        .update(predictionMarketsTable)
        .set(poolField)
        .where(and(eq(predictionMarketsTable.id, marketId), eq(predictionMarketsTable.status, "open")))
        .returning();
      if (!updatedMarket) return { error: "Market is not open for betting" };

      const [posRow] = await tx
        .insert(marketPositionsTable)
        .values({
          id: randomUUID(),
          marketId,
          playerId,
          outcome,
          amountWagered: amount,
          claimed: false,
          createdAt: Date.now(),
        })
        .returning();

      return { position: this.rowToPosition(posRow), market: this.rowToMarket(updatedMarket) };
    });
  }

  async claimWinnings(marketId: string, playerId: string): Promise<{ payout: number } | { error: string }> {
    await this.initialize();

    // Everything runs in ONE transaction. Previously this method ran bare
    // statements with no txn: the unclaimed-positions read had no lock, the
    // mark-claimed UPDATE keyed only on id (no `claimed=false`, no rowCount),
    // and the credit was a read-then-write — so two concurrent claims both
    // saw the positions unclaimed and both paid out (double payout / lost
    // update). Mirrors the openLootBox + fillTradeOrder guard.
    let result: { payout: number } | { error: string } = { error: "No unclaimed winning positions" };
    await this.db.transaction(async (tx) => {
      const [marketRow] = await tx
        .select({
          status: predictionMarketsTable.status,
          winningOutcome: predictionMarketsTable.winningOutcome,
          tokenPoolA: predictionMarketsTable.tokenPoolA,
          tokenPoolB: predictionMarketsTable.tokenPoolB,
        })
        .from(predictionMarketsTable)
        .where(eq(predictionMarketsTable.id, marketId));
      if (!marketRow) { result = { error: "Market not found" }; return; }
      if (marketRow.status !== "resolved") { result = { error: "Market not yet resolved" }; return; }
      if (!marketRow.winningOutcome) { result = { error: "No winning outcome set" }; return; }

      // Lock the player's unclaimed winning positions. FOR UPDATE serializes
      // concurrent claims: a second claim blocks here, then re-reads 0 unclaimed
      // rows after the first commits and bails — so the payout credits once.
      const positions = await tx
        .select({ id: marketPositionsTable.id, amountWagered: marketPositionsTable.amountWagered })
        .from(marketPositionsTable)
        .where(
          and(
            eq(marketPositionsTable.marketId, marketId),
            eq(marketPositionsTable.playerId, playerId),
            eq(marketPositionsTable.outcome, marketRow.winningOutcome),
            eq(marketPositionsTable.claimed, false),
          )
        )
        .for("update");
      if (positions.length === 0) { result = { error: "No unclaimed winning positions" }; return; }

      // Sum of player's winning wagers
      const playerWagered = positions.reduce((s, p) => s + p.amountWagered, 0);

      // Total winning side pool
      const totalWinningPool = marketRow.winningOutcome === "a" ? marketRow.tokenPoolA : marketRow.tokenPoolB;
      const totalLosingPool = marketRow.winningOutcome === "a" ? marketRow.tokenPoolB : marketRow.tokenPoolA;

      if (totalWinningPool === 0) { result = { error: "Winning pool is empty" }; return; }

      const totalPool = totalWinningPool + totalLosingPool;
      const feeAmount = totalPool * MARKET_FEE_RATE;
      const distributablePool = totalPool - feeAmount;

      const payout = Math.floor((playerWagered / totalWinningPool) * distributablePool);

      // Claim the positions with a conditional UPDATE (belt to the FOR UPDATE
      // lock): only rows still `claimed=false` flip. If a concurrent claim
      // already took any, the count won't match and we bail BEFORE crediting —
      // so a payout is impossible on a double-claim.
      const posIds = positions.map((p) => p.id);
      const marked = await tx
        .update(marketPositionsTable)
        .set({ claimed: true })
        .where(and(inArray(marketPositionsTable.id, posIds), eq(marketPositionsTable.claimed, false)))
        .returning();
      if (marked.length !== positions.length) { result = { error: "Positions already claimed" }; return; }

      // Credit player with a RELATIVE update (not read-then-write, so
      // concurrent credits can't lose an update).
      await tx
        .update(playersTable)
        .set({ ascend: sql`${playersTable.ascend} + ${payout}` })
        .where(eq(playersTable.id, playerId));

      // Record fee to treasury
      if (feeAmount > 0) {
        const playerShare = (playerWagered / totalWinningPool) * feeAmount;
        await tx.insert(treasuryLedgerTable).values({
          id: randomUUID(),
          eventType: "prediction_market_fee",
          amountMicro: Math.floor(playerShare * 1_000_000),
          fromPlayerId: playerId,
          settled: false,
          createdAt: Date.now(),
        });
      }

      result = { payout };
    });

    return result;
  }

  // ── Provably-fair resolution ────────────────────────────────────────────────
  // There is NO admin-chosen-outcome path. Outcomes are DERIVED from deterministic
  // public facts by code anyone can re-run; the dev has no hand on the lever.

  /** Read the on-chain / deterministic fact a market resolves from. */
  private async computeOutcome(
    source: ResolutionSource,
  ): Promise<{ outcome: MarketOutcome; inputs: Record<string, unknown> } | { error: string }> {
    switch (source.type) {
      case "battle_outcome": {
        const battle = await this.getBattle(source.battleId);
        if (!battle) return { error: "Battle not found" };
        if (battle.status !== "resolved" || !battle.outcome) return { error: "Battle not yet resolved" };
        const fact: ResolutionFact = { attackerWon: battle.outcome === "attacker_wins" };
        // Record the seed so anyone can replay the deterministic battle and confirm.
        const inputs = {
          battleId: battle.id,
          seed: hashSeed(battle.id, battle.startTs),
          outcome: battle.outcome,
          attackerWon: (fact as { attackerWon: boolean }).attackerWon,
        };
        return { outcome: deriveOutcome(source, fact), inputs };
      }
      case "ownership_at_turn": {
        const [parcelRow] = await this.db
          .select({ ownerId: parcelsTable.ownerId })
          .from(parcelsTable)
          .where(eq(parcelsTable.plotId, source.plotId));
        const owner = parcelRow?.ownerId ?? null;
        const fact: ResolutionFact = { owner };
        return { outcome: deriveOutcome(source, fact), inputs: { plotId: source.plotId, owner, turn: source.turn } };
      }
      case "burn_threshold": {
        const [agg] = await this.db
          .select({ total: sum(playersTable.totalAscendBurned) })
          .from(playersTable);
        const burned = Number(agg?.total ?? 0);
        const fact: ResolutionFact = { burned };
        return { outcome: deriveOutcome(source, fact), inputs: { burned, amount: source.amount, byTurn: source.byTurn } };
      }
      case "territory_count": {
        const [agg] = await this.db
          .select({ c: sql<number>`count(*)::int` })
          .from(parcelsTable)
          .where(eq(parcelsTable.ownerId, source.ownerId));
        const count = Number(agg?.c ?? 0);
        const fact: ResolutionFact = { count };
        return { outcome: deriveOutcome(source, fact), inputs: { ownerId: source.ownerId, count, threshold: source.threshold, turn: source.turn } };
      }
      default: {
        const _never: never = source;
        return { error: `Unknown resolution source: ${JSON.stringify(_never)}` };
      }
    }
  }

  /** Markets that have a source and whose staking cutoff has passed (candidates to resolve). */
  async getResolvableMarkets(): Promise<PredictionMarket[]> {
    await this.initialize();
    const now = Date.now();
    const rows = await this.db
      .select()
      .from(predictionMarketsTable)
      .where(
        and(
          sql`${predictionMarketsTable.resolutionSource} IS NOT NULL`,
          sql`${predictionMarketsTable.resolutionCutoffTs} IS NOT NULL`,
          lt(predictionMarketsTable.resolutionCutoffTs, now),
          sql`${predictionMarketsTable.status} IN ('open', 'closed')`,
        ),
      );
    return rows.map((r) => this.rowToMarket(r));
  }

  /**
   * Resolve a market by DERIVING its outcome from the declared source. No winning
   * outcome is accepted from any caller. Records the exact inputs + a sha256 hash so
   * anyone can re-run the computation and verify. Payouts stay pull-based (claimWinnings).
   */
  async resolveMarketTrustlessly(marketId: string): Promise<PredictionMarket | { error: string }> {
    await this.initialize();

    const [marketRow] = await this.db
      .select()
      .from(predictionMarketsTable)
      .where(eq(predictionMarketsTable.id, marketId));
    if (!marketRow) return { error: "Market not found" };
    if (marketRow.status === "resolved") return { error: "Market already resolved" };
    if (marketRow.status === "cancelled") return { error: "Market is cancelled" };
    const source = marketRow.resolutionSource as ResolutionSource | null;
    if (!source) return { error: "Market has no resolution source (legacy market)" };

    const now = Date.now();
    const cutoffTs = marketRow.resolutionCutoffTs != null ? Number(marketRow.resolutionCutoffTs) : Number(marketRow.resolvesAt);

    // Gate on knowability (cheap, no chain read) before computing.
    let battleResolved: boolean | undefined;
    if (source.type === "battle_outcome") {
      const battle = await this.getBattle(source.battleId);
      battleResolved = battle?.status === "resolved" && !!battle.outcome;
    }
    const [meta] = await this.db.select({ currentTurn: gameMeta.currentTurn }).from(gameMeta).where(eq(gameMeta.id, 1));
    const currentTurn = meta?.currentTurn ?? 1;
    if (!isResolvable(source, { now, cutoffTs, currentTurn, battleResolved })) {
      return { error: "Not yet resolvable" };
    }

    const computed = await this.computeOutcome(source);
    if ("error" in computed) return computed;
    const { outcome, inputs } = computed;
    const resolutionHash = hashResolution(source, inputs, outcome);

    const [updated] = await this.db
      .update(predictionMarketsTable)
      .set({
        status: "resolved",
        winningOutcome: outcome,
        resolvedAt: now,
        resolvedInputs: inputs,
        resolutionHash,
      })
      .where(eq(predictionMarketsTable.id, marketId))
      .returning();

    return this.rowToMarket(updated);
  }

  /** Automated resolver — resolves every market whose condition is met. No human in the loop. */
  async resolveReadyMarkets(): Promise<void> {
    let candidates: PredictionMarket[];
    try {
      candidates = await this.getResolvableMarkets();
    } catch (err: unknown) {
      const pgErr = err as { code?: string };
      if (pgErr?.code === "42P01") return; // table not yet created in this env — skip
      throw err;
    }
    for (const m of candidates) {
      const result = await this.resolveMarketTrustlessly(m.id);
      // "Not yet resolvable" simply means the fact isn't knowable yet; leave it pending.
      if (result && "error" in result && result.error !== "Not yet resolvable") {
        console.warn(`[markets] resolveReadyMarkets ${m.id}: ${result.error}`);
      }
    }
  }

  async getPlayerPositions(playerId: string): Promise<(MarketPosition & { market: PredictionMarket })[]> {
    await this.initialize();
    const positions = await this.db
      .select()
      .from(marketPositionsTable)
      .where(eq(marketPositionsTable.playerId, playerId))
      .orderBy(desc(marketPositionsTable.createdAt));

    const result: (MarketPosition & { market: PredictionMarket })[] = [];
    for (const pos of positions) {
      const [marketRow] = await this.db
        .select()
        .from(predictionMarketsTable)
        .where(eq(predictionMarketsTable.id, pos.marketId));
      if (marketRow) {
        result.push({ ...this.rowToPosition(pos), market: this.rowToMarket(marketRow) });
      }
    }
    return result;
  }

  async resolveExpiredMarkets(): Promise<void> {
    // Close markets past their deadline but not yet resolved
    // (admin must manually pick winner via /api/admin/markets/:id/resolve)
    const now = Date.now();
    try {
      await this.db
        .update(predictionMarketsTable)
        .set({ status: "closed" })
        .where(
          and(
            eq(predictionMarketsTable.status, "open"),
            lt(predictionMarketsTable.resolvesAt, now),
          )
        );
    } catch (err: unknown) {
      const pgErr = err as { code?: string };
      if (pgErr?.code === "42P01") {
        // Table doesn't exist yet (schema not yet pushed to this environment) — skip silently
        return;
      }
      throw err;
    }
  }
}
