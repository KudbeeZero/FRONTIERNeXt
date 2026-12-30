import type { GuideChange, GuideProgress } from "@shared/onboarding";
import type {
  GameState,
  SlimGameState,
  LandParcel,
  Player,
  Battle,
  GameEvent,
  LeaderboardEntry,
  MineAction,
  UpgradeAction,
  AttackAction,
  BuildAction,
  PurchaseAction,
  MintAvatarAction,
  SpecialAttackAction,
  DeployDroneAction,
  DeploySatelliteAction,
  CommanderAvatar,
  ReconDrone,
  OrbitalSatellite,
  OrbitalEvent,
  SubParcel,
  SubParcelListing,
  Season,
  ImprovementType,
  PredictionMarket,
  MarketPosition,
  MarketOutcome,
  CreateMarketAction,
  RareMineralType,
  LootBoxTier,
  LootBoxRecord,
  OpenLootBoxResult,
} from "@shared/schema";
import type { TradeOrder, InsertTradeOrder } from "../db-schema";
import type { PlayerWeaponProfile, WeaponStats } from "@shared/weapons";
import type { BattleReplayRecord } from "../services/redis";
import type { BeginCommanderGenesisResult, CommanderDnaProfileV1 } from "@shared/commanderGenesis";
import type { PersonalCommander } from "@shared/personalCommander";

export interface IStorage {
  /** Initialize storage (run seeder if needed). */
  initialize(): Promise<void>;
  /** Reset init state so next initialize() re-seeds. Used for testnet reset. */
  resetInitState(): void;
  getGameState(): Promise<GameState>;
  getSlimGameState(): Promise<SlimGameState>;
  getParcel(id: string): Promise<LandParcel | undefined>;
  getPlayer(id: string): Promise<Player | undefined>;
  getBattle(id: string): Promise<Battle | undefined>;
  getLeaderboard(): Promise<LeaderboardEntry[]>;
  /** Find an existing player by wallet address (case-insensitive), or create a fresh one. */
  getOrCreatePlayerByAddress(address: string): Promise<Player>;

  mineResources(action: MineAction): Promise<{ iron: number; fuel: number; crystal: number; mineralDrops: Partial<Record<RareMineralType, number>>; lootBoxAwarded?: LootBoxTier }>;

