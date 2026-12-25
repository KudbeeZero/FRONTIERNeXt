/**
 * AI governance, SHADOW MODE (AI-01). Off unless AI_GOVERNANCE_SHADOW=1 (or "true").
 *
 * Before an AI faction attacks or expands, the engine asks this module what the candidate rules in
 * shared/aiGovernance.ts WOULD have said, with real inputs. The answer is counted and logged. It is never acted on:
 *
 *   - it never blocks, reorders or changes an action, and it never writes to the database;
 *   - every entry point catches its own errors, so a shadow fault cannot reach the AI turn;
 *   - the only waiting it can cause is one bounded, read-only lookup per human target per tick (timeout below);
 *   - it uses no randomness, and no clock for any decision: the tick's `now` is passed in. `performance.now` only times its own
 *     calls (summary.shadowTime), so the delay it adds is measured rather than assumed.
 *
 * Policy under test: military humanProtection ON and requireOfficer OFF (no Officer system exists yet, so availability
 * cannot be judged), and the territory preset `humanFirst` (6 a day, 2 h apart, caps, human reserve, owner 2026-12-24).
 * A human's faction membership is read at the moment of the attack.
 *
 * Known approximations, stated so nobody over-reads the counts:
 *   - "last seen" is the human's latest game event in the last 10 minutes (there is no presence column). A player who is
 *     only looking at the map is counted as offline.
 *   - "account age" is the human's first game event.
 *   - Pacing memory (last attack, expansion hours) lives in this process; after a restart it starts empty, so spacing and
 *     daily-limit denials are under-counted until the process has run a while.
 *   - Recovery re-founding (a faction with no land) is not an expansion and is not evaluated.
 */
import { and, eq, gte, or, sql } from "drizzle-orm";
import type { db as Db } from "../db";
import { players as playersTable, gameEvents as gameEventsTable, battles as battlesTable } from "../db-schema";
import {
  authorizeAttack, mayExpand, MILITARY_POLICY, TERRITORY_POLICIES,
  type AttackInput, type AttackVerdict, type ExpansionVerdict, type Faction, type WorldCounts,
} from "@shared/aiGovernance";
import { sanitizeFaction } from "@shared/factionIdentity";

type DB = typeof Db;

const HOUR_MS = 3_600_000;
const SUMMARY_EVERY_MS = 10 * 60_000;
const MAX_ACTION_IDS = 500;
const MAX_STAMPS = 200;
const ACTIVITY_CACHE_MS = 15_000;
const BATTLE_LOOKBACK_MS = 2 * HOUR_MS;

export function shadowEnabled(env: Record<string, string | undefined> = process.env): boolean {
  const v = env.AI_GOVERNANCE_SHADOW;
  return v === "1" || v === "true";
}

