/**
 * Sub-parcel strike: one battle input for the real attack and its forecast.
 *
 * `attackSubParcel()` (server/storage/db.ts) resolves immediately with
 * `resolveBattle(buildSubParcelBattleInput(...))`; the forecast calls the same
 * builder and counts winning rolls with `exactWinOdds`. Sub-parcels defend at
 * a base level of 1 with their own turret/shield/fortress improvements and the
 * parent plot's biome.
 *
 * Pure: no storage access and no writes.
 */
import { commandAuthority } from "@shared/personalCommander";
import type { Player, SubParcel } from "@shared/schema";
import { validateCommitment } from "./commitment";
import { exactWinOdds, type OfficerInputs, type WinOdds } from "./forecast";
import { resolveBattle } from "./resolve";
import {
  BIOME_DEFENSE_MOD,
  CRYSTAL_POWER_FACTOR,
  IMPROVEMENT_DEFENSE_PER_LEVEL,
  MORALE_ATTACK_PENALTY,
  RAND_FACTOR_MAX,
} from "./tuning";
import type { BattleInput, BiomeType, ImprovementType } from "./types";

export const SUB_PARCEL_BASE_DEFENSE = 1;

export interface SubParcelPlan {
  troops: number;
  iron: number;
  fuel: number;
  crystal: number;
}

function num(v: unknown, fallback: number): number {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : fallback;
}

/**
 * Parse the request body into a plan. Resource amounts are whole numbers
 * (the balance columns are integers): fractions round down, negatives clamp
 * to 0. Troops are left as sent so validateCommitment can reject fractions.
 */
export function parseSubParcelPlan(body: Record<string, unknown> | undefined): SubParcelPlan {
  const b = body ?? {};
  const whole = (v: unknown) => Math.max(0, Math.floor(num(v, 0)));
  return {
    troops: num(b.troops, 1),
    iron: whole(b.iron),
    fuel: whole(b.fuel),
    crystal: whole(b.crystal),
  };
}

export function subParcelDefenceImprovements(sp: Pick<SubParcel, "improvements">) {
  return (Array.isArray(sp.improvements) ? sp.improvements : [])
    .filter((i) => ["turret", "shield_gen", "fortress"].includes(i.type))
    .map((i) => ({ type: i.type as ImprovementType, level: i.level }));
}

export function buildSubParcelBattleInput(args: {
  battleId: string;
  attackerId: string;
  defenderId: string | null;
  parentPlotId: number;
  plan: SubParcelPlan;
  commanderBonus: number;
  moraleActive: boolean;
  biome: string;
  improvements: { type: ImprovementType; level: number }[];
  randomSeed: number;
  /** Whole defence levels from a garrison officer (server/officers). */
  garrison?: number;
}): BattleInput {
  return {
    battleId: args.battleId,
    attackerId: args.attackerId,
    defenderId: args.defenderId,
    plotId: args.parentPlotId,
    troopsCommitted: args.plan.troops,
    resourcesBurned: { iron: args.plan.iron, fuel: args.plan.fuel },
    // Crystal is charged by the strike, so it adds power exactly as it does
    // for a territory attack (see profileAdapter.buildLegacyBattleInput).
    commanderBonus: args.commanderBonus + args.plan.crystal * CRYSTAL_POWER_FACTOR,
    moraleDebuffActive: args.moraleActive,
    defenseLevel: SUB_PARCEL_BASE_DEFENSE + (args.garrison ?? 0),
    biome: args.biome as BiomeType,
    improvements: args.improvements,
    orbitalHazardActive: false,
    randomSeed: args.randomSeed,
  };
}

export type SubParcelBlocker =
  | "unowned"
  | "own_sub_parcel"
  | "target_engaged"
  | "no_commander"
  | "commander_not_found"
  | "commander_locked"
  | "commander_posted"
  | "insufficient_resources"
  | "insufficient_crystal"
  | "invalid_commitment";

