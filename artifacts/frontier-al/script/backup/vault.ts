/**
 * Keeps database copies safe on a disk or in storage nobody has to trust: sealed with a key, checked before use, thinned by a fixed plan.
 * It works on files only. It cannot reach a database, uploads nothing and starts nothing by itself.
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { chmod, mkdir, open, readdir, readFile, rename, stat, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

const MAGIC = Buffer.from("FRBK1\n");
export interface Label { /** When the copy was taken. */ takenAt: string; /** The game version it belongs to. */ app: string; tables: number; rows: number; /** SHA-256 and size of the copy before sealing. */ sha256: string; bytes: number }
const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
const nameOf = (takenAt: string) => `frontier-${new Date(takenAt).toISOString().replace(/[-:]/g, "").slice(0, 15)}Z.frbk`;
export const timeOf = (file: string): number | null => { const m = /^frontier-(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z\.frbk$/.exec(file); return m && Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]); };

/** A new key in a file only its owner may read. Never overwrites one: the old copies would be lost. */
export async function newKey(file: string): Promise<void> { const h = await open(file, "wx", 0o600); try { await h.writeFile(randomBytes(32).toString("base64") + "\n"); } finally { await h.close(); } }
export async function readKey(file: string): Promise<Buffer> { const k = Buffer.from((await readFile(file, "utf8")).trim(), "base64"); if (k.length !== 32) throw new Error("the key file does not hold a 32-byte key"); return k; }

/** Seals a copy: the label can be read by nobody without the key, and no byte can be changed unnoticed. Written beside its final name first, then moved. */
export async function seal(dump: Buffer, about: Omit<Label, "sha256" | "bytes">, key: Buffer, dir: string): Promise<string> {
  if (dump.subarray(0, 5).toString("latin1") !== "PGDMP") throw new Error("this is not a PostgreSQL copy in custom format");
  if (!Number.isFinite(Date.parse(about.takenAt))) throw new Error("no valid time");
  const label = Buffer.from(JSON.stringify({ ...about, sha256: sha(dump), bytes: dump.length } satisfies Label)), size = Buffer.alloc(4), iv = randomBytes(12), c = createCipheriv("aes-256-gcm", key, iv);
  size.writeUInt32BE(label.length); c.setAAD(MAGIC);
  const body = Buffer.concat([c.update(Buffer.concat([size, label, dump])), c.final()]), to = path.join(dir, nameOf(about.takenAt)), part = `${to}.part`;
  await mkdir(dir, { recursive: true });
  if (await stat(to).catch(() => null)) throw new Error(`there is already a copy of this moment: ${path.basename(to)}`);
  await writeFile(part, Buffer.concat([MAGIC, iv, c.getAuthTag(), body]), { mode: 0o600 }); await rename(part, to); await chmod(to, 0o400);
  await unseal(await readFile(to), key); // what was written can be read back
  return to;
}
export async function unseal(file: Buffer, key: Buffer): Promise<{ label: Label; dump: Buffer }> {
  if (file.length < 42 || !timingSafeEqual(file.subarray(0, 6), MAGIC)) throw new Error("not a sealed copy");
  const d = createDecipheriv("aes-256-gcm", key, file.subarray(6, 18)); d.setAAD(MAGIC); d.setAuthTag(file.subarray(18, 34));
  let open: Buffer; try { open = Buffer.concat([d.update(file.subarray(34)), d.final()]); } catch { throw new Error("wrong key, or the file was damaged or changed"); }
  const n = open.readUInt32BE(0), label = JSON.parse(open.subarray(4, 4 + n).toString("utf8")) as Label, dump = open.subarray(4 + n);
  if (sha(dump) !== label.sha256 || dump.length !== label.bytes) throw new Error("the copy inside does not match its label");
  return { label, dump };
}

export const PLAN = { daily: 30, weekly: 12, monthly: 12 };
/** Which copies stay: the newest of each of the last 30 days, 12 weeks and 12 months that have one. The newest copy always stays. Pure. */
export function keep(files: string[], plan = PLAN): Set<string> {
  const all = files.map((f) => ({ f, t: timeOf(f) })).filter((x): x is { f: string; t: number } => x.t !== null).sort((a, b) => b.t - a.t), stay = new Set<string>(all[0] ? [all[0].f] : []);
  const day = (t: number) => Math.floor(t / 86_400_000), week = (t: number) => Math.floor((day(t) + 3) / 7), month = (t: number) => { const d = new Date(t); return d.getUTCFullYear() * 12 + d.getUTCMonth(); };
  for (const [n, of] of [[plan.daily, day], [plan.weekly, week], [plan.monthly, month]] as const) { const seen = new Set<number>(); for (const x of all) { if (seen.has(of(x.t))) continue; if (seen.size >= n) break; seen.add(of(x.t)); stay.add(x.f); } }
  return stay;
}
export interface Report { file: string; ok: boolean; label?: Label; fault?: string }
export async function check(dir: string, key: Buffer): Promise<Report[]> {
  const out: Report[] = [];
  for (const file of (await readdir(dir)).filter((f) => timeOf(f) !== null).sort()) try { out.push({ file, ok: true, label: (await unseal(await readFile(path.join(dir, file)), key)).label }); } catch (e) { out.push({ file, ok: false, fault: (e as Error).message }); }
  return out;
}
/** Removes what the plan no longer needs, only when told, only files of this tool, and never when a copy that would stay is damaged. */
export async function thin(dir: string, key: Buffer, really: boolean, plan = PLAN): Promise<{ gone: string[]; stay: string[] }> {
  const all = await check(dir, key), stay = keep(all.map((r) => r.file), plan), bad = all.filter((r) => stay.has(r.file) && !r.ok);
  if (bad.length) throw new Error(`nothing removed: ${bad.map((b) => `${b.file} (${b.fault})`).join(", ")}`);
  const gone = all.filter((r) => !stay.has(r.file)).map((r) => r.file);
  if (really) for (const f of gone) { await chmod(path.join(dir, f), 0o600); await unlink(path.join(dir, f)); }
  return { gone, stay: [...stay].sort() };
}
/** Is the newest copy sound and young enough? */
export function fresh(reports: Report[], now: number, maxHours = 26): string | null {
  const last = [...reports].sort((a, b) => timeOf(b.file)! - timeOf(a.file)!)[0];
  if (!last) return "there is no copy"; if (!last.ok) return `the newest copy is not usable: ${last.fault}`;
  const h = (now - timeOf(last.file)!) / 3_600_000; return h > maxHours ? `the newest copy is ${Math.round(h)} hours old` : null;
}
