/**
 * server/weapons/impactCredit.spec.ts
 *
 * A kill (and the long-range / precision hits that come with it) counts when the
 * missile lands, not when it is launched, and only if it took influence from
 * another owner's plot. Badges follow from those stats.
 */
import { describe, it, expect } from "vitest";
import { MemStorage } from "../storage/mem";
import { getWeapon, greatCircleKm, inRange } from "@shared/weapons";
import { EngagementStore } from "./engagementStore";
import { settleDueImpacts } from "./settlement";
import * as svc from "./service";
import type { LandParcel } from "@shared/schema";

const SPEC = "msl_ballistic_1";

async function setup() {
  const storage = new MemStorage();
  await storage.initialize();
  const attacker = await storage.getOrCreatePlayerByAddress("A".repeat(58));
  const defender = await storage.getOrCreatePlayerByAddress("B".repeat(58));
  (await storage.getPlayer(attacker.id))!.ascend = 100_000;
  await svc.unlockWeapon(storage, attacker.id, SPEC);

  const spec = getWeapon(SPEC)!;
  const free = (await storage.getGameState()).parcels.filter((p) => !p.ownerId);
  const source = (await storage.getParcel(free[0].id))!;
  const found = free.slice(1).find((p) => inRange(spec, source, p))!;
  const target = (await storage.getParcel(found.id))!;
  source.ownerId = attacker.id;
  target.ownerId = defender.id;
  target.ownerType = "player";
  target.influence = 100;
  target.improvements = [];

  const store = new EngagementStore();
  const args = { playerId: attacker.id, specId: SPEC, sourceParcelId: source.id, targetParcelId: target.id };
  const stats = async () => (await storage.getWeaponProfile(attacker.id)).stats;
  const longRange = greatCircleKm(source, target) > spec.rangeKm * 0.6 ? 1 : 0;
  const precision = spec.cepM <= 10 ? 1 : 0;
  return { storage, store, args, stats, longRange, precision, target, attackerId: attacker.id };
}

describe("kill credit", () => {
  it("counts the shot at launch but the kill only when the missile lands", async () => {
    const { storage, store, args, stats, longRange, precision } = await setup();
    const e = await svc.fireWeapon(storage, store, args);

    expect(await stats()).toMatchObject({ shotsFired: 1, kills: 0, longRangeHits: 0, precisionHits: 0 });
    await settleDueImpacts(storage, store, e.impactTs - 1);
    expect((await stats()).kills).toBe(0);

    await settleDueImpacts(storage, store, e.impactTs);
    await settleDueImpacts(storage, store, e.impactTs + 1_000);
    expect(await stats()).toMatchObject({
      shotsFired: 1,
      kills: 1,
      longRangeHits: longRange,
      precisionHits: precision,
    });
  });

  it.each([
    ["an unowned plot", (t: LandParcel) => { t.ownerId = null; t.ownerType = null; }],
    ["the attacker's own plot", (t: LandParcel, attackerId: string) => { t.ownerId = attackerId; }],
    ["a plot already at the floor", (t: LandParcel) => { t.influence = 20; }],
  ])("gives no kill for a hit on %s", async (_name, arrange) => {
    const { storage, store, args, stats, target, attackerId } = await setup();
    arrange(target, attackerId);
    const e = await svc.fireWeapon(storage, store, args);

    await settleDueImpacts(storage, store, e.impactTs);
    expect(await stats()).toMatchObject({ shotsFired: 1, kills: 0, longRangeHits: 0, precisionHits: 0 });
  });

  it("gives no kill for an intercepted shot", async () => {
    const { storage, store, args, stats } = await setup();
    const e = await svc.fireWeapon(storage, store, args);
    e.status = "intercepted";

    await settleDueImpacts(storage, store, e.impactTs);
    expect((await stats()).kills).toBe(0);
  });

  it("counts one kill when the damage only saves on the second try", async () => {
    const { storage, store, args, stats } = await setup();
    const e = await svc.fireWeapon(storage, store, args);
    const broken = {
      applyWeaponDamage: async () => { throw new Error("db down"); },
      addWeaponStats: storage.addWeaponStats.bind(storage),
    };

    await settleDueImpacts(broken, store, e.impactTs);
    expect((await stats()).kills).toBe(0);
    await settleDueImpacts(storage, store, e.impactTs + 1_000);
    expect((await stats()).kills).toBe(1);
  });

  it("does not damage the plot twice when saving the kill fails", async () => {
    const { storage, store, args, target } = await setup();
    const e = await svc.fireWeapon(storage, store, args);
    const noStats = {
      applyWeaponDamage: storage.applyWeaponDamage.bind(storage),
      addWeaponStats: async () => { throw new Error("db down"); },
    };

    expect(await settleDueImpacts(noStats, store, e.impactTs)).toBe(1);
    const after = target.influence;
    await settleDueImpacts(storage, store, e.impactTs + 1_000);
    expect(target.influence).toBe(after);
  });

  it("keeps a kill that lands while the next shot is still launching", async () => {
    const { storage, store, args, stats, attackerId } = await setup();
    const first = await svc.fireWeapon(storage, store, args);
    await storage.updateWeaponProfile(attackerId, { lastFired: {} }); // skip the reload wait

    const spend = storage.spendAscend.bind(storage);
    storage.spendAscend = async (playerId, amount) => {
      await settleDueImpacts(storage, store, first.impactTs);
      return spend(playerId, amount);
    };
    await svc.fireWeapon(storage, store, args);

    expect(await stats()).toMatchObject({ shotsFired: 2, kills: 1 });
  });
});
