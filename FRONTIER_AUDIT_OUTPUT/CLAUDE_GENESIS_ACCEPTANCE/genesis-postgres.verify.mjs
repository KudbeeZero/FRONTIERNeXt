// Real-Postgres verification of Codex's Genesis migration 0019 on a DISPOSABLE database (Claude, independent).
// Follows artifacts/frontier-al/script/local/verify-transfer-queue-postgres.mjs: local stack Postgres (127.0.0.1:5544),
// password read from .local/state.json and never printed, a uniquely named database, dropped in `finally`.
// Never touches the game database ("frontier").
//
//   node genesis-postgres.verify.mjs <path to 0019 SQL> <frontier-al dir (for node_modules/pg and .local/state.json)>
//
// Verifies DATABASE guarantees only (constraints, uniqueness under concurrency, cascade, persistence across connections).
// It does NOT exercise DbStorage.beginCommanderGenesis (application code path).
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import path from "node:path";

const [sqlPath, appDir] = process.argv.slice(2);
const require = createRequire(path.join(appDir, "package.json"));
const { Client } = require("pg");
const password = JSON.parse(readFileSync(path.join(appDir, ".local", "state.json"), "utf8")).pgPassword;
if (typeof password !== "string" || !password) throw new Error("Local PostgreSQL password missing");
const base = { host: "127.0.0.1", port: 5544, user: "postgres", password, connectionTimeoutMillis: 3000 };
const dbName = `frontier_genesis_verify_${randomBytes(5).toString("hex")}`;
if (!/^frontier_genesis_verify_[0-9a-f]{10}$/.test(dbName)) throw new Error("unsafe name");

const results = []; let failures = 0;
const check = (name, ok, detail = "") => { results.push(`${ok ? "PASS" : "FAIL"} ${name}${detail ? " — " + detail : ""}`); if (!ok) failures++; };
const dnaOk = [50, 50, 50, 50, 50, 50, 50, 50, 50, 50];
const hashOf = (dna) => createHash("sha256").update(JSON.stringify(dna)).digest("hex");
const row = (commanderId, playerId, over = {}) => ({ commanderId, playerId, archetype: "sentinel", gen: 1, dna: dnaOk, hash: hashOf(dnaOk), seed: randomBytes(32).toString("base64"), at: Date.now(), ...over });
const insertSql = `INSERT INTO commander_genesis_profiles (commander_id, player_id, archetype, generator_version, dna, dna_hash, private_seed, created_at)
  VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7,$8) ON CONFLICT DO NOTHING RETURNING commander_id`;
const params = (r) => [r.commanderId, r.playerId, r.archetype, r.gen, JSON.stringify(r.dna), r.hash, r.seed, r.at];
async function rejects(c, r) { try { await c.query(insertSql, params(r)); return false; } catch { return true; } }

