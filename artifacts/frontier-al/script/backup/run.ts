/**
 * node --import tsx script/backup/run.ts pair <new private key file>   makes a key pair; prints only the public half
 *                                        daily                         one copy, by the settings below
 *                                        age                           exit 1 when the newest copy is missing, old or incomplete
 *                                        rules                         prints how long files stay, as rules for the storage
 *                                        open <sealed file> <private key file> <out>
 * Settings: BACKUP_DATABASE_URL (a read-only login), BACKUP_PUBLIC_KEY, BACKUP_STORE=folder|s3 with BACKUP_DIR or BACKUP_ENDPOINT,
 * BACKUP_BUCKET, BACKUP_KEY_ID, BACKUP_SECRET, BACKUP_REGION; optional BACKUP_ALERT_URL, BACKUP_BEAT_URL, PG_DUMP, APP_SHA.
 */
import { spawn } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { Client } from "pg";
import { FolderStore, S3Store, type ObjectStore } from "../../server/objectStore/store";
import { age, daily, lifecycle, plain, report, type Copy } from "./daily";
import { lockFrom, newPair, openerFrom, openWith } from "./envelope";

const need = (n: string) => { const v = process.env[n]; if (!v) throw new Error(`${n} is missing`); return v; };
export function storeFrom(): ObjectStore {
  if (need("BACKUP_STORE") === "folder") return new FolderStore(need("BACKUP_DIR"));
  return new S3Store({ endpoint: need("BACKUP_ENDPOINT"), region: process.env.BACKUP_REGION ?? "auto", bucket: need("BACKUP_BUCKET"), credentials: { keyId: need("BACKUP_KEY_ID"), secret: need("BACKUP_SECRET") }, timeoutMs: 120_000 });
}
/** A copy of one single moment, counted in that same moment. The login goes to pg_dump by its environment, never on the command line. */
export async function take(url: string): Promise<Copy> {
  const u = new URL(url), c = new Client({ connectionString: url, connectionTimeoutMillis: 20_000, statement_timeout: 60_000 }); await c.connect();
  try {
    await c.query("begin transaction isolation level repeatable read read only"); const { s, now } = (await c.query("select pg_export_snapshot() s, now() now")).rows[0];
    const names = (await c.query("select format('%I.%I', schemaname, tablename) t from pg_tables where schemaname='public'")).rows.map((r) => r.t as string); let rows = 0;
    for (const t of names) rows += Number((await c.query(`select count(*) n from ${t}`)).rows[0].n);
    const dump = await new Promise<Buffer>((done, fail) => {
      const p = spawn(process.env.PG_DUMP ?? "pg_dump", ["-Fc", "-n", "public", "--no-owner", "--no-acl", `--snapshot=${s}`], { windowsHide: true, stdio: ["ignore", "pipe", "pipe"], timeout: 600_000, env: { PATH: process.env.PATH, SYSTEMROOT: process.env.SYSTEMROOT, PGHOST: u.hostname, PGPORT: u.port || "5432", PGUSER: decodeURIComponent(u.username), PGPASSWORD: decodeURIComponent(u.password), PGDATABASE: u.pathname.slice(1), PGSSLMODE: u.searchParams.get("sslmode") ?? "prefer" } });
      const out: Buffer[] = []; let said = ""; p.stdout.on("data", (b) => out.push(b)); p.stderr.on("data", (b) => (said += b)); p.on("error", fail); p.on("close", (code) => (code === 0 ? done(Buffer.concat(out)) : fail(new Error(`pg_dump ended with ${code}: ${said}`))));
    });
    return { dump, takenAt: new Date(now), tables: names.length, rows };
  } finally { await c.query("rollback").catch(() => {}); await c.end(); }
}
async function main() {
  const [, , what, ...a] = process.argv;
  if (what === "pair") { console.log(await newPair(a[0])); console.error("The private half is in the file you named. Put a second copy of it somewhere that is not this computer, now."); }
  else if (what === "open") { const { label, dump } = openWith(await openerFrom(a[1]), await readFile(a[0])); await writeFile(a[2], dump, { flag: "wx", mode: 0o600 }); console.log(label); }
  else if (what === "rules") console.log(JSON.stringify(lifecycle(process.env), null, 1));
  else if (what === "age") { const r = await age(storeFrom(), Date.now()); console.log(r.words); if (!r.ok) process.exitCode = 1; }
  else if (what === "daily") {
    const o = await daily({ take: () => take(need("BACKUP_DATABASE_URL")), store: storeFrom(), lock: lockFrom(need("BACKUP_PUBLIC_KEY")), app: process.env.APP_SHA ?? "unknown", least: { tables: 20 } });
    const told = await report(o, { alert: process.env.BACKUP_ALERT_URL, beat: process.env.BACKUP_BEAT_URL }); console.log(o.words, told ? "Reported." : "Nobody was told."); if (!o.ok) process.exitCode = 1;
  } else { console.log("pair | daily | age | rules | open"); process.exitCode = 2; }
}
if (/(^|[\\/])run\.(ts|cjs)$/.test(process.argv[1] ?? "")) main().catch((e) => { console.error(`FAILED: ${plain(e)}`); process.exitCode = 1; });
