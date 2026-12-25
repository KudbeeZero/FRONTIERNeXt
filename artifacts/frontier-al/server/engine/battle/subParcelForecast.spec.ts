import { describe, expect, it } from "vitest";
import type { Player, SubParcel } from "@shared/schema";
import { resolveBattle } from "./resolve";
import {
  buildSubParcelBattleInput,
  forecastSubParcelAttack,
  parseSubParcelPlan,
  subParcelDefenceImprovements,
} from "./subParcelForecast";
import { CRYSTAL_POWER_FACTOR } from "./tuning";

function player(over: Partial<Player> = {}): Player {
  return {
    id: "p1", name: "Tester", iron: 1000, fuel: 1000, crystal: 100, moraleDebuffUntil: 0,
    commanders: [{ id: "c1", tier: "sentinel", attackBonus: 12, lockedUntil: 0 } as any],
    ...over,
  } as Player;
}
function sub(over: Partial<SubParcel> = {}): SubParcel {
  return {
    id: "s1", parentPlotId: 7, subIndex: 0, ownerId: "enemy", ownerType: "player",
    improvements: [{ type: "turret", level: 2 } as any], resourceYieldFraction: 1 / 9,
    purchasePriceAscend: 0, acquiredAt: 0, activeBattleId: null,
    archetype: null, archetypeLevel: 0, energyAlignment: null, ...over,
  } as SubParcel;
}
const plan = { troops: 2, iron: 60, fuel: 40, crystal: 0 };

describe("forecastSubParcelAttack", () => {
  it("uses the exact input the real strike resolves with", () => {
    const f = forecastSubParcelAttack(player(), sub(), "mountain", plan, "c1", 1_000);
    const input = buildSubParcelBattleInput({
      battleId: "x", attackerId: "p1", defenderId: "enemy", parentPlotId: 7, plan,
      commanderBonus: 12, moraleActive: false, biome: "mountain",
      improvements: subParcelDefenceImprovements(sub()), randomSeed: 99,
    });
    const real = resolveBattle(input);
    expect(f.defenderPower).toBeCloseTo(real.defenderPower, 9);
    expect(f.attackerPower).toBeCloseTo(real.attackerPower / (1 + real.randFactor / 100), 9);
  });

  it("forecast odds match the resolver's outcome frequency over 4,200 seeds", () => {
    // Pick a contested matchup so the answer is not 0% or 100%.
    const p = { troops: 1, iron: 30, fuel: 20, crystal: 0 };
    const s = sub({ improvements: [{ type: "fortress", level: 3 } as any] });
    const f = forecastSubParcelAttack(player({ commanders: [{ id: "c1", attackBonus: 0, lockedUntil: 0 } as any] }), s, "mountain", p, "c1", 0);
    expect(f.winChance).toBeGreaterThan(0);
    expect(f.winChance).toBeLessThan(1);
    let wins = 0;
    const N = 4200;
    for (let seed = 1; seed <= N; seed++) {
      const r = resolveBattle(buildSubParcelBattleInput({
        battleId: `b${seed}`, attackerId: "p1", defenderId: "enemy", parentPlotId: 7, plan: p,
        commanderBonus: 0, moraleActive: false, biome: "mountain",
        improvements: subParcelDefenceImprovements(s), randomSeed: seed * 7919,
      }));
      if (r.outcome === "attacker_wins") wins++;
    }
    // 21 equally likely rolls: sampling error at N=4200 is ~0.8 pp; allow 3 pp.
    expect(Math.abs(wins / N - f.winChance)).toBeLessThan(0.03);
  });

  it("crystal that the strike charges adds power", () => {
    const without = forecastSubParcelAttack(player(), sub(), "plains", plan, "c1", 0);
    const withCrystal = forecastSubParcelAttack(player(), sub(), "plains", { ...plan, crystal: 10 }, "c1", 0);
    expect(withCrystal.attackerPower - without.attackerPower).toBeCloseTo(10 * CRYSTAL_POWER_FACTOR, 6);
  });

  it("applies the attacker's morale penalty, as territory attacks do", () => {
    const fine = forecastSubParcelAttack(player(), sub(), "plains", plan, "c1", 0);
    const low = forecastSubParcelAttack(player({ moraleDebuffUntil: 10_000 }), sub(), "plains", plan, "c1", 0);
    expect(low.breakdown.moraleActive).toBe(true);
    expect(low.attackerPower).toBeLessThan(fine.attackerPower);
  });

  it("blocks unpaid troops, missing or locked commanders and own sub-parcels", () => {
    expect(forecastSubParcelAttack(player(), sub(), "plains", { troops: 10, iron: 0, fuel: 0, crystal: 0 }, "c1", 0))
      .toMatchObject({ winChance: 0, blockers: expect.arrayContaining(["invalid_commitment"]) });
    expect(forecastSubParcelAttack(player({ commanders: [] }), sub(), "plains", plan, null, 0).blockers).toContain("no_commander");
    // Owning commanders is not enough: the strike needs one named.
    expect(forecastSubParcelAttack(player(), sub(), "plains", plan, null, 0).blockers).toContain("no_commander");
    expect(forecastSubParcelAttack(player({ commanders: [{ id: "c1", attackBonus: 5, lockedUntil: 50 } as any] }), sub(), "plains", plan, "c1", 10).blockers).toContain("commander_locked");
    expect(forecastSubParcelAttack(player(), sub({ ownerId: "p1" }), "plains", plan, "c1", 0).blockers).toContain("own_sub_parcel");
  });

  it("lets a free player with a named Commander strike with no Officer, but Officer owners must still choose one", () => {
    const free = player({ commanders: [] });
    expect(forecastSubParcelAttack(free, sub(), "plains", plan, null, 0, { hasPersonalCommander: false }).blockers).toContain("no_commander");
    expect(forecastSubParcelAttack(free, sub(), "plains", plan, null, 0, { hasPersonalCommander: true }).blockers).not.toContain("no_commander");
    // Owning an Officer does not excuse naming which one leads the strike.
    expect(forecastSubParcelAttack(player(), sub(), "plains", plan, null, 0, { hasPersonalCommander: true }).blockers).toContain("no_commander");
  });

  it("reveals no opponent stockpiles", () => {
    const f = forecastSubParcelAttack(player(), sub(), "plains", plan, "c1", 0);
    const keys = JSON.stringify(f);
    expect(keys).not.toMatch(/"(iron|fuel|crystal)":\s*1000/);
    expect(Object.keys(f.breakdown)).not.toContain("defenderIron");
  });
});

describe("parseSubParcelPlan", () => {
  it("parses numbers and strings and clamps negative amounts", () => {
    expect(parseSubParcelPlan({ troops: "3", iron: "90", fuel: 60, crystal: -5 })).toEqual({ troops: 3, iron: 90, fuel: 60, crystal: 0 });
    // Balances are integer columns: fractions round down instead of failing the write.
    expect(parseSubParcelPlan({ troops: 1, iron: 30.5, fuel: 20.9, crystal: 1.2 })).toEqual({ troops: 1, iron: 30, fuel: 20, crystal: 1 });
    expect(parseSubParcelPlan(undefined)).toEqual({ troops: 1, iron: 0, fuel: 0, crystal: 0 });
  });
});
