import { describe, it, expect, beforeEach } from "vitest";
import { STARTER_FOOD, buildSeconds } from "@shared/territory";
import { MemoryTerritoryStore, STARTER_HAS_LAND, STARTER_TAKEN, type MemoryWorld, type PlotRow } from "./store";
import { build, collect, getMapBases, getOverview } from "./service";

const MIN = 60_000;
const T0 = 1_000_000;

function plot(id: string, plotId: number, extra: Partial<PlotRow> = {}): PlotRow {
  return {
    id, plotId, lat: 0, lng: 0, biome: "plains", richness: 100, ownerId: null,
    activeBattleId: null, purchasePriceAlgo: 0.1, influence: 100, defenseLevel: 1, yieldMultiplier: 1, ...extra,
  };
}

function makeWorld() {
  const players = new Map(
    ["p1", "p2"].map((id) => [id, {
      iron: 200, fuel: 150, crystal: 50, ownedParcels: [] as string[], territoriesCaptured: 0,
      vaults: {} as Record<string, number>, lootBoxes: [] as { tier: "common"; awardedAt: number; openedAt?: number }[],
    }]),
  );
  const plots = new Map([plot("a", 1), plot("b", 2), plot("sea", 3, { biome: "water" })].map((p) => [p.id, p]));
  const world: MemoryWorld = {
    getPlayer: async (id) => players.get(id),
    getParcel: async (id) => plots.get(id),
    listParcels: async () => Array.from(plots.values()),
  };
  return { world, players, plots };
}