function envNumber(env: Record<string, string | undefined>, key: string, fallback: number): number {
  const n = Number(env[key]);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

// ── What is known about a human target, read at the time of the attack ──────

export interface HumanFacts {
  /** Faction the human has joined, or null. */
  affiliation: Faction | null;
  /** First recorded activity. */
  createdAt: number | null;
  /** Latest game event inside the offline window, or null when there is none. */
  lastSeenAt: number | null;
  lastAttackedAt: number | null;
  lastLostParcelAt: number | null;
  recentAttackerFactions: Faction[];
}

export interface BattleFact {
  attackerId: string;
  startTs: number;
  resolveTs: number;
  status: string;
  outcome: string | null;
}

/** Fold the battles fought against one human into the three facts the military rules read. */
export function foldBattleFacts(
  battles: readonly BattleFact[], aiNameById: ReadonlyMap<string, string>, now: number,
): Pick<HumanFacts, "lastAttackedAt" | "lastLostParcelAt" | "recentAttackerFactions"> {
  let lastAttackedAt: number | null = null;
  let lastLostParcelAt: number | null = null;
  const recent = new Set<string>();
  for (const b of battles) {
    const aiName = aiNameById.get(b.attackerId);
    if (aiName) {
      lastAttackedAt = Math.max(lastAttackedAt ?? 0, b.startTs);
      if (b.status === "pending" || now - b.startTs < MILITARY_POLICY.pileOnWindowMs) recent.add(aiName);
    }
    if (b.status === "resolved" && b.outcome === "attacker_wins") lastLostParcelAt = Math.max(lastLostParcelAt ?? 0, b.resolveTs);
  }
  return { lastAttackedAt, lastLostParcelAt, recentAttackerFactions: [...recent] };
}

// ── State and counters (process lifetime) ───────────────────────────────────

type ActionKind = "attack" | "expand";

export interface ActionSummary {
  evaluated: number;
  wouldAllow: number;
  wouldDeny: number;
  /** The reported reason of each would-be denial (first failing rule). */
  byFirstReason: Record<string, number>;
  /** Every failing rule counted separately, so a rule hidden behind a higher-priority one still shows. */
  byAnyRule: Record<string, number>;
  byFaction: Record<string, number>;
}
export interface ShadowSummary {
  attack: ActionSummary; expand: ActionSummary; humanFactsUnavailable: number; errors: number;
  /** Wall time spent inside shadow calls (the most any single call held up the AI turn). */
  shadowTime: { calls: number; totalMs: number; maxMs: number };
}

const emptyAction = (): ActionSummary => ({ evaluated: 0, wouldAllow: 0, wouldDeny: 0, byFirstReason: {}, byAnyRule: {}, byFaction: {} });
const bump = (m: Record<string, number>, k: string) => { m[k] = (m[k] ?? 0) + 1; };

export class ShadowState {
  /** Authorization requests already evaluated (duplicate detection). Bounded. */
  recentActionIds: string[] = [];
  lastAttackAt = new Map<string, number>();
  /** Hour stamps of each faction's observed expansions. */
  expandedAtH = new Map<string, number[]>();
  firstSeen = new Map<string, number>();
  activity: { at: number; lastTs: Map<string, number> } | null = null;
  lastSummaryAt = 0;
  private c = { attack: emptyAction(), expand: emptyAction(), humanFactsUnavailable: 0, errors: 0 };
  private busy = { calls: 0, totalMs: 0, maxMs: 0 };
  private logged = new Map<string, { at: number; suppressed: number }>();

  reset(): void {
    this.recentActionIds = []; this.lastAttackAt.clear(); this.expandedAtH.clear(); this.firstSeen.clear();
    this.activity = null; this.lastSummaryAt = 0; this.logged.clear();
    this.c = { attack: emptyAction(), expand: emptyAction(), humanFactsUnavailable: 0, errors: 0 };
    this.busy = { calls: 0, totalMs: 0, maxMs: 0 };
  }

  addBusy(ms: number): void { this.busy.calls++; this.busy.totalMs += ms; this.busy.maxMs = Math.max(this.busy.maxMs, ms); }

  pushActionId(id: string): void {
    this.recentActionIds.push(id);
    if (this.recentActionIds.length > MAX_ACTION_IDS) this.recentActionIds.splice(0, this.recentActionIds.length - MAX_ACTION_IDS);
  }

  count(action: ActionKind, faction: string, firstReason: string | null, allRules: readonly string[]): void {
    const a = this.c[action];
    a.evaluated++;
    if (firstReason === null) { a.wouldAllow++; return; }
    a.wouldDeny++;
    bump(a.byFirstReason, firstReason);
    for (const r of allRules) bump(a.byAnyRule, r);
    bump(a.byFaction, faction);
  }
  factsUnavailable(): void { this.c.humanFactsUnavailable++; }
  error(): void { this.c.errors++; }

  summary(): ShadowSummary {
    const copy = (a: ActionSummary): ActionSummary => ({ ...a, byFirstReason: { ...a.byFirstReason }, byAnyRule: { ...a.byAnyRule }, byFaction: { ...a.byFaction } });
    const r1 = (n: number) => Math.round(n * 10) / 10;
    return {
      attack: copy(this.c.attack), expand: copy(this.c.expand), humanFactsUnavailable: this.c.humanFactsUnavailable, errors: this.c.errors,
      shadowTime: { calls: this.busy.calls, totalMs: r1(this.busy.totalMs), maxMs: r1(this.busy.maxMs) },
    };
  }

  /** Log throttle per (action, faction, rule). A window of 0 logs every denial. */
  logDecision(key: string, now: number, windowMs: number): { log: boolean; suppressed: number } {
    if (windowMs <= 0) return { log: true, suppressed: 0 };
    const prev = this.logged.get(key);
    if (!prev || now - prev.at >= windowMs) { this.logged.set(key, { at: now, suppressed: 0 }); return { log: true, suppressed: prev?.suppressed ?? 0 }; }
    prev.suppressed++;
    return { log: false, suppressed: 0 };
  }
}

/** The one process-wide instance the engine uses. */
export const shadowState = new ShadowState();
export const resetShadow = (): void => shadowState.reset();
export const aiGovernanceShadowSummary = (): ShadowSummary => shadowState.summary();

// ── Building the rule input from what the engine knows ──────────────────────

export interface AttackCheck {
  ai: { id: string; name: string; iron: number; fuel: number };
  target: { parcelId: string; ownerId: string; ownerType: string | null };
  /** Plots the owner holds, after plots already under attack are set aside (the engine's own last-plot count). */
  ownedCount: number;
  recoveredAt: number | null;
  /** AI battles in flight, all factions. */
  aiInFlightTotal: number;
}

export function buildAttackInput(a: {
  now: number; aiNameById: ReadonlyMap<string, string>; inFlight: number; state: ShadowState; facts: AttackCheck; human: HumanFacts | null;
}): AttackInput {
  const { now, facts: f, human } = a;
  const ownerKind = f.target.ownerType === "ai" ? "ai" : "human";
  return {
    now,
    actionId: `${now}|${f.ai.id}|${f.target.parcelId}`,
    attacker: {
      faction: f.ai.name,
      lastAttackAt: a.state.lastAttackAt.get(f.ai.name) ?? null,
      inFlight: a.inFlight,
      resources: { iron: f.ai.iron, fuel: f.ai.fuel },
      officersAvailable: 0,
    },
    target: {
      // The AI engine only reads and attacks whole parcels; there is no subplot path to describe here.
      kind: "parcel",
      ownerKind,
      ownerFaction: ownerKind === "ai" ? a.aiNameById.get(f.target.ownerId) ?? null : null,
      affiliation: human?.affiliation ?? null,
      ownedCount: f.ownedCount,
      recoveredAt: f.recoveredAt,
      lastAttackedAt: human?.lastAttackedAt ?? null,
      lastLostParcelAt: human?.lastLostParcelAt ?? null,
      createdAt: human?.createdAt ?? null,
      lastSeenAt: human?.lastSeenAt ?? null,
      recentAttackerFactions: human?.recentAttackerFactions ?? [],
    },
    world: { aiInFlight: f.aiInFlightTotal, recentActionIds: a.state.recentActionIds },
    flags: { humanProtection: true, requireOfficer: false },
  };
}

// ── One AI tick ─────────────────────────────────────────────────────────────

export interface ShadowParcel { biome: string; ownerId: string | null; ownerType: string | null; purchasePriceAlgo: number | null }

export interface ShadowTurnOptions {
  now: number;
  aiNameById: ReadonlyMap<string, string>;
  /** Unresolved attacks per AI id at the start of the tick; updated as attacks launch. */
  inFlightByAttacker: Map<string, number>;
  parcels: readonly ShadowParcel[];
  state: ShadowState;
  sink: (line: string) => void;
  logWindowMs: number;
  factsTimeoutMs: number;
  loadHumanFacts: (ownerId: string, now: number) => Promise<HumanFacts>;
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("timeout")), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}

