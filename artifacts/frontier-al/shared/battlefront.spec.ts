import { describe, expect, it } from "vitest";
import { defenderPenalty, influenceDamage, pillageOf, defenderChoices, BATTLEFRONT_CONTRACT } from "./battlefront";

const MIN = 60_000;

describe("what a won raid takes, by the server's own rules", () => {
  it("takes 30% of what is stored, rounded down per resource", () => {
    expect(pillageOf({ iron: 101, fuel: 3, crystal: 0 })).toEqual({ iron: 30, fuel: 0, crystal: 0 });
  });

  it("takes 15 influence, less for turrets, shields and fortresses only, never below 3", () => {
    expect(influenceDamage([])).toBe(15);
    expect(influenceDamage([{ type: "turret", level: 3 }, { type: "fortress", level: 2 }])).toBe(12);
    expect(influenceDamage([{ type: "mine", level: 9 }, { type: "radar", level: 9 }])).toBe(15);
    expect(influenceDamage([{ type: "fortress", level: 40 }])).toBe(3);
  });

  it("penalises the defender more for each loss in a row", () => {
    expect(defenderPenalty(0)).toEqual({ consecutiveLosses: 1, moraleMs: 5 * MIN, cooldownMs: 2 * MIN });
    expect(defenderPenalty(2)).toEqual({ consecutiveLosses: 3, moraleMs: 10 * MIN, cooldownMs: 6 * MIN });
  });
});

describe("what a defender can still do while the battle runs", () => {
  const battle = { status: "pending" as const, resolveTs: 1_000_000, defenderId: "me" };
  const base = { battle, playerId: "me", stored: { iron: 100, fuel: 10, crystal: 0 }, improvements: [], attackCooldownUntil: null, now: 500_000 };
  const ids = (x: ReturnType<typeof defenderChoices>) => x.filter((c) => c.useful).map((c) => c.id);

  it("offers only moves that change something, and says that none changes the winner", () => {
    const choices = defenderChoices(base);
    expect(ids(choices)).toEqual(["collect", "fortify", "counterattack"]);
    expect(choices.every((c) => c.changesWinner === false)).toBe(true);
    expect(choices[0].atStake).toEqual({ iron: 30, fuel: 3, crystal: 0 });
  });

  it("does not offer Collect when nothing would be taken, nor claim to know when the stock is unknown", () => {
    expect(ids(defenderChoices({ ...base, stored: { iron: 3, fuel: 0, crystal: 0 } }))).toEqual(["fortify", "counterattack"]);
    expect(defenderChoices({ ...base, stored: null })[0]).toMatchObject({ id: "collect", useful: true, atStake: null });
  });

  it("does not offer a counterattack during a cooldown, or more fortification at the minimum", () => {
    expect(ids(defenderChoices({ ...base, attackCooldownUntil: 600_000 }))).toEqual(["collect", "fortify"]);
    expect(ids(defenderChoices({ ...base, improvements: [{ type: "fortress", level: 40 }] }))).toEqual(["collect", "counterattack"]);
  });

  it("offers nothing to anyone else, after the time is up, or once resolved", () => {
    expect(defenderChoices({ ...base, playerId: "other" })).toEqual([]);
    expect(defenderChoices({ ...base, now: 1_000_000 })).toEqual([]);
    expect(defenderChoices({ ...base, battle: { ...battle, status: "resolved" } })).toEqual([]);
  });

  it("names its version", () => expect(BATTLEFRONT_CONTRACT).toBe("battlefront/1"));
});
