/**
 * server/db-schema.ts
 *
 * Drizzle ORM table definitions for Frontier-AI.
 * All business-logic types live in shared/schema.ts; this file only
 * concerns itself with SQL structure and indexes.
 */

import {
  pgTable,
  varchar,
  integer,
  real,
  doublePrecision,
  bigint,
  numeric,
  boolean,
  jsonb,
  text,
  index,
  unique,
  check,
  smallint,
  bigserial,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import type { ResolutionSource } from "@shared/schema";

// ─── plot_nfts ─────────────────────────────────────────────────────────────
// Tracks on-chain Algorand ASA (NFT) minting state per plot.
// asset_id is NULL until the plot NFT is minted; minted_to_address is the
// Algorand wallet that holds the NFT.  This table is append-light: one row
// per plot, upserted at purchase time and updated when minting succeeds.
export const plotNfts = pgTable("plot_nfts", {
  plotId:          integer("plot_id").primaryKey(),
  assetId:         bigint("asset_id", { mode: "number" }),          // NULL until minted on-chain
  mintedToAddress: text("minted_to_address"),                        // Algorand wallet address
  mintedAt:        bigint("minted_at", { mode: "number" }),          // Unix ms timestamp of mint
});

// ─── mint_idempotency ──────────────────────────────────────────────────────────
// Prevents double-minting when a player clicks "purchase" twice in rapid succession.
// Key format: "mint:{playerId}:{plotId}"
// Status lifecycle: pending → confirmed | failed
// Routes MUST check for an existing "pending" or "confirmed" row before submitting
// a new on-chain transaction.

export const mintIdempotency = pgTable("mint_idempotency", {
  key:       text("key").primaryKey(),                                   // "mint:{playerId}:{plotId}"
  status:    varchar("status", { length: 10 }).notNull().default("pending"), // pending|confirmed|failed
  assetId:   bigint("asset_id",  { mode: "number" }),                    // filled on confirmed
  txId:      text("tx_id"),                                              // on-chain txId on confirmed
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
});

// ─── commander_nfts ───────────────────────────────────────────────────────────
// Tracks on-chain Algorand ASA (NFT) minting state per Commander avatar.
// commanderId is the UUID assigned at avatar creation time.
// asset_id is NULL until the Commander NFT is minted on-chain.
// algo_payment_tx_id stores the buyer's ALGO payment txn for audit trail.

export const commanderNfts = pgTable("commander_nfts", {
  commanderId:       varchar("commander_id", { length: 36 }).primaryKey(),
  assetId:           bigint("asset_id", { mode: "number" }),          // NULL until minted on-chain
  mintedToAddress:   text("minted_to_address"),                        // Algorand wallet address
  mintedAt:          bigint("minted_at", { mode: "number" }),          // Unix ms timestamp of mint
  algoPaymentTxId:   text("algo_payment_tx_id"),                       // buyer's ALGO payment txn
});

// ─── commander_mint_idempotency ───────────────────────────────────────────────
// Prevents double-minting on rapid re-submits.
// Key format: "cmdr:mint:{playerId}:{commanderId}"
// Status lifecycle: pending → confirmed | failed

export const commanderMintIdempotency = pgTable("commander_mint_idempotency", {
  key:       text("key").primaryKey(),                                      // "cmdr:mint:{playerId}:{commanderId}"
  status:    varchar("status", { length: 10 }).notNull().default("pending"), // pending|confirmed|failed
  assetId:   bigint("asset_id",  { mode: "number" }),
  txId:      text("tx_id"),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
});

// ─── redeemed_payments ────────────────────────────────────────────────────────
// Replay protection for ALGO payment transactions. A payment txid may be
// redeemed for EXACTLY ONE purchase (plot or commander) — the PRIMARY KEY on
// tx_id is the atomic guard: the first INSERT wins, every later attempt
// conflicts. verifyAlgoPayment() alone is a stateless indexer read and must
// never be the only gate.
// Rows are deleted only when the downstream mutation fails after claiming
// (so a failed purchase does not burn the buyer's payment).

export const redeemedPayments = pgTable("redeemed_payments", {
  txId:       text("tx_id").primaryKey(),                    // Algorand payment txid
  purpose:    varchar("purpose", { length: 20 }).notNull(),  // 'plot_purchase' | 'commander_mint'
  refId:      text("ref_id"),                                // parcelId / commander tier
  playerId:   varchar("player_id", { length: 36 }),
  redeemedAt: bigint("redeemed_at", { mode: "number" }).notNull(),
});

// ─── action_nonces ────────────────────────────────────────────────────────────
// Idempotency guard for mutating game actions. The PRIMARY KEY on `key`
// (`${action}:${playerId}[:${target}]:${nonce}`) makes the first claim win
// atomically across instances. Two-phase: the first request claims the key
// (`response_json` NULL → in-flight), then persists its success body into
// `response_json` so a later duplicate of the same nonce REPLAYS the original
// response (200) instead of erroring. A duplicate seen while the first is still
// in-flight (response_json NULL) gets 409. See createActionIdempotencyGuard.
export const actionNonces = pgTable("action_nonces", {
  key:          text("key").primaryKey(),                       // `${action}:${playerId}[:${target}]:${nonce}`
  playerId:     varchar("player_id", { length: 36 }).notNull(),
  action:       varchar("action", { length: 40 }).notNull(),
  createdAt:    bigint("created_at", { mode: "number" }).notNull(),
  responseJson: text("response_json"),                          // success body for replay; NULL while in-flight
  completedAt:  bigint("completed_at", { mode: "number" }),     // when the success body was persisted
  payloadFingerprint: text("payload_fingerprint"),                // canonical payload fingerprint (attacks); NULL for target-scoped legacy rows
}, (t) => ({
  // Supports the ID-004 TTL prune (DELETE WHERE created_at < cutoff).
  createdIdx: index("action_nonces_created_idx").on(t.createdAt),
}));

// ─── chain_events ───────────────────────────────────────────────────────────────
// Append-only audit log of the on-chain purchase lifecycle. One row per state
// transition (submitting → confirmed → inventory_syncing → complete, or
// failed/timeout/duplicate_detected). Written fire-and-forget from the purchase
// handler via recordPurchaseTransition(); never gates a purchase. Powers the
// admin "recent events" feed + chain-health cards. See migration 0009.
export const chainEvents = pgTable("chain_events", {
  id:           text("id").primaryKey(),                     // uuid
  event:        varchar("event", { length: 40 }).notNull(),  // 'payment_verified' | 'ownership_committed' | ...
  status:       varchar("status", { length: 24 }).notNull(), // lifecycle state (mirrors purchase_intents.state)
  txId:         text("tx_id"),                               // Algorand payment txid (nullable)
  playerId:     varchar("player_id", { length: 36 }),
  itemType:     varchar("item_type", { length: 20 }),        // 'parcel' | 'commander' | 'sub_parcel'
  itemId:       text("item_id"),                             // parcelId / tier (nullable)
  network:      varchar("network", { length: 12 }),          // 'testnet' | 'mainnet' | ...
  amount:       bigint("amount", { mode: "number" }),        // microAlgos (nullable)
  metadataJson: text("metadata_json"),                       // JSON blob (nullable)
  createdAt:    bigint("created_at", { mode: "number" }).notNull(),
}, (t) => ({
  createdIdx: index("chain_events_created_idx").on(t.createdAt),
  statusIdx:  index("chain_events_status_idx").on(t.status),
}));

// ─── purchase_intents ─────────────────────────────────────────────────────────
// One row per purchase attempt carrying its CURRENT state. Upserted by id at
// each transition (the same recordPurchaseTransition() call that appends a
// chain_event). Powers the purchase-funnel + transaction-status charts. The
// state index supports a future timeout-reaper (out of scope here).
export const purchaseIntents = pgTable("purchase_intents", {
  id:        text("id").primaryKey(),                       // uuid (one per attempt)
  playerId:  varchar("player_id", { length: 36 }).notNull(),
  kind:      varchar("kind", { length: 20 }).notNull(),     // 'plot' | 'commander'
  refId:     text("ref_id"),                                // parcelId / tier
  txId:      text("tx_id"),                                 // Algorand payment txid (nullable)
  state:     varchar("state", { length: 24 }).notNull(),    // submitting|confirmed|inventory_syncing|complete|failed|timeout|duplicate_detected
  amount:    bigint("amount", { mode: "number" }),          // microAlgos (nullable)
  lastError: text("last_error"),                            // nullable
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
}, (t) => ({
  stateIdx:   index("purchase_intents_state_idx").on(t.state),
  createdIdx: index("purchase_intents_created_idx").on(t.createdAt),
}));

// ─── ai_faction_identities ────────────────────────────────────────────────────
// One row per AI faction. Records the on-chain Algorand ASA that serves as
// that faction's permanent identity token. Minted once at world init.
// assetId is NULL until the ASA is confirmed on-chain.
// This table is append-only after world seed — never deleted, never updated
// except to record the confirmed assetId and txId.

export const aiFactionIdentities = pgTable("ai_faction_identities", {
  factionName:  varchar("faction_name", { length: 20 }).primaryKey(), // "NEXUS-7" etc.
  assetId:      bigint("asset_id",  { mode: "number" }),              // NULL until minted
  mintTxId:     text("mint_tx_id"),                                   // Algorand txId of create
  mintedAt:     bigint("minted_at", { mode: "number" }),              // Unix ms
  explorerUrl:  text("explorer_url"),                                 // e.g. https://allo.info/asset/X
});

// ─── game_meta ────────────────────────────────────────────────────────────────
// Singleton row (id=1) that records whether the world has been seeded and
// stores the current turn counter / last-update timestamp.

export const gameMeta = pgTable("game_meta", {
  id:            integer("id").primaryKey().default(1),
  initialized:   boolean("initialized").notNull().default(false),
  currentTurn:   integer("current_turn").notNull().default(1),
  lastUpdateTs:  bigint("last_update_ts", { mode: "number" }).notNull().default(0),
});

// ─── players ──────────────────────────────────────────────────────────────────
// One row per human or AI player.  Complex sub-objects (commanders, drones,
// specialAttacks) are stored as JSONB columns.

export const players = pgTable(
  "players",
  {
    id:                   varchar("id", { length: 36 }).primaryKey(),
    address:              varchar("address", { length: 100 }).notNull().default("PLAYER_WALLET"),
    name:                 varchar("name", { length: 100 }).notNull(),
    iron:                 integer("iron").notNull().default(0),
    fuel:                 integer("fuel").notNull().default(0),
    crystal:              integer("crystal").notNull().default(0),
    ascend:             integer("frontier").notNull().default(0),
    isAi:                 boolean("is_ai").notNull().default(false),
    aiBehavior:           varchar("ai_behavior", { length: 20 }),
    totalIronMined:       integer("total_iron_mined").notNull().default(0),
    totalFuelMined:       integer("total_fuel_mined").notNull().default(0),
    totalCrystalMined:    real("total_crystal_mined").notNull().default(0),
    totalAscendEarned:  real("total_frontier_earned").notNull().default(0),
    totalAscendBurned:  real("total_frontier_burned").notNull().default(0),
    attacksWon:           integer("attacks_won").notNull().default(0),
    attacksLost:          integer("attacks_lost").notNull().default(0),
    territoriesCaptured:  integer("territories_captured").notNull().default(0),
    commanders:           jsonb("commanders").$type<object[]>().notNull().default([]),
    activeCommanderIndex: integer("active_commander_index").notNull().default(0),
    specialAttacks:       jsonb("special_attacks").$type<object[]>().notNull().default([]),
    drones:               jsonb("drones").$type<object[]>().notNull().default([]),
    satellites:           jsonb("satellites").$type<object[]>().notNull().default([]),
    /** Weapon-system progression (archetype/attributes/badges/loadout/stats). NULL until first built. */
    weaponProfile:        jsonb("weapon_profile").$type<import("../shared/weapons").PlayerWeaponProfile>(),
    welcomeBonusReceived: boolean("welcome_bonus_received").notNull().default(false),
    ascendBalanceMicro:    bigint("frntr_balance_micro", { mode: "number" }).notNull().default(0),
    ascendReadyMicro:      bigint("frntr_ready_micro",   { mode: "number" }).notNull().default(0),
    ascendClaimedMicro:    bigint("frntr_claimed_micro",  { mode: "number" }).notNull().default(0),
    /** Timestamp (ms) until which morale debuff is active — reduces attack power. */
    moraleDebuffUntil:    bigint("morale_debuff_until", { mode: "number" }).notNull().default(0),
    /** Timestamp (ms) until which new attacks cannot be launched (cooldown). */
    attackCooldownUntil:  bigint("attack_cooldown_until", { mode: "number" }).notNull().default(0),
    /** Running count of consecutive territory losses; resets on a successful defence. */
    consecutiveLosses:    integer("consecutive_losses").notNull().default(0),
    testnetProgress:      jsonb("testnet_progress").$type<string[]>().notNull().default([]),
    /** University module ids the player has PASSED (>=70% quiz). NULL until first pass. */
    universityPassed:     jsonb("university_passed").$type<string[]>(),
    treasury:             real("treasury").notNull().default(1000.0),
    /** Faction the human player has aligned with. NULL = unaligned. */
    playerFactionId:      varchar("player_faction_id", { length: 20 }),
    /** Timestamp (ms) when the player last joined/changed faction. */
    factionJoinedAt:      bigint("faction_joined_at", { mode: "number" }),
    // ── Phase 2: Rare Mineral Vault (cap: 50 per type) ────────────────────────
    xenoriteVault:        integer("xenorite_vault").notNull().default(0),
    voidShardVault:       integer("void_shard_vault").notNull().default(0),
    plasmaCoreVault:      integer("plasma_core_vault").notNull().default(0),
    darkMatterVault:      integer("dark_matter_vault").notNull().default(0),
  },
  (t) => ({
    lowerAddressIdx: index("idx_players_lower_address").on(sql`lower(${t.address})`),
    isAiIdx: index("idx_players_is_ai").on(t.isAi),
    playerFactionIdIdx: index("idx_players_player_faction_id").on(t.playerFactionId),
  })
);

// ─── parcels ──────────────────────────────────────────────────────────────────
// One row per land plot (21,000 total).  x/y/z store the unit-sphere
// cartesian coordinates derived from lat/lng at seed time.

// Private Commander Genesis records are keyed by the existing CommanderAvatar
// identity, not embedded in players.commanders (which is serialized to clients).
export const personalCommanders = pgTable("personal_commanders", {
  id:        varchar("id", { length: 36 }).primaryKey(),
  playerId:  varchar("player_id", { length: 36 }).notNull().unique().references(() => players.id, { onDelete: "cascade" }),
  name:      varchar("name", { length: 24 }).notNull(),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  renamedAt: bigint("renamed_at", { mode: "number" }),
  /** Same deployment lock as an Officer's lockedUntil: the personal Commander leads one deployment at a time. */
  lockedUntil: bigint("locked_until", { mode: "number" }),
}, (t) => ({
  // Same constraint (and Postgres' own name for it) as migrations/0020, so databases built from this schema match.
  nameCheck: check("personal_commanders_name_check", sql`char_length(${t.name}) BETWEEN 2 AND 24`),
}));

export const commanderGenesisProfiles = pgTable("commander_genesis_profiles", {
  commanderId:      varchar("commander_id", { length: 36 }).primaryKey(),
  playerId:         varchar("player_id", { length: 36 }).notNull().references(() => players.id, { onDelete: "cascade" }),
  subjectKind:      varchar("subject_kind", { length: 8 }).notNull().default("officer"),
  archetype:        varchar("archetype", { length: 16 }).notNull(),
  generatorVersion: integer("generator_version").notNull(),
  dna:              jsonb("dna").$type<number[]>().notNull(),
  dnaHash:          varchar("dna_hash", { length: 64 }).notNull(),
  privateSeed:      text("private_seed").notNull(),
  createdAt:        bigint("created_at", { mode: "number" }).notNull(),
}, (t) => ({
  playerIdx: index("commander_genesis_profiles_player_idx").on(t.playerId),
  // Mirrors the CHECK constraints in migrations/0020 for databases built from this schema.
  subjectKindCheck: check("commander_genesis_profiles_subject_kind_check", sql`${t.subjectKind} IN ('personal', 'officer')`),
  archetypeCheck: check("commander_genesis_profiles_archetype_check", sql`${t.archetype} IN ('sentinel', 'phantom', 'reaper', 'architect', 'diplomat')`),
  dnaCheck: check("commander_genesis_profiles_dna_check", sql`jsonb_typeof(${t.dna}) = 'array' AND jsonb_array_length(${t.dna}) = 10`),
  dnaHashCheck: check("commander_genesis_profiles_dna_hash_check", sql`${t.dnaHash} ~ '^[0-9a-f]{64}$'`),
  privateSeedCheck: check("commander_genesis_profiles_private_seed_check", sql`char_length(${t.privateSeed}) = 44 AND ${t.privateSeed} ~ '^[A-Za-z0-9+/]{43}=$'`),
}));

export type CommanderGenesisProfileRow = typeof commanderGenesisProfiles.$inferSelect;

export const parcels = pgTable(
  "parcels",
  {
    id:                   varchar("id", { length: 36 }).primaryKey(),
    plotId:               integer("plot_id").notNull(),
    lat:                  real("lat").notNull(),
    lng:                  real("lng").notNull(),
    // Unit-sphere cartesian coords (derived from lat/lng at seed time).
    // Stored for efficient nearest-neighbour spatial index queries.
    x:                    real("x").notNull().default(0),
    y:                    real("y").notNull().default(0),
    z:                    real("z").notNull().default(0),
    biome:                varchar("biome", { length: 20 }).notNull(),
    richness:             integer("richness").notNull(),
    ownerId:              varchar("owner_id", { length: 36 }),
    ownerType:            varchar("owner_type", { length: 10 }),
    defenseLevel:         integer("defense_level").notNull().default(1),
    ironStored:           real("iron_stored").notNull().default(0),
    fuelStored:           real("fuel_stored").notNull().default(0),
    crystalStored:        real("crystal_stored").notNull().default(0),
    storageCapacity:      integer("storage_capacity").notNull().default(200),
    lastMineTs:           bigint("last_mine_ts", { mode: "number" }).notNull().default(0),
    activeBattleId:       varchar("active_battle_id", { length: 36 }),
    yieldMultiplier:      real("yield_multiplier").notNull().default(1.0),
    improvements:         jsonb("improvements").$type<object[]>().notNull().default([]),
    purchasePriceAlgo:    real("purchase_price_algo"),
    ascendAccumulated:  real("frontier_accumulated").notNull().default(0),
    lastAscendClaimTs:  bigint("last_frontier_claim_ts", { mode: "number" }).notNull().default(0),
    ascendPerDay:       real("frontier_per_day").notNull().default(1),

    // ── Reconquest Tracking ────────────────────────────────────────────────
    // Set when a human player captures a plot previously owned by an AI faction.
    // Drives the AI reconquest engine decision logic.
    capturedFromFaction:  varchar("captured_from_faction", { length: 20 }),  // e.g. "NEXUS-7"
    capturedAt:           bigint("captured_at",  { mode: "number" }),         // Unix ms of capture
    handoverCount:        integer("handover_count").notNull().default(0),     // exchanges between same player+faction
    influence:            integer("influence").notNull().default(100),
    influenceRepairRate:  real("influence_repair_rate").notNull().default(2.0),
    empDebuffUntil:       bigint("emp_debuff_until", { mode: "number" }),
    sabotageDebuffUntil:  bigint("sabotage_debuff_until", { mode: "number" }),

    // ── Terraforming ────────────────────────────────────────────────────────
    hazardLevel:          integer("hazard_level").notNull().default(0),       // 0–100
    stability:            integer("stability").notNull().default(100),        // 0–100

    // ── Terraform State Tracking (migration 0002) ────────────────────────────
    // Canonical source of truth for terraforming progression.
    // Metadata endpoint reads these to reflect state without ASA burn/remint.
    terraformStatus:      varchar("terraform_status", { length: 20 }).notNull().default("none"),  // 'none' | 'active' | 'degraded'
    terraformedAt:        bigint("terraformed_at", { mode: "number" }),                            // Unix ms of last terraform action
    terraformLevel:       integer("terraform_level").notNull().default(0),                         // cumulative actions applied
    terraformType:        varchar("terraform_type", { length: 30 }),                               // last action type
    metadataVersion:      integer("metadata_version").notNull().default(1),                        // bumped on every state change
    visualStateRevision:  integer("visual_state_revision").notNull().default(0),                   // bumped on biome/visual changes
  },
  (t) => ({
    /** Fast lookup of all plots owned by a given player. */
    ownerIdIdx: index("parcels_owner_id_idx").on(t.ownerId),
    /** Spatial index on unit-sphere cartesian coords for proximity queries. */
    coordsIdx:  index("parcels_coords_idx").on(t.x, t.y, t.z),
  })
);

// ─── battles ──────────────────────────────────────────────────────────────────

export const battles = pgTable(
  "battles",
  {
    id:               varchar("id", { length: 36 }).primaryKey(),
    attackerId:       varchar("attacker_id", { length: 36 }).notNull(),
    defenderId:       varchar("defender_id", { length: 36 }),
    targetParcelId:   varchar("target_parcel_id", { length: 36 }).notNull(),
    attackerPower:    real("attacker_power").notNull(),
    defenderPower:    real("defender_power").notNull(),
    troopsCommitted:  integer("troops_committed").notNull(),
    crystalBurned:    integer("crystal_burned").notNull().default(0),
    influenceDamage:  integer("influence_damage").notNull().default(0),
    resourcesBurned:  jsonb("resources_burned").$type<{ iron: number; fuel: number }>().notNull(),
    startTs:          bigint("start_ts", { mode: "number" }).notNull(),
    resolveTs:        bigint("resolve_ts", { mode: "number" }).notNull(),
    status:           varchar("status", { length: 20 }).notNull().default("pending"),
    outcome:          varchar("outcome", { length: 20 }),
    randFactor:       real("rand_factor"),
    commanderId:      varchar("commander_id", { length: 36 }),
    sourceParcelId:   varchar("source_parcel_id", { length: 36 }),
    /**
     * Phase B — immutable BattleSnapshot persisted at plot-attack launch.
     * Nullable: pre-Phase-B battles have NULL (legacy resolution continues
     * unchanged). Post-Phase-B human + AI plot attacks always have a
     * JSONB-encoded BattleSnapshot. The snapshot is the server-authoritative
     * evidence needed to reconstruct the exact legacy EngineBattleInput.
     * Use `safeParseBattleSnapshot()` (server/engine/battle/snapshotReplay.ts)
     * to validate before treating as BattleSnapshot.
     */
    battleSnapshot:   jsonb("battle_snapshot").$type<unknown>(),
  },
  (t) => ({
    /** Used by resolveBattles() to efficiently find pending battles past their resolveTs. */
    statusResolveIdx: index("battles_status_resolve_idx").on(t.status, t.resolveTs),
    attackerIdx:      index("battles_attacker_idx").on(t.attackerId),
    defenderIdx:      index("battles_defender_idx").on(t.defenderId),
  })
);

// ─── battle_replays ───────────────────────────────────────────────────────────
// Durable copy of the battle replay record (mirrors services/redis.ts
// BattleReplayRecord) so the cinematic replays survive past the Redis 24h TTL.
// Written inside the settlement since readiness/recovery-v1; read as a fallback by
// GET /api/battle/replay/:battleId when Redis misses. Carries only the same
// already-public data the Redis record does (no wallet addresses / UUIDs).

export const battleReplays = pgTable(
  "battle_replays",
  {
    battleId:        varchar("battle_id", { length: 36 }).primaryKey(),
    attackerName:    text("attacker_name").notNull(),
    defenderName:    text("defender_name").notNull(),
    attackerPower:   real("attacker_power").notNull(),
    defenderPower:   real("defender_power").notNull(),
    randFactor:      real("rand_factor").notNull(),
    outcome:         varchar("outcome", { length: 20 }).notNull(),
    plotId:          integer("plot_id").notNull(),
    biome:           varchar("biome", { length: 20 }).notNull(),
    pillagedIron:    integer("pillaged_iron").notNull(),
    pillagedFuel:    integer("pillaged_fuel").notNull(),
    pillagedCrystal: integer("pillaged_crystal").notNull(),
    resolvedAt:      bigint("resolved_at", { mode: "number" }).notNull(),
    log:             jsonb("log").$type<Array<{ phase: string; message: string }>>().notNull(),
  },
  (t) => ({
    /** Newest-first scans / future TTL pruning. */
    resolvedIdx: index("battle_replays_resolved_idx").on(t.resolvedAt),
  }),
);

// ─── orbital_events ───────────────────────────────────────────────────────────
// Persists server-authoritative IMPACT events (cosmetic-only events are
// generated deterministically on the client; no DB row required for those).

export const orbitalEvents = pgTable(
  "orbital_events",
  {
    id:            varchar("id", { length: 36 }).primaryKey(),
    type:          varchar("type", { length: 30 }).notNull(),
    cosmetic:      boolean("cosmetic").notNull().default(false),
    startAt:       bigint("start_at",  { mode: "number" }).notNull(),
    endAt:         bigint("end_at",    { mode: "number" }).notNull(),
    seed:          integer("seed").notNull().default(0),
    intensity:     real("intensity").notNull().default(0.5),
    trajectory:    jsonb("trajectory").$type<object>().notNull(),
    targetParcelId: varchar("target_parcel_id", { length: 36 }),
    effects:       jsonb("effects").$type<object[]>().notNull().default([]),
    resolved:      boolean("resolved").notNull().default(false),
  },
  (t) => ({
    activeIdx: index("orbital_events_active_idx").on(t.resolved, t.endAt),
  })
);

// ─── trade_orders ─────────────────────────────────────────────────────────────
// Peer-to-peer resource exchange orders.
// Status lifecycle: open → filled | cancelled

export const tradeOrders = pgTable(
  "trade_orders",
  {
    id:           varchar("id", { length: 36 }).primaryKey(),
    offererId:    varchar("offerer_id", { length: 36 }).notNull(),
    offererName:  varchar("offerer_name", { length: 100 }).notNull(),
    giveResource: varchar("give_resource", { length: 20 }).notNull(),
    giveAmount:   integer("give_amount").notNull(),
    wantResource: varchar("want_resource", { length: 20 }).notNull(),
    wantAmount:   integer("want_amount").notNull(),
    status:       varchar("status", { length: 20 }).notNull().default("open"),
    createdAt:    bigint("created_at", { mode: "number" }).notNull(),
    filledById:   varchar("filled_by_id", { length: 36 }),
    filledByName: varchar("filled_by_name", { length: 100 }),
    filledAt:     bigint("filled_at", { mode: "number" }),
  },
  (t) => ({
    statusIdx: index("idx_trade_orders_status").on(t.status),
    offererIdIdx: index("idx_trade_orders_offerer_id").on(t.offererId),
    createdAtIdx: index("idx_trade_orders_created_at").on(t.createdAt),
  })
);

export type TradeOrder = typeof tradeOrders.$inferSelect;
export type InsertTradeOrder = typeof tradeOrders.$inferInsert;

// ─── game_events ──────────────────────────────────────────────────────────────

export const gameEvents = pgTable(
  "game_events",
  {
    id:          varchar("id", { length: 36 }).primaryKey(),
    type:        varchar("type", { length: 30 }).notNull(),
    playerId:    varchar("player_id", { length: 36 }).notNull(),
    parcelId:    varchar("parcel_id", { length: 36 }),
    battleId:    varchar("battle_id", { length: 36 }),
    description: text("description").notNull(),
    ts:          bigint("ts", { mode: "number" }).notNull(),
    /** Human-readable narrative string for stream overlay / commentary feed */
    narrativeText: text("narrative_text"),
  },
  (t) => ({
    /** Efficient DESC scan for the latest 50 events shown in the UI. */
    tsIdx: index("game_events_ts_idx").on(t.ts),
  })
);

// ─── sub_parcels ──────────────────────────────────────────────────────────────
// Sub-parcels subdivide a macro-plot into a 3×3 grid of 9 individually
// ownable units. Created lazily when the owner of a macro-plot subdivides it.
// Human-exclusive feature — AI factions never create sub-parcels.
//
// parentPlotId + subIndex must be unique (one row per cell in the grid).

export const subParcels = pgTable(
  "sub_parcels",
  {
    id:                    varchar("id", { length: 36 }).primaryKey(),
    parentPlotId:          integer("parent_plot_id").notNull(),
    subIndex:              integer("sub_index").notNull(),           // 0–8
    ownerId:               varchar("owner_id", { length: 36 }),
    ownerType:             varchar("owner_type", { length: 10 }),
    improvements:          jsonb("improvements").$type<object[]>().notNull().default([]),
    resourceYieldFraction: real("resource_yield_fraction").notNull().default(1.0 / 9.0),
    purchasePriceAscend: real("purchase_price_frontier").notNull().default(50),
    acquiredAt:            bigint("acquired_at", { mode: "number" }),
    activeBattleId:        varchar("active_battle_id", { length: 36 }),
    createdAt:             bigint("created_at", { mode: "number" }).notNull(),
    // ── Archetype system (Phase 5.9) ─────────────────────────────────────────
    archetype:             varchar("archetype", { length: 20 }),              // "resource"|"trade"|"fortress"|"energy"|null
    archetypeLevel:        integer("archetype_level").notNull().default(0),   // 0=unassigned, 1-3 for fortress
    energyAlignment:       varchar("energy_alignment", { length: 10 }),       // "helios"|"aegis"|"nexus"|null
  },
  (t) => ({
    /** Efficiently load all sub-parcels for a given parent plot. */
    parentPlotIdx: index("sub_parcels_parent_plot_idx").on(t.parentPlotId),
    /** Efficiently load all sub-parcels owned by a given player. */
    ownerIdx:      index("sub_parcels_owner_idx").on(t.ownerId),
  })
);

export type SubParcelRow    = typeof subParcels.$inferSelect;
export type InsertSubParcel = typeof subParcels.$inferInsert;

// ─── sub_parcel_listings ──────────────────────────────────────────────────────
// Player-to-player marketplace for sub-parcel ownership transfers.
// A seller lists a sub-parcel at an asking price (FRONTIER). Any other player
// can buy it; ownership + FRONTIER transfer atomically.

export const subParcelListings = pgTable(
  "sub_parcel_listings",
  {
    id:                  varchar("id", { length: 36 }).primaryKey(),
    subParcelId:         varchar("sub_parcel_id", { length: 36 }).notNull(),
    parentPlotId:        integer("parent_plot_id").notNull(),
    subIndex:            integer("sub_index").notNull(),
    sellerId:            varchar("seller_id", { length: 36 }).notNull(),
    sellerName:          varchar("seller_name", { length: 100 }).notNull(),
    askPriceAscend:    real("ask_price_frontier").notNull(),
    status:              varchar("status", { length: 20 }).notNull().default("open"),
    createdAt:           bigint("created_at", { mode: "number" }).notNull(),
    buyerId:             varchar("buyer_id", { length: 36 }),
    buyerName:           varchar("buyer_name", { length: 100 }),
    soldAt:              bigint("sold_at", { mode: "number" }),
  },
  (t) => ({
    subParcelIdx: index("sub_parcel_listings_sub_parcel_idx").on(t.subParcelId),
    sellerIdx:    index("sub_parcel_listings_seller_idx").on(t.sellerId),
    statusIdx:    index("sub_parcel_listings_status_idx").on(t.status),
  })
);

export type SubParcelListingRow    = typeof subParcelListings.$inferSelect;
export type InsertSubParcelListing = typeof subParcelListings.$inferInsert;

// ─── seasons ─────────────────────────────────────────────────────────────────
// Each season is a ~90-day meta-layer. The game world PERSISTS between seasons;
// this table only snapshots leaderboard state and tracks reward distribution.
//
// Status lifecycle: active → settling → complete

export const seasons = pgTable("seasons", {
  id:              varchar("id", { length: 36 }).primaryKey(),
  number:          integer("number").notNull(),                          // 1, 2, 3…
  name:            varchar("name", { length: 100 }).notNull(),           // "Season 1: First Colonists"
  startedAt:       bigint("started_at", { mode: "number" }).notNull(),
  endsAt:          bigint("ends_at",    { mode: "number" }).notNull(),
  status:          varchar("status", { length: 20 }).notNull().default("active"),
  winnerId:        varchar("winner_id", { length: 36 }),
  totalPlotsAtEnd: integer("total_plots_at_end"),
  rewardPool:      real("reward_pool").notNull().default(0),
  /** JSON snapshot of the top-10 leaderboard at season end */
  leaderboardSnapshot: jsonb("leaderboard_snapshot").$type<object[]>().notNull().default([]),
});

export type SeasonRow    = typeof seasons.$inferSelect;
export type InsertSeason = typeof seasons.$inferInsert;

// ─── treasury_ledger ─────────────────────────────────────────────────────────
// Tracks all FRONTIER fee inflows to the protocol treasury.
// Used for audit trail and batched on-chain settlement to the admin wallet.
// Rows are created on sub-parcel purchases (30% of fee) and marked settled
// when a batch on-chain transfer is executed.

export const treasuryLedger = pgTable(
  "treasury_ledger",
  {
    id:           varchar("id", { length: 36 }).primaryKey(),
    eventType:    varchar("event_type", { length: 50 }).notNull(),  // 'sub_parcel_purchase' | 'on_chain_settlement'
    amountMicro:  bigint("amount_micro", { mode: "number" }).notNull(), // FRONTIER in micro units
    fromPlayerId: varchar("from_player_id", { length: 36 }),        // NULL for system events
    settled:      boolean("settled").notNull().default(false),
    settleTxId:   text("settle_tx_id"),                             // Algorand txId when settled
    createdAt:    bigint("created_at", { mode: "number" }).notNull(),
  },
  (t) => ({
    settledIdx:  index("treasury_ledger_settled_idx").on(t.settled),
    createdIdx:  index("treasury_ledger_created_idx").on(t.createdAt),
  })
);

export type TreasuryLedgerRow    = typeof treasuryLedger.$inferSelect;
export type InsertTreasuryLedger = typeof treasuryLedger.$inferInsert;

// ─── economics_snapshots ──────────────────────────────────────────────────────
// Hourly samples of the /api/economics computation, so the tokenomics page can
// chart a real supply-flow history instead of the fake sine-wave trend it used
// to ship (see D1/D3 in docs/BATTLE_MAP_CINEMATICS_AND_DATAVIZ_PLAN.md). Purely
// additive telemetry — no economic behavior depends on this table; a missing
// table or failed sample must never affect gameplay or the live /api/economics
// endpoint (see server/services/economicsSnapshotSampler.ts).

export const economicsSnapshots = pgTable(
  "economics_snapshots",
  {
    id:                 varchar("id", { length: 36 }).primaryKey(),
    capturedAt:         bigint("captured_at", { mode: "number" }).notNull(),
    totalSupply:        real("total_supply").notNull(),
    inGameCirculating:  real("in_game_circulating").notNull(),
    totalBurned:        real("total_burned").notNull(),
    treasury:           real("treasury").notNull(),
    protocolTreasuryTotal: real("protocol_treasury_total").notNull(),
  },
  (t) => ({
    capturedIdx: index("economics_snapshots_captured_idx").on(t.capturedAt),
  })
);

export type EconomicsSnapshotRow    = typeof economicsSnapshots.$inferSelect;
export type InsertEconomicsSnapshot = typeof economicsSnapshots.$inferInsert;

// ─── prediction_markets ───────────────────────────────────────────────────────
// Binary outcome prediction markets where players wager ASCEND tokens.
// Status lifecycle: open → closed → resolved | cancelled
// All payouts remain as in-game FRONTIER balance (no on-chain settlement in v1).

export const predictionMarkets = pgTable(
  "prediction_markets",
  {
    id:                  varchar("id", { length: 36 }).primaryKey(),
    title:               varchar("title", { length: 200 }).notNull(),
    description:         text("description").notNull(),
    category:            varchar("category", { length: 30 }).notNull(), // battle | faction | season | orbital | economy
    resolutionCriteria:  text("resolution_criteria").notNull(),
    outcomeALabel:       varchar("outcome_a_label", { length: 100 }).notNull().default("Yes"),
    outcomeBLabel:       varchar("outcome_b_label", { length: 100 }).notNull().default("No"),
    tokenPoolA:          real("token_pool_a").notNull().default(0),
    tokenPoolB:          real("token_pool_b").notNull().default(0),
    status:              varchar("status", { length: 20 }).notNull().default("open"), // open | closed | resolved | cancelled
    resolvesAt:          bigint("resolves_at", { mode: "number" }).notNull(),
    resolvedAt:          bigint("resolved_at", { mode: "number" }),
    winningOutcome:      varchar("winning_outcome", { length: 1 }),  // 'a' | 'b' | null
    createdBy:           varchar("created_by", { length: 36 }).notNull().default("admin"),
    relatedEventId:      varchar("related_event_id", { length: 36 }),
    createdAt:           bigint("created_at", { mode: "number" }).notNull(),
    // ── Provably-fair resolution (additive, nullable for legacy rows) ──────────
    resolutionSource:    jsonb("resolution_source").$type<ResolutionSource>(),       // immutable, declared at creation
    resolutionCutoffTs:  bigint("resolution_cutoff_ts", { mode: "number" }),          // staking lock
    resolvedInputs:      jsonb("resolved_inputs").$type<Record<string, unknown>>(),   // facts read at resolution
    resolutionHash:      varchar("resolution_hash", { length: 64 }),                  // sha256 proof
  },
  (t) => ({
    statusIdx:     index("prediction_markets_status_idx").on(t.status),
    resolvesAtIdx: index("prediction_markets_resolves_at_idx").on(t.resolvesAt),
  })
);

export type PredictionMarketRow    = typeof predictionMarkets.$inferSelect;
export type InsertPredictionMarket = typeof predictionMarkets.$inferInsert;

// ─── market_positions ─────────────────────────────────────────────────────────
// One row per player bet. Players may place multiple bets on the same market
// (each creates a new row). Claimed flag is set to true after payout.

export const marketPositions = pgTable(
  "market_positions",
  {
    id:             varchar("id", { length: 36 }).primaryKey(),
    marketId:       varchar("market_id", { length: 36 }).notNull(),
    playerId:       varchar("player_id", { length: 36 }).notNull(),
    outcome:        varchar("outcome", { length: 1 }).notNull(), // 'a' | 'b'
    amountWagered:  real("amount_wagered").notNull(),
    claimed:        boolean("claimed").notNull().default(false),
    createdAt:      bigint("created_at", { mode: "number" }).notNull(),
  },
  (t) => ({
    marketIdx: index("market_positions_market_idx").on(t.marketId),
    playerIdx: index("market_positions_player_idx").on(t.playerId),
  })
);

export type MarketPositionRow    = typeof marketPositions.$inferSelect;
export type InsertMarketPosition = typeof marketPositions.$inferInsert;

// ─── loot_box_inventory ───────────────────────────────────────────────────────
// Phase 2: One row per loot box awarded to a player (up to 20 unopened).
// openedAt is NULL while the box is sealed; set when the player opens it.

export const lootBoxInventory = pgTable(
  "loot_box_inventory",
  {
    id:         varchar("id", { length: 36 }).primaryKey(),
    playerId:   varchar("player_id", { length: 36 }).notNull(),
    tier:       varchar("tier", { length: 10 }).notNull(), // common | rare | epic | legendary
    awardedAt:  bigint("awarded_at", { mode: "number" }).notNull(),
    openedAt:   bigint("opened_at",  { mode: "number" }),
  },
  (t) => ({
    playerIdx:   index("loot_box_player_idx").on(t.playerId),
    unopenedIdx: index("loot_box_unopened_idx").on(t.playerId, t.openedAt),
  })
);

export type LootBoxInventoryRow    = typeof lootBoxInventory.$inferSelect;
export type InsertLootBoxInventory = typeof lootBoxInventory.$inferInsert;

// ─── pending_frontier_transfers ───────────────────────────────────────────────
// Persistent retry queue for on-chain FRONTIER (FRNTR) ASA transfers.
// A row is inserted when a transfer is owed (welcome bonus, claim, mining yield).
// The background worker (services/chain/transferQueue.ts) drains this table,
// retrying until the recipient opts-in and the tx confirms on-chain.
//
// Status lifecycle: pending → preparing → sending → sent. A `sending` row has
// a persisted transaction ID and validity window for chain reconciliation.

export const pendingAscendTransfers = pgTable(
  "pending_frontier_transfers",
  {
    id:                 text("id").primaryKey(),                                    // UUID
    recipientAddress:   text("recipient_address").notNull(),                        // Algorand wallet address
    recipientPlayerId:  text("recipient_player_id"),                               // nullable — populated for known players
    amount:             numeric("amount", { precision: 20, scale: 6 }).notNull(), // ASCEND units, up to ASA precision
    reason:             text("reason").notNull(),                                   // 'welcome_bonus' | 'claim_ascend' | 'mining_yield'
    status:             varchar("status", { length: 10 }).notNull().default("pending"), // pending | preparing | sending | sent | failed
    attempts:           integer("attempts").notNull().default(0),
    lastError:          text("last_error"),
    txId:               text("tx_id"),                                             // populated on success
    firstValidRound:    bigint("first_valid_round", { mode: "number" }),
    lastValidRound:     bigint("last_valid_round", { mode: "number" }),
    createdAt:          bigint("created_at", { mode: "number" }).notNull(),
    updatedAt:          bigint("updated_at", { mode: "number" }).notNull(),
  },
  (t) => ({
    statusIdx: index("pending_frontier_transfers_status_idx").on(t.status),
  })
);

export type PendingAscendTransferRow    = typeof pendingAscendTransfers.$inferSelect;
export type InsertPendingAscendTransfer = typeof pendingAscendTransfers.$inferInsert;

// ─── plot_mint_retry_queue ─────────────────────────────────────────────────────
// Persistent retry queue for Plot NFT mints that fail AFTER the buyer's ALGO
// payment has already been claimed (redeemed_payments) and land ownership
// committed. A row is inserted whenever the fire-and-forget mint in
// POST /api/actions/purchase rejects. The background worker
// (services/chain/mintRetryQueue.ts) drains this table, retrying the mint
// until it succeeds or MAX_ATTEMPTS is reached, at which point it escalates
// to a refund (services/chain/refund.ts) so the buyer is never left with
// ALGO consumed and nothing delivered.
//
// Status lifecycle: pending -> delivered
//                           -> refund_needed -> refunded | refund_failed

export const plotMintRetryQueue = pgTable(
  "plot_mint_retry_queue",
  {
    id:               text("id").primaryKey(),                                       // UUID
    plotId:           integer("plot_id").notNull(),
    playerId:         text("player_id").notNull(),
    buyerAddress:     text("buyer_address").notNull(),
    algoPaymentTxId:  text("algo_payment_tx_id"),                                    // for refund + replay-guard release
    amountMicroAlgos: bigint("amount_micro_algos", { mode: "number" }),              // for refund amount
    status:           varchar("status", { length: 20 }).notNull().default("pending"), // pending|delivered|refund_needed|refunded|refund_failed
    attempts:         integer("attempts").notNull().default(0),
    lastError:        text("last_error"),
    refundTxId:       text("refund_tx_id"),
    createdAt:        bigint("created_at", { mode: "number" }).notNull(),
    updatedAt:        bigint("updated_at", { mode: "number" }).notNull(),
  },
  (t) => ({
    statusIdx: index("plot_mint_retry_queue_status_idx").on(t.status),
    plotIdUnique: unique("plot_mint_retry_queue_plot_id_unique").on(t.plotId),
  })
);

export type PlotMintRetryRow    = typeof plotMintRetryQueue.$inferSelect;
export type InsertPlotMintRetry = typeof plotMintRetryQueue.$inferInsert;

// ─── Living Territory (migration 0017) ────────────────────────────────────────

/** Buildings and uncollected production on one plot. */
export const territoryBases = pgTable("territory_bases", {
  parcelId:     varchar("parcel_id", { length: 36 }).primaryKey(),
  ownerId:      varchar("owner_id", { length: 36 }).notNull(),
  buildings:    jsonb("buildings").$type<object>().notNull().default({}),
  construction: jsonb("construction").$type<object>(),
  stock:        jsonb("stock").$type<object>().notNull().default({}),
  accruedAt:    bigint("accrued_at", { mode: "number" }).notNull(),
  /** Rare-drop progress in rolls (see shared/baseRewards.ts); fractions are kept. */
  rewardProgress: doublePrecision("reward_progress").notNull().default(0),
  /** What the owner's posted officers add here (migration 0025, server/officers). NULL: nobody is posted. */
  crew:         jsonb("crew").$type<object>(),
});

// ─── Officer careers (migration 0025, experimental: OFFICER_EVOLUTION) ────────
// The officer itself stays in players.commanders; these tables hold only what a career adds to it.
export const officerRecords = pgTable("officer_records", {
  officerId:   varchar("officer_id", { length: 36 }).primaryKey(),
  playerId:    varchar("player_id", { length: 36 }).notNull().references(() => players.id, { onDelete: "cascade" }),
  rank:        integer("rank").notNull().default(0),
  allocation:  jsonb("allocation").$type<object>().notNull().default({}),
  /** Minutes served per kind of post, up to the last change of duty. */
  service:     jsonb("service").$type<object>().notNull().default({}),
  duty:        varchar("duty", { length: 20 }),
  dutySince:   bigint("duty_since", { mode: "number" }),
  /** Set by the database when the land under the last post changed hands. */
  dutyEndedAt: bigint("duty_ended_at", { mode: "number" }),
  courses:     jsonb("courses").$type<object>().notNull().default({}),
  training:    jsonb("training").$type<object>(),
  quals:       jsonb("quals").$type<object>().notNull().default({}),
  weaponId:    varchar("weapon_id", { length: 36 }).unique(),
  version:     integer("version").notNull().default(0),
}, (t) => ({ playerIdx: index("officer_records_player_idx").on(t.playerId) }));

export const officerPosts = pgTable("officer_posts", {
  /** One officer per post: "mine:<plot>", "territory:<plot>", "subplot:<subplot>". */
  key:         varchar("key", { length: 80 }).primaryKey(),
  officerId:   varchar("officer_id", { length: 36 }).notNull().references(() => officerRecords.officerId, { onDelete: "cascade" }),
  playerId:    varchar("player_id", { length: 36 }).notNull(),
  duty:        varchar("duty", { length: 20 }).notNull(),
  parcelId:    varchar("parcel_id", { length: 36 }).notNull(),
  subParcelId: varchar("sub_parcel_id", { length: 36 }),
  since:       bigint("since", { mode: "number" }).notNull(),
  effect:      jsonb("effect").$type<object>().notNull(),
}, (t) => ({
  officerIdx: index("officer_posts_officer_idx").on(t.officerId),
  playerIdx:  index("officer_posts_player_idx").on(t.playerId),
  parcelIdx:  index("officer_posts_parcel_idx").on(t.parcelId),
}));

export const officerLog = pgTable("officer_log", {
  id:        bigserial("id", { mode: "number" }).primaryKey(),
  officerId: varchar("officer_id", { length: 36 }).notNull(),
  /** No foreign key on purpose, see migration 0025. */
  playerId:  varchar("player_id", { length: 36 }).notNull(),
  ts:        bigint("ts", { mode: "number" }).notNull(),
  kind:      varchar("kind", { length: 20 }).notNull(),
  text:      text("text").notNull(),
}, (t) => ({ officerIdx: index("officer_log_officer_idx").on(t.officerId, t.id) }));

/** What each paid rare-drop collection was based on and granted. One row per paying collection. */
export const territoryRewards = pgTable(
  "territory_rewards",
  {
    id:          varchar("id", { length: 36 }).primaryKey(),
    playerId:    varchar("player_id", { length: 36 }).notNull(),
    parcelId:    varchar("parcel_id", { length: 36 }).notNull(),
    collectedAt: bigint("collected_at", { mode: "number" }).notNull(),
    rolls:       integer("rolls").notNull(),
    minerals:    jsonb("minerals").$type<object>().notNull().default({}),
    lootBoxes:   integer("loot_boxes").notNull().default(0),
    lootBoxTier: varchar("loot_box_tier", { length: 10 }).notNull().default("common"),
    moved:       jsonb("moved").$type<object>().notNull().default({}),
  },
  (t) => ({
    playerIdx: index("territory_rewards_player_idx").on(t.playerId, t.collectedAt),
  }),
);

/** Per-player territory resources and progress (iron/fuel/crystal stay on `players`). */
export const territoryPlayers = pgTable("territory_players", {
  playerId:         varchar("player_id", { length: 36 }).primaryKey(),
  food:             integer("food").notNull().default(0),
  research:         integer("research").notNull().default(0),
  starterClaimedAt: bigint("starter_claimed_at", { mode: "number" }),
  collections:      integer("collections").notNull().default(0),
  lastSeenAt:       bigint("last_seen_at", { mode: "number" }),
  prefs:            jsonb("prefs").$type<object>(),
});

/** What a player's personal Commander remembers (shared/commanderMemory.ts). One row per deterministic memory key. */
export const commanderMemories = pgTable(
  "commander_memories",
  {
    id:         varchar("id", { length: 36 }).primaryKey(),
    playerId:   varchar("player_id", { length: 36 }).notNull().references(() => players.id, { onDelete: "cascade" }),
    kind:       varchar("kind", { length: 24 }).notNull(),
    memoryKey:  varchar("memory_key", { length: 160 }).notNull(),
    occurredAt: bigint("occurred_at", { mode: "number" }).notNull(),
    title:      varchar("title", { length: 200 }).notNull(),
    body:       text("body").notNull(),
    refs:       jsonb("refs").$type<object>().notNull().default({}),
    importance: smallint("importance").notNull().default(1),
    recordedAt: bigint("recorded_at", { mode: "number" }).notNull(),
  },
  (t) => ({
    playerKey: unique("commander_memories_player_id_memory_key_key").on(t.playerId, t.memoryKey),
    playerIdx: index("commander_memories_player_idx").on(t.playerId, t.occurredAt),
    // Mirrors migrations/0022 so databases built from this schema carry the same constraints.
    kindCheck: check("commander_memories_kind_check", sql`${t.kind} IN ('naming','preference','first_settlement','territory','construction','battle','officer','objective')`),
    importanceCheck: check("commander_memories_importance_check", sql`${t.importance} BETWEEN 1 AND 3`),
  }),
);

/** Tactical terminal history: what the player asked and what the commander reported. */
export const commanderMessages = pgTable(
  "commander_messages",
  {
    id:       varchar("id", { length: 36 }).primaryKey(),
    playerId: varchar("player_id", { length: 36 }).notNull(),
    ts:       bigint("ts", { mode: "number" }).notNull(),
    role:     varchar("role", { length: 12 }).notNull(),
    lines:    jsonb("lines").$type<string[]>().notNull(),
    actions:  jsonb("actions").$type<object[]>().notNull().default([]),
  },
  (t) => ({
    playerTsIdx: index("commander_messages_player_ts_idx").on(t.playerId, t.ts),
  })
);

/** A plot held for one buyer while their atomic purchase group is being signed. */
export const plotReservations = pgTable("plot_reservations", {
  plotId:       integer("plot_id").primaryKey(),
  parcelId:     varchar("parcel_id", { length: 36 }).notNull(),
  playerId:     varchar("player_id", { length: 36 }).notNull(),
  buyerAddress: varchar("buyer_address", { length: 100 }).notNull(),
  assetId:      bigint("asset_id", { mode: "number" }).notNull(),
  priceAlgo:    real("price_algo").notNull(),
  txIds:        jsonb("tx_ids").$type<string[]>().notNull(),
  adminSigned:  text("admin_signed").notNull(),
  lastValid:    bigint("last_valid", { mode: "number" }).notNull(),
  createdAt:    bigint("created_at", { mode: "number" }).notNull(),
});

/** Which environment owns this database, so local and public data never mix. */
export const environmentStamp = pgTable("environment_stamp", {
  id:     integer("id").primaryKey(),
  appEnv: varchar("app_env", { length: 12 }).notNull(),
});

// ─── subplot_battle_records ───────────────────────────────────────────────────
// Mirrors migrations/0023. One durable row per resolved subplot strike; both parties may read it.

export const subplotBattleRecords = pgTable(
  "subplot_battle_records",
  {
    id:               varchar("id", { length: 36 }).primaryKey(),
    subParcelId:      varchar("sub_parcel_id", { length: 36 }).notNull(),
    parentPlotId:     integer("parent_plot_id").notNull(),
    parentParcelId:   varchar("parent_parcel_id", { length: 36 }).notNull(),
    subIndex:         integer("sub_index").notNull(),
    attackerId:       varchar("attacker_id", { length: 36 }).notNull().references(() => players.id, { onDelete: "cascade" }),
    defenderId:       varchar("defender_id", { length: 36 }).notNull().references(() => players.id, { onDelete: "cascade" }),
    attackerName:     varchar("attacker_name", { length: 80 }).notNull(),
    defenderName:     varchar("defender_name", { length: 80 }).notNull(),
    outcome:          varchar("outcome", { length: 20 }).notNull(),
    attackerPower:    real("attacker_power").notNull(),
    defenderPower:    real("defender_power").notNull(),
    ownershipChanged: boolean("ownership_changed").notNull(),
    ts:               bigint("ts", { mode: "number" }).notNull(),
    attackerSeenAt:   bigint("attacker_seen_at", { mode: "number" }),
    defenderSeenAt:   bigint("defender_seen_at", { mode: "number" }),
  },
  (t) => ({
    attackerIdx: index("subplot_battle_records_attacker_idx").on(t.attackerId, t.ts),
    defenderIdx: index("subplot_battle_records_defender_idx").on(t.defenderId, t.ts),
    outcomeCheck: check("subplot_battle_records_outcome_check", sql`${t.outcome} IN ('attacker_wins','defender_wins')`),
  }),
);

/**
 * Faction membership history (migrations/0024): append-only, one row per change plus a baseline row per member at
 * migration time. Answers "which faction was this player in at time t" (shared/factionMembership.ts).
 */
export const factionMembershipHistory = pgTable(
  "faction_membership_history",
  {
    id:              bigserial("id", { mode: "number" }).primaryKey(),
    playerId:        varchar("player_id", { length: 36 }).notNull().references(() => players.id, { onDelete: "cascade" }),
    faction:         varchar("faction", { length: 20 }),
    previousFaction: varchar("previous_faction", { length: 20 }),
    kind:            varchar("kind", { length: 10 }).notNull(),
    ts:              bigint("ts", { mode: "number" }).notNull(),
  },
  (t) => ({
    playerIdx: index("faction_membership_history_player_idx").on(t.playerId, t.ts, t.id),
    // Mirrors migrations/0024 so databases built from this schema carry the same constraint.
    kindCheck: check("faction_membership_history_kind_check", sql`${t.kind} IN ('baseline','join','switch','leave')`),
  }),
);

/** Private alpha (migrations/0026): single-use invitations and the tester accounts made with them. Only hashes of codes and keys. */
export const alphaInvites = pgTable("alpha_invites", {
  id:        varchar("id", { length: 36 }).primaryKey(),
  codeHash:  varchar("code_hash", { length: 64 }).notNull().unique(),
  label:     varchar("label", { length: 80 }).notNull().default(""),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  expiresAt: bigint("expires_at", { mode: "number" }).notNull(),
  revokedAt: bigint("revoked_at", { mode: "number" }),
  usedAt:    bigint("used_at", { mode: "number" }),
});

export const alphaAccounts = pgTable("alpha_accounts", {
  id:           varchar("id", { length: 36 }).primaryKey(),
  inviteId:     varchar("invite_id", { length: 36 }).notNull().unique().references(() => alphaInvites.id),
  address:      varchar("address", { length: 64 }).notNull().unique(),
  playerId:     varchar("player_id", { length: 36 }).unique().references(() => players.id, { onDelete: "set null" }),
  name:         varchar("name", { length: 40 }).notNull(),
  keyHash:      varchar("key_hash", { length: 64 }).notNull().unique(),
  createdAt:    bigint("created_at", { mode: "number" }).notNull(),
  lastSeenAt:   bigint("last_seen_at", { mode: "number" }).notNull(),
  disabledAt:   bigint("disabled_at", { mode: "number" }),
  sessionsFrom: bigint("sessions_from", { mode: "number" }).notNull().default(0),
});
