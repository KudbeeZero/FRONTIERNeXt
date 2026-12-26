/**
 * What a main-plot battle costs and changes: the rules the server settles with (server/storage/db.ts and
 * mem.ts call these functions), shared so the Battlefront shows the same numbers.
 *
 * The WINNER is fixed at launch: both powers are stored then, and the roll comes from the battle's id and
 * start time. Everything here is about the damage, which is worked out when the battle ends.
 */
import { ATTACK_COOLDOWN_PER_LOSS_MS, MORALE_DEBUFF_BASE_MS, PILLAGE_RATE } from "./schema";

export const BATTLEFRONT_CONTRACT = "battlefront/1";

export const BASE_INFLUENCE_DAMAGE = 15;
export const INFLUENCE_DAMAGE_REDUCTION_PER_LEVEL = 0.04;
export const MIN_INFLUENCE_DAMAGE = 3;

export interface Stock { iron: number; fuel: number; crystal: number }
type Improvements = readonly { type: string; level?: number }[];

const FORTIFICATIONS = ["turret", "shield_gen", "fortress"];

/** Taken from the plot's store by a winning attacker. */
export function pillageOf(stored: Stock): Stock {
  const take = (n: number) => Math.floor(n * PILLAGE_RATE);
  return { iron: take(stored.iron), fuel: take(stored.fuel), crystal: take(stored.crystal) };
}

/** Influence the plot loses to a winning attacker. */
export function influenceDamage(improvements: Improvements): number {
  const levels = improvements.filter((i) => FORTIFICATIONS.includes(i.type)).reduce((sum, i) => sum + (i.level ?? 1), 0);
  return Math.max(MIN_INFLUENCE_DAMAGE, Math.round(BASE_INFLUENCE_DAMAGE * (1 - levels * INFLUENCE_DAMAGE_REDUCTION_PER_LEVEL)));
}

/** The losing defender's morale penalty and attack cooldown, given the losses in a row before this one. */
export function defenderPenalty(previousLosses: number): { consecutiveLosses: number; moraleMs: number; cooldownMs: number } {
  const consecutiveLosses = previousLosses + 1;
  return {
    consecutiveLosses,
    moraleMs: MORALE_DEBUFF_BASE_MS * (1 + previousLosses * 0.5),
    cooldownMs: ATTACK_COOLDOWN_PER_LOSS_MS * consecutiveLosses,
  };
}

export type DefenderChoiceId = "collect" | "fortify" | "counterattack";

export interface DefenderChoice {
  id: DefenderChoiceId;
  /** False when it would change nothing now: show it as unavailable or not at all. */
  useful: boolean;
  /** Always false: no move during a battle changes who wins it. */
  changesWinner: false;
  /** Collect: what a loss would take today; null when the stock is not known. */
  atStake?: Stock | null;
  /** Fortify: influence a loss would take today. */
  influenceAtStake?: number;
}

/** The existing moves that still matter to this defender before the battle ends. Empty for anyone else. */
export function defenderChoices(input: {
  battle: { status: string; resolveTs: number; defenderId: string | null };
  playerId: string;
  /** What the attacked plot stores now; null when the client was not told. */
  stored: Stock | null;
  improvements: Improvements;
  attackCooldownUntil: number | null | undefined;
  now: number;
}): DefenderChoice[] {
  const { battle, now } = input;
  if (battle.status !== "pending" || battle.defenderId !== input.playerId || now >= battle.resolveTs) return [];
  const atStake = input.stored && pillageOf(input.stored);
  const influenceAtStake = influenceDamage(input.improvements);
  return [
    { id: "collect", useful: !atStake || atStake.iron + atStake.fuel + atStake.crystal > 0, changesWinner: false, atStake },
    { id: "fortify", useful: influenceAtStake > MIN_INFLUENCE_DAMAGE, changesWinner: false, influenceAtStake },
    { id: "counterattack", useful: !(input.attackCooldownUntil && input.attackCooldownUntil > now), changesWinner: false },
  ];
}
