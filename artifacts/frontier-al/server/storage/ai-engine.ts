import { randomUUID } from "crypto";
import type {
  GameEvent,
  MineAction,
  UpgradeAction,
  AttackAction,
  PurchaseAction,
} from "@shared/schema";
import {
  MINE_COOLDOWN_MS,
  UPGRADE_COSTS,
  ATTACK_BASE_COST,
} from "@shared/schema";
import { and, eq, gte, inArray, like, or, sql } from "drizzle-orm";
import { db } from "../db";
import {
  gameMeta,
  players as playersTable,
  parcels as parcelsTable,
  gameEvents as gameEventsTable,
  battles as battlesTable,
} from "../db-schema";
import { humanProtectionEnabled, judgeHumanTarget } from "../engine/ai/humanProtection";
import { MILITARY_POLICY, authorizeAttack, type AttackVerdict } from "@shared/aiGovernance";
import { atomicLaunchEnabled, lastAttackAtFromCooldown, type AiLaunchOptions } from "../engine/ai/atomicLaunch";
import { sanitizeFaction } from "@shared/factionIdentity";
import { sphereDistance } from "../sphereUtils";
import {
  evaluateReconquest,
  shouldAbandonAfterCapture,
  type AiFactionState,
  type ContestedPlot,
} from "../engine/ai/reconquest.js";
import { rowToPlayer } from "./game-rules";
import { withFactionVoice } from "../engine/narrative/factionVoice.js";
import { PlotGrid } from "./ai-spatial";
import { AiOutcomeLog, attempt, chooseExpansionTarget, expansionTargets, type AiPlot, type Behavior } from "./ai-expansion";
import * as civ from "./ai-civilization";
import {
  beginShadowTurn, resetShadow, buildAttackInput, foldBattleFacts, ShadowState, type ShadowTurn, type HumanFacts,
} from "./ai-governance-shadow";

/** Failures are no longer swallowed: one throttled line per (faction, action, reason), counts kept for diagnostics. */
const aiLog = new AiOutcomeLog();
let buildLedger = new civ.BuildLedger();
/** Recovery timestamps per AI id, read back from world history once per process, then kept in memory. */
let recoveryMemory: Map<string, number[]> | null = null;
let lastSummaryAt = 0;
/** What each faction did lately: investors alternate build and expand; growers build after a run of expansions. */
const rhythm = new Map<string, civ.Rhythm>();
export const aiOutcomeSummary = () => aiLog.summary();
/** Test hook: forget recovery history, refused builds and logged outcomes. */
export function resetAiMemory(): void { recoveryMemory = null; lastSummaryAt = 0; rhythm.clear(); buildLedger = new civ.BuildLedger(); aiLog.counts.clear(); humanFirstSeen.clear(); humanShieldCounts.clear(); resetShadow(); }

type DB = typeof db;
type Player = ReturnType<typeof rowToPlayer>;

/**
 * Minimal parcel projection actually consumed by the AI loop. Excludes
 * columns the strategies never read (improvements, influence, etc.) so the
 * full ~21k-row scan transfers far fewer bytes per tick.
 */
const PARCEL_PROJECTION = {
  id: parcelsTable.id,
  ownerId: parcelsTable.ownerId,
  ownerType: parcelsTable.ownerType,
  lat: parcelsTable.lat,
  lng: parcelsTable.lng,
  biome: parcelsTable.biome,
  defenseLevel: parcelsTable.defenseLevel,
  richness: parcelsTable.richness,
  activeBattleId: parcelsTable.activeBattleId,
  ironStored: parcelsTable.ironStored,
  fuelStored: parcelsTable.fuelStored,
  crystalStored: parcelsTable.crystalStored,
  lastMineTs: parcelsTable.lastMineTs,
  capturedFromFaction: parcelsTable.capturedFromFaction,
  capturedAt: parcelsTable.capturedAt,
  handoverCount: parcelsTable.handoverCount,
  purchasePriceAlgo: parcelsTable.purchasePriceAlgo,
  plotId: parcelsTable.plotId,
} as const;

type AiParcelRow = {
  id: string;
  ownerId: string | null;
  ownerType: string | null;
  lat: number;
  lng: number;
  biome: string;
  defenseLevel: number;
  richness: number;
  ironStored: number;
  fuelStored: number;
  crystalStored: number;
  lastMineTs: number;
  capturedFromFaction: string | null;
  capturedAt: number | null;
  handoverCount: number | null;
  purchasePriceAlgo: number | null;
  plotId: number;
};

/** Reasonable cooldown applied to an AI faction after it launches an attack. */
export const AI_ATTACK_COOLDOWN_MS = 60_000;
/** Maximum number of AI-launched battles that may be active at once. */
export const AI_MAX_ACTIVE_BATTLES = 12;
/** SPECTRE only attacks once its combined iron+fuel stockpile reaches this floor. */
export const SPECTRE_ATTACK_RESOURCE_MIN = 120;
/** Base attack range (radians on the sphere) for AI-launched attacks. */
export const AI_ATTACK_RANGE = 0.11;
/** How close a NEXUS-7 plot must be to a KRONOS parcel to trigger a counterattack. */
export const KRONOS_THREAT_RANGE = 0.12;
/**
 * Cooldown after an expedition (a long-range strike on the nearest rival AI faction).
 * Rival homelands are 0.68–1.99 rad apart in the live world while AI_ATTACK_RANGE is
 * 0.11 rad, so without expeditions AI factions never fight each other. Expeditions cost
 * the same as any AI attack but are throttled harder, and never target human players.
 */
export const AI_EXPEDITION_COOLDOWN_MS = 10 * 60_000;

/** Minimal shape of an active battle, as consumed by the AI loop. */
export interface AiActiveBattle {
  id: string;
  attackerId: string;
  targetParcelId: string;
  status: string;
}

