/**
 * Plot upgrade limits on real Postgres (DbStorage), in a database this file creates and drops.
 * Same rules as upgrade-limits.spec.ts (MemStorage): never charge for an upgrade that does
 * nothing, never lower an existing value, and two concurrent upgrades never overdraw.
 * Run with `pnpm run test:db:local`.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import { Pool, Client } from "pg";
import { UPGRADE_COSTS } from "@shared/schema";
import { UPGRADE_LIMITS } from "@shared/upgradeRules";

const BASE = process.env.DATABASE_URL;

describe.skipIf(!BASE)("plot upgrade limits (DbStorage / Postgres)", () => {
  const name = `upglim_${randomUUID().slice(0, 8)}`;
  let storage: any;
  let db: any;
  let s: any;
  let pool: Pool;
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
    await pool.query("INSERT INTO game_meta (id, initialized, current_turn, last_update_ts) VALUES (1, true, 1, 0)");
    const { DbStorage } = await import("./db");
    ({ db } = await import("../db"));
    s = await import("../db-schema");
    storage = new DbStorage();
    await storage.initialize();
  }, 60_000);

  afterAll(async () => {
    process.env.DATABASE_URL = BASE;
    await pool?.end();
    const admin = new Client({ connectionString: BASE });
    await admin.connect();
    await admin.query(`DROP DATABASE ${name} WITH (FORCE)`);
    await admin.end();
  });

  async function setup(parcelValues: Record<string, unknown>, playerValues: Record<string, unknown> = { iron: 10_000, fuel: 10_000 }) {
    const playerId = randomUUID();
    await db.insert(s.players).values({ id: playerId, address: playerId, name: "P", ...playerValues });
    const parcelId = randomUUID();
    plot += 1;
    await db.insert(s.parcels).values({
      id: parcelId, plotId: plot, lat: 0, lng: plot, biome: "plains", richness: 80, ownerId: playerId,
      ownerType: "player", lastAscendClaimTs: Date.now(), ...parcelValues,
    });
    return { playerId, parcelId };
  }
  const row = async (parcelId: string, playerId: string) => (await pool.query(
    `SELECT p.defense_level, p.yield_multiplier, p.richness, p.influence_repair_rate, u.iron, u.fuel
       FROM parcels p JOIN players u ON u.id = $2 WHERE p.id = $1`, [parcelId, playerId])).rows[0];

  it("refuses defence at the cap: no charge, defence not lowered", async () => {
    const { playerId, parcelId } = await setup({ defenseLevel: 13 });
    await expect(storage.upgradeBase({ playerId, parcelId, upgradeType: "defense" })).rejects.toThrow(/maximum/i);
    expect(await row(parcelId, playerId)).toMatchObject({ defense_level: 13, iron: 10_000, fuel: 10_000 });
  });

  it("refuses mine at richness 100, yield and bunker at their caps, without charging", async () => {
    for (const [type, values] of [
      ["mine", { richness: 100 }],
      ["yield", { yieldMultiplier: UPGRADE_LIMITS.yieldMultiplierMax }],
      ["bunker", { influenceRepairRate: UPGRADE_LIMITS.influenceRepairRateMax }],
    ] as const) {
      const { playerId, parcelId } = await setup(values);
      await expect(storage.upgradeBase({ playerId, parcelId, upgradeType: type })).rejects.toThrow(/maximum/i);
      expect(await row(parcelId, playerId)).toMatchObject({ iron: 10_000, fuel: 10_000 });
    }
  });

  it("an allowed upgrade charges exactly once and stores an exact yield step", async () => {
    const { playerId, parcelId } = await setup({ yieldMultiplier: 1.4 });
    await storage.upgradeBase({ playerId, parcelId, upgradeType: "yield" });
    const r = await row(parcelId, playerId);
    expect(r.yield_multiplier).toBe(1.6);
    expect(r).toMatchObject({ iron: 10_000 - UPGRADE_COSTS.yield.iron, fuel: 10_000 - UPGRADE_COSTS.yield.fuel });
  });

  it("two concurrent defence upgrades with funds for one: one succeeds, balance never negative", async () => {
    const { iron, fuel } = UPGRADE_COSTS.defense;
    const { playerId, parcelId } = await setup({ defenseLevel: 3 }, { iron, fuel });
    const results = await Promise.allSettled([
      storage.upgradeBase({ playerId, parcelId, upgradeType: "defense" }),
      storage.upgradeBase({ playerId, parcelId, upgradeType: "defense" }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await row(parcelId, playerId)).toMatchObject({ defense_level: 4, iron: 0, fuel: 0 });
  });
});
