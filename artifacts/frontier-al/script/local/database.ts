/**
 * Local PostgreSQL (bundled binaries, no system install) plus the SQL
 * migrations in ../../migrations, applied in file-name order exactly once.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import EmbeddedPostgres from "embedded-postgres";
import pg from "pg";
import { orderedMigrationNames } from "./migrationOrder";

const here = path.dirname(fileURLToPath(import.meta.url));
export const APP_DIR = path.resolve(here, "..", "..");
const MIGRATIONS = path.join(APP_DIR, "migrations");

export interface LocalPostgres {
  url: string;
  stop(): Promise<void>;
}

export async function startPostgres(options: { dataDir: string; port: number; password: string; database?: string; settings?: string[] }): Promise<LocalPostgres> {
  const database = options.database ?? "frontier";
  if (!/^[a-z][a-z0-9_]{0,62}$/.test(database)) throw new Error(`invalid database name: ${database}`);
  const server = new EmbeddedPostgres({
    databaseDir: options.dataDir,
    user: "postgres",
    password: options.password,
    port: options.port,
    persistent: true,
    // Windows would otherwise create a WIN1252 cluster that rejects the migrations.
    initdbFlags: ["--encoding=UTF8", "--locale=C"],
    // Server settings such as "track_commit_timestamp=on"; none unless the caller asks.
    postgresFlags: (options.settings ?? []).flatMap((setting) => ["-c", setting]),
    onLog: () => {},
    onError: (message) => console.error("[postgres]", String(message).trim()),
  });
  if (!existsSync(path.join(options.dataDir, "PG_VERSION"))) await server.initialise();
  await server.start();

  const base = `postgresql://postgres:${options.password}@127.0.0.1:${options.port}`;
  const admin = new pg.Client({ connectionString: `${base}/postgres` });
  await admin.connect();
  const found = await admin.query("SELECT 1 FROM pg_database WHERE datname = $1", [database]);
  if (!found.rowCount) await admin.query(`CREATE DATABASE ${database}`);
  await admin.end();

  return { url: `${base}/${database}?sslmode=disable`, stop: () => server.stop() };
}

/** Postgres codes meaning "the baseline already created this". */
const ALREADY_THERE = new Set(["42P07", "42701", "42710"]);

/** SQL that creates everything in server/db-schema.ts on an empty database. */
async function baselineStatements(): Promise<string[]> {
  const { generateDrizzleJson, generateMigration } = createRequire(import.meta.url)("drizzle-kit/api");
  const schema = await import("../../server/db-schema");
  return generateMigration(generateDrizzleJson({}), generateDrizzleJson(schema));
}

/**
 * Bring a database up to date. The SQL files in migrations/ cannot build one
 * from nothing (existing databases were created with `db:push`), so an empty
 * database is first created from the same schema file, then migrated.
 */
export async function migrate(databaseUrl: string): Promise<string[]> {
  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  const applied: string[] = [];
  try {
    await client.query(
      "CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())",
    );
    const empty = (await client.query("SELECT to_regclass('public.players') AS t")).rows[0].t === null;
    if (empty) {
      await client.query("BEGIN");
      for (const statement of await baselineStatements()) await client.query(statement);
      await client.query("COMMIT");
      applied.push("baseline (server/db-schema.ts)");
    }
    const done = new Set((await client.query("SELECT name FROM schema_migrations")).rows.map((r) => r.name));
    for (const name of orderedMigrationNames(readdirSync(MIGRATIONS))) {
      if (done.has(name)) continue;
      await client.query("BEGIN");
      try {
        await client.query(readFileSync(path.join(MIGRATIONS, name), "utf8"));
        await client.query("COMMIT");
        applied.push(name);
      } catch (error) {
        await client.query("ROLLBACK");
        const code = (error as { code?: string }).code ?? "";
        if (!ALREADY_THERE.has(code)) throw new Error(`migration ${name} failed: ${(error as Error).message}`);
      }
      await client.query("INSERT INTO schema_migrations (name) VALUES ($1)", [name]);
    }
  } finally {
    await client.end();
  }
  return applied;
}
