import { describe, it, expect } from "vitest";
import { exactWinOdds, forecastAttack } from "./forecast";
import { resolveBattleFromPowers } from "./resolve";
import { RAND_FACTOR_MAX } from "./tuning";
import type { LandParcel, Player } from "@shared/schema";

/** Brute force: which rolls in [-MAX, MAX] beat the defender, using the resolver's rule. */
function bruteForceWins(base: number, defender: number): number {
  let wins = 0;
  for (let r = -RAND_FACTOR_MAX; r <= RAND_FACTOR_MAX; r++) {
    if (base * (1 + r / 100) > defender) wins++;
  }
  return wins;
}

describe("exactWinOdds", () => {
  it("counts the winning rolls out of 21 using the resolver's strict > rule", () => {
    expect(exactWinOdds(100, 100)).toMatchObject({ wins: 10, rolls: 21 });
    expect(exactWinOdds(100, 100).winChance).toBeCloseTo(10 / 21, 10);
    expect(exactWinOdds(200, 100)).toMatchObject({ wins: 21, winChance: 1 });
    expect(exactWinOdds(50, 100)).toMatchObject({ wins: 0, winChance: 0, minWinningRoll: null });
    expect(exactWinOdds(100, 0)).toMatchObject({ wins: 21 });
  });

  it("reports the smallest roll that wins", () => {
    // 100 * (1 + r/100) > 95  ⇔  r > -5  ⇒ min roll -4, wins = 15
    expect(exactWinOdds(100, 95)).toMatchObject({ wins: 15, minWinningRoll: -4 });
  });

  it("agrees with resolveBattleFromPowers for every observed roll", () => {
    const cases: Array<[number, number]> = [[100, 100], [100, 95], [87.3, 91], [10, 9.5], [300, 290]];
    for (const [base, def] of cases) {
      expect(exactWinOdds(base, def).wins).toBe(bruteForceWins(base, def));
      // Sample many seeds: each outcome must match the roll-based prediction.
      for (let seed = 1; seed <= 300; seed++) {
        const res = resolveBattleFromPowers(base, def, seed);
        const predicted = base * (1 + res.randFactor / 100) > def;
        expect(res.outcome === "attacker_wins").toBe(predicted);
      }
    }
  });
});

function player(over: Partial<Player> = {}): Player {
  return {
    id: "p1", name: "Tester", iron: 1000, fuel: 1000, crystal: 100,
    commanders: [{ id: "c1", tier: "sentinel", attackBonus: 12, lockedUntil: 0 } as any],
    ...over,
  } as Player;
}

function parcel(over: Partial<LandParcel> = {}): LandParcel {
  return {
    id: "t1", plotId: 42, biome: "plains", defenseLevel: 4, ownerId: "enemy",
    improvements: [], activeBattleId: null,
    ...over,
  } as LandParcel;
}

describe("forecastAttack", () => {
  const now = 1_700_000_000_000;
  const plan = { troopsCommitted: 3, iron: 90, fuel: 60, crystal: 0, commanderId: "c1" };

  it("uses the full committed iron/fuel (not only the extras) like deployAttack", () => {
    const f = forecastAttack(player(), parcel(), plan, now);
    // 3*10 + 90*0.5 + 60*0.8 + 12 = 30 + 45 + 48 + 12 = 135
    expect(f.attackerPower).toBeCloseTo(135, 6);
    // plains defenseMod comes from BIOME_DEFENSE_MOD; defense 4 * 15 = 60 × mod
    expect(f.defenderPower).toBeGreaterThan(0);
    expect(f.rolls).toBe(21);
    expect(f.wins).toBe(bruteForceWins(f.attackerPower, f.defenderPower));
    expect(f.breakdown.commanderBonus).toBe(12);
  });

  it("applies the morale penalty and radar reduction the live resolver applies", () => {
    const base = forecastAttack(player(), parcel(), plan, now);
    const demoralised = forecastAttack(player({ moraleDebuffUntil: now + 60_000 }), parcel(), plan, now);
    expect(demoralised.breakdown.moraleActive).toBe(true);
    expect(demoralised.attackerPower).toBeLessThan(base.attackerPower);

    const radar = forecastAttack(player(), parcel({ improvements: [{ type: "radar", level: 1 } as any] }), plan, now);
    expect(radar.breakdown.radarActive).toBe(true);
    expect(radar.attackerPower).toBeCloseTo(base.attackerPower * 0.9, 6);
  });

  it("counts defensive improvements in the defender's power", () => {
    const plain = forecastAttack(player(), parcel(), plan, now);
    const fortified = forecastAttack(player(), parcel({ improvements: [{ type: "turret", level: 2 } as any] }), plan, now);
    expect(fortified.defenderPower).toBeGreaterThan(plain.defenderPower);
    expect(fortified.breakdown.improvementBonus).toBe(10);
  });

  it("lists blockers deployAttack would reject, without throwing", () => {
    const f = forecastAttack(
      player({ iron: 10, commanders: [] as any, attackCooldownUntil: now + 5000 }),
      parcel({ activeBattleId: "b9" }),
      { ...plan, commanderId: undefined },
      now,
    );
    expect(f.blockers).toEqual(expect.arrayContaining([
      "insufficient_resources", "no_commander", "attack_cooldown", "target_engaged",
    ]));
    expect(forecastAttack(player(), parcel({ ownerId: "p1" }), plan, now).blockers).toContain("own_territory");
    expect(forecastAttack(player(), parcel(), { ...plan, commanderId: "missing" }, now).blockers).toContain("commander_not_found");
  });
});

