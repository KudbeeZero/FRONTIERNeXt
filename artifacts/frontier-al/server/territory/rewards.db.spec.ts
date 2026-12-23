/**
 * Base-mining rewards on real Postgres (DbTerritoryStore), in a database this file
 * creates and drops: paid once, progress and history survive a "restart" (a new store
 * instance on the same database), concurrent collections pay once, and a base without
 * a Mine pays nothing. Run with `pnpm run test:db:local`.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import { Pool, Client } from "pg";

const BASE = process.env.DATABASE_URL;
const MIN = 60_000;
const T0 = 1_000_000;
const always = () => 0;

describe.skipIf(!BASE)("base mining rewards (DbTerritoryStore / Postgres)", () => {
  const name = `rewards_${randomUUID().slice(0, 8)}`;
  let db: any;
  let s: any;
  let pool: Pool;
  let Store: any;
  let collect: any;
  let plot = 0;

  const url = (database: string) => { const u = new URL(BASE!); u.pathname = `/${database}`; return u.toString(); };

  beforeAll(async () => {
    const admin = new Client({ connectionString: BASE });
    await admin.connect();
    await admin.query(`CREATE DATABASE ${name}`);
    await admin.end();
    const { migrate } = await import("../../script/local/database");
    await migrate(url(name));
    process.env.DATABASE_URL = url(name);
    pool = new Pool({ connectionString: url(name) });
    ({ db } = await import("../db"));
    s = await import("../db-schema");
    ({ DbTerritoryStore: Store } = await import("./dbStore"));
    ({ collect } = await import("./service"));
  }, 60_000);

  afterAll(async () => {
    process.env.DATABASE_URL = BASE;
    await pool?.end();
    const admin = new Client({ connectionString: BASE });
    await admin.connect();
    await admin.query(`DROP DATABASE ${name} WITH (FORCE)`);
    await admin.end();
  });

  /** A player with one plains plot and a base that was last settled at T0. */
  async function setup(buildings: object, playerValues: Record<string, unknown> = {}) {
    const playerId = randomUUID();
    await db.insert(s.players).values({ id: playerId, address: playerId, name: "P", iron: 10_000, fuel: 10_000, ...playerValues });
    const parcelId = randomUUID();
    plot += 1;
    await db.insert(s.parcels).values({
      id: parcelId, plotId: plot, lat: 0, lng: plot, biome: "plains", richness: 100, ownerId: playerId,
      ownerType: "player", lastAscendClaimTs: Date.now(),
    });
    await pool.query(
      `INSERT INTO territory_bases (parcel_id, owner_id, buildings, stock, accrued_at) VALUES ($1, $2, $3, '{}', $4)`,
      [parcelId, playerId, JSON.stringify(buildings), T0],
    );
    return { playerId, parcelId };
  }
  const player = async (id: string) => (await pool.query(
    `SELECT xenorite_vault, (SELECT count(*)::int FROM loot_box_inventory WHERE player_id = $1) AS boxes FROM players WHERE id = $1`, [id])).rows[0];
  const progress = async (parcelId: string) => Number((await pool.query(`SELECT reward_progress FROM territory_bases WHERE parcel_id = $1`, [parcelId])).rows[0].reward_progress);
  const minerBuildings = { headquarters: 1, mine: 1, power_plant: 0 };

  it("the migration created the reward column and history table", async () => {
    const cols = (await pool.query(`SELECT column_name FROM information_schema.columns WHERE table_name = 'territory_bases'`)).rows.map((r) => r.column_name);
    expect(cols).toContain("reward_progress");
    expect((await pool.query(`SELECT to_regclass('territory_rewards') AS t`)).rows[0].t).not.toBeNull();
  });

  it("pays rare drops once from a Mine, stores them, and records history", async () => {
    const { playerId, parcelId } = await setup(minerBuildings);
    const r = await collect(new Store(db), playerId, parcelId, T0 + 30 * MIN, always);
    expect(r.rewards.rolls).toBe(3);
    expect(await player(playerId)).toMatchObject({ xenorite_vault: 3, boxes: 3 });
    expect(await progress(parcelId)).toBeCloseTo(0, 6);
    const history = await new Store(db).rewardHistory(playerId);
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({ parcelId, rolls: 3, lootBoxes: 3 });
  });

  it("a repeat or concurrent collection pays nothing more", async () => {
    const { playerId, parcelId } = await setup(minerBuildings);
    const store = new Store(db);
    const results = await Promise.all([
      collect(store, playerId, parcelId, T0 + 30 * MIN, always),
      collect(store, playerId, parcelId, T0 + 30 * MIN, always),
    ]);
    expect(results.reduce((n: number, r: any) => n + r.rewards.rolls, 0)).toBe(3);
    expect((await collect(store, playerId, parcelId, T0 + 30 * MIN, always)).rewards.rolls).toBe(0);
    expect(await player(playerId)).toMatchObject({ xenorite_vault: 3, boxes: 3 });
    expect(await new Store(db).rewardHistory(playerId)).toHaveLength(1);
  });

  it("progress survives a restart (a new store on the same database)", async () => {
    const { playerId, parcelId } = await setup(minerBuildings);
    const first = await collect(new Store(db), playerId, parcelId, T0 + 15 * MIN, always); // 1.5 rolls of time
    expect(first.rewards.rolls).toBe(1);
    expect(await progress(parcelId)).toBeCloseTo(0.5, 6);
    const second = await collect(new Store(db), playerId, parcelId, T0 + 25 * MIN, always); // restart, +1 roll
    expect(second.rewards.rolls).toBe(1);
    expect(await player(playerId)).toMatchObject({ xenorite_vault: 2, boxes: 2 });
  });

  it("a collection adds what it moved to the player's lifetime mined totals, once", async () => {
    const { playerId, parcelId } = await setup(minerBuildings);
    const totals = async () => (await pool.query(
      `SELECT total_iron_mined AS i, total_fuel_mined AS f, total_crystal_mined AS c FROM players WHERE id = $1`, [playerId])).rows[0];
    expect(await totals()).toMatchObject({ i: 0, f: 0, c: 0 });
    const store = new Store(db);
    const r = await collect(store, playerId, parcelId, T0 + 30 * MIN, always);
    expect(r.moved.iron).toBeGreaterThan(0);
    const after = await totals();
    expect(Number(after.i)).toBe(Math.round(r.moved.iron));
    expect(Number(after.f)).toBe(Math.round(r.moved.fuel ?? 0));
    expect(Number(after.c)).toBe(Math.round(r.moved.crystal ?? 0));
    await collect(store, playerId, parcelId, T0 + 30 * MIN, always); // nothing new to move
    expect(await totals()).toEqual(after);
  });

  it("a base without a Mine pays nothing, even for a player holding large balances", async () => {
    const { playerId, parcelId } = await setup({ headquarters: 1 }, { iron: 99_999 });
    const r = await collect(new Store(db), playerId, parcelId, T0 + 600 * MIN, always);
    expect(r.rewards.rolls).toBe(0);
    expect(await player(playerId)).toMatchObject({ xenorite_vault: 0, boxes: 0 });
  });
});
