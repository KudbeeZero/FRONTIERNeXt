/**
 * The whole way there and back, with made-up data only: node --import tsx script/backup/rehearse.ts <address of a LOCAL test database>
 * read-only login, copy, seal, store in a local S3 look-alike, fetch, open with the private key, restore into a throwaway PostgreSQL,
 * compare the content of every table. Refuses any address that is not this computer. Needs PG_BIN, the folder of pg_dump and psql.
 */
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Client } from "pg";
import { S3Store } from "../../server/objectStore/store";
import { startTestS3 } from "../../server/objectStore/testS3";
import { startPostgres } from "../local/database";
import { STATUS, type Status } from "./daily";
import { newPair } from "./envelope";

const from = process.argv[2] ?? "", bin = process.env.PG_BIN ?? "", exe = process.platform === "win32" ? ".exe" : "", HERE = path.resolve("script/backup/run.ts");
if (!/^(127\.0\.0\.1|localhost)$/.test(from ? new URL(from).hostname : "")) { console.error("Only a test database on this computer."); process.exit(2); }
const prints = async (url: string) => {
  const c = new Client({ connectionString: url }); await c.connect(); const out: Record<string, string> = {};
  try { for (const { t } of (await c.query("select format('%I.%I', schemaname, tablename) t from pg_tables where schemaname='public' order by 1")).rows) { const r = (await c.query(`select count(*) n, md5(coalesce(string_agg(x, '' order by x), '')) h from (select md5(q::text) x from ${t} q) z`)).rows[0]; out[t] = `${r.n}:${r.h}`; } } finally { await c.end(); }
  return out;
};
const dir = await mkdtemp(path.join(os.tmpdir(), "frontier-rehearse-")), who = { keyId: "rehearsal", secret: randomBytes(16).toString("hex") }, s3 = await startTestS3(who), t0 = Date.now();
const password = randomBytes(16).toString("hex"), db = await startPostgres({ dataDir: path.join(dir, "pg"), port: 5752, password: randomBytes(16).toString("hex"), database: "restored" });
const admin = new Client({ connectionString: from }); await admin.connect(); let ok = false;
const step = (words: string) => console.log(`${((Date.now() - t0) / 1000).toFixed(1).padStart(6)} s  ${words}`);
try {
  await admin.query("drop role if exists backup_reader"); await admin.query(`create role backup_reader login password '${password}'`); await admin.query("grant pg_read_all_data to backup_reader"); await admin.query("alter role backup_reader set default_transaction_read_only = on");
  const u = new URL(from); u.username = "backup_reader"; u.password = password;
  const reader = new Client({ connectionString: u.toString() }); await reader.connect(); const refused = await reader.query("set default_transaction_read_only = off").then(() => reader.query("delete from game_meta")).then(() => false, () => true); await reader.end();
  if (!refused) throw new Error("the read-only login could write"); step("the backup login can read everything and change nothing");
  const lock = await newPair(path.join(dir, "private.pem")), env = { PATH: process.env.PATH, SYSTEMROOT: process.env.SYSTEMROOT, TEMP: process.env.TEMP, PG_DUMP: path.join(bin, `pg_dump${exe}`), BACKUP_DATABASE_URL: u.toString(), BACKUP_PUBLIC_KEY: lock, BACKUP_STORE: "s3", BACKUP_ENDPOINT: s3.url, BACKUP_BUCKET: "frontier-backups", BACKUP_KEY_ID: who.keyId, BACKUP_SECRET: who.secret, APP_SHA: "rehearsal" };
  const before = await prints(from);
  const { spawn } = await import("node:child_process");
  // Not spawnSync: the look-alike storage lives in this process and must be able to answer.
  const run = (what: string[], more = {}) => new Promise<{ code: number | null; said: string }>((done) => { const p = spawn(process.execPath, ["--import", "tsx", HERE, ...what], { env: { ...env, ...more } as NodeJS.ProcessEnv, windowsHide: true }); let said = ""; p.stdout.on("data", (b) => (said += b)); p.stderr.on("data", (b) => (said += b)); p.on("close", (code) => done({ code, said: said.trim() })); });
  const made = await run(["daily"]); step(`daily: ${made.said}`); if (made.code) throw new Error("the daily run failed");
  const old = await run(["age"]); step(`age: ${old.said}`); if (old.code) throw new Error("the age check failed");
  const store = new S3Store({ endpoint: s3.url, region: "auto", bucket: "frontier-backups", credentials: who }), note = JSON.parse((await store.get(STATUS))!.toString()) as Status;
  await writeFile(path.join(dir, "copy.frbk"), (await store.get(note.object, note.sha256))!);
  const opened = await run(["open", path.join(dir, "copy.frbk"), path.join(dir, "private.pem"), path.join(dir, "copy.dump")]); if (opened.code) throw new Error(opened.said); step("fetched and opened with the private key");
  const tool = (name: string, args: string[]) => { const r = spawnSync(path.join(bin, name + exe), args, { encoding: "utf8", windowsHide: true, timeout: 170_000, env: { ...process.env, PGPASSWORD: new URL(db.url).password } }); if (r.status !== 0) throw new Error(`${name}: ${String(r.stderr).slice(0, 300)}`); };
  tool("pg_restore", ["--no-owner", "--no-acl", "-f", path.join(dir, "copy.sql"), path.join(dir, "copy.dump")]);
  // A newer pg_dump writes two lines an older server does not know; they hold no data.
  await writeFile(path.join(dir, "copy.sql"), (await readFile(path.join(dir, "copy.sql"), "utf8")).replace(/^SET transaction_timeout = 0;\r?$/m, "").replace(/^CREATE SCHEMA public;\r?$/m, "").replace(/^\\(un)?restrict .*$/gm, ""));
  const to = new URL(db.url); tool("psql", ["-q", "-v", "ON_ERROR_STOP=1", "-1", "-h", to.hostname, "-p", to.port, "-U", decodeURIComponent(to.username), "-d", to.pathname.slice(1), "-f", path.join(dir, "copy.sql")]); step("restored into an empty database");
  const after = await prints(db.url), names = Object.keys(before), differ = names.filter((t) => before[t] !== after[t]), rows = Object.values(after).reduce((n, x) => n + Number(x.split(":")[0]), 0);
  step(`${names.length} tables, ${rows} rows, ${differ.length} differ${differ.length ? `: ${differ.join(", ")}` : ""}`); if (differ.length || Object.keys(after).length !== names.length) throw new Error("the restored database is not the same");
  const broken = await run(["daily"], { BACKUP_DATABASE_URL: "postgres://nobody:very-secret@127.0.0.1:1/x" }); if (broken.code !== 1 || broken.said.includes("very-secret")) throw new Error("a failed run was not reported properly"); step(`failure: ${broken.said}`);
  ok = true; step("REHEARSAL PASSED");
} catch (e) { step(`REHEARSAL FAILED: ${(e as Error).message}`); } finally {
  await admin.query("drop role if exists backup_reader").catch(() => {}); await admin.end(); await db.stop().catch(() => undefined); await s3.close(); await rm(dir, { recursive: true, force: true, maxRetries: 5 }).catch(() => step(`left behind: ${dir}`));
}
process.exit(ok ? 0 : 1);
