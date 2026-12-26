import { describe, expect, it } from "vitest";
import { COMMANDER_INFO, SPECIAL_ATTACK_INFO, type Battle, type GameEvent, type LandParcel, type Player } from "@shared/schema";
import { battleEvents, fortifyOptions, maxAttacks, readiness, targetBriefing } from "./view";

const NOW = 1_000_000;
const player = (over: Partial<Player> = {}) => ({ id: "me", name: "Me", iron: 500, fuel: 500, crystal: 0, ascend: 100, commanders: [], commander: null, specialAttacks: [], ...over }) as unknown as Player;
const officer = (tier: string, over = {}) => ({ id: tier, tier, name: tier, attackBonus: 10, ...over });
const plot = (over: Partial<LandParcel> = {}) => ({ id: "t", plotId: 7, biome: "mountain", ownerId: "foe", defenseLevel: 6, influence: 90, improvements: [], ironStored: 100, fuelStored: 0, crystalStored: 0, activeBattleId: null, ...over }) as unknown as LandParcel;
const free = { id: "c", name: "Prime", createdAt: 0, renamedAt: null, archetype: null, lockedUntil: null };

describe("special strikes, as they would work on this target", () => {
  const on = (defenseLevel: number) => targetBriefing({ viewer: player(), target: plot({ defenseLevel }), holder: null, intel: null, now: NOW }).strikes;
  it("names the real defence after each one", () => {
    expect(on(6).map((s) => [s.type, s.defenceAfter])).toEqual([["orbital_strike", 3], ["emp_blast", 4], ["siege_barrage", 5], ["sabotage", 6]]);
    expect(on(6)[0].effect).toBe("Defence level 6 → 3.");
  });
  it("says so when the ASCEND would buy no weaker defence", () => {
    for (const s of on(1)) {
      expect(s.defenceAfter).toBe(1);
      expect(s.effect).toMatch(/not lower/);
    }
  });
});

describe("readiness", () => {
  it("is ready with the free Commander, and says when a rest and a cooldown both end", () => {
    expect(readiness(player(), free, 0, NOW)).toMatchObject({ blockers: [], readyAt: null, maxAttacks: 1, leaders: [{ kind: "personal", attackBonus: 0 }] });
    const r = readiness(player({ attackCooldownUntil: NOW + 5 }), { ...free, lockedUntil: NOW + 9 }, 0, NOW);
    expect(r).toMatchObject({ blockers: ["attack_cooldown", "commander_locked"], readyAt: NOW + 9 });
  });
  it("gives no time when waiting alone would not help", () => {
    expect(readiness(player({ attackCooldownUntil: NOW + 5, iron: 0 }), free, 0, NOW)).toMatchObject({ blockers: ["attack_cooldown", "insufficient_resources"], readyAt: null });
    expect(readiness(player(), null, 0, NOW).blockers).toEqual(["no_commander"]);
  });
  it("counts attacks by the highest Officer, one of whom is enough to be ready", () => {
    const p = player({ commanders: [officer("sentinel", { lockedUntil: NOW + 5 }), officer("reaper")] as never });
    expect(maxAttacks(p)).toBe(COMMANDER_INFO.reaper.maxConcurrentAttacks);
    expect(readiness(p, free, 2, NOW)).toMatchObject({ blockers: [], leaders: [{ id: "sentinel" }, { id: "reaper", readyAt: null }] });
  });
});

describe("target briefing", () => {
  it("keeps unknown stores unknown", () => {
    const b = targetBriefing({ viewer: player(), target: plot({ ironStored: 0 }), holder: null, intel: null, now: NOW });
    expect(b).toMatchObject({ stores: { known: false }, terrainDefence: 1.4, raid: { haul: { known: false }, defenceAfter: 3, ownerChanges: false } });
  });
  it("offers a strike only to an Officer of the right tier who can pay and has not just used it", () => {
    const of = (p: Player) => targetBriefing({ viewer: p, target: plot(), holder: null, intel: null, now: NOW }).strikes.find((s) => s.type === "orbital_strike")!;
    expect(of(player()).blockers).toEqual(["no_officer"]);
    const sentinel = officer("sentinel") as never;
    expect(of(player({ commander: sentinel, ascend: 1 })).blockers).toEqual(["insufficient_ascend"]);
    expect(of(player({ commander: sentinel }))).toMatchObject({ blockers: [], costAscend: SPECIAL_ATTACK_INFO.orbital_strike.costAscend });
    expect(of(player({ commander: sentinel, specialAttacks: [{ type: "orbital_strike", lastUsedTs: NOW - 1 }] }))).toMatchObject({ blockers: ["cooldown"], readyAt: NOW - 1 + SPECIAL_ATTACK_INFO.orbital_strike.cooldownMs });
  });
});

it("fortify options cost more per level and stop at the top", () => {
  const [turret, shield, fortress] = fortifyOptions(player({ iron: 100 }), plot({ improvements: [{ type: "turret", level: 1 }, { type: "fortress", level: 1 }] as never }));
  expect(turret).toMatchObject({ cost: { iron: 80, fuel: 40 }, affordable: true });
  expect(shield).toMatchObject({ level: 0, affordable: true });
  expect(fortress).toMatchObject({ cost: null, affordable: false });
});

it("events: another battle on the plot, another plot's news and an unrelated attack stay out", () => {
  const battle = { id: "b", attackerId: "foe", defenderId: "me", targetParcelId: "t" } as Battle;
  const e = (type: GameEvent["type"], over: Partial<GameEvent>) => ({ id: "x", type, playerId: "me", description: type, timestamp: 1, ...over }) as GameEvent;
  const seen = battleEvents(battle, "defender", [
    e("attack", { battleId: "b", parcelId: "t", playerId: "foe" }), e("special_attack", { parcelId: "t", playerId: "foe", timestamp: 2 }),
    e("weapon_hit", { parcelId: "t", timestamp: 3 }), e("battle_resolved", { battleId: "old", parcelId: "t" }), e("build", { parcelId: "elsewhere" }), e("purchase", { parcelId: "t" }),
  ]);
  expect(seen.map((x) => `${x.by} ${x.kind}`)).toEqual(["attacker launched", "attacker strike", "observer weapon_hit"]);
});