export type AiOps = {
  mineResources:  (action: MineAction)    => Promise<any>;
  collectAll:     (playerId: string)       => Promise<any>;
  purchaseLand:   (action: PurchaseAction) => Promise<any>;
  /** `aiLaunch` (AI_LAUNCH_ATOMIC) is server-only: the engine passes it, no client body can. */
  deployAttack:   (action: AttackAction, aiLaunch?: AiLaunchOptions) => Promise<any>;
  upgradeBase:    (action: UpgradeAction)  => Promise<any>;
  addEvent:       (event: Omit<GameEvent, "id"> & { id?: string }) => Promise<void>;
  /** Optional: supply currently-active battles so the loop can enforce caps/dedup. */
  getActiveBattles?: () => Promise<AiActiveBattle[]>;
};

interface AiTurnContext {
  now: number;
  /** Running count of AI-launched battles across this tick (enforces the cap). */
  aiActiveBattleCount: number;
  /** Unresolved attacks per AI faction (id), updated as this tick launches; read by the constitution's in-flight cap. */
  aiInFlightById: Map<string, number>;
  /** Target parcel ids already covered by an active battle this tick. */
  battleTargetIds: Set<string>;
  newEvents: GameEvent[];
  /** Spatial index of every parcel, built once per turn. */
  grid: PlotGrid;
  /** Last-plot and recovery-shield protection between AI factions. */
  protect: civ.ProtectionState;
  /**
   * Human-player protections (AI_HUMAN_PROTECTION); null when off. `facts` is what the constitution reads about each
   * human, loaded once per tick; null when it could not be read (then no AI attacks a human this tick).
   */
  humans: { aiNameById: Map<string, string>; facts: Map<string, HumanFacts> | null } | null;
  /** AI governance shadow mode (AI_GOVERNANCE_SHADOW); null when off. It only counts and logs; it never changes an action. */
  shadow: ShadowTurn | null;
}

/** First recorded activity per human; it never changes, so keep it for the process. */
const humanFirstSeen = new Map<string, number>();
/** How often each human-protection rule turned an AI attack away, every failing rule counted (diagnostics, simulations). */
const humanShieldCounts = new Map<string, number>();
export const humanShieldSummary = (): Record<string, number> => Object.fromEntries(humanShieldCounts);
const countShield = (key: string): void => { humanShieldCounts.set(key, (humanShieldCounts.get(key) ?? 0) + 1); };

/**
 * A battle can affect a human rule if it is pending, STARTED within this lookback, or RESOLVED within it (longest rule
 * window: 60 min). Reading resolve time as well covers a battle that ran long: started 3 h ago, resolved 20 min ago.
 */
const HUMAN_BATTLE_LOOKBACK_MS = 2 * 60 * 60_000;
/**
 * Events a human causes by acting. Only these show that the human is online. The server also writes events ABOUT a human
 * (weapon_hit and a held defence's battle_resolved carry the owner's or defender's id), so counting every row would let
 * another player's strike make an absent human look online and switch OFFLINE_TARGET off.
 *
 * Every game-event type the server writes is in exactly one of HUMAN_PRESENCE_EVENTS and HUMAN_PRESENCE_EXCLUDED;
 * ai-presence-events.spec.ts scans every writer file and fails on a type in neither, in both, or listed but never written.
 * An allow-list: a type that is not added here does not count, which protects the human.
 *
 * Known limit: the list is per TYPE, not per writer. ai_action has a human writer (db.ts switchCommander, the player's own
 * id) and AI writers (an AI faction's id, or "system"). That is safe only because the id is what is looked up: an AI row
 * can never carry the id of a human who did not act. The same spec checks every ai_action writer's playerId.
 */
export const HUMAN_PRESENCE_EVENTS = [
  "mine", "claim_ascend", "upgrade", "build", "purchase", "mint_avatar",
  "deploy_drone", "deploy_satellite", "attack", "special_attack", "terraform", "ai_action",
] as const;
/** Written by the server but NOT the human's own action, each with the reason. */
export const HUMAN_PRESENCE_EXCLUDED = {
  weapon_hit: "written with the plot OWNER's id when another player strikes it",
  battle_resolved: "a held defence carries the defender's id and a win the attacker's; the type cannot tell them apart",
  orbital_event: "written under the system player's id",
} as const;
/** The human rules read no attacker history (that is AI-01/AI-03); this stays empty and is never written. */
const NO_ATTACKER_HISTORY = new ShadowState();

/**
 * What the constitution reads about every human, in four queries per tick (first-seen is read once per human per process).
 * The same facts the shadow reads per attack: faction membership now, first and latest activity, battles against them.
 */
async function loadHumanProtection(
  db: DB, now: number, aiPlayers: ReadonlyArray<{ id: string; name: string }>,
): Promise<AiTurnContext["humans"]> {
  if (!humanProtectionEnabled()) return null;
  const aiNameById = new Map(aiPlayers.map((p) => [p.id, p.name] as const));
  try {
    const humans = await db
      .select({ id: playersTable.id, faction: playersTable.playerFactionId })
      .from(playersTable)
      .where(eq(playersTable.isAi, false));
    const missing = humans.map((h) => h.id).filter((id) => !humanFirstSeen.has(id));
    const [first, activity, battles] = await Promise.all([
      missing.length
        ? db.select({ playerId: gameEventsTable.playerId, first: sql<number>`min(${gameEventsTable.ts})` })
          .from(gameEventsTable).where(inArray(gameEventsTable.playerId, missing)).groupBy(gameEventsTable.playerId)
        : Promise.resolve([]),
      db.select({ playerId: gameEventsTable.playerId, last: sql<number>`max(${gameEventsTable.ts})` })
        .from(gameEventsTable)
        .where(and(gte(gameEventsTable.ts, now - MILITARY_POLICY.offlineAfterMs), inArray(gameEventsTable.type, [...HUMAN_PRESENCE_EVENTS])))
        .groupBy(gameEventsTable.playerId),
      db.select({
        attackerId: battlesTable.attackerId, defenderId: battlesTable.defenderId,
        startTs: battlesTable.startTs, resolveTs: battlesTable.resolveTs,
        status: battlesTable.status, outcome: battlesTable.outcome,
      })
        .from(battlesTable)
        .where(or(
          eq(battlesTable.status, "pending"),
          gte(battlesTable.startTs, now - HUMAN_BATTLE_LOOKBACK_MS),
          gte(battlesTable.resolveTs, now - HUMAN_BATTLE_LOOKBACK_MS),
        )),
    ]);
    for (const r of first) humanFirstSeen.set(r.playerId, Number(r.first));
    const lastSeen = new Map(activity.map((r) => [r.playerId, Number(r.last)] as const));
    const byDefender = new Map<string, typeof battles>();
    for (const b of battles) {
      if (!b.defenderId) continue;
      const list = byDefender.get(b.defenderId);
      if (list) list.push(b); else byDefender.set(b.defenderId, [b]);
    }
    const facts = new Map<string, HumanFacts>();
    for (const h of humans) {
      const against = byDefender.get(h.id) ?? [];
      const folded = foldBattleFacts(against, aiNameById, now);
      // Kept stricter than the raw constitution: an AI battle against this human that is still pending counts as an attack
      // now, so HUMAN_COOLDOWN holds every faction off it, the same one included (a stalled battle can outlive 30 min).
      const pendingAi = against.some((b) => b.status === "pending" && aiNameById.has(b.attackerId));
      facts.set(h.id, {
        affiliation: sanitizeFaction(h.faction ?? null),
        createdAt: humanFirstSeen.get(h.id) ?? null,
        lastSeenAt: lastSeen.get(h.id) ?? null,
        ...folded,
        lastAttackedAt: pendingAi ? now : folded.lastAttackedAt,
      });
    }
    return { aiNameById, facts };
  } catch (e) {
    // Fail closed: without the facts, no AI attacks a human this tick.
    aiLog.record({ ok: false, action: "attack", faction: "world", reason: `human protection unavailable: ${errText(e)}` }, now);
    return { aiNameById, facts: null };
  }
}

