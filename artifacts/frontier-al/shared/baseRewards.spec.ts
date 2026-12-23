import { describe, it, expect } from "vitest";
import {
  REWARD_PROGRESS_CAP, REWARD_ROLL_MINUTES, accrueRewardProgress, expectedRewardsPerHour, rollBaseRewards,
} from "./baseRewards";
import { MINE_COOLDOWN_MS, RARE_MINERAL_DROP_RATES, LOOT_BOX_DROP_CHANCE, type BiomeType } from "./schema";

const always = () => 0; // every roll succeeds
const never = () => 0.999999;
const moved = { iron: 10, fuel: 0, crystal: 0 };

describe("base reward progress", () => {
  it("one roll per two old mine cooldowns of productive time, whatever the mine level", () => {
    expect(REWARD_ROLL_MINUTES).toBe((2 * MINE_COOLDOWN_MS) / 60_000);
    expect(accrueRewardProgress(0, REWARD_ROLL_MINUTES)).toBeCloseTo(1);
    expect(accrueRewardProgress(0.5, REWARD_ROLL_MINUTES / 2)).toBeCloseTo(1);
  });
  it("is capped, so being away cannot bank more than an hour of rolls", () => {
    expect(REWARD_PROGRESS_CAP).toBe(6);
    expect(accrueRewardProgress(0, 10_000)).toBe(REWARD_PROGRESS_CAP);
    expect(accrueRewardProgress(REWARD_PROGRESS_CAP, 60)).toBe(REWARD_PROGRESS_CAP);
  });
  it("float drift from many small steps never loses a whole roll", () => {
    let progress = 0;
    for (let i = 0; i < 30; i++) progress = accrueRewardProgress(progress, 1); // 0.1 each
    expect(rollBaseRewards({ progress, biome: "plains", moved, rng: never }).grant.rolls).toBe(3);
  });
  it("no productive time adds nothing and never goes negative or NaN", () => {
    expect(accrueRewardProgress(2.5, 0)).toBe(2.5);
    expect(accrueRewardProgress(2.5, -5)).toBe(2.5);
    expect(accrueRewardProgress(Number.NaN, 0)).toBe(0);
  });
});

describe("rolling base rewards", () => {
  it("pays nothing for an empty collection and keeps the progress", () => {
    const r = rollBaseRewards({ progress: 5, biome: "volcanic", moved: { iron: 0, fuel: 0, crystal: 0 }, rng: always });
    expect(r.grant.rolls).toBe(0);
    expect(r.grant.minerals).toEqual({});
    expect(r.grant.lootBoxes).toBe(0);
    expect(r.progressLeft).toBe(5);
  });
  it("pays nothing before one whole roll of progress, and keeps the fraction", () => {
    const r = rollBaseRewards({ progress: 0.9, biome: "volcanic", moved, rng: always });
    expect(r.grant.rolls).toBe(0);
    expect(r.progressLeft).toBeCloseTo(0.9);
  });
  it("spends only whole rolls and keeps the fraction", () => {
    const r = rollBaseRewards({ progress: 3.4, biome: "volcanic", moved, rng: never });
    expect(r.grant.rolls).toBe(3);
    expect(r.progressLeft).toBeCloseTo(0.4);
    expect(r.grant.minerals).toEqual({});
    expect(r.grant.lootBoxes).toBe(0);
  });
  it("a roll that succeeds pays each mineral the biome can drop, and a loot box", () => {
    const r = rollBaseRewards({ progress: 2, biome: "volcanic", moved, rng: always });
    expect(r.grant.minerals).toEqual({ xenorite: 2, plasma_core: 2 });
    expect(r.grant.lootBoxes).toBe(2);
  });
  it("spent progress is gone: asking again with what is left pays nothing", () => {
    const first = rollBaseRewards({ progress: 4, biome: "mountain", moved, rng: always });
    const again = rollBaseRewards({ progress: first.progressLeft, biome: "mountain", moved, rng: always });
    expect(first.grant.rolls).toBe(4);
    expect(again.grant.rolls).toBe(0);
  });
  it("splitting one collection into many tiny ones pays no more rolls in total", () => {
    // progress only comes from time, never from collecting
    let progress = accrueRewardProgress(0, 30); // 3 rolls of time
    let total = 0;
    for (let i = 0; i < 50; i++) {
      const r = rollBaseRewards({ progress, biome: "plains", moved: { iron: 1, fuel: 0, crystal: 0 }, rng: never });
      total += r.grant.rolls; progress = r.progressLeft;
    }
    expect(total).toBe(3);
  });
});

describe("issuance is not higher than the old per-plot mining", () => {
  const BIOMES = Object.keys(RARE_MINERAL_DROP_RATES) as BiomeType[];
  it("half the old best case (a click every cooldown) per plot-hour, for every biome", () => {
    for (const biome of BIOMES) {
      const clicksPerHour = 3_600_000 / MINE_COOLDOWN_MS;
      const oldMinerals = clicksPerHour * Object.values(RARE_MINERAL_DROP_RATES[biome] ?? {}).reduce((a, b) => a + (b ?? 0), 0);
      const oldBoxes = clicksPerHour * LOOT_BOX_DROP_CHANCE.mine_action;
      const now = expectedRewardsPerHour(biome);
      expect(now.minerals).toBeCloseTo(oldMinerals / 2);
      expect(now.lootBoxes).toBeCloseTo(oldBoxes / 2);
      expect(now.minerals).toBeLessThan(oldMinerals);
    }
  });
});

import { productiveMineMinutes } from "./territory";
describe("productive Mine time", () => {
  const empty = { iron: 0, fuel: 0, crystal: 0, food: 0, research: 0 };
  it("is zero without a Mine or when the Mine produces nothing (unpowered)", () => {
    expect(productiveMineMinutes(empty, { ...empty, iron: 8 }, 300, 60, false)).toBe(0);
    expect(productiveMineMinutes(empty, empty, 300, 60, true)).toBe(0);
  });
  it("stops counting once the store is full", () => {
    expect(productiveMineMinutes(empty, { ...empty, iron: 30 }, 300, 60, true)).toBeCloseTo(10);
    expect(productiveMineMinutes({ ...empty, iron: 300 }, { ...empty, iron: 30 }, 300, 60, true)).toBe(0);
  });
});
