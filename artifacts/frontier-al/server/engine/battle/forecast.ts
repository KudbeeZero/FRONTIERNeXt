/**
 * Exact, read-only battle forecast.
 *
 * Mirrors `deployAttack()` (server/storage/db.ts) step for step: the same
 * launch profile (`buildLaunchProfile`) and the same engine (`resolveBattle`)
 * produce the base attacker power and the defender power, and the outcome rule
 * is the resolver's own: a uniform integer randFactor in [-RAND_FACTOR_MAX,
 * +RAND_FACTOR_MAX] and `attacker × (1 + r/100) > defender`. The win chance is
 * therefore an exact count of winning rolls out of 21, not a heuristic.
 *
 * Pure: no storage access, no writes, no chain calls. Callers load the
 * attacker and target, and nothing here reserves resources or locks a
 * commander.
 */
import { COMMANDER_INFO, type CommanderTier, type LandParcel, type Player } from "@shared/schema";
import { commandAuthority } from "@shared/personalCommander";
import { validateCommitment } from "./commitment";
import { buildLaunchProfile } from "./profileAdapter";
import { resolveBattle } from "./resolve";
import {
  BIOME_DEFENSE_MOD,
  IMPROVEMENT_DEFENSE_PER_LEVEL,
  MORALE_ATTACK_PENALTY,
  RAND_FACTOR_MAX,
} from "./tuning";

export interface WinOdds {
  /** Number of randFactor values that win. */
  wins: number;
  /** Total equally likely randFactor values (21). */
  rolls: number;
  /** wins / rolls, in [0, 1]. */
  winChance: number;
  /** Smallest winning randFactor, or null when no roll wins. */
  minWinningRoll: number | null;
}

export function exactWinOdds(attackerBase: number, defenderPower: number): WinOdds {
  let wins = 0;
  let minWinningRoll: number | null = null;
  const rolls = RAND_FACTOR_MAX * 2 + 1;
  for (let r = -RAND_FACTOR_MAX; r <= RAND_FACTOR_MAX; r++) {
    if (attackerBase * (1 + r / 100) > defenderPower) {
      wins++;
      if (minWinningRoll === null) minWinningRoll = r;
    }
  }
  return { wins, rolls, winChance: wins / rolls, minWinningRoll };
}

export interface AttackPlan {
  troopsCommitted: number;
  /** Total iron committed (base cost + extra), as sent to /api/actions/attack. */
  iron: number;
  /** Total fuel committed (base cost + extra). */
  fuel: number;
  crystal: number;
  commanderId?: string | null;
  sourceParcelId?: string | null;
  /** Attacker's pending battles, for the concurrent-attack cap (human attackers). */
  pendingAttacks?: number;
  /** The attacker has named their free personal Commander (see shared/personalCommander.ts). */
  hasPersonalCommander?: boolean;
  /** What the server worked out for the officers on both sides (server/officers). Missing: the rules without officer careers. */
  officers?: OfficerInputs;
}

export interface OfficerInputs {
  /** Added to the leading officer's own attack bonus. */
  attack: number;
  /** Whole defence levels from the officer posted on the target. */
  defense: number;
  /** Why the chosen officer may not lead now. */
  problem: string | null;
}

export type ForecastBlocker =
  | "own_territory"
  | "target_engaged"
  | "attack_cooldown"
  | "no_commander"
  | "commander_not_found"
  | "commander_locked"
  | "commander_posted"
  | "insufficient_resources"
  | "insufficient_crystal"
  | "invalid_commitment"
  | "attack_limit"
  | "invalid_plan";

export interface AttackForecast extends WinOdds {
  /** Attacker power before randFactor (after morale and radar), as deployAttack persists it. */
  attackerPower: number;
  defenderPower: number;
  breakdown: {
    troops: number;
    iron: number;
    fuel: number;
    crystal: number;
    commanderBonus: number;
    moraleActive: boolean;
    moralePenalty: number;
    radarActive: boolean;
    biome: string;
    biomeMod: number;
    defenseLevel: number;
    improvementBonus: number;
  };
  /** Reasons deployAttack would refuse this plan right now. Empty = launchable. */
  blockers: ForecastBlocker[];
  /** Rule used, so the client can state it. */
  rule: string;
}

const FORECAST_BATTLE_ID = "forecast";

