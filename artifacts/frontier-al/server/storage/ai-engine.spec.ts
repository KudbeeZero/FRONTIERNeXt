/**
 * server/storage/ai-engine.spec.ts
 *
 * Focused unit tests for the four-faction AI battle loop in `ai-engine.ts`.
 * Exercises `runAITurn` with a mock `db` + `AiOps` (no real Postgres, no chain,
 * no wallets). Proves every faction can act, targets the right plots, and that
 * the safeguards (one action/turn, no duplicate/self attacks, cooldown, active
 * battle cap) hold.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { runAITurn, AI_MAX_ACTIVE_BATTLES, AI_EXPEDITION_COOLDOWN_MS, resetAiMemory, aiOutcomeSummary, humanShieldSummary } from "./ai-engine.js";
import { players as playersTable, parcels as parcelsTable, gameEvents as gameEventsTable } from "../db-schema";
import * as civ from "./ai-civilization";
import { aiGovernanceShadowSummary } from "./ai-governance-shadow";

// ── Builders ──────────────────────────────────────────────────────────────────

function playerRow(over: any = {}): any {
  return {
    id: "ai", address: "AI_X", name: "FACTION", isAi: true, aiBehavior: "expansionist",
    iron: 100, fuel: 100, crystal: 0, ascendBalanceMicro: 0, commanders: [],
    totalIronMined: 0, totalFuelMined: 0, totalCrystalMined: 0, totalAscendEarned: 0,
    totalAscendBurned: 0, attacksWon: 0, attacksLost: 0, territoriesCaptured: 0,
    activeCommanderIndex: 0, specialAttacks: [], drones: [], satellites: [],
    welcomeBonusReceived: false, moraleDebuffUntil: 0, attackCooldownUntil: 0,
    consecutiveLosses: 0, testnetProgress: [], playerFactionId: null,
    factionJoinedAt: null, xenoriteVault: 0, voidShardVault: 0, plasmaCoreVault: 0,
    darkMatterVault: 0, ...over,
  };
}

function parcelRow(over: any = {}): any {
  return {
    id: "parcel", plotId: 1, lat: 0, lng: 0, biome: "plains", richness: 50,
    ownerId: null, ownerType: null, defenseLevel: 1, ironStored: 0, fuelStored: 0,
    crystalStored: 0, storageCapacity: 100, lastMineTs: 0, activeBattleId: null,
    yieldMultiplier: 1, improvements: [], purchasePriceAlgo: 0.5, ascendAccumulated: 0,
    lastAscendClaimTs: 0, ascendPerDay: 0, influence: 0, influenceRepairRate: 0,
    capturedFromFaction: null, capturedAt: null, handoverCount: 0, hazardLevel: 0,
    stability: 100, terraformStatus: "none", terraformLevel: 0, ...over,
  };
}

interface Scenario {
  attacks: any[];
  events: any[];
  updates: any[];
  activeTargets: Set<string>;
  ops: any;
  db: any;
  purchases: any[];
  upgrades: any[];
}

function makeScenario(aiRows: any[], parcelRows: any[], activeBattles: any[] = [], eventRows: any[] = []): Scenario {
  const attacks: any[] = [];
  const events: any[] = [];
  const updates: any[] = [];
  const activeTargets = new Set<string>();
  const purchases: any[] = [];
  const upgrades: any[] = [];
  const parcelMap = new Map(parcelRows.map((p) => [p.id, p]));

  const ops = {
    mineResources: async () => {},
    collectAll: async () => {},
    purchaseLand: async (a: any) => { purchases.push(a); },
    upgradeBase: async (a: any) => { upgrades.push(a); },
    addEvent: async (e: any) => { events.push(e); },
    getActiveBattles: async () => activeBattles,
    deployAttack: async (a: any) => {
      const target = parcelMap.get(a.targetParcelId);
      if (!target) throw new Error("no target");
      if (target.ownerId === a.attackerId) throw new Error("self attack");
      if (activeTargets.has(a.targetParcelId)) throw new Error("duplicate");
      activeTargets.add(a.targetParcelId);
      attacks.push(a);
      return { id: "b" + attacks.length, ...a };
    },
  };

  const db = {
    select: () => ({
      from: (table: any) => {
        const rows =
          table === playersTable ? aiRows :
          table === parcelsTable ? parcelRows :
          table === gameEventsTable ? eventRows : [];
        const promise: any = Promise.resolve(rows);
        // drizzle's from() is thenable AND chainable with .where()
        promise.where = () => promise;
        return promise;
      },
    }),
    update: () => ({
      set: (setObj: any) => ({
        where: () => { updates.push(setObj); const done: any = Promise.resolve(); done.returning = async () => [{ id: "ok" }]; return done; },
      }),
    }),
  };

  return { attacks, events, updates, activeTargets, ops, db, purchases, upgrades };
}

let savedRandom: any;
beforeEach(() => {
  savedRandom = Math.random;
  resetAiMemory();
  vi.spyOn(Math, "random").mockReturnValue(0);
  process.env.AI_ENABLED = "true";
});
afterEach(() => {
  Math.random = savedRandom;
  delete process.env.AI_ENABLED;
});

// ── Tests ──────────────────────────────────────────────────────────────────────

describe("runAITurn — four factions act", () => {
  it("AI_ENABLED=false is a hard stop (no battles, no events)", async () => {
    process.env.AI_ENABLED = "false";
    const nexus = playerRow({ id: "nexus", name: "NEXUS-7", aiBehavior: "expansionist", ownedParcels: ["n_own"] });
    const s = makeScenario([nexus], [
      parcelRow({ id: "n_own", ownerId: "nexus", ownerType: "ai", lat: 10, lng: 10 }),
      parcelRow({ id: "enemy", ownerId: "human", ownerType: "player", lat: 10.05, lng: 10, defenseLevel: 1 }),
    ]);
    const out = await runAITurn(s.db, s.ops);
    expect(out).toEqual([]);
    expect(s.attacks).toHaveLength(0);
  });

  it("all four factions launch a battle under valid conditions", async () => {
    const nexus = playerRow({ id: "nexus", name: "NEXUS-7", aiBehavior: "expansionist", iron: 100, fuel: 100, ownedParcels: ["n_own"] });
    const kronos = playerRow({ id: "kronos", name: "KRONOS", aiBehavior: "defensive", iron: 100, fuel: 100, ownedParcels: ["k_own"] });
    const vanguard = playerRow({ id: "vanguard", name: "VANGUARD", aiBehavior: "raider", iron: 100, fuel: 100, ownedParcels: ["v_own"] });
    const spectre = playerRow({ id: "spectre", name: "SPECTRE", aiBehavior: "economic", iron: 100, fuel: 100, ownedParcels: ["s_own"] });

    const s = makeScenario([nexus, kronos, vanguard, spectre], [
      parcelRow({ id: "n_own", ownerId: "nexus", ownerType: "ai", lat: 10, lng: 10 }),
      parcelRow({ id: "n_enemy", ownerId: "human1", ownerType: "player", lat: 10.05, lng: 10, defenseLevel: 1 }),
      parcelRow({ id: "k_own", ownerId: "kronos", ownerType: "ai", lat: 20, lng: 20 }),
      parcelRow({ id: "n2", ownerId: "nexus", ownerType: "ai", lat: 20.05, lng: 20 }),
      parcelRow({ id: "v_own", ownerId: "vanguard", ownerType: "ai", lat: 30, lng: 30 }),
      parcelRow({ id: "v_enemy", ownerId: "human2", ownerType: "player", lat: 30.05, lng: 30, richness: 90 }),
      parcelRow({ id: "s_own", ownerId: "spectre", ownerType: "ai", lat: 40, lng: 40 }),
      parcelRow({ id: "s_enemy", ownerId: "human3", ownerType: "player", lat: 40.05, lng: 40, richness: 80 }),
    ]);

    await runAITurn(s.db, s.ops);

    const attackers = new Set(s.attacks.map((a) => a.attackerId));
    expect(attackers.has("nexus")).toBe(true);
    expect(attackers.has("kronos")).toBe(true);
    expect(attackers.has("vanguard")).toBe(true);
    expect(attackers.has("spectre")).toBe(true);
    const targets = s.attacks.map((a) => a.targetParcelId);
    expect(new Set(targets).size).toBe(targets.length);
  });
});

describe("runAITurn — strategy target selection", () => {
  it("NEXUS-7 (expansionist) attacks the weakest enemy territory in range", async () => {
    const nexus = playerRow({ id: "nexus", name: "NEXUS-7", aiBehavior: "expansionist", ownedParcels: ["n_own"] });
    const s = makeScenario([nexus], [
      parcelRow({ id: "n_own", ownerId: "nexus", ownerType: "ai", lat: 10, lng: 10 }),
      parcelRow({ id: "weak", ownerId: "h1", ownerType: "player", lat: 10.05, lng: 10, defenseLevel: 1 }),
      parcelRow({ id: "strong", ownerId: "h1", ownerType: "player", lat: 10.1, lng: 10, defenseLevel: 9 }),
    ]);
    await runAITurn(s.db, s.ops);
    expect(s.attacks).toHaveLength(1);
    expect(s.attacks[0].targetParcelId).toBe("weak");
  });

  it("VANGUARD (raider) prefers a NEXUS-7 plot over a richer neutral plot", async () => {
    const vanguard = playerRow({ id: "vanguard", name: "VANGUARD", aiBehavior: "raider", ownedParcels: ["v_own"] });
    const nexus = playerRow({ id: "nexus", name: "NEXUS-7", aiBehavior: "expansionist", ownedParcels: ["nexus_p", "nexus_far"] });
    const s = makeScenario([vanguard, nexus], [
      parcelRow({ id: "v_own", ownerId: "vanguard", ownerType: "ai", lat: 30, lng: 30 }),
      parcelRow({ id: "nexus_p", ownerId: "nexus", ownerType: "ai", lat: 30.05, lng: 30, richness: 40, defenseLevel: 5 }),
      parcelRow({ id: "nexus_far", ownerId: "nexus", ownerType: "ai", lat: 70, lng: -100 }), // NEXUS-7 holds more than its last plot
      parcelRow({ id: "rich_neutral", ownerId: "h1", ownerType: "player", lat: 30.1, lng: 30, richness: 99, defenseLevel: 1 }),
    ]);
    await runAITurn(s.db, s.ops);
    // NEXUS-7 may also act; we only assert VANGUARD picked the NEXUS-7 plot.
    const vHit = s.attacks.find((a) => a.attackerId === "vanguard");
    expect(vHit).toBeDefined();
    expect(vHit!.targetParcelId).toBe("nexus_p");
  });

  it("KRONOS (defensive) counterattacks NEXUS-7 when it is in range", async () => {
    const kronos = playerRow({ id: "kronos", name: "KRONOS", aiBehavior: "defensive", iron: 100, fuel: 100, ownedParcels: ["k_own"] });
    const nexus = playerRow({ id: "nexus", name: "NEXUS-7", aiBehavior: "expansionist", ownedParcels: ["n_own", "n_far"] });
    const s = makeScenario([kronos, nexus], [
      parcelRow({ id: "k_own", ownerId: "kronos", ownerType: "ai", lat: 20, lng: 20 }),
      parcelRow({ id: "n_own", ownerId: "nexus", ownerType: "ai", lat: 20.05, lng: 20 }),
      parcelRow({ id: "n_far", ownerId: "nexus", ownerType: "ai", lat: 70, lng: -100 }), // NEXUS-7 holds more than its last plot
    ]);
    await runAITurn(s.db, s.ops);
    // NEXUS-7 may also act; we only assert KRONOS's counterattack on NEXUS-7.
    const kronosHit = s.attacks.find((a) => a.attackerId === "kronos");
    expect(kronosHit).toBeDefined();
    expect(kronosHit!.targetParcelId).toBe("n_own");
  });

  it("KRONOS (defensive) fortifies instead of attacking when NEXUS-7 is not a threat", async () => {
    const kronos = playerRow({ id: "kronos", name: "KRONOS", aiBehavior: "defensive", iron: 100, fuel: 100, ownedParcels: ["k_own"] });
    const s = makeScenario([kronos], [
      parcelRow({ id: "k_own", ownerId: "kronos", ownerType: "ai", lat: 20, lng: 20, defenseLevel: 1 }),
      parcelRow({ id: "far_enemy", ownerId: "h1", ownerType: "player", lat: 80, lng: 80, defenseLevel: 1 }),
    ]);
    await runAITurn(s.db, s.ops);
    expect(s.attacks).toHaveLength(0);
    expect(s.events.some((e) => /fortif/i.test(e.description))).toBe(true);
  });

  it("SPECTRE (economic) does NOT attack until iron+fuel reach the resource floor", async () => {
    const spectre = playerRow({ id: "spectre", name: "SPECTRE", aiBehavior: "economic", iron: 50, fuel: 50, ownedParcels: ["s_own"] });
    const s = makeScenario([spectre], [
      parcelRow({ id: "s_own", ownerId: "spectre", ownerType: "ai", lat: 40, lng: 40 }),
      parcelRow({ id: "s_enemy", ownerId: "h1", ownerType: "player", lat: 40.05, lng: 40, richness: 80 }),
    ]);
    await runAITurn(s.db, s.ops);
    expect(s.attacks).toHaveLength(0);
  });

  it("SPECTRE (economic) attacks the richest enemy plot once stockpiled", async () => {
    const spectre = playerRow({ id: "spectre", name: "SPECTRE", aiBehavior: "economic", iron: 100, fuel: 100, ownedParcels: ["s_own"] });
    const s = makeScenario([spectre], [
      parcelRow({ id: "s_own", ownerId: "spectre", ownerType: "ai", lat: 40, lng: 40 }),
      parcelRow({ id: "poor", ownerId: "h1", ownerType: "player", lat: 40.05, lng: 40, richness: 20 }),
      parcelRow({ id: "rich", ownerId: "h2", ownerType: "player", lat: 40.1, lng: 40, richness: 95 }),
    ]);
    await runAITurn(s.db, s.ops);
    expect(s.attacks).toHaveLength(1);
    expect(s.attacks[0].targetParcelId).toBe("rich");
  });
});

describe("runAITurn — safeguards", () => {
  function basicFour() {
    const nexus = playerRow({ id: "nexus", name: "NEXUS-7", aiBehavior: "expansionist", iron: 100, fuel: 100, ownedParcels: ["n_own"] });
    const kronos = playerRow({ id: "kronos", name: "KRONOS", aiBehavior: "defensive", iron: 100, fuel: 100, ownedParcels: ["k_own"] });
    const vanguard = playerRow({ id: "vanguard", name: "VANGUARD", aiBehavior: "raider", iron: 100, fuel: 100, ownedParcels: ["v_own"] });
    const spectre = playerRow({ id: "spectre", name: "SPECTRE", aiBehavior: "economic", iron: 100, fuel: 100, ownedParcels: ["s_own"] });
    const parcels = [
      parcelRow({ id: "n_own", ownerId: "nexus", ownerType: "ai", lat: 10, lng: 10 }),
      parcelRow({ id: "n_enemy", ownerId: "human1", ownerType: "player", lat: 10.05, lng: 10, defenseLevel: 1 }),
      parcelRow({ id: "k_own", ownerId: "kronos", ownerType: "ai", lat: 20, lng: 20 }),
      parcelRow({ id: "n2", ownerId: "nexus", ownerType: "ai", lat: 20.05, lng: 20 }),
      parcelRow({ id: "v_own", ownerId: "vanguard", ownerType: "ai", lat: 30, lng: 30 }),
      parcelRow({ id: "v_enemy", ownerId: "human2", ownerType: "player", lat: 30.05, lng: 30 }),
      parcelRow({ id: "s_own", ownerId: "spectre", ownerType: "ai", lat: 40, lng: 40 }),
      parcelRow({ id: "s_enemy", ownerId: "human3", ownerType: "player", lat: 40.05, lng: 40 }),
    ];
    return { nexus, kronos, vanguard, spectre, parcels };
  }

  it("one action per faction per turn (no faction attacks twice in one tick)", async () => {
    const { nexus, kronos, vanguard, spectre, parcels } = basicFour();
    parcels.push(parcelRow({ id: "n_enemy2", ownerId: "humanX", ownerType: "player", lat: 10.08, lng: 10, defenseLevel: 1 }));
    const s = makeScenario([nexus, kronos, vanguard, spectre], parcels);
    await runAITurn(s.db, s.ops);
    const nexusAttacks = s.attacks.filter((a) => a.attackerId === "nexus");
    expect(nexusAttacks.length).toBe(1);
  });

  it("no attack on a target already covered by an active battle", async () => {
    const { nexus, kronos, vanguard, spectre, parcels } = basicFour();
    const s = makeScenario([nexus, kronos, vanguard, spectre], parcels, [
      { id: "ab1", attackerId: "someone", targetParcelId: "n_enemy", status: "pending" },
    ]);
    await runAITurn(s.db, s.ops);
    expect(s.attacks.some((a) => a.targetParcelId === "n_enemy")).toBe(false);
  });

  it("no self-attacks: a faction never attacks its own parcel", async () => {
    const nexus = playerRow({ id: "nexus", name: "NEXUS-7", aiBehavior: "expansionist", ownedParcels: ["n_own", "self_enemy"] });
    const s = makeScenario([nexus], [
      parcelRow({ id: "n_own", ownerId: "nexus", ownerType: "ai", lat: 10, lng: 10 }),
      parcelRow({ id: "self_enemy", ownerId: "nexus", ownerType: "ai", lat: 10.05, lng: 10, defenseLevel: 1 }),
    ]);
    await runAITurn(s.db, s.ops);
    expect(s.attacks).toHaveLength(0);
  });

  it("respects the global max-active-AI-battles cap", async () => {
    const { nexus, kronos, vanguard, spectre, parcels } = basicFour();
    const preloaded = Array.from({ length: AI_MAX_ACTIVE_BATTLES }, (_, i) => ({
      id: "ab" + i, attackerId: "nexus", targetParcelId: "pre" + i, status: "pending",
    }));
    const s = makeScenario([nexus, kronos, vanguard, spectre], parcels, preloaded);
    await runAITurn(s.db, s.ops);
    expect(s.attacks).toHaveLength(0);
  });

  it("applies a reasonable cooldown after an attack", async () => {
    const nexus = playerRow({ id: "nexus", name: "NEXUS-7", aiBehavior: "expansionist", iron: 100, fuel: 100, ownedParcels: ["n_own"] });
    const s = makeScenario([nexus], [
      parcelRow({ id: "n_own", ownerId: "nexus", ownerType: "ai", lat: 10, lng: 10 }),
      parcelRow({ id: "n_enemy", ownerId: "human1", ownerType: "player", lat: 10.05, lng: 10, defenseLevel: 1 }),
    ]);
    await runAITurn(s.db, s.ops);
    const cooldownSet = s.updates.find((u) => u.attackCooldownUntil != null);
    expect(cooldownSet).toBeDefined();
    expect(typeof cooldownSet.attackCooldownUntil).toBe("number");
    expect(cooldownSet.attackCooldownUntil).toBeGreaterThan(Date.now());
  });

  it("skips a faction that is on attack cooldown", async () => {
    const nexus = playerRow({ id: "nexus", name: "NEXUS-7", aiBehavior: "expansionist", iron: 100, fuel: 100,
      ownedParcels: ["n_own"], attackCooldownUntil: Date.now() + 100_000 });
    const s = makeScenario([nexus], [
      parcelRow({ id: "n_own", ownerId: "nexus", ownerType: "ai", lat: 10, lng: 10 }),
      parcelRow({ id: "n_enemy", ownerId: "human1", ownerType: "player", lat: 10.05, lng: 10, defenseLevel: 1 }),
    ]);
    await runAITurn(s.db, s.ops);
    expect(s.attacks).toHaveLength(0);
  });

  it("records an ai_action event with faction/action/target/reason/timestamp", async () => {
    const nexus = playerRow({ id: "nexus", name: "NEXUS-7", aiBehavior: "expansionist", iron: 100, fuel: 100, ownedParcels: ["n_own"] });
    const s = makeScenario([nexus], [
      parcelRow({ id: "n_own", ownerId: "nexus", ownerType: "ai", lat: 10, lng: 10 }),
      parcelRow({ id: "n_enemy", ownerId: "human1", ownerType: "player", lat: 10.05, lng: 10, defenseLevel: 1 }),
    ]);
    await runAITurn(s.db, s.ops);
    expect(s.events).toHaveLength(1);
    const e = s.events[0];
    expect(e.playerId).toBe("nexus");
    expect(e.parcelId).toBe("n_enemy");
    expect(e.type).toBe("ai_action");
    expect(typeof e.timestamp).toBe("number");
    expect(typeof e.description).toBe("string");
  });
});

describe("runAITurn — cost-control invariants", () => {
  it("parcel query uses a bounded projection, not SELECT *", async () => {
    // Spy on db.select so we can capture the projection object passed in.
    const seenProjections: any[] = [];
    const base = makeScenario(
      [playerRow({ id: "nexus", name: "NEXUS-7", aiBehavior: "expansionist", ownedParcels: ["n_own"] })],
      [
        parcelRow({ id: "n_own", ownerId: "nexus", ownerType: "ai", lat: 10, lng: 10 }),
        parcelRow({ id: "enemy", ownerId: "human", ownerType: "player", lat: 10.05, lng: 10, defenseLevel: 1 }),
      ],
    );
    const proxiedDb = new Proxy(base.db, {
      get(target, prop) {
        if (prop === "select") {
          return (...args: any[]) => {
            // Record the first argument (the projection or undefined).
            seenProjections.push(args[0]);
            return target.select(...args);
          };
        }
        return (target as any)[prop];
      },
    });
    await runAITurn(proxiedDb, base.ops);
    // Find the select that targeted parcels — it must have a projection (arg[0]),
    // i.e. NOT a bare `select()` which would mean SELECT *.
    const parcelSelects = seenProjections.filter((p) => p && typeof p === "object");
    expect(parcelSelects.length).toBeGreaterThan(0);
    // The projection must include the load-bearing columns used by the AI.
    // (the turn also reads recent recovery history with a 2-column projection; pick the parcel projection by its shape)
    const projection = parcelSelects.find((p) => "plotId" in (p as object)) as Record<string, unknown>;
    expect(projection).toBeDefined();
    expect(projection.id).toBe(parcelsTable.id);
    expect(projection.ownerId).toBe(parcelsTable.ownerId);
    expect(projection.plotId).toBe(parcelsTable.plotId);
    // Unused heavy columns must NOT be pulled.
    expect(projection.improvements).toBeUndefined();
    expect(projection.ascendAccumulated).toBeUndefined();
  });

  it("gameMeta.currentTurn advances on every runAITurn (preserved dependency)", async () => {
    const updates: any[] = [];
    const s = makeScenario(
      [playerRow({ id: "nexus", name: "NEXUS-7", aiBehavior: "expansionist", ownedParcels: ["n_own"] })],
      [
        parcelRow({ id: "n_own", ownerId: "nexus", ownerType: "ai", lat: 10, lng: 10 }),
      ],
    );
    // Intercept the unconditional gameMeta update.
    const origUpdate = s.db.update;
    s.db.update = (...args: any[]) => {
      const ret = origUpdate(...args);
      const origSet = ret.set;
      ret.set = (setObj: any) => {
        updates.push(setObj);
        return origSet(setObj);
      };
      return ret;
    };
    await runAITurn(s.db, s.ops);
    // The currentTurn +1 update must be present (the proven dependency).
    const turnUpdate = updates.find((u) => "currentTurn" in u);
    expect(turnUpdate).toBeDefined();
  });
});

// ── AI civilization rules (owner-approved 2026-12-23) ────────────────────────
describe("runAITurn — every faction can expand, build, recover and fight", () => {
  const land = (id: string, lat: number, lng: number, over: any = {}) => parcelRow({ id, ownerId: null, ownerType: null, lat, lng, purchasePriceAlgo: 0.1, richness: 70, plotId: Math.round(lat * 100 + lng), ...over });

  it("KRONOS (defensive) and VANGUARD (raider) expand into free land when nothing else applies (today they never do)", async () => {
    for (const [name, behavior, id] of [["KRONOS", "defensive", "kronos"], ["VANGUARD", "raider", "vanguard"]] as const) {
      resetAiMemory();
      const ai = playerRow({ id, name, aiBehavior: behavior, iron: 100, fuel: 100, ownedParcels: ["own"] });
      const s = makeScenario([ai], [parcelRow({ id: "own", ownerId: id, ownerType: "ai", lat: 20, lng: 20, defenseLevel: 5 }), land("free1", 20.03, 20), land("free2", 20.04, 20.01)]);
      await runAITurn(s.db, s.ops);
      expect(s.purchases.length, name).toBe(1);
      expect(["free1", "free2"]).toContain(s.purchases[0].parcelId);
      expect(s.updates.some((u) => u.iron != null && u.fuel != null), "expansion is charged").toBe(true);
    }
  });

  it("a faction with no territory re-founds itself on the nearest suitable never-owned plot to its homeland, and records it in world history", async () => {
    const kronos = playerRow({ id: "kronos", name: "KRONOS", aiBehavior: "defensive", iron: 100, fuel: 100, ownedParcels: [] });
    const around = Array.from({ length: 12 }, (_, i) => land("n" + i, 10 + (i % 4) * 0.02, 10 + Math.floor(i / 4) * 0.02, { richness: 80, plotId: 900 + i }));
    const s = makeScenario([kronos], [
      parcelRow({ id: "home", plotId: 10500, ownerId: "someone", ownerType: "player", lat: 10, lng: 10, biome: "water" }), // KRONOS's seeded homeland, long since lost
      land("poor_adjacent", 10.001, 10, { richness: 40, plotId: 899 }),   // nearest, but poor: skipped
      ...around,
      land("far_rich", 12, 12, { richness: 99, plotId: 998 }),
    ]);
    await runAITurn(s.db, s.ops);
    expect(s.purchases).toHaveLength(1);
    expect(s.purchases[0].parcelId).toMatch(/^n\d+$/);                       // a suitable plot near home — never an owned one, never the far rich one
    const evt = s.events.find((e) => /^\[RECOVERY\] KRONOS re-established itself on never-owned plot #/.test(e.description));
    expect(evt, "recovery is written to world history").toBeDefined();
    // the cooldown: the same faction cannot recover again immediately (nothing was bought this time)
    const s2 = makeScenario([kronos], s.purchases.length ? [parcelRow({ id: "home", plotId: 10500, ownerId: "someone", ownerType: "player", lat: 10, lng: 10 }), ...around] : []);
    await runAITurn(s2.db, s2.ops);
    expect(s2.purchases, "recovery cooldown").toHaveLength(0);
    expect(Object.keys(aiOutcomeSummary()).some((k) => k.startsWith("KRONOS|respawn|recovery cooldown"))).toBe(true);
  });

  it("recovery never takes owned land: when no never-owned land exists it reports instead", async () => {
    const kronos = playerRow({ id: "kronos", name: "KRONOS", aiBehavior: "defensive", iron: 100, fuel: 100, ownedParcels: [] });
    const s = makeScenario([kronos], [parcelRow({ id: "home", plotId: 10500, ownerId: "p", ownerType: "player", lat: 10, lng: 10 }), parcelRow({ id: "o2", ownerId: "p", ownerType: "player", lat: 10.01, lng: 10 })]);
    await runAITurn(s.db, s.ops);
    expect(s.purchases).toHaveLength(0);
    expect(Object.keys(aiOutcomeSummary()).some((k) => k.startsWith("KRONOS|respawn|no never-owned land"))).toBe(true);
  });

  it("an AI faction's last plot cannot be attacked by another AI (no immediate re-elimination), but player land still can", async () => {
    const vanguard = playerRow({ id: "vanguard", name: "VANGUARD", aiBehavior: "raider", iron: 100, fuel: 100, ownedParcels: ["v_own"] });
    const nexus = playerRow({ id: "nexus", name: "NEXUS-7", aiBehavior: "expansionist", ownedParcels: ["nexus_only"] });
    const s = makeScenario([vanguard, nexus], [
      parcelRow({ id: "v_own", ownerId: "vanguard", ownerType: "ai", lat: 30, lng: 30 }),
      parcelRow({ id: "nexus_only", ownerId: "nexus", ownerType: "ai", lat: 30.05, lng: 30, richness: 99, defenseLevel: 1 }),
      parcelRow({ id: "human_p", ownerId: "h1", ownerType: "player", lat: 30.1, lng: 30, richness: 10, defenseLevel: 1 }),
    ]);
    await runAITurn(s.db, s.ops);
    const v = s.attacks.find((a) => a.attackerId === "vanguard");
    expect(v?.targetParcelId).toBe("human_p");
    expect(s.attacks.some((a) => a.targetParcelId === "nexus_only")).toBe(false);
  });

  it("a faction inside its recovery shield cannot be attacked by other AI factions even with several plots", async () => {
    const vanguard = playerRow({ id: "vanguard", name: "VANGUARD", aiBehavior: "raider", iron: 100, fuel: 100, ownedParcels: ["v_own"] });
    const nexus = playerRow({ id: "nexus", name: "NEXUS-7", aiBehavior: "expansionist", ownedParcels: ["n1", "n2"] });
    const parcels = [
      parcelRow({ id: "v_own", ownerId: "vanguard", ownerType: "ai", lat: 30, lng: 30 }),
      parcelRow({ id: "n1", ownerId: "nexus", ownerType: "ai", lat: 30.05, lng: 30, defenseLevel: 1 }),
      parcelRow({ id: "n2", ownerId: "nexus", ownerType: "ai", lat: 30.06, lng: 30, defenseLevel: 1 }),
    ];
    const shielded = makeScenario([vanguard, nexus], parcels, [], [{ playerId: "nexus", ts: Date.now() - 60_000 }]);
    await runAITurn(shielded.db, shielded.ops);
    expect(shielded.attacks.filter((a) => a.attackerId === "vanguard")).toHaveLength(0);
    resetAiMemory();
    const open = makeScenario([vanguard, nexus], parcels, [], [{ playerId: "nexus", ts: Date.now() - 31 * 60_000 }]);
    await runAITurn(open.db, open.ops);
    expect(open.attacks.some((a) => a.attackerId === "vanguard")).toBe(true);
  });

  it("construction keeps one attack in reserve: KRONOS fortifies at 80/45 but not at 79 iron", async () => {
    for (const [iron, fortifies] of [[80, true], [79, false]] as const) {
      resetAiMemory();
      const kronos = playerRow({ id: "kronos", name: "KRONOS", aiBehavior: "defensive", iron, fuel: 45, ownedParcels: ["k_own"] });
      const s = makeScenario([kronos], [parcelRow({ id: "k_own", ownerId: "kronos", ownerType: "ai", lat: 20, lng: 20, defenseLevel: 1 })]);
      await runAITurn(s.db, s.ops);
      expect(s.upgrades.length > 0, "iron " + iron).toBe(fortifies);
    }
  });

  it("every personality can build: SPECTRE invests in yield, NEXUS-7 and VANGUARD in yield when nothing else is possible", async () => {
    for (const [name, behavior, id] of [["SPECTRE", "economic", "spectre"], ["NEXUS-7", "expansionist", "nexus"], ["VANGUARD", "raider", "vanguard"]] as const) {
      resetAiMemory();
      const ai = playerRow({ id, name, aiBehavior: behavior, iron: 400, fuel: 300, ownedParcels: ["own"] });
      const s = makeScenario([ai], [parcelRow({ id: "own", ownerId: id, ownerType: "ai", lat: 20, lng: 20 })]); // no free land, no enemies → build
      await runAITurn(s.db, s.ops);
      expect(s.upgrades.map((u) => u.upgradeType), name).toEqual(["yield"]);
    }
  });

  it("investors alternate: a rich SPECTRE builds, then expands, instead of building forever", async () => {
    const spectre = playerRow({ id: "spectre", name: "SPECTRE", aiBehavior: "economic", iron: 4000, fuel: 4000, ownedParcels: ["own"] });
    const world = [parcelRow({ id: "own", ownerId: "spectre", ownerType: "ai", lat: 20, lng: 20 }), land("free1", 20.03, 20), land("free2", 20.04, 20.01), land("free3", 20.05, 20.02)];
    const seq: string[] = [];
    for (let turn = 0; turn < 4; turn++) {
      const s = makeScenario([spectre], world); await runAITurn(s.db, s.ops);
      seq.push(s.upgrades.length ? "build" : s.purchases.length ? "expand" : "none");
    }
    expect(seq).toEqual(["build", "expand", "build", "expand"]);
  });

  it("an attack between a build and an expansion does not reset the investor rhythm (found in the real run: SPECTRE built and attacked but never expanded)", async () => {
    const world = [
      parcelRow({ id: "own", ownerId: "spectre", ownerType: "ai", lat: 20, lng: 20 }),
      parcelRow({ id: "foe", ownerId: "h1", ownerType: "player", lat: 20.05, lng: 20, defenseLevel: 1 }),
      land("free1", 20.03, 20.05), land("free2", 20.04, 20.06),
    ];
    const seq: string[] = [];
    for (const onCooldown of [true, false, true]) { // turn 1 cannot attack (build), turn 2 attacks, turn 3 cannot attack (must expand)
      const spectre = playerRow({ id: "spectre", name: "SPECTRE", aiBehavior: "economic", iron: 4000, fuel: 4000, ownedParcels: ["own"], attackCooldownUntil: onCooldown ? Date.now() + 3_600_000 : 0 });
      const s = makeScenario([spectre], world); await runAITurn(s.db, s.ops);
      seq.push(s.attacks.length ? "attack" : s.upgrades.length ? "build" : s.purchases.length ? "expand" : "none");
    }
    expect(seq).toEqual(["build", "attack", "expand"]);
  });

  it("growers still invest: NEXUS-7 expands four times, then builds once", async () => {
    const nexus = playerRow({ id: "nexus", name: "NEXUS-7", aiBehavior: "expansionist", iron: 4000, fuel: 4000, ownedParcels: ["own"] });
    const world = [parcelRow({ id: "own", ownerId: "nexus", ownerType: "ai", lat: 20, lng: 20 }), ...Array.from({ length: 8 }, (_, i) => land("g" + i, 20.02 + i * 0.004, 20 + i * 0.004))];
    const seq: string[] = [];
    for (let turn = 0; turn < 6; turn++) {
      const s = makeScenario([nexus], world); await runAITurn(s.db, s.ops);
      seq.push(s.upgrades.length ? "build" : s.purchases.length ? "expand" : "none");
    }
    expect(seq).toEqual(["expand", "expand", "expand", "expand", "build", "expand"]);
  });

  it("failures are not silent: a refused purchase becomes a logged outcome and the turn continues for other factions", async () => {
    const kronos = playerRow({ id: "kronos", name: "KRONOS", aiBehavior: "defensive", iron: 100, fuel: 100, ownedParcels: ["k"] });
    const vanguard = playerRow({ id: "vanguard", name: "VANGUARD", aiBehavior: "raider", iron: 100, fuel: 100, ownedParcels: ["v"] });
    const s = makeScenario([kronos, vanguard], [
      parcelRow({ id: "k", ownerId: "kronos", ownerType: "ai", lat: 20, lng: 20, defenseLevel: 5 }), land("kf", 20.03, 20),
      parcelRow({ id: "v", ownerId: "vanguard", ownerType: "ai", lat: 50, lng: 50 }), parcelRow({ id: "h", ownerId: "h1", ownerType: "player", lat: 50.05, lng: 50, defenseLevel: 1 }),
    ]);
    s.ops.purchaseLand = async () => { throw new Error("Territory is already owned"); };
    await runAITurn(s.db, s.ops);
    expect(aiOutcomeSummary()["KRONOS|expand|Territory is already owned"]).toBe(1);
    expect(s.attacks.some((a) => a.attackerId === "vanguard"), "VANGUARD still acted").toBe(true);
  });
});

describe("runAITurn — expeditions: distant AI factions still go to war", () => {
  // In the live world the nearest rival AI territories are 0.68–1.99 rad apart while the
  // attack range is 0.11 rad, so without expeditions no AI-vs-AI battle ever happens.
  const far = (id: string, owner: string, lat: number, extra: any = {}) =>
    parcelRow({ id, ownerId: owner, ownerType: "ai", lat, lng: 0, purchasePriceAlgo: null, ...extra });

  it("a faction with no enemy in range strikes the nearest rival AI plot, however far", async () => {
    const nexus = playerRow({ id: "nexus", name: "NEXUS-7", aiBehavior: "expansionist", ownedParcels: ["n1", "n2"] });
    const spectre = playerRow({ id: "spectre", name: "SPECTRE", aiBehavior: "economic", iron: 0, fuel: 0, ownedParcels: ["s1", "s2", "s3"] });
    const s = makeScenario([nexus, spectre], [
      far("n1", "nexus", 0), far("n2", "nexus", 0.5),
      far("s1", "spectre", 40), far("s2", "spectre", 45), far("s3", "spectre", 60),
    ]);
    await runAITurn(s.db, s.ops);
    const n = s.attacks.filter((a) => a.attackerId === "nexus");
    expect(n).toHaveLength(1);
    expect(n[0].targetParcelId).toBe("s1"); // nearest rival plot
    expect(s.events.some((e) => /expedition/i.test(e.description))).toBe(true);
    expect(s.updates.some((u) => u.attackCooldownUntil && u.attackCooldownUntil - Date.now() > AI_EXPEDITION_COOLDOWN_MS - 5_000)).toBe(true);
  });

  it("expeditions never target human players", async () => {
    const nexus = playerRow({ id: "nexus", name: "NEXUS-7", aiBehavior: "expansionist", ownedParcels: ["n1", "n2"] });
    const s = makeScenario([nexus], [
      far("n1", "nexus", 0), far("n2", "nexus", 0.5),
      parcelRow({ id: "human_far", ownerId: "h1", ownerType: "player", lat: 30, lng: 0, purchasePriceAlgo: null }),
    ]);
    await runAITurn(s.db, s.ops);
    expect(s.attacks).toHaveLength(0);
  });

  it("expeditions respect the last-plot protection", async () => {
    const nexus = playerRow({ id: "nexus", name: "NEXUS-7", aiBehavior: "expansionist", ownedParcels: ["n1", "n2"] });
    const vanguard = playerRow({ id: "vanguard", name: "VANGUARD", aiBehavior: "raider", iron: 0, fuel: 0, ownedParcels: ["v_only"] });
    const s = makeScenario([nexus, vanguard], [far("n1", "nexus", 0), far("n2", "nexus", 0.5), far("v_only", "vanguard", 40)]);
    await runAITurn(s.db, s.ops);
    expect(s.attacks.filter((a) => a.attackerId === "nexus")).toHaveLength(0);
  });

  it("SPECTRE still waits for its stockpile floor before any strike, expeditions included", async () => {
    const spectre = playerRow({ id: "spectre", name: "SPECTRE", aiBehavior: "economic", iron: 40, fuel: 30, ownedParcels: ["s1", "s2"] });
    const nexus = playerRow({ id: "nexus", name: "NEXUS-7", aiBehavior: "expansionist", iron: 0, fuel: 0, ownedParcels: ["n1", "n2"] });
    const s = makeScenario([spectre, nexus], [far("s1", "spectre", 0), far("s2", "spectre", 0.5), far("n1", "nexus", 40), far("n2", "nexus", 41)]);
    await runAITurn(s.db, s.ops);
    expect(s.attacks.filter((a) => a.attackerId === "spectre")).toHaveLength(0);
  });
});

describe("human protections (AI_HUMAN_PROTECTION)", () => {
  afterEach(() => { delete process.env.AI_HUMAN_PROTECTION; });
  it("fails closed: if protection facts cannot be loaded, no AI attacks a human that tick", async () => {
    process.env.AI_HUMAN_PROTECTION = "true";
    const vanguard = playerRow({ id: "vanguard", name: "VANGUARD", aiBehavior: "raider", iron: 100, fuel: 100, ownedParcels: ["v_own", "v2"] });
    const s = makeScenario([vanguard], [
      parcelRow({ id: "v_own", ownerId: "vanguard", ownerType: "ai", lat: 30, lng: 30 }),
      parcelRow({ id: "v2", ownerId: "vanguard", ownerType: "ai", lat: 30.01, lng: 30 }),
      parcelRow({ id: "human_p", ownerId: "h1", ownerType: "player", lat: 30.1, lng: 30, richness: 10, defenseLevel: 1 }),
    ]);
    // The scenario's fake db has no groupBy(), so loading the human facts throws.
    await runAITurn(s.db as any, s.ops as any);
    expect(s.attacks.some((a) => a.targetParcelId === "human_p")).toBe(false);
    expect(humanShieldSummary().UNAVAILABLE).toBeGreaterThan(0);
  });
  it("two factions cannot pile onto the same human in one tick", async () => {
    process.env.AI_HUMAN_PROTECTION = "true";
    const vanguard = playerRow({ id: "vanguard", name: "VANGUARD", aiBehavior: "expansionist", iron: 100, fuel: 100, ownedParcels: ["v_own", "v2"] });
    const nexus = playerRow({ id: "nexus", name: "NEXUS-7", aiBehavior: "expansionist", iron: 100, fuel: 100, ownedParcels: ["n_own", "n2"] });
    const s = makeScenario([vanguard, nexus], [
      parcelRow({ id: "v_own", ownerId: "vanguard", ownerType: "ai", lat: 30, lng: 30 }),
      parcelRow({ id: "v2", ownerId: "vanguard", ownerType: "ai", lat: 30.01, lng: 30 }),
      parcelRow({ id: "n_own", ownerId: "nexus", ownerType: "ai", lat: 38, lng: 30 }),
      parcelRow({ id: "n2", ownerId: "nexus", ownerType: "ai", lat: 38.01, lng: 30 }),
      parcelRow({ id: "h_a", ownerId: "h1", ownerType: "player", lat: 34, lng: 30, richness: 90, defenseLevel: 1 }),
      parcelRow({ id: "h_b", ownerId: "h1", ownerType: "player", lat: 34.01, lng: 30, richness: 10, defenseLevel: 1 }),
      parcelRow({ id: "h_c", ownerId: "h1", ownerType: "player", lat: 34.02, lng: 30, richness: 10, defenseLevel: 1 }),
    ]);
    // Each faction reaches the human (4° away) but not the other faction (8° away).
    // A db that can answer the human-protection queries: one established human, active a minute ago, no battles.
    const human = { id: "h1", faction: null };
    const db = {
      ...s.db,
      select: (projection?: any) => ({
        from: (table: any) => {
          const rows =
            table === playersTable ? (projection && "faction" in projection ? [human] : [vanguard, nexus]) :
            table === parcelsTable ? s.db.select().from(parcelsTable) : [];
          const promise: any = Promise.resolve(rows);
          promise.where = () => promise;
          promise.groupBy = () => Promise.resolve(
            projection && "first" in projection ? [{ playerId: "h1", first: Date.now() - 10 * 24 * 3_600_000 }]
              : projection && "last" in projection ? [{ playerId: "h1", last: Date.now() - 60_000 }] : [],
          );
          return promise;
        },
      }),
    };
    await runAITurn(db as any, s.ops as any);
    expect(s.attacks.filter((a) => ["h_a", "h_b", "h_c"].includes(a.targetParcelId))).toHaveLength(1);
    expect(humanShieldSummary().PILE_ON).toBeGreaterThan(0);
  });
  it("with the policy off (default), human land is attackable as before", async () => {
    const vanguard = playerRow({ id: "vanguard", name: "VANGUARD", aiBehavior: "raider", iron: 100, fuel: 100, ownedParcels: ["v_own", "v2"] });
    const s = makeScenario([vanguard], [
      parcelRow({ id: "v_own", ownerId: "vanguard", ownerType: "ai", lat: 30, lng: 30 }),
      parcelRow({ id: "v2", ownerId: "vanguard", ownerType: "ai", lat: 30.01, lng: 30 }),
      parcelRow({ id: "human_p", ownerId: "h1", ownerType: "player", lat: 30.1, lng: 30, richness: 10, defenseLevel: 1 }),
    ]);
    await runAITurn(s.db as any, s.ops as any);
    expect(s.attacks.some((a) => a.targetParcelId === "human_p")).toBe(true);
  });
});

describe("review fixes (#319)", () => {
  it("a plot already under attack does not count toward the last-plot shield", async () => {
    const vanguard = playerRow({ id: "vanguard", name: "VANGUARD", aiBehavior: "raider", iron: 100, fuel: 100, ownedParcels: ["v_own"] });
    const nexus = playerRow({ id: "nexus", name: "NEXUS-7", aiBehavior: "expansionist", ownedParcels: ["n1", "n2"] });
    const s = makeScenario([vanguard, nexus], [
      parcelRow({ id: "v_own", ownerId: "vanguard", ownerType: "ai", lat: 30, lng: 30 }),
      parcelRow({ id: "n1", ownerId: "nexus", ownerType: "ai", lat: 30.05, lng: 30, defenseLevel: 1 }),
      parcelRow({ id: "n2", ownerId: "nexus", ownerType: "ai", lat: 30.06, lng: 30, defenseLevel: 1 }),
    ], [{ id: "pending", attackerId: "kronos", targetParcelId: "n1", status: "pending" }]);
    await runAITurn(s.db, s.ops);
    expect(s.attacks.some((a) => a.targetParcelId === "n2")).toBe(false);
  });

  it("land with ownership history is not 'never owned'", () => {
    const base = { id: "p", ownerId: null, purchasePriceAlgo: 0.5, biome: "plains", lat: 0, lng: 0, plotId: 1, richness: 50, defenseLevel: 0 } as any;
    expect(civ.isNeverOwned(base)).toBe(true);
    expect(civ.isNeverOwned({ ...base, capturedAt: 123 })).toBe(false);
    expect(civ.isNeverOwned({ ...base, handoverCount: 2 })).toBe(false);
  });

  it("production builds spread after MAX_BUILDS_PER_PLOT on one plot", () => {
    const ledger = new civ.BuildLedger();
    const rich = { id: "rich", plotId: 1, richness: 90, defenseLevel: 5 } as any;
    const poor = { id: "poor", plotId: 2, richness: 40, defenseLevel: 5 } as any;
    const res = { iron: 10_000, fuel: 10_000 };
    for (let i = 0; i < civ.MAX_BUILDS_PER_PLOT; i++) {
      const c = civ.chooseBuild("economic", [rich, poor], res, ledger, 0)!;
      expect(c.parcelId).toBe("rich");
      ledger.recordBuild(c.parcelId, c.type);
    }
    expect(civ.chooseBuild("economic", [rich, poor], res, ledger, 0)!.parcelId).toBe("poor");
  });
});

// ── AI governance shadow mode (AI-01): count and log what the candidate rules would say; never change an action ──

describe("AI governance shadow mode (AI_GOVERNANCE_SHADOW)", () => {
  const T0 = 1_800_000_000_000;
  const PREFIX = "[ai-governance-shadow]";
  const flagKeys = ["AI_GOVERNANCE_SHADOW"];

  afterEach(() => { for (const k of flagKeys) delete process.env[k]; vi.useRealTimers(); vi.restoreAllMocks(); });

  /**
   * One world: NEXUS-7 can hit a human's only plot, SPECTRE is too poor to attack or build and so expands.
   * 400 far-away free plots make the world big enough for the human-first caps to mean something.
   * Every call builds a fresh, identical scene so two runs can be compared action by action.
   */
  function scene() {
    const nexus = playerRow({ id: "nexus", name: "NEXUS-7", aiBehavior: "expansionist", iron: 100, fuel: 100 });
    const spectre = playerRow({ id: "spectre", name: "SPECTRE", aiBehavior: "economic", iron: 70, fuel: 44 });
    return makeScenario([nexus, spectre], [
      parcelRow({ id: "n_own", plotId: 1, ownerId: "nexus", ownerType: "ai", lat: 10, lng: 10 }),
      parcelRow({ id: "n_far", plotId: 2, ownerId: "nexus", ownerType: "ai", lat: 70, lng: -100 }),
      parcelRow({ id: "weak", plotId: 3, ownerId: "h1", ownerType: "player", lat: 10.05, lng: 10, defenseLevel: 1 }),
      parcelRow({ id: "s_own", plotId: 4, ownerId: "spectre", ownerType: "ai", lat: 40, lng: 40 }),
      parcelRow({ id: "free1", plotId: 5, lat: 40.03, lng: 40 }),
      parcelRow({ id: "free2", plotId: 6, lat: 40.04, lng: 40 }),
      ...Array.from({ length: 400 }, (_, i) => parcelRow({ id: `far${i}`, plotId: 100 + i, lat: -80 + (i % 20) * 0.01, lng: -170 + Math.floor(i / 20) * 0.5 })),
    ]);
  }

  async function play(flag: "off" | "on", ticks = 1, opts: { failShadowReads?: boolean } = {}) {
    resetAiMemory();
    if (flag === "on") process.env.AI_GOVERNANCE_SHADOW = "1"; else delete process.env.AI_GOVERNANCE_SHADOW;
    vi.useFakeTimers({ toFake: ["Date"] });
    const random = vi.spyOn(Math, "random").mockReturnValue(0);
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const s = scene();
    let selects = 0;
    const select = s.db.select;
    // A fault injected into the shadow's own human-record read (its query selects the "f" field); the engine's reads are untouched.
    s.db.select = (...a: any[]) => { selects++; if (opts.failShadowReads && a[0] && "f" in a[0]) throw new Error("injected read fault"); return select(...a); };
    for (let i = 0; i < ticks; i++) { vi.setSystemTime(T0 + i * 1000); await runAITurn(s.db, s.ops); }
    const lines = log.mock.calls.map((c) => String(c[0])).filter((l) => l.startsWith(PREFIX));
    const out = {
      attacks: s.attacks, purchases: s.purchases, upgrades: s.upgrades, updates: s.updates,
      events: s.events.map((e) => ({ type: e.type, playerId: e.playerId, parcelId: e.parcelId, description: e.description, timestamp: e.timestamp })),
      randomCalls: random.mock.calls.length, selects, lines, summary: aiGovernanceShadowSummary(),
    };
    random.mockRestore(); log.mockRestore(); vi.useRealTimers();
    return out;
  }

  it("flag off: the shadow does nothing at all (no counters, no lines)", async () => {
    const off = await play("off");
    expect(off.attacks).toHaveLength(1);
    expect(off.purchases).toHaveLength(1);
    expect(off.lines).toEqual([]);
    expect(off.summary.attack.evaluated + off.summary.expand.evaluated).toBe(0);
  });

  it("flag on: exactly the same actions, events, spending and random draws as flag off", async () => {
    const off = await play("off", 2);
    const on = await play("on", 2);
    expect(on.attacks).toEqual(off.attacks);
    expect(on.purchases).toEqual(off.purchases);
    expect(on.upgrades).toEqual(off.upgrades);
    expect(on.updates).toEqual(off.updates);
    expect(on.events).toEqual(off.events);
    expect(on.randomCalls).toBe(off.randomCalls);
    expect(on.attacks.length + on.purchases.length).toBeGreaterThan(0);
  });

  it("flag on: logs the would-be denials, counts them per rule, and names no player", async () => {
    const on = await play("on", 2);
    expect(on.summary.attack.evaluated).toBeGreaterThanOrEqual(1);
    expect(on.summary.attack.byAnyRule).toMatchObject({ LAST_PLOT: expect.any(Number), OFFLINE_TARGET: expect.any(Number) });
    expect(on.summary.expand.byFirstReason).toMatchObject({ SPACING: 1 }); // the second tick buys inside the 2-hour gap
    const all = on.lines.map((l) => JSON.parse(l.slice(PREFIX.length)));
    expect(all.filter((p) => p.event === "summary")).toHaveLength(1); // one summary line per ten minutes
    const parsed = all.filter((p) => p.event === "would_deny");
    expect(parsed.length).toBe(on.summary.attack.wouldDeny + on.summary.expand.wouldDeny); // one line per would-be denial
    expect(parsed.every((p) => p.event === "would_deny" && p.rule && p.faction && p.target && Array.isArray(p.reasons))).toBe(true);
    expect(parsed.find((p) => p.action === "attack")).toMatchObject({ faction: "NEXUS-7", target: "weak" });
    expect(on.lines.join("\n")).not.toMatch(/h1/);
  });

  it("flag on: an unreadable human record changes nothing about the attack", async () => {
    const off = await play("off");
    const on = await play("on", 1, { failShadowReads: true });
    expect(on.attacks).toEqual(off.attacks);
    expect(on.purchases).toEqual(off.purchases);
    expect(on.events).toEqual(off.events);
    expect(on.summary.humanFactsUnavailable).toBeGreaterThanOrEqual(1);
    expect(on.summary.errors).toBe(0); // an unreadable record is reported as unavailable, not as a shadow fault
  });

  it("flag on: each tick starts from the tick's own clock, so a later tick is judged against the earlier purchase", async () => {
    const on = await play("on", 3);
    expect(on.summary.expand.evaluated).toBe(3);
    expect(on.summary.expand.wouldAllow).toBe(1);
    expect(on.summary.expand.byFirstReason).toEqual({ SPACING: 2 });
  });
});
