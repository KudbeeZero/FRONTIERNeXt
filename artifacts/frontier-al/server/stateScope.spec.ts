import { describe, it, expect } from "vitest";
import { parcelForViewer, playerForViewer, scopeGameStateFor } from "./stateScope";
import type { GameState, LandParcel, Player } from "@shared/schema";

const parcel = (id: string, ownerId: string | null, isAi = false): LandParcel =>
  ({
    id,
    plotId: Number(id.replace(/\D/g, "")) || 0,
    ownerId,
    ownerType: ownerId ? (isAi ? "ai" : "player") : null,
    ironStored: 100,
    fuelStored: 200,
    crystalStored: 300,
    ascendAccumulated: 50,
    ascendPerDay: 10,
    biome: "plains",
  }) as unknown as LandParcel;

const player = (id: string, isAI = false): Player =>
  ({
    id,
    address: `ADDR_${id}`,
    name: id,
    isAI,
    iron: 11,
    fuel: 22,
    crystal: 33,
    ascend: 44,
    treasury: 999,
    lootBoxes: [{ tier: "common" }],
    testnetProgress: ["m1"],
  }) as unknown as Player;

const baseState = (): GameState =>
  ({
    parcels: [parcel("p1", "me"), parcel("p2", "enemy"), parcel("p3", "ai1", true), parcel("p4", null)],
    players: [player("me"), player("enemy"), player("ai1", true)],
    battles: [],
    events: [],
    leaderboard: [],
    currentTurn: 1,
    lastUpdateTs: 0,
    totalPlots: 4,
    claimedPlots: 3,
    ascendTotalSupply: 0,
    ascendCirculating: 0,
    currentSeason: null,
  }) as unknown as GameState;

describe("scopeGameStateFor", () => {
  it("keeps the viewer's own parcel resources, redacts all others", () => {
    const s = scopeGameStateFor(baseState(), "me");
    const own = s.parcels.find((p) => p.id === "p1")!;
    const enemy = s.parcels.find((p) => p.id === "p2")!;
    const ai = s.parcels.find((p) => p.id === "p3")!;
    const unclaimed = s.parcels.find((p) => p.id === "p4")!;

    expect(own.ironStored).toBe(100);
    expect(own.crystalStored).toBe(300);
    for (const p of [enemy, ai, unclaimed]) {
      expect(p.ironStored).toBe(0);
      expect(p.fuelStored).toBe(0);
      expect(p.crystalStored).toBe(0);
      expect(p.ascendAccumulated).toBe(0);
    }
    // Non-economic fields are preserved (map still renders).
    expect(enemy.ownerId).toBe("enemy");
    expect(enemy.biome).toBe("plains");
  });

  it("keeps the viewer's own balances, redacts other human players, leaves AI intact", () => {
    const s = scopeGameStateFor(baseState(), "me");
    const me = s.players.find((p) => p.id === "me")!;
    const enemy = s.players.find((p) => p.id === "enemy")!;
    const ai = s.players.find((p) => p.id === "ai1")!;

    expect(me.ascend).toBe(44);
    expect(me.iron).toBe(11);

    expect(enemy.iron).toBe(0);
    expect(enemy.ascend).toBe(0);
    expect(enemy.treasury).toBe(0);
    expect(enemy.lootBoxes).toEqual([]);
    expect(enemy.testnetProgress).toEqual([]);
    // Public identity preserved for name lookups.
    expect(enemy.name).toBe("enemy");
    expect(enemy.address).toBe("ADDR_enemy");

    // AI economy is public game state — untouched.
    expect(ai.iron).toBe(11);
    expect(ai.treasury).toBe(999);
  });

  it("redacts everything for an unauthenticated viewer", () => {
    const s = scopeGameStateFor(baseState(), null);
    expect(s.parcels.every((p) => p.ironStored === 0)).toBe(true);
    expect(s.players.find((p) => p.id === "me")!.ascend).toBe(0);
    expect(s.players.find((p) => p.id === "enemy")!.ascend).toBe(0);
    // AI still intact.
    expect(s.players.find((p) => p.id === "ai1")!.iron).toBe(11);
  });

  it("tells a human's collections to that human alone; AI collections and other events stay public", () => {
    const events = [
      { id: "e1", type: "mine", playerId: "enemy", description: "enemy collected 500 iron" },
      { id: "e2", type: "mine", playerId: "me", description: "me collected 5 iron" },
      { id: "e3", type: "mine", playerId: "ai1", description: "ai1 collected 9 iron" },
      { id: "e4", type: "build", playerId: "enemy", description: "enemy built a turret" },
    ];
    const seen = (viewer: string | null) => scopeGameStateFor({ ...baseState(), events } as unknown as GameState, viewer).events.map((e) => e.id);
    expect(seen("me")).toEqual(["e2", "e3", "e4"]);
    expect(seen("enemy")).toEqual(["e1", "e3", "e4"]);
    expect(seen(null)).toEqual(["e3", "e4"]);
  });

  it("does not mutate the original state", () => {
    const original = baseState();
    scopeGameStateFor(original, "me");
    expect(original.parcels.find((p) => p.id === "p2")!.ironStored).toBe(100);
    expect(original.players.find((p) => p.id === "enemy")!.ascend).toBe(44);
  });
});

describe("single lookups follow the same rule as the state feed", () => {
  const other = { id: "b", isAI: false, iron: 90, fuel: 80, crystal: 70, ascend: 60, testnetProgress: ["x"] } as unknown as Player;
  const plot = { id: "p", ownerId: "b", ironStored: 9, fuelStored: 8, crystalStored: 7, ascendAccumulated: 6, ascendPerDay: 5 } as unknown as LandParcel;

  it("hides another human's balances and stores from a player and a visitor", () => {
    for (const viewer of ["a", null]) {
      expect(playerForViewer(other, viewer)).toMatchObject({ iron: 0, fuel: 0, crystal: 0, ascend: 0, testnetProgress: [] });
      expect(parcelForViewer(plot, viewer)).toMatchObject({ ironStored: 0, fuelStored: 0, crystalStored: 0, ascendAccumulated: 0, ascendPerDay: 0 });
    }
  });

  it("keeps the owner's own record, and AI players, whole", () => {
    expect(playerForViewer(other, "b")).toBe(other);
    expect(parcelForViewer(plot, "b")).toBe(plot);
    expect(playerForViewer({ ...other, isAI: true }, null)).toMatchObject({ iron: 90 });
  });
});
