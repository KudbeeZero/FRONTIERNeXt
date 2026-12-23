/**
 * Rare minerals and loot boxes from base mining.
 *
 * They used to drop from the per-plot Mine click (about 12 rolls an hour per plot
 * at best). Now they come from a base Mine, under rules that cannot be farmed:
 *
 *  - Progress comes only from *productive mine time*: minutes a powered Mine
 *    actually produced (not minutes it sat full or unpowered). One roll per
 *    `REWARD_ROLL_MINUTES` of it, whatever the Mine level, so upgrading a Mine
 *    raises output but never the number of rolls.
 *  - The pace is deliberately HALF the old best case (a click every 5 minutes).
 *    Base mining is passive, so matching the old ceiling would raise the supply
 *    of rare minerals and loot boxes for the typical player; halving it keeps
 *    even a plot that mines around the clock below what constant clicking paid.
 *  - Collecting does not create progress, so many tiny collections add nothing.
 *  - Rolls are paid only when the collection moved iron, fuel or crystal that
 *    this Mine produced; a collection of nothing (or of legacy balances) pays 0.
 *  - Progress is capped (`REWARD_PROGRESS_CAP` rolls), so being away never
 *    stores more than the old at-most-one-click-per-cooldown pace for an hour.
 *  - Unspent progress keeps its fraction; spent progress is removed in the same
 *    write as the payout, so a retried request finds nothing left to pay.
 */
import {
  LOOT_BOX_DROP_CHANCE,
  LOOT_BOX_TRIGGERS,
  MINE_COOLDOWN_MS,
  RARE_MINERAL_DROP_RATES,
  type BiomeType,
  type LootBoxTier,
  type RareMineralType,
} from "./schema";

/** Productive minutes per roll: twice the old Mine cooldown (see above). */
export const REWARD_ROLL_MINUTES = (2 * MINE_COOLDOWN_MS) / 60_000;
/** At most this many rolls can be stored (one hour of productive mining). */
export const REWARD_PROGRESS_CAP = 60 / REWARD_ROLL_MINUTES;

/** Progress after `productiveMinutes` of productive mining, capped. */
export function accrueRewardProgress(progress: number, productiveMinutes: number): number {
  if (!(productiveMinutes > 0)) return Math.max(0, Math.min(REWARD_PROGRESS_CAP, progress || 0));
  return Math.min(REWARD_PROGRESS_CAP, Math.max(0, progress || 0) + productiveMinutes / REWARD_ROLL_MINUTES);
}

export interface RewardGrant {
  /** Whole rolls spent by this collection. */
  rolls: number;
  minerals: Partial<Record<RareMineralType, number>>;
  /** Loot boxes dropped (all of the mine-action tier). */
  lootBoxes: number;
  lootBoxTier: LootBoxTier;
}

export const NO_GRANT: RewardGrant = { rolls: 0, minerals: {}, lootBoxes: 0, lootBoxTier: LOOT_BOX_TRIGGERS.mine_action };

/**
 * Spend the whole rolls in `progress`. `moved` is what the collection actually
 * moved from the base's own production. `rng` is the server's random source.
 */
export function rollBaseRewards(input: {
  progress: number;
  biome: BiomeType;
  moved: { iron: number; fuel: number; crystal: number };
  rng: () => number;
}): { grant: RewardGrant; progressLeft: number } {
  const progress = Math.max(0, Math.min(REWARD_PROGRESS_CAP, input.progress || 0));
  const produced = input.moved.iron + input.moved.fuel + input.moved.crystal;
  // Progress is a sum of many small float steps (0.1 thirty times is 2.9999999999999996),
  // so a whole roll that is a hair short still counts; the leftover stays >= 0.
  const rolls = produced > 0 ? Math.floor(progress + 1e-9) : 0;
  if (rolls === 0) return { grant: { ...NO_GRANT, minerals: {} }, progressLeft: progress };

  const rates = RARE_MINERAL_DROP_RATES[input.biome] ?? {};
  const minerals: Partial<Record<RareMineralType, number>> = {};
  let lootBoxes = 0;
  for (let i = 0; i < rolls; i++) {
    for (const [mineral, chance] of Object.entries(rates) as [RareMineralType, number][]) {
      if (input.rng() < chance) minerals[mineral] = (minerals[mineral] ?? 0) + 1;
    }
    if (input.rng() < LOOT_BOX_DROP_CHANCE.mine_action) lootBoxes += 1;
  }
  return {
    grant: { rolls, minerals, lootBoxes, lootBoxTier: LOOT_BOX_TRIGGERS.mine_action },
    progressLeft: Math.max(0, progress - rolls),
  };
}

/** Expected rare minerals and loot boxes per hour of continuous productive mining on one plot. */
export function expectedRewardsPerHour(biome: BiomeType): { minerals: number; lootBoxes: number } {
  const rollsPerHour = 60 / REWARD_ROLL_MINUTES;
  const perRoll = Object.values(RARE_MINERAL_DROP_RATES[biome] ?? {}).reduce((a, b) => a + (b ?? 0), 0);
  return { minerals: rollsPerHour * perRoll, lootBoxes: rollsPerHour * LOOT_BOX_DROP_CHANCE.mine_action };
}
