import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";
import pg from "pg";

const { Client } = pg;
const appDir = path.resolve(import.meta.dirname, "../..");
const migrationsDir = path.join(appDir, "migrations");
const statePath = path.join(appDir, ".local", "state.json");

function safeError(error) {
  const code = error?.code ? `${error.code} ` : "";
  return `${code}${String(error?.message ?? error).replace(/postgres(?:ql)?:\/\/[^\s]+/gi, "[connection]")}`;
}

function identifier(name) {
  if (!/^frontier_migrate_test_[a-f0-9]+(?:_without17)?$/.test(name)) {
    throw new Error("Refusing an unexpected disposable database name");
  }
  return `"${name}"`;
}

async function applyMigration(client, file) {
  await client.query("BEGIN");
  try {
    await client.query(readFileSync(path.join(migrationsDir, file), "utf8"));
    await client.query("COMMIT");
    return "applied";
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    if (["42P07", "42701", "42710"].includes(error?.code)) return "already_present";
    throw new Error(`${file}: ${safeError(error)}`);
  }
}

async function createBaseline(client, includeTerritory = true) {
  const require = createRequire(import.meta.url);
  const { generateDrizzleJson, generateMigration } = require("drizzle-kit/api");
  const schemaUrl = pathToFileURL(path.join(appDir, "server", "db-schema.ts")).href;
  const schema = await import(schemaUrl);
  const preTerritorySchema = Object.fromEntries(
    Object.entries(schema).filter(([name]) => ![
      "territoryBases",
      "territoryPlayers",
      "commanderMessages",
      "plotReservations",
      "environmentStamp",
    ].includes(name)),
  );
  const baselineSchema = includeTerritory ? schema : preTerritorySchema;
  const statements = await generateMigration(generateDrizzleJson({}), generateDrizzleJson(baselineSchema));
  await client.query("BEGIN");
  try {
    for (const statement of statements) await client.query(statement);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw new Error(`baseline: ${safeError(error)}`);
  }

  // Recreate the actual schema immediately before 0018 while keeping the
  // project-required db:push baseline needed by migrations 0000-0017.
  await client.query(`
    ALTER TABLE pending_frontier_transfers
      ALTER COLUMN amount TYPE bigint USING amount::numeric::bigint;
    ALTER TABLE pending_frontier_transfers
      DROP COLUMN IF EXISTS first_valid_round,
      DROP COLUMN IF EXISTS last_valid_round;
  `);
}

async function applyRange(client, files, maxVersion) {
  const selected = files.filter((file) => Number(file.slice(0, 4)) <= maxVersion);
  const applied = [];
  const alreadyPresent = [];
  for (const file of selected) {
    const result = await applyMigration(client, file);
    if (result === "applied") applied.push(file);
    else alreadyPresent.push(file);
  }
  return { total: selected.length, applied: applied.length, alreadyPresent: alreadyPresent.length, appliedFiles: applied };
}

async function seedLegacyWholeUnitRow(client, label) {
  const id = `migration-${label}-${randomUUID()}`;
  await client.query(
    `INSERT INTO pending_frontier_transfers
      (id, recipient_address, amount, reason, status, attempts, created_at, updated_at)
     VALUES ($1, $2, $3, 'claim_ascend', 'pending', 0, 1, 1)`,
    [id, "ADDR_MIGRATION_TEST", 123],
  );
  return id;
}

async function verifyPostMigration(client, rowId, label) {
  const amountType = await client.query(
    `SELECT data_type, numeric_precision, numeric_scale
       FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'pending_frontier_transfers'
        AND column_name = 'amount'`,
  );
  const type = amountType.rows[0];
  if (type?.data_type !== "numeric" || Number(type.numeric_precision) !== 20 || Number(type.numeric_scale) !== 6) {
    throw new Error(`${label}: unexpected amount column type ${JSON.stringify(type)}`);
  }

  const converted = await client.query(
    "SELECT amount::text AS amount FROM pending_frontier_transfers WHERE id = $1",
    [rowId],
  );
  if (converted.rows[0]?.amount !== "123.000000") {
    throw new Error(`${label}: whole-token test row converted to ${converted.rows[0]?.amount ?? "<missing>"}`);
  }

  const fractionalId = `fraction-${randomUUID()}`;
  await client.query(
    `INSERT INTO pending_frontier_transfers
      (id, recipient_address, amount, reason, status, attempts, created_at, updated_at)
     VALUES ($1, $2, $3, 'claim_ascend', 'pending', 0, 2, 2)`,
    [fractionalId, "ADDR_FRACTION_TEST", "0.250000"],
  );
  const fractional = await client.query(
    "SELECT amount::text AS amount FROM pending_frontier_transfers WHERE id = $1",
    [fractionalId],
  );
  if (fractional.rows[0]?.amount !== "0.250000") {
    throw new Error(`${label}: fractional test row stored as ${fractional.rows[0]?.amount ?? "<missing>"}`);
  }
  await client.query(
    "DELETE FROM pending_frontier_transfers WHERE id = ANY($1::text[])",
    [[rowId, fractionalId]],
  );
  return type;
}