export interface SubParcelForecast extends WinOdds {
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
    radarActive: false;
    biome: string;
    biomeMod: number;
    defenseLevel: number;
    improvementBonus: number;
  };
  blockers: SubParcelBlocker[];
  rule: string;
}

export function forecastSubParcelAttack(
  attacker: Player,
  sp: SubParcel,
  parentBiome: string,
  plan: SubParcelPlan,
  commanderId: string | null | undefined,
  now: number,
  options: { hasPersonalCommander?: boolean; officers?: OfficerInputs } = {},
): SubParcelForecast {
  const blockers: SubParcelBlocker[] = [];
  if (!sp.ownerId) blockers.push("unowned");
  if (sp.ownerId === attacker.id) blockers.push("own_sub_parcel");
  if (sp.activeBattleId) blockers.push("target_engaged");
  const commanders = attacker.commanders ?? [];
  // Officers or a named personal Commander may strike. With only the personal Commander no Officer is named (no bonus).
  const authority = commandAuthority({ isAI: false, officerCount: commanders.length, hasPersonalCommander: options.hasPersonalCommander === true });
  if (!authority.canAttack) blockers.push("no_commander");
  if (validateCommitment(plan)) blockers.push("invalid_commitment");
  if (attacker.iron < plan.iron || attacker.fuel < plan.fuel) blockers.push("insufficient_resources");
  if (attacker.crystal < plan.crystal) blockers.push("insufficient_crystal");

  let commanderBonus = 0;
  // The strike requires a named Commander (attackSubParcel refuses without one).
  if (!commanderId && commanders.length > 0) blockers.push("no_commander");
  if (commanderId) {
    const cmd = commanders.find((c) => c.id === commanderId);
    if (!cmd) blockers.push("commander_not_found");
    else {
      if (cmd.lockedUntil && now < cmd.lockedUntil) blockers.push("commander_locked");
      if (options.officers?.problem) blockers.push("commander_posted");
      commanderBonus = cmd.attackBonus + (options.officers?.attack ?? 0);
    }
  }

  const moraleActive = !!(attacker.moraleDebuffUntil && now < attacker.moraleDebuffUntil);
  const improvements = subParcelDefenceImprovements(sp);
  const result = resolveBattle(buildSubParcelBattleInput({
    battleId: "forecast",
    attackerId: attacker.id,
    defenderId: sp.ownerId,
    parentPlotId: sp.parentPlotId,
    plan,
    commanderBonus,
    moraleActive,
    biome: parentBiome,
    improvements,
    randomSeed: 1,
    garrison: options.officers?.defense,
  }));
  const attackerPower = result.attackerPower / (1 + result.randFactor / 100);
  const defenderPower = result.defenderPower;
  const odds = exactWinOdds(attackerPower, defenderPower);
  const invalid = blockers.includes("invalid_commitment");

  return {
    ...odds,
    ...(invalid ? { wins: 0, winChance: 0, minWinningRoll: null } : {}),
    attackerPower,
    defenderPower,
    breakdown: {
      troops: plan.troops,
      iron: plan.iron,
      fuel: plan.fuel,
      crystal: plan.crystal,
      commanderBonus,
      moraleActive,
      moralePenalty: moraleActive ? MORALE_ATTACK_PENALTY : 0,
      radarActive: false,
      biome: parentBiome,
      biomeMod: BIOME_DEFENSE_MOD[parentBiome as BiomeType] ?? 1.0,
      defenseLevel: SUB_PARCEL_BASE_DEFENSE + (options.officers?.defense ?? 0),
      improvementBonus: improvements.reduce((s, i) => s + i.level * IMPROVEMENT_DEFENSE_PER_LEVEL, 0),
    },
    blockers,
    rule: `Win if power × (1 + r/100) > defender, r uniform in [-${RAND_FACTOR_MAX}, ${RAND_FACTOR_MAX}]`,
  };
}
