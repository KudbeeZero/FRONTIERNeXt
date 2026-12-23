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
    ["p1", "p2"].map((id) => [id, { iron: 200, fuel: 150, crystal: 50, ownedParcels: [] as string[], territoriesCaptured: 0 }]),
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