  // ── Phase 2: Loot Boxes ────────────────────────────────────────────────────
  /**
   * Award a loot box to a player. Returns the new record, or null if the player
   * is already at LOOT_BOX_INVENTORY_CAP unopened boxes (silently dropped).
   */
  awardLootBox(playerId: string, tier: LootBoxTier, awardedAt: number): Promise<LootBoxRecord | null>;
  /**
   * Open one of a player's loot boxes. Idempotent and concurrency-safe: only the
   * first open of a given box yields its (deterministic) reward and credits the
   * vault. Returns a typed not_found / already_opened result otherwise.
   */
  openLootBox(playerId: string, lootBoxId: string): Promise<OpenLootBoxResult>;
  upgradeBase(action: UpgradeAction): Promise<LandParcel>;
  /** `aiLaunch` is server-only (AI_LAUNCH_ATOMIC): AI launch options never come from a client body. */
  deployAttack(action: AttackAction, aiLaunch?: import("../engine/ai/atomicLaunch").AiLaunchOptions): Promise<Battle>;
  buildImprovement(action: BuildAction): Promise<LandParcel>;
  /** `payment` is recorded with the grant: both happen or neither does. Server-only, never from a request body. */
  purchaseLand(action: PurchaseAction, payment?: { txId: string }): Promise<LandParcel>;
  collectAll(playerId: string): Promise<{ iron: number; fuel: number; crystal: number }>;
  updatePlayerAddress(playerId: string, address: string): Promise<void>;
  claimAscend(playerId: string): Promise<{ amount: number }>;
  restoreAscend(playerId: string, amount: number): Promise<void>;
  /** With `payment`, the ALGO transaction is claimed in the same write as the officer. */
  mintAvatar(action: MintAvatarAction, payment?: { txId: string }): Promise<CommanderAvatar>;
  /** The player's free personal Commander, or null until they name one. Account-bound; never an NFT. */
  getPersonalCommander(playerId: string): Promise<PersonalCommander | null>;
  /** Create the personal Commander once. A second call returns the existing one unchanged (created: false). */
  createPersonalCommander(playerId: string, name: string): Promise<{ commander: PersonalCommander; created: boolean }>;
  /** Rename the personal Commander. Throws "Personal Commander not found" before one exists. */
  renamePersonalCommander(playerId: string, name: string): Promise<PersonalCommander>;
  /**
   * Return a Commander's persisted DNA profile, or null while it is unseeded. `commanderId` is either the player's own
   * personal Commander (account-bound) or an Officer they currently own (the DNA follows the asset).
   */
  getCommanderGenesis(playerId: string, commanderId: string): Promise<CommanderDnaProfileV1 | null>;
  /** Begin Genesis once for an owned Commander. Later requests return the first profile unchanged. */
  beginCommanderGenesis(playerId: string, commanderId: string, archetype: string): Promise<BeginCommanderGenesisResult>;
  executeSpecialAttack(action: SpecialAttackAction): Promise<{ damage: number; effect: string }>;
  deployDrone(action: DeployDroneAction): Promise<ReconDrone>;
  deploySatellite(action: DeploySatelliteAction): Promise<OrbitalSatellite>;
  updatePlayerName(playerId: string, name: string): Promise<void>;
  updateTestnetProgress(playerId: string, completedMissions: string[]): Promise<void>;
  /** Grant the 500 ASCEND welcome bonus (idempotent). Returns true iff this call actually granted it. */
  grantWelcomeBonus(playerId: string): Promise<boolean>;
  /**
   * Atomically switch a player's active commander and emit a game event.
   * Throws if the index is out of bounds.
   */
  switchCommander(playerId: string, commanderIndex: number): Promise<CommanderAvatar>;

  resolveBattles(): Promise<Battle[]>;
  /**
   * Lower a plot's influence for a missile that arrived. Does nothing (false) on
   * unowned plots, the attacker's own plots, or plots already at the floor.
   */
  applyWeaponDamage(parcelId: string, attackerId: string, damage: number): Promise<boolean>;
  /** Pending battles whose resolveTs is still in the future (active countdown) — for battle_tick. */
  getActiveBattles(): Promise<Battle[]>;
  /** Resolved battles where the player was attacker or defender — for battle-stats aggregation. */
  getPlayerBattles(playerId: string): Promise<Battle[]>;
  /** Most recent resolved battles, newest first, bounded — for the global commander leaderboard. */
  getRecentResolvedBattles(limit: number): Promise<Battle[]>;
  /** Durably store a battle replay record (Postgres) so it outlives the Redis 24h TTL. */
  persistBattleReplay(record: BattleReplayRecord): Promise<void>;
  /** Read a durably-persisted battle replay record, or null if none. */
  getPersistedBattleReplay(battleId: string): Promise<BattleReplayRecord | null>;
  /** Whether the player owns a Comm Terminal facility and its max level — gates the whisper feed. */
  getPlayerCommTerminal(playerId: string): Promise<{ owned: boolean; level: number }>;
  runAITurn(): Promise<GameEvent[]>;

  // ── Orbital Event Engine ──────────────────────────────────────────────────
  /** Get all impact (non-cosmetic) orbital events that have not yet expired. */
  getActiveOrbitalEvents(): Promise<OrbitalEvent[]>;
  /** Server creates a new gameplay-affecting impact event and persists it. */
  createOrbitalImpactEvent(type: OrbitalEvent["type"], targetParcelId?: string): Promise<OrbitalEvent>;
  /** Apply gameplay effects for an impact event and mark it resolved. */
  resolveOrbitalEvent(eventId: string): Promise<void>;
  /** Trigger a random impact check — may or may not create an event. */
  triggerOrbitalCheck(): Promise<OrbitalEvent | null>;