describe("forecastAttack for a free player (no Officers)", () => {
  const now = 1_700_000_000_000;
  const plan = { troopsCommitted: 3, iron: 90, fuel: 60, crystal: 0 };
  const free = () => player({ commanders: [] as any });

  it("is blocked until the player has named their personal Commander", () => {
    expect(forecastAttack(free(), parcel(), plan, now).blockers).toContain("no_commander");
    expect(forecastAttack(free(), parcel(), { ...plan, hasPersonalCommander: false }, now).blockers).toContain("no_commander");
  });

  it("can attack once named: no blocker, and no Officer bonus is invented", () => {
    const f = forecastAttack(free(), parcel(), { ...plan, hasPersonalCommander: true }, now);
    expect(f.blockers).not.toContain("no_commander");
    expect(f.blockers).toEqual([]);
    // 3*10 + 90*0.5 + 60*0.8 = 123, with zero Commander bonus
    expect(f.attackerPower).toBeCloseTo(123, 6);
  });

  it("is limited to one concurrent attack, and an Officer owner keeps the tier cap", () => {
    expect(forecastAttack(free(), parcel(), { ...plan, hasPersonalCommander: true, pendingAttacks: 1 }, now).blockers).toContain("attack_limit");
    expect(forecastAttack(free(), parcel(), { ...plan, hasPersonalCommander: true, pendingAttacks: 0 }, now).blockers).not.toContain("attack_limit");
    // sentinel Officers allow one, too; this is unchanged behaviour.
    expect(forecastAttack(player(), parcel(), { ...plan, commanderId: "c1", pendingAttacks: 1 }, now).blockers).toContain("attack_limit");
  });

  it("an Officer owner needs no personal Commander", () => {
    expect(forecastAttack(player(), parcel(), { ...plan, commanderId: "c1" }, now).blockers).not.toContain("no_commander");
  });
});

describe("forecastAttack commitment", () => {
  it("blocks troops that were not paid for, so the forecast never shows free power", () => {
    const f = forecastAttack(player(), parcel(), { troopsCommitted: 10, iron: 0, fuel: 0, crystal: 0, commanderId: "c1" }, 0);
    expect(f.blockers).toContain("invalid_commitment");
    expect(f.winChance).toBe(0);
  });
});

describe("forecastAttack attack limit", () => {
  const plan = { troopsCommitted: 1, iron: 30, fuel: 20, crystal: 0, commanderId: "c1" };
  it("blocks a launch the concurrent-attack cap would refuse", () => {
    // sentinel allows 1 simultaneous attack
    expect(forecastAttack(player(), parcel(), { ...plan, pendingAttacks: 1 }, 0).blockers).toContain("attack_limit");
    expect(forecastAttack(player(), parcel(), { ...plan, pendingAttacks: 0 }, 0).blockers).not.toContain("attack_limit");
  });
});
