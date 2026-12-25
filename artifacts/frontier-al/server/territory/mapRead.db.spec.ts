/**
 * The shared territory map on real Postgres, through the real routes: a player's own build, and a write by another
 * server, must be in the very next map read. Run with `pnpm run test:db:local`.
 */
import express from "express";
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client, Pool } from "pg";

const BASE = process.env.DATABASE_URL;

describe.skipIf(!BASE)("shared territory map (real routes / Postgres)", () => {
  const name = `mapread_${randomUUID().slice(0, 8)}`;
  const url = (database: string) => { const u = new URL(BASE!); u.pathname = `/${database}`; return u.toString(); };
  const admin = async (sql: string) => { const c = new Client({ connectionString: BASE }); await c.connect(); await c.query(sql); await c.end(); };
  const playerId = randomUUID(), parcelId = randomUUID();
  let pool: Pool, server: import("node:http").Server, origin = "", reads = 0;

  beforeAll(async () => {
    await admin(`CREATE DATABASE ${name}`);
    const { migrate } = await import("../../script/local/database");
    await migrate(url(name));
    process.env.DATABASE_URL = url(name);
    process.env.TERRITORY_MAP_SHARED = "true";
    pool = new Pool({ connectionString: url(name) });
    const { db } = await import("../db");
    const s = await import("../db-schema");
    const { DbTerritoryStore } = await import("./dbStore");
    const { markDirty } = await import("../wsServer");
    const { registerTerritoryRoutes } = await import("./routes");
    const all = DbTerritoryStore.prototype.allBases;
    DbTerritoryStore.prototype.allBases = function () { reads++; return all.call(this); };
    await db!.insert(s.players).values({ id: playerId, address: playerId, name: "P", iron: 10_000, fuel: 10_000 } as never);
    await db!.insert(s.parcels).values({ id: parcelId, plotId: 1, lat: 0, lng: 0, biome: "plains", richness: 100, ownerId: playerId, ownerType: "player", lastAscendClaimTs: Date.now() } as never);
    const app = express();
    app.use(express.json());
    registerTerritoryRoutes(app, { assertPlayerOwnership: async () => playerId, markDirty, worldState: async () => { throw new Error("not used"); } });
    server = app.listen(0, "127.0.0.1");
    await new Promise((r) => server.once("listening", r));
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }, 60_000);

  afterAll(async () => {
    process.env.DATABASE_URL = BASE;
    delete process.env.TERRITORY_MAP_SHARED;
    server?.close();
    await pool?.end();
    await admin(`DROP DATABASE ${name} WITH (FORCE)`);
  });

  const map = async () => (await (await fetch(`${origin}/api/territory-map`)).json()).bases as { parcelId: string; ownerId: string; constructing: string | null; buildings: object }[];
  const act = (action: string, body: object) => fetch(`${origin}/api/actions/territory/${action}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ playerId, parcelId, ...body }) });

  it("shares reads while nothing changes, and shows the player's own build in the next read", async () => {
    for (let i = 0; i < 20; i++) expect(await map()).toEqual([]);
    expect(reads).toBeLessThan(5); // not exactly 1: a background job of Postgres may commit in between

    expect((await act("build", { building: "headquarters", targetLevel: 1 })).status).toBe(200);
    expect((await map()).map((b) => [b.parcelId, b.constructing])).toEqual([[parcelId, "headquarters"]]);
  });

  it("shows a build and an ownership change committed by another server in the next read, and never half of one", async () => {
    // Another server is simply another connection: this process is told nothing.
    await pool.query("UPDATE territory_bases SET buildings = '{\"headquarters\":2}', construction = NULL WHERE parcel_id = $1", [parcelId]);
    expect((await map()).map((b) => b.buildings)).toEqual([{ headquarters: 2 }]);

    const other = await pool.connect();
    try {
      await other.query("BEGIN");
      await other.query("UPDATE parcels SET owner_id = 'rival' WHERE id = $1", [parcelId]);
      expect((await map()).map((b) => b.ownerId)).toEqual([playerId]);
      await other.query("UPDATE territory_bases SET owner_id = 'rival' WHERE parcel_id = $1", [parcelId]);
      expect((await map()).map((b) => b.ownerId)).toEqual([playerId]);
      await other.query("COMMIT");
    } finally { other.release(); }
    expect((await map()).map((b) => b.ownerId)).toEqual(["rival"]);
  });
});
