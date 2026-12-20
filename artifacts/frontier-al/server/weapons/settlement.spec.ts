/**
 * server/weapons/settlement.spec.ts
 *
 * A missile that reaches its target lowers that plot's influence:
 *   - only once, and only after its flight time,
 *   - only on a plot owned by someone other than the attacker (player or AI),
 *   - loss = damage / 20, reduced by the plot's defense, at least 1,
 *   - never below the influence a plot needs to keep earning ASCEND,
 *   - intercepted shots do nothing; ownership never changes.
 */
import { describe, it, expect, beforeAll } from "vitest";
import { MemStorage } from "../storage/mem";
import { influenceAfterWeaponHit } from "../storage/game-rules";
import { EngagementStore, type Engagement } from "./engagementStore";
import { settleDueImpacts } from "./settlement";
import type { GameEvent, LandParcel, Player } from "@shared/schema";

const storage = new MemStorage();
const taken = new Set<string>();
let attacker: Player;
let defender: Player;

beforeAll(async () => {
  await storage.initialize();
  attacker = await storage.getOrCreatePlayerByAddress("A".repeat(58));
  defender = await storage.getOrCreatePlayerByAddress("B".repeat(58));
}, 60_000);

async function plot(ownerId: string | null, influence = 100, ownerType: "player" | "ai" = "player"): Promise<LandParcel> {
  const state = await storage.getGameState();
  const found = state.parcels.find((p) => !p.ownerId && !p.activeBattleId && !taken.has(p.id));
  if (!found) throw new Error("no free parcel");
  taken.add(found.id);
  const parcel = (await storage.getParcel(found.id))!;
  parcel.ownerId = ownerId;
  parcel.ownerType = ownerId ? ownerType : null;
  parcel.influence = influence;
  parcel.improvements = [];
  return parcel;
}

function shoot(store: EngagementStore, target: LandParcel, damage = 165): Engagement {
  const e = store.launch({
    weaponSpecId: "msl_ballistic_1",
    attackerId: attacker.id,
    from: { lat: 0, lng: 0 },
    to: { lat: 0, lng: 5 },
    sourceParcelId: "source",
    targetParcelId: target.id,
    now: 1_000,
  });
  e.damage = damage;
  return e;
}

describe("settleDueImpacts", () => {
  it("lowers the target's influence once, when the missile arrives", async () => {
    const store = new EngagementStore();
    const target = await plot(defender.id);
    const e = shoot(store, target);

    await settleDueImpacts(storage, store, e.impactTs - 1);
    expect(target.influence).toBe(100);

    expect(await settleDueImpacts(storage, store, e.impactTs)).toBe(1);
    expect(target.influence).toBe(92);
    expect(e.status).toBe("impacted");
    expect(target.ownerId).toBe(defender.id);

    expect(await settleDueImpacts(storage, store, e.impactTs + 1_000)).toBe(0);
    expect(target.influence).toBe(92);
  });

  it("does nothing for an intercepted shot", async () => {
    const store = new EngagementStore();
    const target = await plot(defender.id);
    const e = shoot(store, target);
    e.status = "intercepted";

    expect(await settleDueImpacts(storage, store, e.impactTs)).toBe(0);
    expect(target.influence).toBe(100);
  });

  it("damages AI plots but not unowned plots or the attacker's own", async () => {
    const store = new EngagementStore();
    const factionHeld = await plot("some-faction", 100, "ai");
    const unowned = await plot(null);
    const own = await plot(attacker.id);
    const last = [factionHeld, unowned, own].map((p) => shoot(store, p))[2];

    expect(await settleDueImpacts(storage, store, last.impactTs)).toBe(1);
    expect(factionHeld.influence).toBe(92);
    expect(unowned.influence).toBe(100);
    expect(own.influence).toBe(100);
  });

  it("keeps the hit for the next sweep when saving it fails", async () => {
    const store = new EngagementStore();
    const target = await plot(defender.id);
    const e = shoot(store, target);
    const broken = {
      applyWeaponDamage: async () => { throw new Error("db down"); },
      addWeaponStats: storage.addWeaponStats.bind(storage),
    };

    expect(await settleDueImpacts(broken, store, e.impactTs)).toBe(0);
    expect(e.status).toBe("in_flight");

    expect(await settleDueImpacts(storage, store, e.impactTs + 1_000)).toBe(1);
    expect(target.influence).toBe(92);
  });
});

describe("weapon hit notice", () => {
  const hitsOn = async (parcelId: string) =>
    (await storage.getGameState()).events.filter((e) => e.type === "weapon_hit" && e.parcelId === parcelId);

  it("records one event addressed to the plot's owner", async () => {
    const store = new EngagementStore();
    const target = await plot(defender.id);
    const e = shoot(store, target);
    await settleDueImpacts(storage, store, e.impactTs);

    const hits = await hitsOn(target.id);
    expect(hits).toHaveLength(1);
    expect(hits[0].playerId).toBe(defender.id);
    expect(hits[0].description).toBe(
      `Plot #${target.plotId} was hit by ${attacker.name}'s missile: influence 100% → 92%.`,
    );
  });

  it("records nothing when the plot loses no influence", async () => {
    const store = new EngagementStore();
    const target = await plot(defender.id, 20);
    const e = shoot(store, target);
    await settleDueImpacts(storage, store, e.impactTs);

    expect(await hitsOn(target.id)).toHaveLength(0);
  });

  it("stays in the game state after newer activity fills the event list", async () => {
    const store = new EngagementStore();
    const target = await plot(defender.id);
    const e = shoot(store, target);
    await settleDueImpacts(storage, store, e.impactTs);
    const feed = (storage as unknown as { events: GameEvent[] }).events;
    for (let i = 0; i < 60; i++) {
      feed.push({ id: `filler-${i}`, type: "ai_action", playerId: "ai", description: "…", timestamp: Date.now() + i });
    }

    expect(await hitsOn(target.id)).toHaveLength(1);
  });
});

describe("influenceAfterWeaponHit", () => {
  it("takes damage / 20 from the weakest to the strongest weapon", () => {
    expect(influenceAfterWeaponHit(100, 40, [])).toBe(98);
    expect(influenceAfterWeaponHit(100, 165, [])).toBe(92);
    expect(influenceAfterWeaponHit(100, 460, [])).toBe(77);
  });

  it("is reduced by turrets, shields and fortresses but always takes at least 1", () => {
    const defenses = [{ type: "fortress", level: 5 }, { type: "turret", level: 5 }];
    expect(influenceAfterWeaponHit(100, 460, defenses)).toBe(86);
    expect(influenceAfterWeaponHit(100, 40, [{ type: "shield_gen", level: 25 }])).toBe(99);
    expect(influenceAfterWeaponHit(100, 460, [{ type: "mine", level: 10 }])).toBe(77);
  });

  it("never takes a plot below the income cutoff", () => {
    expect(influenceAfterWeaponHit(22, 460, [])).toBe(20);
    expect(influenceAfterWeaponHit(20, 460, [])).toBe(20);
    expect(influenceAfterWeaponHit(15, 460, [])).toBe(15);
  });
});
