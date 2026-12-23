import { beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryTerritoryStore, type MemoryWorld, type PlotRow } from "../territory/store";

// gatherContext must build the Commander's picture from the world it is GIVEN (the shared cached state),
// not by reading all 21,000 parcels from the database on every question.
const getSlimGameState = vi.fn(async () => { throw new Error("must not read the whole world from the database"); });
vi.doMock("../storage", () => ({
  storage: {
    getSlimGameState,
    getPlayer: async () => ({ id: "me", name: "Me", lastSeenAt: 1 }),
    getPlayerBattles: async () => [],
    getParcel: async () => null,
  },
}));
// The context also reads recent events; an empty, chainable query result is all this test needs from the database.
const emptyQuery: any = new Proxy(function () {}, { get: (_t, p) => (p === "then" ? (resolve: (v: unknown[]) => void) => resolve([]) : emptyQuery), apply: () => emptyQuery });
vi.doMock("../db", () => ({ db: { select: () => emptyQuery } }));
const { gatherContext } = await import("./session");

const row = (id: string, plotId: number, lat: number, lng: number, ownerId: string | null): PlotRow => ({
  id, plotId, lat, lng, biome: "plains", richness: 100, ownerId, activeBattleId: null, purchasePriceAlgo: 0.1, influence: 100, defenseLevel: 1, yieldMultiplier: 1,
});

async function territory() {
  const players = new Map([["me", { iron: 200, fuel: 150, crystal: 50, ownedParcels: [] as string[], territoriesCaptured: 0 }]]);
  const plots = new Map([row("p-me", 1, 10, 20, null)].map((p) => [p.id, p]));
  const memory: MemoryWorld = { getPlayer: async (id) => players.get(id), getParcel: async (id) => plots.get(id), listParcels: async () => [...plots.values()] };
  const store = new MemoryTerritoryStore(memory);
  await store.claimStarter("me", "p-me", 1_000_000);
  return store;
}

const world = {
  parcels: [
    { id: "p-me", plotId: 1, lat: 10, lng: 20, ownerId: "me" },
    { id: "p-near", plotId: 2, lat: 10.4, lng: 20.4, ownerId: "rival" },
    { id: "p-far", plotId: 3, lat: 60, lng: -100, ownerId: "rival" },
  ],
  players: [{ id: "me", name: "Me" }, { id: "rival", name: "RAVEN" }],
  battles: [],
};
const opts = { lastSeenAt: 1, starterEnabled: true } as const;

describe("gatherContext world source", () => {
  beforeEach(() => { getSlimGameState.mockClear(); });

  it("uses the supplied world and never reads the whole world from the database", async () => {
    const loadWorld = vi.fn(async () => world);
    const ctx = await gatherContext(await territory(), "me", { ...opts, now: 1_000_100, loadWorld });
    expect(loadWorld).toHaveBeenCalledOnce();
    expect(getSlimGameState).not.toHaveBeenCalled();
    expect(ctx.neighbors.map((n) => n.plotId)).toEqual([2]);
    expect(ctx.neighbors[0].ownerName).toBe("RAVEN");
  });

  it("falls back to the database read when no world is supplied (other callers keep working)", async () => {
    getSlimGameState.mockResolvedValueOnce(world as never);
    const ctx = await gatherContext(await territory(), "me", { ...opts, now: 1_000_100 });
    expect(getSlimGameState).toHaveBeenCalledOnce();
    expect(ctx.neighbors).toHaveLength(1);
  });

  it("a rival's change in the supplied world shows in the next answer (freshness is the loader's contract)", async () => {
    let w = world; const loadWorld = async () => w; const store = await territory();
    const a = await gatherContext(store, "me", { ...opts, now: 1_000_100, loadWorld });
    w = { ...world, parcels: world.parcels.filter((p) => p.id !== "p-near") };
    const b = await gatherContext(store, "me", { ...opts, now: 1_000_200, loadWorld });
    expect(a.neighbors).toHaveLength(1); expect(b.neighbors).toHaveLength(0);
  });
});