/** Human-player protection for one AI attack: the constitution's human rules decide; AI-owned plots pass through. */
function humanShieldAllows(
  ctx: AiTurnContext, attackerId: string, target: { id: string; ownerId: string | null; ownerType: string | null },
): boolean {
  if (!ctx.humans || !target.ownerId || target.ownerType === "ai") return true;
  if (!ctx.humans.facts) {
    countShield("UNAVAILABLE");
    return false;
  }
  const human = ctx.humans.facts.get(target.ownerId);
  if (!human) return true; // not a player row (unchanged from before)
  const verdict = judgeHumanTarget(buildAttackInput({
    now: ctx.now, aiNameById: ctx.humans.aiNameById, inFlight: 0, state: NO_ATTACKER_HISTORY, human,
    facts: {
      ai: { id: attackerId, name: ctx.humans.aiNameById.get(attackerId) ?? attackerId, iron: 0, fuel: 0 },
      target: { parcelId: target.id, ownerId: target.ownerId, ownerType: target.ownerType },
      ownedCount: ctx.protect.plotCount.get(target.ownerId) ?? 0,
      recoveredAt: null,
      aiInFlightTotal: 0,
    },
  }));
  if (!verdict.ok) for (const rule of verdict.allFailures) countShield(rule);
  return verdict.ok;
}

/**
 * AI turn logic extracted from DbStorage.
 * Caller is responsible for calling initialize() before invoking this function.
 *
 * All four faction behaviors are wired to act every tick, each with a distinct
 * strategy. Safeguards (one action per faction per turn, no duplicate/self
 * attacks, cooldown, and a global active-battle cap) are enforced here; the
 * database layer (`deployAttack`) additionally rejects self-targets and targets
 * that are already under attack.
 */
