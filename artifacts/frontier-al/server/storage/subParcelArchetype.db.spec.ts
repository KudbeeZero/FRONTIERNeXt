/** A sub-parcel's archetype is stored only if it is one the game knows. Real Postgres, in a database this file creates and drops. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { Client, Pool } from "pg";

const BASE = process.env.DATABASE_URL;

describe.skipIf(!BASE)("assigning a sub-parcel archetype", () => {
  const name = `arch_${randomUUID().slice(0, 8)}`;
  let storage: any, db: any, s: any, pool: Pool, plot = 0;
  const url = (database: string) => { const u = new URL(BASE!); u.pathname = `/${database}`; return u.toString(); };

  beforeAll(async () => {
    const admin = new Client({ connectionString: BASE });
    await admin.connect(); await admin.query(`CREATE DATABASE ${name}`); await admin.end();
    const { migrate } = await import("../../script/local/database");
    await migrate(url(name));
    process.env.DATABASE_URL = url(name);
    pool = new Pool({ connectionString: url(name) });
    await pool.query("INSERT INTO game_meta (id, initialized, current_turn, last_update_ts) VALUES (1, true, 1, 0)");
    ({ db } = await import("../db"));
    s = await import("../db-schema");
    ({ storage } = await import("../storage"));
    await storage.initialize();
  }, 60_000);

  afterAll(async () => {
    process.env.DATABASE_URL = BASE;
    await pool?.end();
    const admin = new Client({ connectionString: BASE });
    await admin.connect(); await admin.query(`DROP DATABASE ${name} WITH (FORCE)`); await admin.end();
  });

  const ownedSubParcel = async () => {
    const owner = randomUUID(), id = randomUUID();
    plot += 1;
    await db.insert(s.players).values({ id: owner, address: owner, name: "Alice" });
    await db.insert(s.subParcels).values({ id, parentPlotId: plot, subIndex: 4, ownerId: owner, ownerType: "player", createdAt: Date.now() });
    return { owner, id };
  };
  const stored = async (id: string) => (await pool.query("SELECT archetype, archetype_level, energy_alignment FROM sub_parcels WHERE id = $1", [id])).rows[0];

  it.each([
    ["an unknown archetype", ["godmode", 1, undefined]],
    ["a level below 1", ["fortress", 0, undefined]],
    ["a level above 3", ["fortress", 4, undefined]],
    ["a fractional level", ["fortress", 1.5, undefined]],
    ["a level sent as text", ["fortress", "2", undefined]],
    ["a null level", ["fortress", null, undefined]],
    ["an unknown energy alignment", ["energy", 1, "void"]],
    ["a list as the archetype", [["fortress"], 1, undefined]],
  ] as const)("refuses %s and stores nothing", async (_label, [archetype, level, alignment]) => {
    const { owner, id } = await ownedSubParcel();
    const before = await stored(id);
    const result = await storage.assignSubParcelArchetype(id, owner, archetype, level, alignment);
    expect(result.error).toBeTruthy();
    expect(await stored(id)).toEqual(before);
  });

  it.each([
    ["resource", 1, undefined], ["trade", 1, undefined], ["fortress", 1, undefined], ["fortress", 3, undefined],
    ["energy", 1, "helios"], ["energy", 1, "aegis"], ["energy", 1, "nexus"], ["energy", 1, undefined],
  ] as const)("stores %s at level %s with alignment %s", async (archetype, level, alignment) => {
    const { owner, id } = await ownedSubParcel();
    const result = await storage.assignSubParcelArchetype(id, owner, archetype, level, alignment);
    expect(result.error ?? "").toBe("");
    expect(await stored(id)).toEqual({ archetype, archetype_level: level, energy_alignment: alignment ?? null });
  });
});
