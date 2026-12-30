/**
 * Guide progress against real Postgres: two saves at once must both survive, passed lessons must never be lost, and
 * another player's row must not change. Creates and drops its own database. Run with `pnpm run test:db:local`.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import { Pool, Client } from "pg";
import { eq } from "drizzle-orm";
import { GUIDE_MARKS } from "@shared/onboarding";

const BASE = process.env.DATABASE_URL;

describe.skipIf(!BASE)("guide progress (Postgres)", () => {
  const name = `guide_${randomUUID().slice(0, 8)}`;
  let db: any, s: any, storage: any, pool: Pool;
  const url = (database: string) => { const u = new URL(BASE!); u.pathname = `/${database}`; return u.toString(); };

  beforeAll(async () => {
    const admin = new Client({ connectionString: BASE });
    await admin.connect();
    await admin.query(`CREATE DATABASE ${admin.escapeIdentifier(name)}`);
    await admin.end();
    const { migrate } = await import("../../script/local/database");
    await migrate(url(name));
    process.env.DATABASE_URL = url(name);
    pool = new Pool({ connectionString: url(name) });
    ({ db } = await import("../db"));
    s = await import("../db-schema");
    const { DbStorage } = await import("./db");
    storage = new DbStorage();
    await storage.initialize();
  }, 60_000);

  afterAll(async () => {
    process.env.DATABASE_URL = BASE;
    await pool?.end();
    const admin = new Client({ connectionString: BASE });
    await admin.connect();
    await admin.query(`DROP DATABASE ${admin.escapeIdentifier(name)} WITH (FORCE)`);
    await admin.end();
  });

  const player = async (universityPassed: string[] = []) => {
    const id = randomUUID();
    await db.insert(s.players).values({ id, address: id, name: `G-${id.slice(0, 4)}`, universityPassed });
    return id;
  };
  const saved = async (id: string) => (await db.select().from(s.players).where(eq(s.players.id, id)))[0].universityPassed as string[];

  it("keeps every mark and the passed lessons when saves arrive together", async () => {
    const id = await player(["basics-1"]);
    const other = await player(["basics-2"]);
    await Promise.all([...GUIDE_MARKS.map((mark) => storage.updateGuide(id, { mark })), storage.markCoursePassed(id, "basics-3")]);
    const list = await saved(id);
    for (const mark of GUIDE_MARKS) expect(list).toContain(`guide:${mark}`);
    expect(list).toEqual(expect.arrayContaining(["basics-1", "basics-3"]));
    expect(await saved(other)).toEqual(["basics-2"]);
  });

  it("creates one player for a new wallet however many first requests arrive together", async () => {
    const address = `NEW${randomUUID().replace(/-/g, "").toUpperCase()}`;
    const players = await Promise.all(Array.from({ length: 8 }, (_, i) => storage.getOrCreatePlayerByAddress(i % 2 ? address : address.toLowerCase())));
    expect(new Set(players.map((p: { id: string }) => p.id)).size).toBe(1);
    const { rows } = await pool.query("SELECT count(*)::int AS n FROM players WHERE lower(address) = lower($1)", [address]);
    expect(rows[0].n).toBe(1);
  });

  it("refuses a player that does not exist", async () => {
    await expect(storage.updateGuide("nobody", { mark: GUIDE_MARKS[0] })).rejects.toThrow("Player not found");
  });
});