const admin = new Client({ ...base, database: "postgres" });
await admin.connect();
try {
  await admin.query(`CREATE DATABASE ${dbName}`);
  console.log(`Created disposable database ${dbName}`);
  const c = new Client({ ...base, database: dbName });
  await c.connect();
  try {
    // Minimal players table: the migration references players(id).
    await c.query(`CREATE TABLE players (id VARCHAR(36) PRIMARY KEY)`);
    await c.query(readFileSync(sqlPath, "utf8"));
    check("migration 0019 applies", true);
    await c.query(readFileSync(sqlPath, "utf8"));
    check("migration 0019 is re-runnable (IF NOT EXISTS)", true);

    const owner = randomUUID(), rival = randomUUID(), commander = randomUUID();
    await c.query(`INSERT INTO players (id) VALUES ($1), ($2)`, [owner, rival]);

    // 20 concurrent creates for the same Commander on 20 separate connections, different doctrines and seeds.
    const doctrines = ["sentinel", "phantom", "reaper", "architect", "diplomat"];
    const conns = await Promise.all(Array.from({ length: 20 }, async () => { const k = new Client({ ...base, database: dbName }); await k.connect(); return k; }));
    try {
      const inserted = await Promise.all(conns.map((k, i) => k.query(insertSql, params(row(commander, owner, { archetype: doctrines[i % 5] }))).then((r) => r.rowCount)));
      const created = inserted.reduce((a, b) => a + b, 0);
      const { rows } = await c.query(`SELECT count(*)::int AS n FROM commander_genesis_profiles WHERE commander_id = $1`, [commander]);
      check("20 concurrent creates → exactly one row, exactly one reported as created", rows[0].n === 1 && created === 1, `rows=${rows[0].n}, created=${created}`);
    } finally { await Promise.all(conns.map((k) => k.end())); }

    const first = (await c.query(`SELECT archetype, dna_hash FROM commander_genesis_profiles WHERE commander_id = $1`, [commander])).rows[0];
    const retry = await c.query(insertSql, params(row(commander, owner, { archetype: "diplomat" })));
    const after = (await c.query(`SELECT archetype, dna_hash FROM commander_genesis_profiles WHERE commander_id = $1`, [commander])).rows[0];
    check("retry with another doctrine creates nothing and keeps the first DNA", retry.rowCount === 0 && after.archetype === first.archetype && after.dna_hash === first.dna_hash);
    check("a rival cannot create a second profile for the same Commander", (await c.query(insertSql, params(row(commander, rival)))).rowCount === 0);

    check("rejects the alias 'guardian' (must be canonicalised to sentinel first)", await rejects(c, row(randomUUID(), owner, { archetype: "guardian" })));
    check("rejects an unknown doctrine", await rejects(c, row(randomUUID(), owner, { archetype: "warlord" })));
    check("rejects a seed that is not 32 bytes (16-byte seed)", await rejects(c, row(randomUUID(), owner, { seed: randomBytes(16).toString("base64") })));
    check("rejects a hex-encoded seed", await rejects(c, row(randomUUID(), owner, { seed: randomBytes(32).toString("hex") })));
    check("rejects DNA with 9 traits", await rejects(c, row(randomUUID(), owner, { dna: dnaOk.slice(0, 9) })));
    check("rejects a malformed DNA hash", await rejects(c, row(randomUUID(), owner, { hash: "XYZ" })));
    check("rejects a profile for a player that does not exist", await rejects(c, row(randomUUID(), randomUUID())));
    check("accepts a valid 32-byte base64 seed", (await c.query(insertSql, params(row(randomUUID(), owner)))).rowCount === 1);

    // The seed is stored, and the read model used by the app selects only whitelisted columns.
    const seedRow = (await c.query(`SELECT private_seed FROM commander_genesis_profiles WHERE commander_id = $1`, [commander])).rows[0];
    check("seed persisted as 32 bytes", Buffer.from(seedRow.private_seed, "base64").length === 32);
    const publicCols = (await c.query(`SELECT archetype, generator_version, dna, dna_hash FROM commander_genesis_profiles WHERE commander_id = $1`, [commander])).rows[0];
    check("the app's read fields carry no seed", !JSON.stringify(publicCols).includes(seedRow.private_seed));

    // Persistence across connections ("restart" of the client).
    await c.end();
    const c2 = new Client({ ...base, database: dbName }); await c2.connect();
    try {
      const again = (await c2.query(`SELECT archetype, dna_hash FROM commander_genesis_profiles WHERE commander_id = $1`, [commander])).rows[0];
      check("profile survives a new connection unchanged", again.archetype === first.archetype && again.dna_hash === first.dna_hash);
      await c2.query(`DELETE FROM players WHERE id = $1`, [owner]);
      const left = (await c2.query(`SELECT count(*)::int AS n FROM commander_genesis_profiles WHERE player_id = $1`, [owner])).rows[0].n;
      check("deleting the player removes their profiles (ON DELETE CASCADE)", left === 0);
    } finally { await c2.end(); }
  } catch (e) { if (c._connected) await c.end().catch(() => {}); throw e; }
} finally {
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`).catch((e) => { console.log(`DROP FAILED ${dbName}: ${e.message}`); failures++; });
  const left = (await admin.query(`SELECT count(*)::int AS n FROM pg_database WHERE datname = $1`, [dbName])).rows[0].n;
  console.log(`Dropped disposable database ${dbName} (remaining: ${left})`);
  await admin.end();
}
console.log(results.join("\n"));
console.log(failures ? `GENESIS_PG_FAIL ${failures}` : "GENESIS_PG_PASS");
process.exit(failures ? 1 : 0);
