/**
 * Regression: the in-memory storage path and the battle engine apply the same morale penalty.
 *
 * Before this fix, MemStorage.deployAttack read a second MORALE_ATTACK_PENALTY (0.25, exported by
 * shared/schema.ts) while the engine used 0.15 (tuning.ts). A morale-debuffed attacker therefore
 * fought at 75% strength in memory and at 85% in the database path. Both paths must scale attacker
 * power by exactly (1 - MORALE_ATTACK_PENALTY).
 */
import { describe, it, expect } from "vitest";
import { MemStorage } from "./mem";
import { resolveBattle } from "../engine/battle/resolve";
import { MORALE_ATTACK_PENALTY } from "../engine/battle/tuning";

const TROOPS = 1;
const IRON = 10;
const FUEL = 10;
// Same formula the battle engine uses before morale: troops x10 + iron x0.5 + fuel x0.8.
const RAW_POWER = TROOPS * 10 + IRON * 0.5 + FUEL * 0.8;

async function memAttackPower(withMorale: boolean): Promise<number> {
  const storage = new MemStorage();
  await storage.initialize();
  const attacker = await storage.getOrCreatePlayerByAddress(
    withMorale ? "MORALEATTACKERAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA" : "NOMORALEATTACKERAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
  );
  const live = (await storage.getPlayer(attacker.id))!;
  // Commander gate and concurrency cap are separate rules; morale is what is under test here.
  live.isAI = true;
  live.iron = 1_000;
  live.fuel = 1_000;
  if (withMorale) live.moraleDebuffUntil = Date.now() + 60_000;

  const state = await storage.getGameState();
  const target = state.parcels.find(
    (p) => p.ownerId && p.ownerId !== attacker.id && !p.activeBattleId && p.biome !== "water",
  );
  expect(target, "expected an enemy-owned attackable parcel in the seed").toBeTruthy();

  const battle = await storage.deployAttack({
    attackerId: attacker.id,
    targetParcelId: target!.id,
    troopsCommitted: TROOPS,
    resourcesBurned: { iron: IRON, fuel: FUEL },
  });
  return battle.attackerPower;
}

function enginePower(moraleDebuffActive: boolean): number {
  // Pre-randFactor power is the attacker power divided by (1 + randFactor/100); identical seeds
  // give identical randFactor, so the ratio between the two calls isolates the morale factor.
  const result = resolveBattle({
    battleId: "morale-parity",
    attackerId: "a",
    defenderId: "d",
    plotId: 1,
    troopsCommitted: TROOPS,
    resourcesBurned: { iron: IRON, fuel: FUEL },
    commanderBonus: 0,
    moraleDebuffActive,
    defenseLevel: 0,
    biome: "plains",
    improvements: [],
    orbitalHazardActive: false,
    randomSeed: 424242,
  });
  return result.attackerPower;
}

describe("morale penalty is the same in every storage path", () => {
  it("in-memory deployAttack stores attacker power with the engine's penalty", async () => {
    const clear = await memAttackPower(false);
    const morale = await memAttackPower(true);
    expect(clear).toBeCloseTo(RAW_POWER, 6);
    expect(morale / clear).toBeCloseTo(1 - MORALE_ATTACK_PENALTY, 9);
  });

  it("the battle engine applies the same factor for identical inputs", () => {
    const clear = enginePower(false);
    const morale = enginePower(true);
    expect(morale / clear).toBeCloseTo(1 - MORALE_ATTACK_PENALTY, 9);
  });

  it("the in-memory and engine paths agree on the morale factor", async () => {
    const memRatio = (await memAttackPower(true)) / (await memAttackPower(false));
    const engineRatio = enginePower(true) / enginePower(false);
    expect(memRatio).toBeCloseTo(engineRatio, 9);
  });
});