async function runQueueDbSpec(databaseName, password) {
  const url = `postgresql://postgres@127.0.0.1:5544/${databaseName}`;
  const env = {
    ...process.env,
    COREPACK_ENABLE_DOWNLOAD_PROMPT: "0",
    DATABASE_URL: url,
    PGPASSWORD: password,
  };
  const require = createRequire(import.meta.url);
  const vitestPackage = JSON.parse(readFileSync(require.resolve("vitest/package.json"), "utf8"));
  const vitestBin = typeof vitestPackage.bin === "string" ? vitestPackage.bin : vitestPackage.bin?.vitest;
  if (!vitestBin) throw new Error("Installed Vitest package does not expose its CLI entry point");
  const vitestCli = path.resolve(path.dirname(require.resolve("vitest/package.json")), vitestBin);
  const args = [
    vitestCli,
    "run",
    "--config=./vitest.server.config.ts",
    "--root=.",
    "--configLoader=runner",
    "server/services/chain/transferQueue.db.spec.ts",
  ];
  const result = spawnSync(process.execPath, args, {
    cwd: appDir,
    env,
    stdio: "inherit",
    shell: false,
  });
  if (result.error) throw new Error(`DB spec could not start: ${safeError(result.error)}`);
  if (result.status !== 0) throw new Error(`DB spec exited with status ${result.status}`);
}

const state = JSON.parse(readFileSync(statePath, "utf8"));
const password = state.pgPassword;
if (typeof password !== "string" || password.length === 0) {
  throw new Error("Local PostgreSQL password is missing from local state");
}
process.env.PGPASSWORD = password;

const adminConfig = {
  host: "127.0.0.1",
  port: 5544,
  user: "postgres",
  database: "postgres",
  password: process.env.PGPASSWORD,
  connectionTimeoutMillis: 3000,
};
const createdDatabases = [];
const suffix = randomBytes(5).toString("hex");
const with17 = `frontier_migrate_test_${suffix}`;
const without17 = `${with17}_without17`;
let admin;

try {
  const queueDb = new Client({ ...adminConfig, database: "frontier" });
  await queueDb.connect();
  try {
    const sql = readFileSync(path.join(appDir, "script", "local", "inspect-transfer-queue.sql"), "utf8");
    const results = await queueDb.query(sql);
    const resultList = Array.isArray(results) ? results : [results];
    const aggregateRows = resultList.filter((result) => result.rows?.length).map((result) => result.rows);
    console.log(`READ_ONLY_QUEUE_COUNTS ${JSON.stringify(aggregateRows)}`);
  } finally {
    await queueDb.end();
  }

  admin = new Client(adminConfig);
  await admin.connect();
  for (const databaseName of [with17, without17]) {
    await admin.query(`CREATE DATABASE ${identifier(databaseName)}`);
    createdDatabases.push(databaseName);
    console.log(`Created disposable database ${databaseName}`);
  }

  const files = readdirSync(migrationsDir)
    .filter((file) => /^\d{4}_.*\.sql$/.test(file))
    .sort();

  const primary = new Client({ ...adminConfig, database: with17 });
  await primary.connect();
  try {
    await createBaseline(primary, false);
    const count = await applyRange(primary, files, 17);
    const rowId = await seedLegacyWholeUnitRow(primary, "with17");
    await applyMigration(primary, "0018_pending_frontier_transfer_fractional_amount.sql");
    const type = await verifyPostMigration(primary, rowId, "after 0017 then 0018");
    console.log(`MIGRATION_WITH_0017 PASS: ${JSON.stringify(count)} for 0000-0017 (0017=${count.appliedFiles.includes("0017_living_territory.sql") ? "applied" : "already present"}), then 0018; ${JSON.stringify(type)}; whole=123.000000; fractional=0.250000`);
  } finally {
    await primary.end();
  }

  const withoutTerritory = new Client({ ...adminConfig, database: without17 });
  await withoutTerritory.connect();
  try {
    await createBaseline(withoutTerritory, false);
    const count = await applyRange(withoutTerritory, files, 16);
    const rowId = await seedLegacyWholeUnitRow(withoutTerritory, "without17");
    await applyMigration(withoutTerritory, "0018_pending_frontier_transfer_fractional_amount.sql");
    const type = await verifyPostMigration(withoutTerritory, rowId, "without 0017");
    console.log(`MIGRATION_WITHOUT_0017 PASS: ${JSON.stringify(count)} for 0000-0016 on a pre-0017 baseline, then 0018; ${JSON.stringify(type)}; whole=123.000000; fractional=0.250000`);
  } finally {
    await withoutTerritory.end();
  }

  await runQueueDbSpec(with17, password);
} catch (error) {
  console.error(`POSTGRES_QUEUE_VERIFICATION_FAILED ${safeError(error)}`);
  process.exitCode = 1;
} finally {
  if (admin) {
    for (const databaseName of createdDatabases.reverse()) {
      try {
        await admin.query(`DROP DATABASE ${identifier(databaseName)}`);
        console.log(`Dropped disposable database ${databaseName}`);
      } catch (error) {
        console.error(`DISPOSABLE_DATABASE_DROP_FAILED ${databaseName} ${safeError(error)}`);
        process.exitCode = 1;
      }
    }
    await admin.end();
  }
}
