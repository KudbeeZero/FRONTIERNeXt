/**
 * Protections for human players against AI factions (owner decision 2026-12-23).
 *
 * Off unless AI_HUMAN_PROTECTION=true, so production behaviour is unchanged
 * until the owner activates it. Every threshold is an env setting with the
 * documented default below. All shields expire, and attacking an AI faction
 * lifts them for that faction, so no protection grants permanent immunity.
 *
 * | Rule                | Default | Env                                  | Blocks an AI attack on a human when…                                   |
 * |---------------------|---------|--------------------------------------|------------------------------------------------------------------------|
 * | Pile-on             | on      | (always with the policy)             | any AI battle against that human is still pending                      |
 * | Repeat cooldown     | 30 min  | AI_HUMAN_COOLDOWN_MIN                | any AI faction launched at that human within the window                |
 * | Loss recovery       | 60 min  | AI_HUMAN_LOSS_RECOVERY_MIN           | the human lost a defence (to anyone) within the window                 |
 * | Newcomer            | 24 h    | AI_HUMAN_NEWCOMER_HOURS              | first activity < window ago AND never attacked AND ≤ 3 plots           |
 * | Last plot           | on      | (always with the policy)             | the human holds one plot                                               |
 * | Retaliation window  | 2 h     | AI_HUMAN_RETALIATION_HOURS           | (exception) the human attacked THIS faction within the window: newcomer, |
 * |                     |         |                                      | last-plot and loss-recovery shields do not apply to that faction       |
 *
 * Pile-on and the repeat cooldown always apply, retaliation included.
 */

export interface HumanProtectionPolicy {
  enabled: boolean;
  cooldownMs: number;
  lossRecoveryMs: number;
  newcomerMs: number;
  newcomerMaxPlots: number;
  retaliationMs: number;
}

const MIN = 60_000;
const HOUR = 60 * MIN;

function envNumber(env: Record<string, string | undefined>, key: string, fallback: number): number {
  const n = Number(env[key]);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

export function humanProtectionPolicy(env: Record<string, string | undefined> = process.env): HumanProtectionPolicy {
  return {
    enabled: env.AI_HUMAN_PROTECTION === "true",
    cooldownMs: envNumber(env, "AI_HUMAN_COOLDOWN_MIN", 30) * MIN,
    lossRecoveryMs: envNumber(env, "AI_HUMAN_LOSS_RECOVERY_MIN", 60) * MIN,
    newcomerMs: envNumber(env, "AI_HUMAN_NEWCOMER_HOURS", 24) * HOUR,
    newcomerMaxPlots: 3,
    retaliationMs: envNumber(env, "AI_HUMAN_RETALIATION_HOURS", 2) * HOUR,
  };
}

/** What the AI turn knows about one human, built once per tick. */
export interface HumanRecord {
  plots: number;
  /** Earliest recorded activity (first game event), or null if unknown. */
  firstSeenAt: number | null;
  /** Total attacks the human has launched (won + lost). */
  attacksLaunched: number;
  /** A pending battle against this human launched by any AI faction. */
  pendingAiAttack: boolean;
  /** Latest start time of an AI-launched battle against this human. */
  lastAiAttackAt: number | null;
  /** Latest resolve time of a battle this human lost as defender. */
  lastDefenceLostAt: number | null;
  /** AI faction id → latest time this human attacked it. */
  attackedFactionAt: ReadonlyMap<string, number>;
}

export type HumanShield =
  | "PILE_ON"
  | "REPEAT_COOLDOWN"
  | "LOSS_RECOVERY"
  | "NEWCOMER"
  | "LAST_PLOT";

export type HumanVerdict = { ok: true; retaliation?: boolean } | { ok: false; reason: HumanShield };

export function aiMayAttackHuman(
  human: HumanRecord,
  attackerFactionId: string,
  now: number,
  policy: HumanProtectionPolicy,
): HumanVerdict {
  if (!policy.enabled) return { ok: true };
  if (human.pendingAiAttack) return { ok: false, reason: "PILE_ON" };
  if (human.lastAiAttackAt != null && now - human.lastAiAttackAt < policy.cooldownMs) {
    return { ok: false, reason: "REPEAT_COOLDOWN" };
  }
  const provokedAt = human.attackedFactionAt.get(attackerFactionId);
  const retaliation = provokedAt != null && now - provokedAt < policy.retaliationMs;
  if (retaliation) return { ok: true, retaliation: true };

  if (human.lastDefenceLostAt != null && now - human.lastDefenceLostAt < policy.lossRecoveryMs) {
    return { ok: false, reason: "LOSS_RECOVERY" };
  }
  if (
    human.attacksLaunched === 0 &&
    human.plots <= policy.newcomerMaxPlots &&
    human.firstSeenAt != null &&
    now - human.firstSeenAt < policy.newcomerMs
  ) {
    return { ok: false, reason: "NEWCOMER" };
  }
  if (human.plots <= 1) return { ok: false, reason: "LAST_PLOT" };
  return { ok: true };
}

/** Battle facts the builder needs; a subset of the battles table. */
export interface BattleFact {
  attackerId: string;
  defenderId: string | null;
  startTs: number;
  resolveTs: number;
  status: string;
  outcome: string | null;
}

/** Fold recent battles into per-human records. */
export function buildHumanRecords(input: {
  humans: ReadonlyArray<{ id: string; attacksWon: number; attacksLost: number }>;
  plotCount: ReadonlyMap<string, number>;
  firstSeenAt: ReadonlyMap<string, number>;
  aiIds: ReadonlySet<string>;
  battles: ReadonlyArray<BattleFact>;
}): Map<string, HumanRecord> {
  const out = new Map<string, HumanRecord>();
  for (const h of input.humans) {
    out.set(h.id, {
      plots: input.plotCount.get(h.id) ?? 0,
      firstSeenAt: input.firstSeenAt.get(h.id) ?? null,
      attacksLaunched: h.attacksWon + h.attacksLost,
      pendingAiAttack: false,
      lastAiAttackAt: null,
      lastDefenceLostAt: null,
      attackedFactionAt: new Map(),
    });
  }
  for (const b of input.battles) {
    const def = b.defenderId ? out.get(b.defenderId) : undefined;
    if (def) {
      if (input.aiIds.has(b.attackerId)) {
        if (b.status === "pending") def.pendingAiAttack = true;
        def.lastAiAttackAt = Math.max(def.lastAiAttackAt ?? 0, b.startTs);
      }
      if (b.status === "resolved" && b.outcome === "attacker_wins") {
        def.lastDefenceLostAt = Math.max(def.lastDefenceLostAt ?? 0, b.resolveTs);
      }
    }
    const atk = out.get(b.attackerId);
    if (atk && b.defenderId && input.aiIds.has(b.defenderId)) {
      const m = atk.attackedFactionAt as Map<string, number>;
      m.set(b.defenderId, Math.max(m.get(b.defenderId) ?? 0, b.startTs));
    }
  }
  return out;
}