  // ── Trade Station ─────────────────────────────────────────────────────────
  getOpenTradeOrders(): Promise<TradeOrder[]>;
  createTradeOrder(order: InsertTradeOrder): Promise<TradeOrder>;
  cancelTradeOrder(orderId: string, playerId: string): Promise<{ success: boolean; error?: string }>;
  fillTradeOrder(orderId: string, fillerId: string): Promise<{ success: boolean; error?: string; trade?: TradeOrder }>;
  getTradeHistory(limit?: number): Promise<TradeOrder[]>;
  getTradeLeaderboard(): Promise<{ playerId: string; name: string; tradesPosted: number; tradesFilled: number }[]>;

  // ── Sub-Parcels ──────────────────────────────────────────────────────────
  /** Get all sub-parcels for a given macro-plot. Returns [] if not yet subdivided. */
  getSubParcels(parentPlotId: number): Promise<SubParcel[]>;
  /**
   * Subdivide a macro-plot into 9 sub-parcels. The subdividing player receives
   * the center sub-parcel (index 4) for free. Fails if the plot cannot be subdivided.
   */
  subdivideParcel(plotId: number, playerId: string): Promise<{ subParcels: SubParcel[]; error?: string }>;
  /** Purchase an unowned sub-parcel with ASCEND tokens. */
  purchaseSubParcel(subParcelId: string, playerId: string): Promise<{ subParcel: SubParcel; error?: string }>;
  /** Check whether a macro-plot has been subdivided. */
  isSubdivided(parentPlotId: number): Promise<boolean>;
  /** Build or upgrade an improvement on an owned sub-parcel. */
  buildSubParcelImprovement(subParcelId: string, playerId: string, improvementType: ImprovementType): Promise<{ subParcel: SubParcel; error?: string }>;
  /** Get a single sub-parcel by its UUID. */
  getSubParcel(subParcelId: string): Promise<SubParcel | undefined>;
  /** Get the biome string for a macro-plot by its plotId. */
  getParcelBiomeByPlotId(plotId: number): Promise<string>;
  /** Immediately resolve an attack on a single sub-parcel. */
  attackSubParcel(subParcelId: string, attackerId: string, params: { attackerParcelId: string; commanderId?: string; troops: number; iron: number; fuel: number; crystal: number }): Promise<{ outcome: "attacker_wins" | "defender_wins"; battleId: string; attackerPower: number; defenderPower: number; log: { phase: string; message: string }[]; warRecord?: import("@shared/subplotWar").SubplotWarRecord; error?: string }>;
  /** List all open sub-parcel listings. */
  getOpenSubParcelListings(): Promise<SubParcelListing[]>;
  /** Create a listing to sell a sub-parcel. */
  createSubParcelListing(sellerId: string, subParcelId: string, askPriceAscend: number): Promise<{ listing: SubParcelListing; error?: string }>;
  /** Cancel an open listing. */
  cancelSubParcelListing(sellerId: string, listingId: string): Promise<{ error?: string }>;
  /** Buy a sub-parcel listing (transfers ownership + FRONTIER). */
  buySubParcelListing(buyerId: string, listingId: string): Promise<{ listing: SubParcelListing; error?: string }>;
  /**
   * Assign a strategic archetype to an owned sub-parcel.
   * Enforces grid composition limits (max 3 of same type per 9-cell grid).
   * Returns factionBonus multiplier applied (0 if no alignment benefit).
   */
  assignSubParcelArchetype(
    subParcelId: string,
    playerId: string,
    archetype: import("../../shared/schema").SubParcelArchetype,
    archetypeLevel: number,
    energyAlignment?: import("../../shared/schema").EnergyAlignment
  ): Promise<{ subParcel: SubParcel; factionBonus: number; error?: string }>;

