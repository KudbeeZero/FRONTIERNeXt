/**
 * AI-01: the atomic part of an AI attack launch. Pure: no database, no thresholds of its own.
 *
 * Off unless AI_LAUNCH_ATOMIC=true (exactly). With the flag off nothing here is consulted and `deployAttack` behaves as
 * it did before this unit, for the AI and for humans.
 *
 * What it adds when on:
 *   - AI launch options travel as a SECOND, server-only parameter of `deployAttack` (`AiLaunchOptions`). They are never
 *     part of `AttackAction` or `attackActionSchema`, so no client body can carry them;
 *   - the in-transaction verdict (`judgeAtomicLaunch`) is `authorizeAttack` from shared/aiGovernance itself, narrowed to
 *     the three rules that depend on state another launch can change: the attacker's cooldown, its in-flight cap and the
 *     global in-flight cap. The numbers are MILITARY_POLICY's; none is re-typed here;
 *   - one transaction-scoped advisory lock, `AI_LAUNCH_ADVISORY_KEY`, orders every AI launch. It is taken BEFORE any row lock
 *     and human attacks never take it, so a human attack never waits on it and the lock order cannot deadlock.
 *
 * Why one key and not one per faction: the per-faction cap is already serialised by the attacker's row lock, but the
 * global cap counts every faction, so only a single shared lock makes it exact.
 *
 * The key is a fixed constant. No other pg_advisory call exists in this package (grepped when this unit was written), so it
 * cannot collide; a test pins that this is the only advisory key used by the storage layer.
 */
import { authorizeAttack, MILITARY_POLICY, type AttackInput, type AttackRule } from "@shared/aiGovernance";

export function atomicLaunchEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.AI_LAUNCH_ATOMIC === "true";
}

/**
 * The one advisory-lock key that orders AI launches. It guards the count-then-insert of in-flight battles: two AI launches
 * must not both read "a slot is free" before either commits. It is GLOBAL (one key, not one per faction) because the global
 * in-flight cap spans every faction; the attacker's row lock already serialises a single faction, but only a shared key
 * makes the world count exact. Taken with pg_advisory_xact_lock (released at commit or rollback, never the session form) as
 * the FIRST statement of an AI launch's transaction, before any row lock; human attacks never take it.
 * grep pg_advisory: no other key in the package.
 */
export const AI_LAUNCH_ADVISORY_KEY = 7_410_001_001;

/** Server-only launch options: the second parameter of `deployAttack`. Never part of `AttackAction`. */
export interface AiLaunchOptions {
  /** Unique per launch. It becomes the battle id (a primary key), so a retried launch returns the same battle. */
  operationId: string;
  /** How long the faction is on cooldown after this launch (60 s for an assault, longer for an expedition). */
  cooldownMs: number;
  /** The launch time; defaults to the clock inside the transaction. */
  now?: number;
}

/** The constitution's rules that depend on state another concurrent launch can change. */
export const ATOMIC_LAUNCH_RULES: readonly AttackRule[] = ["ATTACKER_COOLDOWN", "FACTION_IN_FLIGHT_CAP", "GLOBAL_IN_FLIGHT_CAP"];

export type LaunchVerdict = { ok: true } | { ok: false; reason: AttackRule; allFailures: AttackRule[] };

/**
 * The constitution measures its cooldown from the last attack; the game stores the cooldown's end. The two agree when
 * `lastAttackAt = cooldownUntil - attackerCooldownMs`: the rule then refuses exactly while `now < cooldownUntil`
 * (a longer expedition cooldown stays longer).
 */
export function lastAttackAtFromCooldown(cooldownUntil: number | null | undefined): number | null {
  return cooldownUntil && cooldownUntil > 0 ? cooldownUntil - MILITARY_POLICY.attackerCooldownMs : null;
}

/** Facts that can only be read safely while the launch lock and the attacker row are held. */
export interface AtomicLaunchFacts {
  now: number;
  faction: string;
  /** From the LOCKED attacker row. */
  cooldownUntil: number | null | undefined;
  /** Pending battles of this faction, counted inside the lock. */
  factionInFlight: number;
  /** Pending battles of every AI faction, counted inside the lock. */
  aiInFlight: number;
}

/**
 * The constitution's verdict on the state-dependent rules. Target-dependent rules are judged by the caller, before the
 * launch, with the full input; here the target is a neutral stand-in that no other rule can refuse.
 */
export function judgeAtomicLaunch(f: AtomicLaunchFacts): LaunchVerdict {
  const input: AttackInput = {
    now: f.now,
    actionId: `${f.now}|${f.faction}|atomic`,
    attacker: {
      faction: f.faction,
      lastAttackAt: lastAttackAtFromCooldown(f.cooldownUntil),
      inFlight: f.factionInFlight,
      resources: { iron: Number.MAX_SAFE_INTEGER, fuel: Number.MAX_SAFE_INTEGER },
      officersAvailable: 1,
    },
    target: {
      kind: "parcel", ownerKind: "ai", ownerFaction: "(target)", affiliation: null, ownedCount: 2, recoveredAt: null,
      lastAttackedAt: null, lastLostParcelAt: null, createdAt: null, lastSeenAt: null, recentAttackerFactions: [],
    },
    world: { aiInFlight: f.aiInFlight, recentActionIds: [] },
    flags: { humanProtection: false, requireOfficer: false },
  };
  const v = authorizeAttack(input);
  if (v.ok) return { ok: true };
  const own = v.allFailures.filter((r) => ATOMIC_LAUNCH_RULES.includes(r));
  return own.length ? { ok: false, reason: own[0], allFailures: own } : { ok: true };
}