const PREFIX = "[ai-governance-shadow]";

export class ShadowTurn {
  private readonly lookups = new Map<string, Promise<HumanFacts | null>>();
  private readonly resolved = new Map<string, HumanFacts>();
  private world: WorldCounts | null = null;

  constructor(private readonly o: ShadowTurnOptions) {}

  /** What would the candidate military rules say about this attack? Counts and logs; the caller carries on regardless. */
  async checkAttack(f: AttackCheck): Promise<void> {
    const t0 = performance.now();
    try {
      const isHuman = f.target.ownerType !== "ai";
      const human = isHuman ? await this.humanFacts(f.target.ownerId) : null;
      const input = buildAttackInput({
        now: this.o.now, aiNameById: this.o.aiNameById, inFlight: this.o.inFlightByAttacker.get(f.ai.id) ?? 0,
        state: this.o.state, facts: f, human,
      });
      if (isHuman && !human) {
        // Without the human's record those rules cannot be judged: skip them, and say that they were skipped.
        input.flags = { ...input.flags, humanProtection: false };
        this.o.state.factsUnavailable();
      }
      const verdict: AttackVerdict = authorizeAttack(input);
      this.o.state.pushActionId(input.actionId);
      this.record("attack", f.ai.name, f.target.parcelId, verdict.ok ? null : verdict.reason, verdict.ok ? [] : verdict.allFailures);
    } catch {
      this.o.state.error();
    } finally {
      this.o.state.addBusy(performance.now() - t0);
    }
  }

