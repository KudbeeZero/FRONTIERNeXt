/**
 * A change to what a plot produces (yield, richness, biome) applies from that moment on, never to time already passed.
 * Production is computed when it is needed, so the base must be settled with the old rate in the same transaction as the
 * change. Real Postgres, through the real storage calls. Run with `pnpm run test:db:local`.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client, Pool } from "pg";
import { TERRITORY_RESOURCES, ratesPerMinute, settle, terrainOf, type BaseState, type Stock } from "@shared/territory";

const BASE = process.env.DATABASE_URL;
const BUILDINGS = { headquarters: 1, mine: 1 };
const MINUTES = 10;

describe.skipIf(!BASE)("a rate change never rewrites the past (DbStorage / Postgres)", () => {
  const name = `ratechg_${randomUUID().slice(0, 8)}`;
  const url = (database: string) => { const u = new URL(BASE!); u.pathname = `/${database}`; return u.toString(); };
  const admin = async (sql: string) => { const c = new Client({ connectionString: BASE }); await c.connect(); await c.query(sql); await c.end(); };
  let storage: any, db: any, s: any, store: any, service: any, cleanup: any, pool: Pool, plot = 0;

  beforeAll(async () => {
    await admin(`CREATE DATABASE ${name}`);
    const { migrate } = await import("../../script/local/database");
    await migrate(url(name));
    process.env.DATABASE_URL = url(name);
    pool = new Pool({ connectionString: url(name) });
    await pool.query("INSERT INTO game_meta (id, initialized, current_turn, last_update_ts) VALUES (1, true, 1, 0)");
    const { DbStorage } = await import("../storage/db");
    ({ db } = await import("../db"));
    s = await import("../db-schema");
    storage = new DbStorage();
    await storage.initialize();
    const { DbTerritoryStore } = await import("./dbStore");
    store = new DbTerritoryStore(db);
    service = await import("./service");
    cleanup = await import("../util/debuffCleanup");
  }, 60_000);

  afterAll(async () => {
    process.env.DATABASE_URL = BASE;
    await pool?.end();
    await admin(`DROP DATABASE ${name} WITH (FORCE)`);
  });

  async function player(extra: Record<string, unknown> = {}) {
    const id = randomUUID();
    await db.insert(s.players).values({ id, address: id, name: "P", iron: 100_000, fuel: 100_000, ascendBalanceMicro: 10_000_000_000, ...extra });
    return id;
  }
  /** A plot whose base last accrued `MINUTES` ago. */
  async function site(parcel: Record<string, unknown> = {}) {
    const playerId = await player(), parcelId = randomUUID(), plotId = ++plot, accruedAt = Date.now() - MINUTES * 60_000;
    await db.insert(s.parcels).values({ id: parcelId, plotId, lat: 0, lng: plotId, biome: "plains", richness: 80, ownerId: playerId, ownerType: "player", lastAscendClaimTs: Date.now(), ...parcel });
    await db.insert(s.territoryBases).values({ parcelId, ownerId: playerId, buildings: BUILDINGS, construction: null, stock: { iron: 0, fuel: 0, crystal: 0, food: 0, research: 0 }, accruedAt, rewardProgress: 0 });
    return { playerId, parcelId, plotId, accruedAt };
  }
  const plotRow = async (id: string) => (await pool.query("SELECT biome, richness, yield_multiplier AS y, sabotage_debuff_until AS until FROM parcels WHERE id = $1", [id])).rows[0];
  const baseRow = async (id: string): Promise<BaseState & { ownerId: string }> => {
    const r = (await pool.query("SELECT * FROM territory_bases WHERE parcel_id = $1", [id])).rows[0];
    return { ownerId: r.owner_id, buildings: r.buildings, construction: r.construction, stock: r.stock, accruedAt: Number(r.accrued_at), rewardProgress: r.reward_progress };
  };
  const rates = (p: { biome: any; richness: number; y: number }) => ratesPerMinute(BUILDINGS, terrainOf(p.biome, p.richness, p.y));

  const reaper = () => ({ commanders: [{ id: randomUUID(), tier: "reaper", name: "R", attackBonus: 1, defenseBonus: 1, specialAbility: "x", mintedAt: 0, totalKills: 0 }], activeCommanderIndex: 0 });
  type Site = Awaited<ReturnType<typeof site>>;
  const PATHS: { name: string; parcel?: Record<string, unknown>; change: (t: Site) => Promise<unknown> }[] = [
    { name: "yield upgrade", change: (t) => storage.upgradeBase({ playerId: t.playerId, parcelId: t.parcelId, upgradeType: "yield" }) },
    { name: "mine upgrade (richness)", change: (t) => storage.upgradeBase({ playerId: t.playerId, parcelId: t.parcelId, upgradeType: "mine" }) },
    { name: "data centre", parcel: { improvements: [{ type: "electricity", level: 1 }] }, change: (t) => storage.buildImprovement({ playerId: t.playerId, parcelId: t.parcelId, improvementType: "data_centre" }) },
    { name: "sabotage", change: async (t) => storage.executeSpecialAttack({ playerId: await player(reaper()), targetParcelId: t.parcelId, attackType: "sabotage" }) },
    { name: "end of a sabotage", parcel: { yieldMultiplier: 0.5, sabotageDebuffUntil: 1 }, change: () => cleanup.runDebuffCleanup(db) },
    { name: "terraform: boost resources", change: (t) => storage.terraformParcel(t.plotId, t.playerId, { type: "boost_resources", amount: 0.5 }) },
    { name: "terraform: biome", change: (t) => storage.terraformParcel(t.plotId, t.playerId, { type: "convert_biome", targetBiome: "desert" }) },
    { name: "terraform: corruption", change: (t) => storage.terraformParcel(t.plotId, t.playerId, { type: "corrupt_land", amount: 5 }) },
    { name: "orbital event", change: async (t) => {
      const id = randomUUID();
      await db.insert(s.orbitalEvents).values({ id, type: "IMPACT_STRIKE", startAt: 0, endAt: 1, trajectory: {}, targetParcelId: t.parcelId, effects: [{ type: "yield", magnitude: -0.5, description: "x" }] });
      await storage.resolveOrbitalEvent(id);
    } },
  ];

  it.each(PATHS)("$name: past minutes keep the old rate, later ones get the new rate", async ({ parcel, change }) => {
    const t = await site(parcel);
    const before = await plotRow(t.parcelId);
    const from = Date.now();
    await change(t);
    const until = Date.now();
    const after = await plotRow(t.parcelId);
    const old = rates(before), next = rates(after);
    expect(next, "the change must change the rate").not.toEqual(old);

    // One hour later, as the game computes it. The change happened somewhere between `from` and `until`.
    const at = until + 60 * 60_000;
    const { stock } = settle(await baseRow(t.parcelId), terrainOf(after.biome, after.richness, after.y), at);
    const slack = (until - from) / 60_000;
    for (const r of TERRITORY_RESOURCES) {
      const expected = Math.min(300, (old[r] * (from - t.accruedAt) + next[r] * (at - from)) / 60_000);
      expect(Math.abs(stock[r] - expected), r).toBeLessThanOrEqual(Math.abs(next[r] - old[r]) * slack + 1e-6);
    }
  });

  it("a refused change leaves plot and base untouched", async () => {
    const t = await site({ yieldMultiplier: 2 });
    await expect(storage.upgradeBase({ playerId: t.playerId, parcelId: t.parcelId, upgradeType: "yield" })).rejects.toThrow(/maximum/i);
    expect((await storage.terraformParcel(t.plotId, t.playerId, { type: "convert_biome", targetBiome: "plains" })).error).toMatch(/already/);
    expect((await baseRow(t.parcelId)).accruedAt).toBe(t.accruedAt);
  });

  it("a captured base that its new owner has not opened is left alone", async () => {
    const t = await site(), rival = await player();
    await pool.query("UPDATE territory_bases SET owner_id = $1 WHERE parcel_id = $2", [rival, t.parcelId]);
    await storage.upgradeBase({ playerId: t.playerId, parcelId: t.parcelId, upgradeType: "yield" });
    expect(await baseRow(t.parcelId)).toMatchObject({ ownerId: rival, accruedAt: t.accruedAt });
  });

  it("a plot without a base can still change", async () => {
    const t = await site();
    await pool.query("DELETE FROM territory_bases WHERE parcel_id = $1", [t.parcelId]);
    await storage.upgradeBase({ playerId: t.playerId, parcelId: t.parcelId, upgradeType: "yield" });
    expect((await plotRow(t.parcelId)).y).toBeCloseTo(1.2);
  });

  it("a collection that waited for a rate change uses the new rate from then on", async () => {
    const t = await site();
    const other = await pool.connect();
    let collected: Promise<{ moved: Stock }>;
    try {
      // Another server: settled to five minutes ago, and doubled the yield, in one transaction not yet committed.
      await other.query("BEGIN");
      await other.query("UPDATE territory_bases SET accrued_at = $1 WHERE parcel_id = $2", [Date.now() - 5 * 60_000, t.parcelId]);
      await other.query("UPDATE parcels SET yield_multiplier = 2 WHERE id = $1", [t.parcelId]);
      collected = service.collect(store, t.playerId, t.parcelId, Date.now());
      await new Promise((r) => setTimeout(r, 300));
      await other.query("COMMIT");
    } finally { other.release(); }
    const after = await plotRow(t.parcelId);
    expect((await collected).moved.iron).toBe(Math.floor(rates(after).iron * 5));
  });

  it("three sabotages at once all count", async () => {
    const t = await site();
    const attackers = await Promise.all([1, 2, 3].map(() => player(reaper())));
    await Promise.all(attackers.map((playerId) => storage.executeSpecialAttack({ playerId, targetParcelId: t.parcelId, attackType: "sabotage" })));
    expect((await plotRow(t.parcelId)).y).toBeCloseTo(0.125);
  });

  it("collections, upgrades, sabotage and cleanup at the same time neither deadlock nor lose production", async () => {
    const t = await site();
    const attackers = await Promise.all(Array.from({ length: 6 }, () => player(reaper())));
    const jobs: Promise<unknown>[] = [];
    for (const playerId of attackers) {
      jobs.push(storage.executeSpecialAttack({ playerId, targetParcelId: t.parcelId, attackType: "sabotage" }));
      jobs.push(service.collect(store, t.playerId, t.parcelId, Date.now()));
      jobs.push(cleanup.runDebuffCleanup(db));
      jobs.push(storage.terraformParcel(t.plotId, t.playerId, { type: "boost_resources", amount: 0.1 }));
    }
    const done = await Promise.allSettled(jobs);
    expect(done.filter((d) => d.status === "rejected").map((d) => String((d as PromiseRejectedResult).reason))).toEqual([]);
    const moved = done.flatMap((d) => (d.status === "fulfilled" && (d.value as any)?.moved ? [(d.value as any).moved.iron as number] : [])).reduce((a, b) => a + b, 0);
    const total = moved + (await baseRow(t.parcelId)).stock.iron;
    // Ten minutes at the starting rate, plus at most the seconds this test took.
    const iron = rates({ biome: "plains", richness: 80, y: 1 }).iron;
    expect(total).toBeGreaterThanOrEqual(iron * MINUTES - 1e-6);
    expect(total).toBeLessThan(iron * (MINUTES + 0.5));
  });
});