export async function runAITurn(db: DB, ops: AiOps): Promise<GameEvent[]> {
  if (process.env.AI_ENABLED !== 'true') return [];
  const now = Date.now();
  const newEvents: GameEvent[] = [];

  const [allAiPlayers, allParcels] = await Promise.all([
    db.select().from(playersTable).where(eq(playersTable.isAi, true)),
    db.select(PARCEL_PROJECTION).from(parcelsTable),
  ]);

  const parcelById = new Map<string, AiParcelRow>(allParcels.map((p) => [p.id, p]));
  const ownerMap: Map<string, string[]> = new Map();
  for (const p of allParcels) {
    if (p.ownerId) {
      if (!ownerMap.has(p.ownerId)) ownerMap.set(p.ownerId, []);
      ownerMap.get(p.ownerId)!.push(p.id);
    }
  }
  const aiIds = new Set(allAiPlayers.map((p) => p.id));

  // Load active battles once for cap + dedup checks this tick.
  const activeBattles = ops.getActiveBattles ? await ops.getActiveBattles() : [];
  const aiActiveBattleCount = activeBattles.filter((b) => aiIds.has(b.attackerId)).length;
  // A battle past its resolve time is no longer "active" but its plot stays locked until it resolves: picking it
  // would be refused by deployAttack and cost the faction its turn.
  const battleTargetIds = new Set([
    ...activeBattles.map((b) => b.targetParcelId),
    ...allParcels.filter((p) => p.activeBattleId).map((p) => p.id),
  ]);
  const aiInFlightById = new Map<string, number>();
  for (const b of activeBattles) if (aiIds.has(b.attackerId)) aiInFlightById.set(b.attackerId, (aiInFlightById.get(b.attackerId) ?? 0) + 1);

  // World history is the source of truth for recovery cooldowns; read it once per process, then keep it in memory.
  if (!recoveryMemory) recoveryMemory = await loadRecoveries(db, now);
  const recoveredAt = new Map<string, number>();
  for (const [id, times] of recoveryMemory ?? []) if (times.length) recoveredAt.set(id, Math.max(...times));
  // Plots already under attack do not count toward the last-plot shield: they may be lost.
  const plotCount = new Map<string, number>([...ownerMap].map(([id, ids]) => [id, ids.length]));
  for (const b of activeBattles) {
    const owner = parcelById.get(b.targetParcelId)?.ownerId;
    if (owner) plotCount.set(owner, (plotCount.get(owner) ?? 0) - 1);
  }
  const ctx: AiTurnContext = {
    now, aiActiveBattleCount, aiInFlightById, battleTargetIds, newEvents,
    grid: new PlotGrid(allParcels),
    protect: { now, plotCount, recoveredAt },
    humans: await loadHumanProtection(db, now, allAiPlayers),
    shadow: beginShadowTurn(db, { now, aiPlayers: allAiPlayers, activeBattles, parcels: allParcels }),
  };

  for (const aiRow of allAiPlayers) {
    if (Math.random() > 0.4) continue; // ~60% per-tick rate limit

    const ai = rowToPlayer(aiRow, ownerMap.get(aiRow.id) ?? []);
    const ownedParcels = ai.ownedParcels
      .map((id) => parcelById.get(id))
      .filter((p): p is AiParcelRow => !!p);

    // ── Passive resource upkeep (not a "turn action") ────────────────────────
    for (const parcel of ownedParcels) {
      if (now - parcel.lastMineTs >= MINE_COOLDOWN_MS) {
        await attempt(ai.name, "mine", async () => { await ops.mineResources({ playerId: ai.id, parcelId: parcel.id }); }, aiLog, now);
        break;
      }
    }
    for (const parcel of ownedParcels) {
      if (parcel.ironStored + parcel.fuelStored + parcel.crystalStored > 50) {
        await attempt(ai.name, "collect", async () => { await ops.collectAll(ai.id); }, aiLog, now);
        break;
      }
    }

    // ── Per-faction gating state ───────────────────────────────────────────────
    const behavior = (ai.aiBehavior ?? "expansionist") as string;
    const onCooldown = !!ai.attackCooldownUntil && now < ai.attackCooldownUntil;
    const moraleDebuffed = !!ai.moraleDebuffUntil && now < ai.moraleDebuffUntil;
    const canAfford = ai.iron >= ATTACK_BASE_COST.iron && ai.fuel >= ATTACK_BASE_COST.fuel;
    const canAttack =
      !onCooldown && !moraleDebuffed && canAfford &&
      ctx.aiActiveBattleCount < AI_MAX_ACTIVE_BATTLES;

    let acted = false; // one major action per faction per turn

    // ── AI Reconquest (all factions) ──────────────────────────────────────────
    const contestedPlots: ContestedPlot[] = allParcels
      .filter((p) =>
        p.ownerType === "player" &&
        (p as any).capturedFromFaction === ai.name &&
        (p as any).capturedAt != null
      )
      .map((p): ContestedPlot => ({
        parcelId:            p.id,
        plotId:              p.plotId,
        richness:            p.richness,
        capturedFromFaction: (p as any).capturedFromFaction,
        capturedAt:          Number((p as any).capturedAt),
        handoverCount:       (p as any).handoverCount ?? 0,
        currentDefenseLevel: p.defenseLevel,
      }));

    if (!acted && contestedPlots.length > 0 && canAttack) {
      const avgDefense = ownedParcels.length > 0
        ? ownedParcels.reduce((s, p) => s + p.defenseLevel, 0) / ownedParcels.length
        : 0;

      const factionState: AiFactionState = {
        id:                  ai.id,
        name:                ai.name,
        behavior:            behavior as AiFactionState["behavior"],
        iron:                ai.iron,
        fuel:                ai.fuel,
        ownedTerritoryCount: ownedParcels.length,
        averageDefenseLevel: avgDefense,
        moraleDebuffUntil:   ai.moraleDebuffUntil ?? 0,
        attackCooldownUntil: ai.attackCooldownUntil ?? 0,
      };

      const decision = evaluateReconquest(factionState, contestedPlots, now, Math.random(), ATTACK_BASE_COST);
      if (decision.shouldAttempt && decision.targetParcelId) {
        const target = parcelById.get(decision.targetParcelId);
        if (target && target.ownerId !== ai.id && !ctx.battleTargetIds.has(target.id)) {
          acted = await launchAttack(db, ops, ctx, ai, target, "reconquest", decision.reason, 1);
        }
      }
    }

    // ── Personality turn plan: every faction can recover, attack, expand and build; the order is the personality ──
    const previousRhythm = rhythm.get(ai.id);
    for (const step of civ.turnPlan(behavior as Behavior, ownedParcels.length, previousRhythm)) {
      if (acted) break;
      try {
      switch (step) {
        case "recover":
          acted = await stepRecover(db, ops, ctx, ai, allParcels);
          break;
        case "attack":
          if (!canAttack) break;
          switch (behavior) {
            case "raider":    acted = await actRaider(db, ops, ctx, ai, ownedParcels, allAiPlayers); break;
            case "defensive": acted = await actDefensive(db, ops, ctx, ai, ownedParcels, allAiPlayers); break;
            case "economic":  acted = await actEconomic(db, ops, ctx, ai, ownedParcels); break;
            default:          acted = await actExpansionist(db, ops, ctx, ai, ownedParcels);
          }
          // Nothing to fight nearby: mount an expedition against the nearest rival AI faction.
          // SPECTRE keeps its stockpile rule for every strike.
          if (!acted && !(behavior === "economic" && ai.iron + ai.fuel < SPECTRE_ATTACK_RESOURCE_MIN)) {
            acted = await actExpedition(db, ops, ctx, ai, ownedParcels, allParcels);
          }
          break;
        case "expand":
          acted = await stepExpand(db, ops, ctx, ai, behavior as Behavior, ownedParcels, allParcels);
          break;
        case "build":
          acted = await stepBuild(ops, ctx, ai, behavior as Behavior, ownedParcels);
          break;
      }
      if (acted) rhythm.set(ai.id, civ.advance(previousRhythm, step));
      } catch (e) { // one faction's failure must never abort the turn for the others
        aiLog.record({ ok: false, action: step === "recover" ? "respawn" : step === "build" ? "fortify" : step === "expand" ? "expand" : "attack", faction: ai.name, reason: errText(e) }, now);
      }
    }

    // ── VANGUARD raid release: abandon freshly-raided plots ────────────────────
    if (ai.name === "VANGUARD" && shouldAbandonAfterCapture("VANGUARD")) {
      const justConquered = allParcels.filter((p) =>
        p.ownerId === ai.id &&
        (p as any).capturedFromFaction === "VANGUARD" &&
        (p as any).capturedAt != null &&
        (now - Number((p as any).capturedAt)) < 15 * 60 * 1000
      );
      for (const raidPlot of justConquered) {
        if (process.env.AI_ENABLED === 'true') {
          try {
            await db.update(parcelsTable)
              .set({
                ownerId:              null,
                ownerType:            null,
                purchasePriceAlgo:    0.5,
                capturedFromFaction:  null,
                // capturedAt is kept: it is this plot's ownership history, so
                // faction recovery never treats it as never-owned land.
              } as any)
              .where(eq(parcelsTable.id, raidPlot.id));

            const evt: GameEvent = {
              id:          randomUUID(),
              type:        "ai_action",
              playerId:    ai.id,
              parcelId:    raidPlot.id,
              description: withFactionVoice(ai.name, "raid", raidPlot.plotId ?? now, `${ai.name} raided plot #${raidPlot.plotId} and withdrew`),
              timestamp:   now,
            };
            await ops.addEvent(evt);
            newEvents.push(evt);
          } catch {}
        }
      }
    }
  }

  if (now - lastSummaryAt > 10 * 60_000) { // one line every 10 minutes: what the AI did and what it could not do
    lastSummaryAt = now;
    const summary = aiLog.summary();
    if (Object.keys(summary).length) console.log("[ai] outcome counts", JSON.stringify(summary));
  }

  ctx.shadow?.logSummaryIfDue(now);

  // Bump turn counter
  await db.update(gameMeta)
    .set({ currentTurn: sql`${gameMeta.currentTurn} + 1`, lastUpdateTs: now })
    .where(eq(gameMeta.id, 1));

  return newEvents;
}