  /** The attack went ahead: later checks in this tick, and later ticks, must see it. */
  noteAttackLaunched(a: { attackerName: string; attackerId: string; targetOwnerId: string; targetOwnerType: string | null }): void {
    try {
      this.o.state.lastAttackAt.set(a.attackerName, this.o.now);
      this.o.inFlightByAttacker.set(a.attackerId, (this.o.inFlightByAttacker.get(a.attackerId) ?? 0) + 1);
      const human = a.targetOwnerType === "ai" ? undefined : this.resolved.get(a.targetOwnerId);
      if (human) {
        human.lastAttackedAt = this.o.now;
        if (!human.recentAttackerFactions.includes(a.attackerName)) human.recentAttackerFactions = [...human.recentAttackerFactions, a.attackerName];
      }
    } catch {
      this.o.state.error();
    }
  }

  /** Would the human-first territory policy have allowed this purchase? */
  checkExpand(f: { ai: { name: string; iron: number; fuel: number }; ownedCount: number; targetParcelId: string }): void {
    const t0 = performance.now();
    try {
      const nowH = this.o.now / HOUR_MS;
      const stamps = (this.o.state.expandedAtH.get(f.ai.name) ?? []).filter((h) => h <= nowH);
      const verdict: ExpansionVerdict = mayExpand(
        { plots: f.ownedCount, iron: f.ai.iron, fuel: f.ai.fuel, lastExpandH: stamps.length ? Math.max(...stamps) : null, expandedAtH: stamps },
        this.worldCounts(), nowH, TERRITORY_POLICIES.humanFirst,
      );
      this.record("expand", f.ai.name, f.targetParcelId, verdict.ok ? null : verdict.reason, verdict.ok ? [] : [verdict.reason]);
    } catch {
      this.o.state.error();
    } finally {
      this.o.state.addBusy(performance.now() - t0);
    }
  }

  noteExpanded(factionName: string): void {
    try {
      const nowH = this.o.now / HOUR_MS;
      const kept = (this.o.state.expandedAtH.get(factionName) ?? []).filter((h) => nowH - h < 48);
      kept.push(nowH);
      this.o.state.expandedAtH.set(factionName, kept.slice(-MAX_STAMPS));
    } catch {
      this.o.state.error();
    }
  }

  /** One summary line every ten minutes, only once something has been evaluated. */
  logSummaryIfDue(now: number): void {
    try {
      const s = this.o.state;
      if (now - s.lastSummaryAt < SUMMARY_EVERY_MS) return;
      s.lastSummaryAt = now;
      const sum = s.summary();
      if (sum.attack.evaluated + sum.expand.evaluated === 0) return;
      this.o.sink(`${PREFIX} ${JSON.stringify({ event: "summary", ...sum })}`);
    } catch {
      this.o.state.error();
    }
  }

  private humanFacts(ownerId: string): Promise<HumanFacts | null> {
    let p = this.lookups.get(ownerId);
    if (!p) {
      p = withTimeout(this.o.loadHumanFacts(ownerId, this.o.now), this.o.factsTimeoutMs)
        .then((facts) => { this.resolved.set(ownerId, facts); return facts; })
        .catch(() => null);
      this.lookups.set(ownerId, p);
    }
    return p;
  }

  private worldCounts(): WorldCounts {
    if (this.world) return this.world;
    let buyable = 0, freeLand = 0, aiPlots = 0;
    for (const p of this.o.parcels) {
      if (p.biome === "water") continue;
      buyable++;
      if (!p.ownerId) { if (p.purchasePriceAlgo != null) freeLand++; }
      else if (p.ownerType === "ai") aiPlots++;
    }
    return (this.world = { buyable, freeLand, aiPlots });
  }

