import { describe, it, expect } from "vitest";
import { MemoryTerritoryStore, type MemoryWorld, type PlotRow } from "./store";

const T0 = 1_000_000;

function plot(id: string, plotId: number, extra: Partial<PlotRow> = {}): PlotRow {
  return {
    id, plotId, lat: 0, lng: 0, biome: "plains", richness: 100, ownerId: null,
    activeBattleId: null, purchasePriceAlgo: 0.1, influence: 100, defenseLevel: 1, yieldMultiplier: 1, ...extra,
  };
}

/** A world that counts every lookup the store makes, so the access pattern is observable. */
function countingWorld(plots: PlotRow[], opts: { batched: boolean }) {
  const byId = new Map(plots.map((p) => [p.id, p]));
  const calls = { getParcel: 0, getParcels: 0, listParcels: 0 };
  const world: MemoryWorld = {
    getPlayer: async () => ({ iron: 0, fuel: 0, crystal: 0, ownedParcels: [], territoriesCaptured: 0 }),
    getParcel: async (id) => { calls.getParcel++; return byId.get(id); },
    listParcels: async () => { calls.listParcels++; return Array.from(byId.values()); },
    ...(opts.batched ? { getParcels: async (ids: string[]) => { calls.getParcels++; return ids.map((id) => byId.get(id)); } } : {}),
  };
  return { world, calls, byId };
}

async function seed(store: MemoryTerritoryStore, owners: Record<string, string>) {
  for (const [parcelId, ownerId] of Object.entries(owners)) {
    await (store as unknown as { bases: Map<string, unknown> }).bases.set(parcelId, {
      ownerId, state: { buildings: { headquarters: 1 }, construction: null, stock: {}, accruedAt: T0 },
    });
  }
}

describe("MemoryTerritoryStore.allBases", () => {
  const N = 50;
  const plots = Array.from({ length: N }, (_, i) => plot(`p${i}`, i + 1, { ownerId: "owner" }));
  const owners = Object.fromEntries(plots.map((p) => [p.id, "owner"]));

  it("looks every base's plot up in one batch, not one awaited lookup per base", async () => {
    const { world, calls } = countingWorld(plots, { batched: true });
    const store = new MemoryTerritoryStore(world);
    await seed(store, owners);
    const rows = await store.allBases();
    expect(rows).toHaveLength(N);
    expect(calls.getParcels).toBe(1);
    expect(calls.getParcel).toBe(0);
  });

  it("still works against a world with no batch lookup, without awaiting one base at a time", async () => {
    const { world, calls } = countingWorld(plots, { batched: false });
    const store = new MemoryTerritoryStore(world);
    await seed(store, owners);
    let inFlight = 0, peak = 0;
    const original = world.getParcel;
    world.getParcel = async (id) => { inFlight++; peak = Math.max(peak, inFlight); await Promise.resolve(); inFlight--; return original(id); };
    const rows = await store.allBases();
    expect(rows).toHaveLength(N);
    expect(calls.getParcel).toBe(N);
    expect(peak).toBeGreaterThan(1);
  });

  it("returns the same rows in the same order, and skips missing plots and plots whose owner changed", async () => {
    const mixed = [
      plot("a", 1, { ownerId: "u1" }),
      plot("b", 2, { ownerId: "someone-else" }), // sold: base row is stale
      plot("d", 4, { ownerId: "u3" }),
    ];
    for (const batched of [true, false]) {
      const { world } = countingWorld(mixed, { batched });
      const store = new MemoryTerritoryStore(world);
      await seed(store, { a: "u1", b: "u2", c: "u9" /* no such plot */, d: "u3" });
      const rows = await store.allBases();
      expect(rows.map((r) => r.plot.id)).toEqual(["a", "d"]);
      expect(rows.map((r) => r.base.ownerId)).toEqual(["u1", "u3"]);
    }
  });

  it("returns an empty list, and makes no lookup, when there are no bases", async () => {
    const { world, calls } = countingWorld([], { batched: true });
    const store = new MemoryTerritoryStore(world);
    expect(await store.allBases()).toEqual([]);
    expect(calls).toEqual({ getParcel: 0, getParcels: 0, listParcels: 0 });
  });
});