/**
 * AI-01 (AI_LAUNCH_ATOMIC): the constitution's verdict on one AI attack, for EVERY attack path (launchAttack is the only
 * caller of the deploy). The input is built by the same builder the shadow and the human-protection selector use. Human
 * rules apply when AI_HUMAN_PROTECTION supplied this human's facts; the attacker's cooldown is read back as "last attack"
 * (cooldownUntil - 60 s), so the rule refuses exactly while now < attackCooldownUntil.
 */
function authorizeAiAttack(ctx: AiTurnContext, ai: Player, target: AiParcelRow): AttackVerdict {
  const human = target.ownerType === "ai" || !target.ownerId ? null : ctx.humans?.facts?.get(target.ownerId) ?? null;
  const input = buildAttackInput({
    now: ctx.now, aiNameById: ctx.humans?.aiNameById ?? new Map(), inFlight: ctx.aiInFlightById.get(ai.id) ?? 0, state: NO_ATTACKER_HISTORY, human,
    facts: {
      ai: { id: ai.id, name: ai.name, iron: ai.iron, fuel: ai.fuel },
      target: { parcelId: target.id, ownerId: target.ownerId!, ownerType: target.ownerType },
      ownedCount: ctx.protect.plotCount.get(target.ownerId!) ?? 0,
      recoveredAt: ctx.protect.recoveredAt.get(target.ownerId!) ?? null,
      aiInFlightTotal: ctx.aiActiveBattleCount,
    },
  });
  input.attacker.lastAttackAt = lastAttackAtFromCooldown(ai.attackCooldownUntil);
  // buildAttackInput always switches human protection on; here it is on only where the engine loaded this human's facts.
  input.flags = { ...input.flags, humanProtection: !!human };
  return authorizeAttack(input);
}

/** Launch an attack if all safeguards pass; returns true if a battle was created. */
async function launchAttack(
  db: DB,
  ops: AiOps,
  ctx: AiTurnContext,
  ai: Player,
  target: AiParcelRow,
  kind: string,
  reason: string,
  troops: number,
  cooldownMs: number = AI_ATTACK_COOLDOWN_MS,
): Promise<boolean> {
  if (!target || !target.ownerId || target.ownerId === ai.id) return false; // no self-attacks
  if (ctx.battleTargetIds.has(target.id)) return false;                     // no duplicate coverage
  if (!humanShieldAllows(ctx, ai.id, target)) return false;                // every attack path, reconquest included
  if (ctx.aiActiveBattleCount >= AI_MAX_ACTIVE_BATTLES) return false;       // global cap
  if (process.env.AI_ENABLED !== 'true') return false;
  const atomic = atomicLaunchEnabled();
  if (atomic) {
    const verdict = authorizeAiAttack(ctx, ai, target);
    if (!verdict.ok) {
      aiLog.record({ ok: false, action: "attack", faction: ai.name, reason: `refused by authorizeAttack: ${verdict.reason}`, plotId: target.plotId }, ctx.now);
      return false;
    }
  }

  // Shadow mode: what would the candidate governance rules say about this attack? Counted and logged; the attack proceeds regardless.
  if (ctx.shadow) {
    await ctx.shadow.checkAttack({
      ai: { id: ai.id, name: ai.name, iron: ai.iron, fuel: ai.fuel },
      target: { parcelId: target.id, ownerId: target.ownerId, ownerType: target.ownerType },
      ownedCount: ctx.protect.plotCount.get(target.ownerId) ?? 0,
      recoveredAt: ctx.protect.recoveredAt.get(target.ownerId) ?? null,
      aiInFlightTotal: ctx.aiActiveBattleCount,
    });
  }

  try {
    const action: AttackAction = {
      attackerId:      ai.id,
      targetParcelId:  target.id,
      troopsCommitted: troops,
      resourcesBurned: { iron: ATTACK_BASE_COST.iron, fuel: ATTACK_BASE_COST.fuel },
    };
    // Flag on: one operation id per launch and the cooldown travel with the call, and the transaction writes the cooldown.
    // Flag off: the call is exactly main's (one argument; the cooldown is written below, after the deploy).
    const aiLaunch: AiLaunchOptions | undefined = atomic ? { operationId: randomUUID(), cooldownMs, now: ctx.now } : undefined;
    await (aiLaunch ? ops.deployAttack(action, aiLaunch) : ops.deployAttack(action));
    ctx.shadow?.noteAttackLaunched({ attackerName: ai.name, attackerId: ai.id, targetOwnerId: target.ownerId, targetOwnerType: target.ownerType });

    const evt: GameEvent = {
      id:          randomUUID(),
      type:        "ai_action",
      playerId:    ai.id,
      parcelId:    target.id,
      description: withFactionVoice(ai.name, kind as any, target.plotId ?? ctx.now, reason),
      timestamp:   ctx.now,
    };
    await ops.addEvent(evt);
    ctx.newEvents.push(evt);

    // Apply a reasonable cooldown so a faction does not attack every tick. With AI_LAUNCH_ATOMIC the transaction already
    // wrote it with the battle; a second write here would sit outside that transaction.
    if (!atomic) {
      await db.update(playersTable)
        .set({ attackCooldownUntil: ctx.now + cooldownMs } as any)
        .where(eq(playersTable.id, ai.id));
    }

    ctx.aiActiveBattleCount += 1;
    ctx.aiInFlightById.set(ai.id, (ctx.aiInFlightById.get(ai.id) ?? 0) + 1);
    ctx.battleTargetIds.add(target.id);
    // A second faction must not take the same owner's other plot this turn.
    const pc = ctx.protect.plotCount as Map<string, number>;
    pc.set(target.ownerId, (pc.get(target.ownerId) ?? 0) - 1);
    // ...and the human now has a pending AI attack: no other faction piles on this tick.
    const human = target.ownerType === "ai" ? undefined : ctx.humans?.facts?.get(target.ownerId);
    if (human) {
      human.lastAttackedAt = ctx.now;
      if (!human.recentAttackerFactions.includes(ai.name)) human.recentAttackerFactions = [...human.recentAttackerFactions, ai.name];
    }
    aiLog.record({ ok: true, action: "attack", faction: ai.name, plotId: target.plotId }, ctx.now);
    return true;
  } catch (e) {
    aiLog.record({ ok: false, action: "attack", faction: ai.name, reason: e instanceof Error ? e.message.slice(0, 120) : String(e).slice(0, 120), plotId: target.plotId }, ctx.now);
    return false;
  }
}

