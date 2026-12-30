/** Reading only changed plots gives the same rows as reading them all. Real Postgres, in a database made and dropped here. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { Client } from "pg";

const BASE = process.env.DATABASE_URL;

describe.skipIf(!BASE)("plot rows (Postgres)", () => {
  const name = `rows_${randomUUID().slice(0, 8)}`;
  const url = () => { const u = new URL(BASE!); u.pathname = `/${name}`; return u.toString(); };
  let pg: Client, db: typeof import("../db").db, table: typeof import("../db-schema").parcels, ParcelRows: typeof import("./parcelRows").ParcelRows;

  beforeAll(async () => {
    const admin = new Client({ connectionString: BASE });
    await admin.connect(); await admin.query(`CREATE DATABASE ${admin.escapeIdentifier(name)}`); await admin.end();
    const { migrate } = await import("../../script/local/database");
    await migrate(url());
    process.env.DATABASE_URL = url();
    pg = new Client({ connectionString: url() }); await pg.connect();
    db = (await import("../db")).db; table = (await import("../db-schema")).parcels; ({ ParcelRows } = await import("./parcelRows"));
    await pg.query("DELETE FROM parcels");
    await pg.query("INSERT INTO parcels (id, plot_id, lat, lng, biome, richness) SELECT 'p' || n, n, n / 100.0, -n / 100.0, 'plains', 50 FROM generate_series(1, 3000) n");
  }, 60_000);
  afterAll(async () => {
    await pg?.end(); process.env.DATABASE_URL = BASE;
    const admin = new Client({ connectionString: BASE });
    await admin.connect(); await admin.query(`DROP DATABASE IF EXISTS ${admin.escapeIdentifier(name)} WITH (FORCE)`); await admin.end();
  });

  const sorted = <T extends { id: string }>(list: T[]) => [...list].sort((a, b) => a.id.localeCompare(b.id));
  const matches = async (rows: InstanceType<typeof ParcelRows>, read: number) => {
    const got = await rows.all(), read_ = rows.lastRead;
    expect(sorted(got)).toEqual(sorted(await db.select().from(table)));
    expect(read_).toBe(read);
  };

  it("matches a full read after a change, and reads only what changed", async () => {
    const rows = new ParcelRows(db);
    await matches(rows, 3000);
    await matches(rows, 0);
    await pg.query("UPDATE parcels SET owner_id = 'a', iron_stored = 12.5, improvements = '[{\"type\":\"turret\",\"level\":1}]' WHERE id IN ('p7', 'p8')");
    await matches(rows, 2);
    await pg.query("UPDATE parcels SET iron_stored = 1 WHERE id = 'p7'"); await pg.query("UPDATE parcels SET iron_stored = 12.5 WHERE id = 'p7'");
    await matches(rows, 1);
  });

  it("matches a full read around open transactions, deletions, new plots and a change of everything", async () => {
    const rows = new ParcelRows(db); await matches(rows, 3000);
    await pg.query("BEGIN"); await pg.query("UPDATE parcels SET richness = 1 WHERE id = 'p9'");
    await matches(rows, 0); // not committed, so nobody sees it yet
    await pg.query("ROLLBACK"); await matches(rows, 0);
    // A change begun before another one and committed after it is not missed.
    await pg.query("BEGIN"); await pg.query("UPDATE parcels SET richness = 2 WHERE id = 'p9'");
    await db.execute("UPDATE parcels SET richness = 3 WHERE id = 'p2500'"); await matches(rows, 1);
    await pg.query("COMMIT"); await matches(rows, 1); await matches(rows, 0);
    await pg.query("DELETE FROM parcels WHERE id = 'p10'"); await pg.query("VACUUM parcels");
    await pg.query("INSERT INTO parcels (id, plot_id, lat, lng, biome, richness) VALUES ('new', 9001, 1, 1, 'water', 3)");
    await matches(rows, 1);
    await pg.query("UPDATE parcels SET influence = influence - 1");
    await matches(rows, 3000); // everything changed: one full read
  });

  it("gives each caller its own copies", async () => {
    const rows = new ParcelRows(db), first = await rows.all(), one = first.find((r) => r.id === "p8")!;
    one.ironStored = 999; (one.improvements as { level: number }[])[0].level = 99;
    await matches(rows, 0);
  });

  it("answers several readers at once while plots change", async () => {
    const rows = new ParcelRows(db); await rows.all();
    await Promise.all([rows.all(), pg.query("UPDATE parcels SET fuel_stored = 5 WHERE id = 'p11'"), rows.all(), rows.all()]);
    expect(sorted(await rows.all())).toEqual(sorted(await db.select().from(table)));
  });
});