  // ── Prediction Markets ────────────────────────────────────────────────────
  getOpenMarkets(): Promise<PredictionMarket[]>;
  getAllMarkets(limit?: number): Promise<PredictionMarket[]>;
  getMarket(id: string): Promise<PredictionMarket | undefined>;
  createMarket(action: CreateMarketAction, createdBy?: string): Promise<PredictionMarket>;
  placeBet(marketId: string, playerId: string, outcome: MarketOutcome, amount: number): Promise<{ position: MarketPosition; market: PredictionMarket } | { error: string }>;
  claimWinnings(marketId: string, playerId: string): Promise<{ payout: number } | { error: string }>;
  /**
   * Provably-fair resolution: DERIVES the outcome from the market's immutable
   * resolution source. No winning outcome is accepted from any caller. Returns
   * { error: "Not yet resolvable" } until the resolving fact is knowable.
   */
  resolveMarketTrustlessly(marketId: string): Promise<PredictionMarket | { error: string }>;
  /** Markets with a source whose staking cutoff has passed (candidates to resolve). */
  getResolvableMarkets(): Promise<PredictionMarket[]>;
  /** Automated resolver — resolves every market whose condition is met (no human input). */
  resolveReadyMarkets(): Promise<void>;
  getPlayerPositions(playerId: string): Promise<(MarketPosition & { market: PredictionMarket })[]>;
  resolveExpiredMarkets(): Promise<void>;

  // ── Terraforming ─────────────────────────────────────────────────────────
  /**
   * Apply a terraform action to an owned plot, deducting FRONTIER from the player.
   * Returns the updated parcel or an error string.
   */
  terraformParcel(
    plotId: number,
    playerId: string,
    action: import("@shared/schema").TerraformAction["action"],
  ): Promise<{ parcel: LandParcel; error?: string }>;

  // ── Season System ────────────────────────────────────────────────────────
  /** Get the currently active season, or null if none has been started. */
  getCurrentSeason(): Promise<Season | null>;
  /**
   * Start a new season. If a season is already active, throws.
   * @param name    Human-readable season name (e.g. "Season 1: First Colonists")
   * @param daysLen Duration in days (default 90)
   */
  startSeason(name: string, daysLen?: number): Promise<Season>;
  /** Settle the current season: snapshot leaderboard, mark complete. */
  settleCurrentSeason(): Promise<Season | null>;
  /** Get all past seasons ordered by number. */
  getSeasonHistory(): Promise<Season[]>;
  /** Get protocol treasury balance from the economics ledger. */
  getTreasuryBalance(): Promise<{ unsettledMicro: number; totalMicro: number }>;

  // ── Weapon System (persisted progression "memory layer") ──────────────────
  /**
   * Get a player's weapon profile, creating (but not yet persisting) a default
   * one if they have none. The returned profile always has consistent derived
   * fields (archetype/badges/animations).
   */
  getWeaponProfile(playerId: string): Promise<PlayerWeaponProfile>;
  /**
   * Merge a patch into a player's weapon profile, recompute derived fields, and
   * persist. Returns the updated profile.
   */
  updateWeaponProfile(
    playerId: string,
    patch: Partial<PlayerWeaponProfile>,
  ): Promise<PlayerWeaponProfile>;
  /**
   * Add to a player's combat stats and recompute badges. The add is atomic, so
   * a shot landing while another is being fired cannot erase either count.
   */
  addWeaponStats(playerId: string, delta: Partial<WeaponStats>): Promise<PlayerWeaponProfile>;
  /**
   * Deduct ASCEND from a player (game currency burn), throwing if the balance is
   * insufficient. Mirrors the existing special-attack/mint spend mechanics in
   * each storage backend. Used by weapon fire/unlock/deploy costs.
   */
  spendAscend(playerId: string, amountAscend: number): Promise<void>;

  // ── University (persisted tutorial progress "memory layer") ───────────────
  /** Module ids the player has passed. Returns [] if none. */
  getPassedCourses(playerId: string): Promise<string[]>;
  /**
   * Record a module id as passed (idempotent set-union — passing an
   * already-passed module is a no-op). Returns the full passed-id list.
   * Throws if the player does not exist.
   */
  markCoursePassed(playerId: string, moduleId: string): Promise<string[]>;

  // ── First-game guide (kept in the same per-player list under its own prefix) ──
  /** Apply one change to the player's guide progress. Lessons are never touched. Throws if the player does not exist. */
  updateGuide(playerId: string, change: GuideChange): Promise<GuideProgress>;
}