/**
 * Enemy-owned parcels within range of any owned parcel, excluding already-battling targets and AI plots under protection
 * (an AI faction's last plot, or a faction inside its recovery shield). Uses the per-turn spatial grid: same results, in the
 * same order, as scanning every parcel for every owned parcel.
 */
function enemyPlotsInRange(ai: Player, ownedParcels: AiParcelRow[], ctx: AiTurnContext, range: number): AiParcelRow[] {
  const out: AiParcelRow[] = [];
  const seen = new Set<string>();
  for (const owned of ownedParcels) {
    for (const p of ctx.grid.near(owned.lat, owned.lng, range) as AiParcelRow[]) {
      if (!p.ownerId || p.ownerId === ai.id || p.biome === "water" || ctx.battleTargetIds.has(p.id) || seen.has(p.id)) continue;
      if (!civ.aiMayAttack(p, ctx.protect).ok) continue;
      if (!humanShieldAllows(ctx, ai.id, p)) continue;
      seen.add(p.id);
      out.push(p);
    }
  }
  return out;
}

/**
 * Expedition: strike the nearest rival AI plot at any distance. Only AI-owned land is a
 * valid expedition target (human players are never hit from across the planet), and
 * the usual protections apply (last plot, recovery shield, already under attack).
 */
async function actExpedition(
  db: DB, ops: AiOps, ctx: AiTurnContext,
  ai: Player, ownedParcels: AiParcelRow[], allParcels: AiParcelRow[],
): Promise<boolean> {
  if (!ownedParcels.length) return false;
  let best: AiParcelRow | null = null;
  let bestD = Infinity;
  for (const p of allParcels) {
    if (!p.ownerId || p.ownerId === ai.id || p.ownerType !== "ai" || p.biome === "water") continue;
    if (ctx.battleTargetIds.has(p.id) || !civ.aiMayAttack(p, ctx.protect).ok) continue;
    for (const o of ownedParcels) {
      const d = sphereDistance(o.lat, o.lng, p.lat, p.lng);
      if (d < bestD || (d === bestD && best && p.plotId < best.plotId)) { bestD = d; best = p; }
    }
  }
  if (!best) return false;
  return launchAttack(db, ops, ctx, ai, best, "assault", `${ai.name} launches an expedition against a rival frontier`, 2, AI_EXPEDITION_COOLDOWN_MS);
}

/** NEXUS-7 (expansionist): attack the weakest enemy territory within range. */
async function actExpansionist(
  db: DB, ops: AiOps, ctx: AiTurnContext,
  ai: Player, ownedParcels: AiParcelRow[],
): Promise<boolean> {
  const targets = enemyPlotsInRange(ai, ownedParcels, ctx, AI_ATTACK_RANGE);
  if (targets.length === 0) return false;
  targets.sort((a, b) => a.defenseLevel - b.defenseLevel); // weakest first
  return launchAttack(db, ops, ctx, ai, targets[0], "assault", `${ai.name} strikes a weak enemy outpost`, 1);
}

/** VANGUARD (raider): strike the most valuable / vulnerable enemy plot in range. */
async function actRaider(
  db: DB, ops: AiOps, ctx: AiTurnContext,
  ai: Player, ownedParcels: AiParcelRow[], allAiPlayers: any[],
): Promise<boolean> {
  const range = AI_ATTACK_RANGE * 1.4; // raiders roam wider
  const targets = enemyPlotsInRange(ai, ownedParcels, ctx, range);
  if (targets.length === 0) return false;
  const nexus = allAiPlayers.find((p) => p.name === "NEXUS-7");
  const nexusTargets = nexus ? targets.filter((p) => p.ownerId === nexus.id) : [];
  const pool = nexusTargets.length > 0 ? nexusTargets : targets;
  // Richest first, then least-defended.
  pool.sort((a, b) => (b.richness - a.richness) - (a.defenseLevel - b.defenseLevel));
  return launchAttack(db, ops, ctx, ai, pool[0], "assault", `${ai.name} raids a high-value enemy plot`, 2);
}

