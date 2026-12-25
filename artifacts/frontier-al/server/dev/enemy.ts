/**
 * The dev "enemy" tool: an AI faction strikes a human on a local stack.
 *
 * Until this unit the route credited the AI the cost of the strike, skipped every rule the real AI is held to and left
 * no record of where the attack came from (it is the probable source of two unexplained VANGUARD attacks, plan 2.4).
 * Now:
 *   - it exists only when DEV_ENEMY_TOOL is 1 or true (off by default), on top of the existing dev-tools guards;
 *   - it never credits anything: the faction pays the cost from its own stock, like the engine;
 *   - every strike is authorized by shared/aiGovernance.authorizeAttack first, with the same policy the AI shadow mode
 *     judges (human protection on, Officer rule off because no Officer system exists), read from the real tables at the
 *     moment of the strike. A refusal carries the verdict's reason and launches nothing.
 *
 * A check is not a commit: nothing here is atomic with the launch. That is acceptable for a single-user dev tool and is
 * the reason the engine's activation unit exists.
 */
import { randomUUID } from "node:crypto";
import { and, eq, inArray, isNull, max, sql } from "drizzle-orm";
import type { db as Db } from "../db";
import { battles as battlesTable, parcels as parcelsTable } from "../db-schema";
import { MILITARY_POLICY, authorizeAttack, type AttackInput, type AttackVerdict } from "@shared/aiGovernance";
import { atomicLaunchEnabled, type AiLaunchOptions } from "../engine/ai/atomicLaunch";
import { ShadowState, buildAttackInput, loadHumanFacts, type HumanFacts } from "../storage/ai-governance-shadow";

type DB = typeof Db;

/** DEV_ENEMY_TOOL=1 or true, exactly. Anything else (unset, 0, yes, TRUE) leaves the tool off. */
export function enemyToolEnabled(env: Record<string, string | undefined> = process.env): boolean {
  const v = env.DEV_ENEMY_TOOL;
  return v === "1" || v === "true";
}

/**
 * Server-only launch options for a dev strike. With AI_LAUNCH_ATOMIC on the strike takes the same atomic path as the
 * engine's (cooldown from the locked row, caps under the launch lock, one operation id); off, it is undefined and the
 * strike is the dev tool of #347, unchanged. The cooldown is the constitution's, not a number of this file's.
 */
export function enemyLaunchOptions(now: number, env: Record<string, string | undefined> = process.env): AiLaunchOptions | undefined {
  return atomicLaunchEnabled(env) ? { operationId: randomUUID(), cooldownMs: MILITARY_POLICY.attackerCooldownMs, now } : undefined;
}

export interface EnemyStrike {
  now: number;
  ai: { id: string; name: string; iron: number; fuel: number };
  aiPlayers: ReadonlyArray<{ id: string; name: string }>;
  target: { parcelId: string; ownerId: string; ownerType: string | null };
}

/**
 * Read what the rules need and ask authorizeAttack. A read that fails throws, so the route refuses the strike
 * (the dev tool fails closed; only the shadow log skips rules it cannot judge).
 */
export async function authorizeEnemyStrike(db: DB, s: EnemyStrike): Promise<{ verdict: AttackVerdict; input: AttackInput }> {
  const aiNameById = new Map(s.aiPlayers.map((p) => [p.id, p.name] as const));
  const aiIds = [...aiNameById.keys()];
  const state = new ShadowState();

  const [pending, last, owned] = await Promise.all([
    db.select({ attackerId: battlesTable.attackerId }).from(battlesTable)
      .where(and(eq(battlesTable.status, "pending"), inArray(battlesTable.attackerId, aiIds))),
    db.select({ at: max(battlesTable.startTs) }).from(battlesTable).where(eq(battlesTable.attackerId, s.ai.id)),
    // Plots the owner holds that are not already under attack: the same count the engine uses for the last-plot rule.
    db.select({ n: sql<number>`count(*)::int` }).from(parcelsTable)
      .where(and(eq(parcelsTable.ownerId, s.target.ownerId), isNull(parcelsTable.activeBattleId))),
  ]);
  if (last[0]?.at != null) state.lastAttackAt.set(s.ai.name, Number(last[0].at));

  const isHuman = s.target.ownerType !== "ai";
  const human: HumanFacts | null = isHuman ? await loadHumanFacts(db, s.target.ownerId, s.now, aiNameById, state) : null;

  const input = buildAttackInput({
    now: s.now, aiNameById, state, human,
    inFlight: pending.filter((b) => b.attackerId === s.ai.id).length,
    facts: {
      ai: s.ai,
      target: s.target,
      ownedCount: Number(owned[0]?.n ?? 0),
      recoveredAt: null, // the recovery shield protects AI targets; this tool strikes a human's plot
      aiInFlightTotal: pending.length,
    },
  });
  return { verdict: authorizeAttack(input), input };
}