describe("territory service", () => {
  let w: ReturnType<typeof makeWorld>;
  let store: MemoryTerritoryStore;

  beforeEach(() => {
    w = makeWorld();
    store = new MemoryTerritoryStore(w.world);
  });

  const claim = () => store.claimStarter("p1", "a", T0);
  const doneAt = (t: number, level = 1, type: "headquarters" | "mine" = "headquarters") => t + buildSeconds(type, level) * 1000;

  it("gives one free starter plot, once", async () => {
    await claim();
    expect(w.plots.get("a")!.ownerId).toBe("p1");
    const o = await getOverview(store, "p1", T0, true);
    expect(o.inventory.food).toBe(STARTER_FOOD);
    expect(o.starterAvailable).toBe(false);
    await expect(store.claimStarter("p1", "b", T0)).rejects.toThrow(STARTER_TAKEN);
  });

  it("refuses a starter to someone who already has land, and refuses water", async () => {
    w.plots.get("b")!.ownerId = "p2";
    await expect(store.claimStarter("p2", "a", T0)).rejects.toThrow(STARTER_HAS_LAND);
    await expect(store.claimStarter("p1", "sea", T0)).rejects.toThrow();
  });

  it("only the owner can build or collect", async () => {
    await claim();
    await expect(build(store, "p2", "a", "headquarters", 1, T0)).rejects.toThrow(/don't own/);
    await expect(collect(store, "p2", "a", T0)).rejects.toThrow(/don't own/);
  });

  it("charges once when the same build is sent twice", async () => {
    await claim();
    const results = await Promise.allSettled([
      build(store, "p1", "a", "headquarters", 1, T0),
      build(store, "p1", "a", "headquarters", 1, T0),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(w.players.get("p1")).toMatchObject({ iron: 140, fuel: 110 });
  });

  it("produces while the player is away and pays it out once", async () => {
    await claim();
    await build(store, "p1", "a", "headquarters", 1, T0);
    const t1 = doneAt(T0);
    await build(store, "p1", "a", "mine", 1, t1);
    const t2 = doneAt(t1, 1, "mine") + 10 * MIN;

    const away = await getOverview(store, "p1", t2, true);
    expect(away.territories[0].base.stock.iron).toBeCloseTo(80);

    const ironBefore = w.players.get("p1")!.iron;
    const [first, second] = await Promise.all([collect(store, "p1", "a", t2), collect(store, "p1", "a", t2)]);
    expect(first.moved.iron + second.moved.iron).toBe(80);
    expect(w.players.get("p1")!.iron).toBe(ironBefore + 80);
    expect((await getOverview(store, "p1", t2, true)).collections).toBe(1);
  });

  describe("rare drops from base mining", () => {
    const always = () => 0; // every roll succeeds
    /** HQ then Mine built, then `minutes` of production, ready to collect. */
    async function mined(minutes: number) {
      await claim();
      await build(store, "p1", "a", "headquarters", 1, T0);
      const t1 = doneAt(T0);
      await build(store, "p1", "a", "mine", 1, t1);
      return doneAt(t1, 1, "mine") + minutes * MIN;
    }
    const xenorite = () => w.players.get("p1")!.vaults.xenorite ?? 0;
    const boxes = () => w.players.get("p1")!.lootBoxes.length;

    it("a collection counts toward the lifetime mined totals; a build does not", async () => {
      const p = w.players.get("p1")! as any;
      p.totalIronMined = 0; p.totalFuelMined = 0; p.totalCrystalMined = 0;
      const t = await mined(30);
      expect(p.totalIronMined).toBe(0); // building spent resources but mined nothing
      const r = await collect(store, "p1", "a", t, always);
      expect(p.totalIronMined).toBe(Math.round(r.moved.iron));
      expect(p.totalIronMined).toBeGreaterThan(0);
      const after = { i: p.totalIronMined, f: p.totalFuelMined, c: p.totalCrystalMined };
      await collect(store, "p1", "a", t, always); // empty collection adds nothing
      expect({ i: p.totalIronMined, f: p.totalFuelMined, c: p.totalCrystalMined }).toEqual(after);
    });

    it("pays nothing without a Mine, however long the base runs", async () => {
      await claim();
      await build(store, "p1", "a", "headquarters", 1, T0);
      const r = await collect(store, "p1", "a", doneAt(T0) + 600 * MIN, always);
      expect(r.rewards.rolls).toBe(0);
      expect(xenorite()).toBe(0);
      expect(await store.rewardHistory("p1")).toHaveLength(0);
    });

    it("pays one roll per 10 productive minutes, from production it just moved, and records history", async () => {
      const t = await mined(30);
      const r = await collect(store, "p1", "a", t, always);
      expect(r.moved.iron).toBeGreaterThan(0);
      expect(r.rewards.rolls).toBe(3);
      expect(r.rewards.minerals).toEqual({ xenorite: 3 });
      expect(r.rewards.lootBoxes).toBe(3);
      expect(xenorite()).toBe(3);
      expect(boxes()).toBe(3);
      const [row] = await store.rewardHistory("p1");
      expect(row).toMatchObject({ parcelId: "a", rolls: 3, lootBoxes: 3, collectedAt: t });
      expect(row.moved.iron).toBe(r.moved.iron);
    });

    it("a repeated or concurrent collection pays once", async () => {
      const t = await mined(30);
      const [a, b] = await Promise.all([collect(store, "p1", "a", t, always), collect(store, "p1", "a", t, always)]);
      expect(a.rewards.rolls + b.rewards.rolls).toBe(3);
      expect(xenorite()).toBe(3);
      expect((await collect(store, "p1", "a", t, always)).rewards.rolls).toBe(0);
      expect(await store.rewardHistory("p1")).toHaveLength(1);
    });

    it("many tiny collections add no extra rolls: progress comes from time, not from collecting", async () => {
      const t0 = await mined(0);
      let rolls = 0;
      for (let m = 1; m <= 30; m++) rolls += (await collect(store, "p1", "a", t0 + m * MIN, always)).rewards.rolls;
      expect(rolls).toBe(3);
      expect(xenorite()).toBe(3);
    });

    it("keeps the fraction between collections", async () => {
      const t0 = await mined(0);
      const first = await collect(store, "p1", "a", t0 + 15 * MIN, always); // 1.5 rolls of time
      expect(first.rewards.rolls).toBe(1);
      const second = await collect(store, "p1", "a", t0 + 25 * MIN, always); // +1 -> 2.5 total, 1 already spent
      expect(second.rewards.rolls).toBe(1);
      expect(first.rewards.rolls + second.rewards.rolls).toBe(2);
    });

    it("a collection that moves nothing pays nothing and keeps its progress", async () => {
      const t0 = await mined(0);
      await collect(store, "p1", "a", t0 + 5 * MIN, () => 0.999); // 0.5 roll banked, stock drained
      const banked = (await getOverview(store, "p1", t0 + 5 * MIN, true)).territories[0].base.rewardProgress;
      expect(banked).toBeGreaterThan(0.4);
      const none = await collect(store, "p1", "a", t0 + 5 * MIN, always); // same instant: nothing to move
      expect(none.moved.iron + none.moved.fuel + none.moved.crystal).toBe(0);
      expect(none.rewards.rolls).toBe(0);
      expect(boxes()).toBe(0);
      expect((await getOverview(store, "p1", t0 + 5 * MIN, true)).territories[0].base.rewardProgress).toBeCloseTo(banked!, 9);
    });

    it("keeps banked progress when the player has no room for any drop (nothing is burned)", async () => {
      const t = await mined(60);
      w.players.get("p1")!.vaults.xenorite = 50;
      w.players.get("p1")!.lootBoxes.push(...Array.from({ length: 20 }, () => ({ tier: "common" as const, awardedAt: 1 })));
      const full = await collect(store, "p1", "a", t, always);
      expect(full.rewards.rolls).toBe(0);
      expect(await store.rewardHistory("p1")).toHaveLength(0);
      // Room appears: the banked rolls are still there (6 cap), paid on the next collection.
      w.players.get("p1")!.lootBoxes.length = 0;
      const later = await collect(store, "p1", "a", t + 60 * MIN, always);
      expect(later.rewards.rolls).toBe(6);
    });

    it("progress is capped at one hour of productive mining", async () => {
      const t = await mined(24 * 60);
      expect((await collect(store, "p1", "a", t, always)).rewards.rolls).toBe(6);
    });

    it("stops at the vault and loot box limits, and reports only what was stored", async () => {
      const t = await mined(60);
      w.players.get("p1")!.vaults.xenorite = 49;
      w.players.get("p1")!.lootBoxes.push(...Array.from({ length: 19 }, () => ({ tier: "common" as const, awardedAt: 1 })));
      const r = await collect(store, "p1", "a", t, always);
      expect(r.rewards.rolls).toBe(6);
      expect(r.rewards.minerals).toEqual({ xenorite: 1 });
      expect(r.rewards.lootBoxes).toBe(1);
      expect(xenorite()).toBe(50);
      expect(boxes()).toBe(20);
    });

    it("a captured base pays its new owner nothing from the old owner's progress", async () => {
      const t = await mined(60);
      w.plots.get("a")!.ownerId = "p2";
      const o = await getOverview(store, "p2", t, true);
      expect(o.territories[0].base.rewardProgress).toBe(0);
      const r = await collect(store, "p2", "a", t, always);
      expect(r.rewards.rolls).toBe(0);
      expect(w.players.get("p2")!.vaults.xenorite ?? 0).toBe(0);
    });
  });

  it("a purchased plot yield upgrade still pays off in the base (iron, fuel and crystal, not food)", async () => {
    w.plots.get("a")!.yieldMultiplier = 1.4;
    await claim();
    await build(store, "p1", "a", "headquarters", 1, T0);
    const t1 = doneAt(T0);
    await build(store, "p1", "a", "mine", 1, t1);
    const t2 = doneAt(t1, 1, "mine") + 10 * MIN;
    const view = (await getOverview(store, "p1", t2, true)).territories[0];
    expect(view.base.stock.iron).toBeCloseTo(80 * 1.4);
    expect(view.rates.iron).toBeCloseTo(8 * 1.4);
    expect(view.rates.crystal).toBeCloseTo(1 * 1.4);
    expect(view.rates.food).toBe(0);
  });

  it("strips uncollected stock from a captured base but keeps the buildings", async () => {
    await claim();
    await build(store, "p1", "a", "headquarters", 1, T0);
    await collect(store, "p1", "a", doneAt(T0));
    w.plots.get("a")!.ownerId = "p2";
    const o = await getOverview(store, "p2", T0 + 60 * MIN, true);
    expect(o.territories[0].base.buildings.headquarters).toBe(1);
    expect(o.territories[0].base.stock.iron).toBe(0);
  });

  it("shows finished and unfinished buildings on the map", async () => {
    await claim();
    await build(store, "p1", "a", "headquarters", 1, T0);
    expect(await getMapBases(store, T0)).toMatchObject([
      { plotId: 1, constructing: "headquarters", construction: { level: 1, startedAt: T0, completesAt: doneAt(T0) } },
    ]);
    expect(await getMapBases(store, doneAt(T0))).toMatchObject([{ buildings: { headquarters: 1 }, constructing: null }]);
  });
});