/** KRONOS (defensive): fortify home, then counterattack NEXUS-7 when it gets close. */
async function actDefensive(
  db: DB, ops: AiOps, ctx: AiTurnContext,
  ai: Player, ownedParcels: AiParcelRow[], allAiPlayers: any[],
): Promise<boolean> {
  const nexus = allAiPlayers.find((p) => p.name === "NEXUS-7");
  if (nexus) {
    for (const owned of ownedParcels) {
      const near = (ctx.grid.near(owned.lat, owned.lng, KRONOS_THREAT_RANGE) as AiParcelRow[]).find(
        (p) => p.ownerId === nexus.id && !ctx.battleTargetIds.has(p.id) && civ.aiMayAttack(p, ctx.protect).ok,
      );
      if (near) {
        const hit = await launchAttack(db, ops, ctx, ai, near, "assault", `${ai.name} counterattacks NEXUS-7`, 1);
        if (hit) return true;
      }
    }
  }

  // Otherwise fortify: upgrade the weakest defended owned parcel.
  const weak = ownedParcels
    .filter((p) => p.defenseLevel < 5)
    .sort((a, b) => a.defenseLevel - b.defenseLevel)[0];
  // Reserve rule: never fortify below the cost of one counterattack (a fortifying faction used to drain itself to 0 and never strike).
  if (weak && ai.iron >= UPGRADE_COSTS.defense.iron + civ.POLICY.attackReserve.iron && ai.fuel >= UPGRADE_COSTS.defense.fuel + civ.POLICY.attackReserve.fuel) {
    if (process.env.AI_ENABLED === 'true') {
      try {
        await ops.upgradeBase({ playerId: ai.id, parcelId: weak.id, upgradeType: "defense" });
        const evt: GameEvent = {
          id: randomUUID(), type: "ai_action", playerId: ai.id, parcelId: weak.id,
          description: withFactionVoice(ai.name, "expand", weak.plotId ?? ctx.now, `${ai.name} fortifies defenses`),
          timestamp: ctx.now,
        };
        await ops.addEvent(evt);
        ctx.newEvents.push(evt);
        return true;
      } catch (e) {
        aiLog.record({ ok: false, action: "fortify", faction: ai.name, reason: e instanceof Error ? e.message.slice(0, 120) : String(e).slice(0, 120), plotId: weak.plotId }, ctx.now);
      }
    }
  }
  return false;
}

/** SPECTRE (economic): only attack once stockpiled, targeting the richest enemy plot. */
async function actEconomic(
  db: DB, ops: AiOps, ctx: AiTurnContext,
  ai: Player, ownedParcels: AiParcelRow[],
): Promise<boolean> {
  if (ai.iron + ai.fuel < SPECTRE_ATTACK_RESOURCE_MIN) return false; // build first
  const targets = enemyPlotsInRange(ai, ownedParcels, ctx, AI_ATTACK_RANGE);
  if (targets.length === 0) return false;
  targets.sort((a, b) => b.richness - a.richness); // strategic / high-yield first
  return launchAttack(db, ops, ctx, ai, targets[0], "assault", `${ai.name} strikes a high-yield territory`, 1);
}

// ── Personality steps: recover, expand, build ────────────────────────────────

/** Pay a resource cost; the SQL guard makes it impossible to go below zero. False when the faction cannot afford it. */
async function charge(db: DB, aiId: string, cost: civ.Resources): Promise<boolean> {
  const rows = await db.update(playersTable)
    .set({ iron: sql`${playersTable.iron} - ${cost.iron}`, fuel: sql`${playersTable.fuel} - ${cost.fuel}` } as any)
    .where(and(eq(playersTable.id, aiId), gte(playersTable.iron, cost.iron), gte(playersTable.fuel, cost.fuel)))
    .returning({ id: playersTable.id });
  return rows.length > 0;
}
async function refund(db: DB, aiId: string, cost: civ.Resources): Promise<void> {
  await db.update(playersTable)
    .set({ iron: sql`${playersTable.iron} + ${cost.iron}`, fuel: sql`${playersTable.fuel} + ${cost.fuel}` } as any)
    .where(eq(playersTable.id, aiId));
}

const errText = (e: unknown) => (e instanceof Error ? e.message.slice(0, 120) : String(e).slice(0, 120));

/** Recovery timestamps from world history (events written by stepRecover), so cooldowns survive a restart. */
/** Null when history cannot be read: the next turn retries, and no faction recovers meanwhile. */
async function loadRecoveries(db: DB, now: number): Promise<Map<string, number[]> | null> {
  const out = new Map<string, number[]>();
  try {
    const rows = await db
      .select({ playerId: gameEventsTable.playerId, ts: gameEventsTable.ts })
      .from(gameEventsTable)
      .where(and(
        eq(gameEventsTable.type, "ai_action"),
        like(gameEventsTable.description, `${civ.RECOVERY_EVENT_PREFIX}%`),
        gte(gameEventsTable.ts, now - civ.POLICY.recovery.windowMs),
      ));
    for (const r of rows) out.set(r.playerId, [...(out.get(r.playerId) ?? []), Number(r.ts)]);
  } catch (e) {
    aiLog.record({ ok: false, action: "respawn", faction: "world", reason: `could not read recovery history: ${errText(e)}` }, now);
    return null;
  }
  return out;
}

/**
 * A faction with no territory re-founds itself on suitable never-owned land near its homeland, subject to a cooldown,
 * a daily limit and a shield. purchaseLand's own conditional claim guarantees nothing owned can be overwritten.
 */