  private record(action: ActionKind, faction: string, targetId: string, firstReason: string | null, allRules: readonly string[]): void {
    this.o.state.count(action, faction, firstReason, allRules);
    if (firstReason === null) return;
    const gate = this.o.state.logDecision(`${action}|${faction}|${firstReason}`, this.o.now, this.o.logWindowMs);
    if (!gate.log) return;
    const line = { event: "would_deny", action, rule: firstReason, faction, target: targetId, reasons: allRules, ...(gate.suppressed ? { suppressed: gate.suppressed } : {}) };
    try { this.o.sink(`${PREFIX} ${JSON.stringify(line)}`); } catch { /* a closed log must not reach the AI turn */ }
  }
}

// ── Reading a human's record (read-only) ────────────────────────────────────

export async function loadHumanFacts(
  db: DB, ownerId: string, now: number, aiNameById: ReadonlyMap<string, string>, state: ShadowState,
): Promise<HumanFacts> {
  const needFirst = !state.firstSeen.has(ownerId);
  const needActivity = !state.activity || now - state.activity.at >= ACTIVITY_CACHE_MS;
  const [profile, first, activity, battles] = await Promise.all([
    db.select({ f: playersTable.playerFactionId }).from(playersTable).where(eq(playersTable.id, ownerId)),
    needFirst
      ? db.select({ first: sql<number | null>`min(${gameEventsTable.ts})` }).from(gameEventsTable).where(eq(gameEventsTable.playerId, ownerId))
      : Promise.resolve(null),
    needActivity
      ? db.select({ playerId: gameEventsTable.playerId, ts: gameEventsTable.ts }).from(gameEventsTable).where(gte(gameEventsTable.ts, now - MILITARY_POLICY.offlineAfterMs))
      : Promise.resolve(null),
    db.select({
      attackerId: battlesTable.attackerId, startTs: battlesTable.startTs, resolveTs: battlesTable.resolveTs,
      status: battlesTable.status, outcome: battlesTable.outcome,
    }).from(battlesTable).where(and(
      eq(battlesTable.defenderId, ownerId),
      or(eq(battlesTable.status, "pending"), gte(battlesTable.startTs, now - BATTLE_LOOKBACK_MS)),
    )),
  ]);
  if (first) {
    const t = Number(first[0]?.first);
    if (Number.isFinite(t) && t > 0) state.firstSeen.set(ownerId, t);
  }
  if (activity) {
    const lastTs = new Map<string, number>();
    for (const r of activity) lastTs.set(r.playerId, Math.max(lastTs.get(r.playerId) ?? 0, Number(r.ts)));
    state.activity = { at: now, lastTs };
  }
  return {
    affiliation: sanitizeFaction(profile[0]?.f ?? null),
    createdAt: state.firstSeen.get(ownerId) ?? null,
    lastSeenAt: state.activity?.lastTs.get(ownerId) ?? null,
    ...foldBattleFacts(battles, aiNameById, now),
  };
}

// ── The engine's one entry point ────────────────────────────────────────────

/** Null when shadow mode is off, so the engine pays nothing and cannot be affected. */
export function beginShadowTurn(
  db: DB,
  a: { now: number; aiPlayers: ReadonlyArray<{ id: string; name: string }>; activeBattles: ReadonlyArray<{ attackerId: string }>; parcels: readonly ShadowParcel[] },
  env: Record<string, string | undefined> = process.env,
): ShadowTurn | null {
  if (!shadowEnabled(env)) return null;
  try {
    const aiNameById = new Map(a.aiPlayers.map((p) => [p.id, p.name] as const));
    const inFlight = new Map<string, number>();
    for (const b of a.activeBattles) inFlight.set(b.attackerId, (inFlight.get(b.attackerId) ?? 0) + 1);
    return new ShadowTurn({
      now: a.now, aiNameById, inFlightByAttacker: inFlight, parcels: a.parcels, state: shadowState,
      sink: (line) => console.log(line),
      logWindowMs: envNumber(env, "AI_GOVERNANCE_SHADOW_LOG_WINDOW_MS", 0),
      factsTimeoutMs: envNumber(env, "AI_GOVERNANCE_SHADOW_FACTS_TIMEOUT_MS", 1500),
      loadHumanFacts: (ownerId, now) => loadHumanFacts(db, ownerId, now, aiNameById, shadowState),
    });
  } catch {
    shadowState.error();
    return null; // a shadow fault must never reach the AI turn
  }
}