export function forecastAttack(
  attacker: Player,
  target: LandParcel,
  plan: AttackPlan,
  now: number,
): AttackForecast {
  const blockers: ForecastBlocker[] = [];
  if (target.ownerId === attacker.id) blockers.push("own_territory");
  if (target.activeBattleId) blockers.push("target_engaged");
  if (!attacker.isAI && attacker.attackCooldownUntil && now < attacker.attackCooldownUntil) {
    blockers.push("attack_cooldown");
  }
  const commanders = attacker.commanders ?? [];
  // A named personal Commander is enough to attack (baseline: no bonus, one concurrent attack); Officers add to that.
  const authority = commandAuthority({ isAI: attacker.isAI, officerCount: commanders.length, hasPersonalCommander: plan.hasPersonalCommander === true });
  if (!authority.canAttack) blockers.push("no_commander");
  if (attacker.iron < plan.iron || attacker.fuel < plan.fuel) blockers.push("insufficient_resources");
  if (attacker.crystal < plan.crystal) blockers.push("insufficient_crystal");
  if (!attacker.isAI && plan.pendingAttacks !== undefined) {
    // Same cap as deployAttack: the highest tier held sets the limit; with no Officer it is the baseline of one.
    const rank: Record<string, number> = { sentinel: 1, phantom: 2, reaper: 3 };
    const top = commanders.reduce((best, c) => ((rank[c.tier] ?? 0) > (rank[best] ?? 0) ? c.tier : best), "sentinel" as string);
    const cap = COMMANDER_INFO[top as CommanderTier]?.maxConcurrentAttacks ?? 1;
    if (plan.pendingAttacks >= cap) blockers.push("attack_limit");
  }
  if (!attacker.isAI && validateCommitment({ troops: plan.troopsCommitted, iron: plan.iron, fuel: plan.fuel })) {
    blockers.push("invalid_commitment");
  }

  let commanderBonus = 0;
  let commanderId: string | null = null;
  if (plan.commanderId) {
    const cmd = commanders.find((c) => c.id === plan.commanderId);
    if (!cmd) {
      blockers.push("commander_not_found");
    } else {
      if (cmd.lockedUntil && now < cmd.lockedUntil) blockers.push("commander_locked");
      if (plan.officers?.problem) blockers.push("commander_posted");
      commanderBonus = cmd.attackBonus + (plan.officers?.attack ?? 0);
      commanderId = cmd.id;
    }
  }

  const defenseLevel = target.defenseLevel + (plan.officers?.defense ?? 0);
  const improvements = target.improvements ?? [];
  const hasRadar = improvements.some((i) => i.type === "radar");
  const moraleActive = !!(attacker.moraleDebuffUntil && now < attacker.moraleDebuffUntil);
  const biomeMod = BIOME_DEFENSE_MOD[target.biome] ?? 1.0;
  const improvementBonus = improvements
    .filter((i) => ["turret", "shield_gen", "fortress"].includes(i.type))
    .reduce((sum, i) => sum + i.level * IMPROVEMENT_DEFENSE_PER_LEVEL, 0);

  let attackerPower = 0;
  let defenderPower = 0;
  try {
    const launch = buildLaunchProfile(
      FORECAST_BATTLE_ID,
      {
        attackerId: attacker.id,
        targetParcelId: target.id,
        troopsCommitted: plan.troopsCommitted,
        resourcesBurned: { iron: plan.iron, fuel: plan.fuel },
        crystalBurned: plan.crystal,
        sourceParcelId: plan.sourceParcelId ?? null,
        commanderId,
      },
      {
        id: attacker.id,
        name: attacker.name,
        isAI: !!attacker.isAI,
        commanderBonus,
        commanderId,
        moraleDebuffActive: moraleActive,
        factionLabel: null,
      },
      {
        parcelId: target.id,
        plotId: target.plotId,
        biome: target.biome,
        defenseLevel,
        ownerId: target.ownerId,
        improvements,
        hasRadar,
      },
      now,
    );
    const result = resolveBattle(launch.legacyBattleInput);
    attackerPower = result.attackerPower / (1 + result.randFactor / 100);
    defenderPower = result.defenderPower;
  } catch {
    blockers.push("invalid_plan");
  }

  const odds = exactWinOdds(attackerPower, defenderPower);
  return {
    ...odds,
    // An invalid plan cannot be launched, so it cannot win.
    ...(blockers.includes("invalid_plan") || blockers.includes("invalid_commitment") ? { wins: 0, winChance: 0, minWinningRoll: null } : {}),
    attackerPower,
    defenderPower,
    breakdown: {
      troops: plan.troopsCommitted,
      iron: plan.iron,
      fuel: plan.fuel,
      crystal: plan.crystal,
      commanderBonus,
      moraleActive,
      moralePenalty: moraleActive ? MORALE_ATTACK_PENALTY : 0,
      radarActive: hasRadar,
      biome: target.biome,
      biomeMod,
      defenseLevel,
      improvementBonus,
    },
    blockers,
    rule: `Win if power × (1 + r/100) > defender, r uniform in [-${RAND_FACTOR_MAX}, ${RAND_FACTOR_MAX}]`,
  };
}