async function stepRecover(db: DB, ops: AiOps, ctx: AiTurnContext, ai: Player, allParcels: AiParcelRow[]): Promise<boolean> {
  const homelandPlotId = civ.HOMELAND_PLOT_ID[ai.name];
  const homeland = homelandPlotId == null ? null : (allParcels.find((p) => p.plotId === homelandPlotId) as AiPlot | undefined) ?? null;
  if (!recoveryMemory) { aiLog.record({ ok: false, action: "respawn", faction: ai.name, reason: "recovery history unavailable" }, ctx.now); return false; }
  const plan = civ.planRecovery({
    faction: ai.name, ownedCount: 0, now: ctx.now, pastRecoveries: recoveryMemory?.get(ai.id) ?? [], homeland, grid: ctx.grid,
  });
  if (!plan.ok) { aiLog.record({ ok: false, action: "respawn", faction: ai.name, reason: plan.reason }, ctx.now); return false; }
  try {
    await ops.purchaseLand({ playerId: ai.id, parcelId: plan.plot.id });
  } catch (e) {
    aiLog.record({ ok: false, action: "respawn", faction: ai.name, reason: errText(e), plotId: plan.plot.plotId }, ctx.now);
    return false;
  }
  // The land is ours now: record the cooldown and shield before anything else can fail.
  recoveryMemory.set(ai.id, [...(recoveryMemory.get(ai.id) ?? []), ctx.now]);
  (ctx.protect.recoveredAt as Map<string, number>).set(ai.id, ctx.now);
  const evt: GameEvent = {
    id: randomUUID(), type: "ai_action", playerId: ai.id, parcelId: plan.plot.id,
    description: civ.recoveryEventText(ai.name, plan), timestamp: ctx.now,
  };
  await recordEvent(ops, ctx, evt, ai.name);
  aiLog.record({ ok: true, action: "respawn", faction: ai.name, plotId: plan.plot.plotId }, ctx.now);
  return true;
}

/** Nearest plot owned by anyone else to this faction's first plot (a raider pushes toward the frontier). */
function nearestOther(ai: Player, ownedParcels: AiParcelRow[], allParcels: AiParcelRow[]): { lat: number; lng: number } | null {
  if (!ownedParcels.length) return null;
  const from = ownedParcels[0];
  let best: AiParcelRow | null = null;
  let bestD = Infinity;
  for (const p of allParcels) {
    if (!p.ownerId || p.ownerId === ai.id) continue;
    const d = sphereDistance(from.lat, from.lng, p.lat, p.lng);
    if (d < bestD) { bestD = d; best = p; }
  }
  return best ? { lat: best.lat, lng: best.lng } : null;
}

/** Every personality expands; its behaviour decides WHERE (economic: richest, defensive: compact, raider: toward the front). It costs resources and is capped by land share. */
async function stepExpand(
  db: DB, ops: AiOps, ctx: AiTurnContext, ai: Player, behavior: Behavior, ownedParcels: AiParcelRow[], allParcels: AiParcelRow[],
): Promise<boolean> {
  const gate = civ.mayExpand({ iron: ai.iron, fuel: ai.fuel }, ownedParcels.length);
  if (!gate.ok) { aiLog.record({ ok: false, action: "expand", faction: ai.name, reason: gate.reason }, ctx.now); return false; }
  const targets = expansionTargets(ownedParcels, ctx.grid);
  if (!targets.length) { aiLog.record({ ok: false, action: "expand", faction: ai.name, reason: "no free land in range" }, ctx.now); return false; }
  const enemy = behavior === "raider" ? nearestOther(ai, ownedParcels, allParcels) : null;
  const target = chooseExpansionTarget(behavior, targets, ownedParcels, enemy, Math.random());
  if (!target) return false;
  ctx.shadow?.checkExpand({ ai: { name: ai.name, iron: ai.iron, fuel: ai.fuel }, ownedCount: ownedParcels.length, targetParcelId: target.id });
  if (!(await charge(db, ai.id, civ.POLICY.expansionCost))) {
    aiLog.record({ ok: false, action: "expand", faction: ai.name, reason: "cannot afford the expansion cost" }, ctx.now);
    return false;
  }
  try {
    await ops.purchaseLand({ playerId: ai.id, parcelId: target.id });
  } catch (e) {
    await refund(db, ai.id, civ.POLICY.expansionCost);
    aiLog.record({ ok: false, action: "expand", faction: ai.name, reason: errText(e), plotId: target.plotId }, ctx.now);
    return false;
  }
  ctx.shadow?.noteExpanded(ai.name);
  const evt: GameEvent = {
    id: randomUUID(), type: "ai_action", playerId: ai.id, parcelId: target.id,
    description: withFactionVoice(ai.name, "expand", target.plotId ?? ctx.now, `${ai.name} expanded its territory`), timestamp: ctx.now,
  };
  await recordEvent(ops, ctx, evt, ai.name);
  aiLog.record({ ok: true, action: "expand", faction: ai.name, plotId: target.plotId }, ctx.now);
  return true;
}

/** History is best effort once the action itself succeeded: a failed write is logged, not treated as a failed action. */
async function recordEvent(ops: AiOps, ctx: AiTurnContext, evt: GameEvent, faction: string): Promise<void> {
  try {
    await ops.addEvent(evt);
    ctx.newEvents.push(evt);
  } catch (e) {
    aiLog.record({ ok: false, action: "expand", faction, reason: `history write failed: ${errText(e)}` }, ctx.now);
  }
}

/** Construction for every personality (KRONOS fortifies, SPECTRE invests in yield, ...), always leaving one attack in reserve. */
async function stepBuild(ops: AiOps, ctx: AiTurnContext, ai: Player, behavior: Behavior, ownedParcels: AiParcelRow[]): Promise<boolean> {
  const choice = civ.chooseBuild(behavior, ownedParcels, { iron: ai.iron, fuel: ai.fuel }, buildLedger, ctx.now);
  if (!choice) return false;
  try {
    await ops.upgradeBase({ playerId: ai.id, parcelId: choice.parcelId, upgradeType: choice.type });
  } catch (e) {
    buildLedger.refuse(choice.parcelId, choice.type, ctx.now); // e.g. already at its maximum: do not retry every turn
    aiLog.record({ ok: false, action: "fortify", faction: ai.name, reason: errText(e), plotId: choice.plotId }, ctx.now);
    return false;
  }
  buildLedger.recordBuild(choice.parcelId, choice.type);
  const evt: GameEvent = {
    id: randomUUID(), type: "ai_action", playerId: ai.id, parcelId: choice.parcelId,
    description: withFactionVoice(ai.name, "expand", choice.plotId ?? ctx.now, `${ai.name} invests in ${choice.type} at plot #${choice.plotId}`), timestamp: ctx.now,
  };
  await recordEvent(ops, ctx, evt, ai.name);
  aiLog.record({ ok: true, action: "fortify", faction: ai.name, plotId: choice.plotId }, ctx.now);
  return true;
}
