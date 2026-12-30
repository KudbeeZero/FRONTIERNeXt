/**
 * One daily copy: take it, seal it, store it, read it back, note it, say so. Everything it touches is handed in, so the same code
 * runs in the tests, in a rehearsal and later, once approved, on a schedule. It never deletes: old copies leave by the storage's own
 * rules (docs/BACKUPS.md), so a stolen job can add files but the plan does not depend on it.
 */
import type { KeyObject } from "node:crypto";
import { sha256Hex } from "../../server/objectStore/sigv4";
import type { ObjectStore } from "../../server/objectStore/store";
import { sealFor } from "./envelope";

export const STATUS = "status/latest.json";
export interface Copy { dump: Buffer; takenAt: Date; tables: number; rows: number }
export interface Status { format: "frontier-backup-status/1"; takenAt: string; object: string; sha256: string; bytes: number }
export interface Outcome { ok: boolean; step: "take" | "check" | "seal" | "store" | "verify" | "note" | "done"; words: string; stored: string[] }
const two = (n: number) => String(n).padStart(2, "0");
/** Year and number of the ISO week, so that the last days of December are counted where they belong. */
export function week(d: Date): string { const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())); t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7)); return `${t.getUTCFullYear()}-W${two(Math.ceil(((+t - Date.UTC(t.getUTCFullYear(), 0, 1)) / 86_400_000 + 1) / 7))}`; }
/** The first copy of a week and of a month is stored a second time, where files are kept longer. */
export const placesFor = (at: Date) => ({ daily: `daily/${at.toISOString().slice(0, 19).replace(/[-:]/g, "")}Z.frbk`, weekly: `weekly/${week(at)}.frbk`, monthly: `monthly/${at.getUTCFullYear()}-${two(at.getUTCMonth() + 1)}.frbk` });
const OPTIONS = { contentType: "application/octet-stream", cacheControl: "private, no-store" };

export async function daily(o: { take: () => Promise<Copy>; store: ObjectStore; lock: KeyObject; app: string; /** Fewer rows than this share of the last copy is suspicious. */ least?: { tables: number } }): Promise<Outcome> {
  const stored: string[] = []; let step: Outcome["step"] = "take";
  try {
    const copy = await o.take();
    step = "check"; if (copy.tables < (o.least?.tables ?? 1) || copy.rows < 1) throw new Error("the copy is empty or incomplete");
    step = "seal"; const sealed = sealFor(o.lock, copy.dump, { takenAt: copy.takenAt.toISOString(), app: o.app, tables: copy.tables, rows: copy.rows }), sum = sha256Hex(sealed), to = placesFor(copy.takenAt);
    for (const key of [to.daily, to.weekly, to.monthly]) {
      step = "store"; if (key !== to.daily && (await o.store.head(key))) continue;
      await o.store.put(key, sealed, OPTIONS);
      step = "verify"; const back = await o.store.get(key, sum); if (!back) throw new Error("the stored copy is not there");
      stored.push(key);
    }
    step = "note"; const status: Status = { format: "frontier-backup-status/1", takenAt: copy.takenAt.toISOString(), object: to.daily, sha256: sum, bytes: sealed.length };
    await o.store.put(STATUS, Buffer.from(JSON.stringify(status)), { contentType: "application/json", cacheControl: "no-store" });
    return { ok: true, step: "done", words: `Copy of ${status.takenAt} stored and read back, ${sealed.length} bytes.`, stored };
  } catch (e) { return { ok: false, step, words: `Backup failed at "${step}": ${plain(e)}`, stored }; }
}
/** What may be told outside: never an address with a login in it, never a key. */
export const plain = (e: unknown) => String(e instanceof Error ? e.message : e).replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, "[address]").replace(/(password|secret|token|key)\s*[=:]\s*\S+/gi, "$1 [hidden]").split("\n")[0].slice(0, 200);

/** Is there a sound, young copy? Read by the monitor; it needs no key and learns nothing of the content. */
export async function age(store: ObjectStore, now: number, maxHours = 26): Promise<{ ok: boolean; hours: number | null; words: string }> {
  const raw = await store.get(STATUS).catch(() => undefined); if (raw === undefined) return { ok: false, hours: null, words: "The backup storage does not answer." };
  let s: Status; try { s = JSON.parse(raw!.toString("utf8")); if (s.format !== "frontier-backup-status/1" || !Number.isFinite(Date.parse(s.takenAt))) throw 0; } catch { return { ok: false, hours: null, words: "No backup has been noted." }; }
  const hours = Math.round(((now - Date.parse(s.takenAt)) / 3_600_000) * 10) / 10;
  if (hours > maxHours) return { ok: false, hours, words: `The newest copy is ${Math.round(hours)} hours old.` };
  if (hours < -1) return { ok: false, hours, words: "The newest copy is dated in the future." };
  const there = await store.head(s.object).catch(() => null);
  return there && there.size === s.bytes ? { ok: true, hours, words: `The newest copy is ${Math.round(hours)} hours old.` } : { ok: false, hours, words: "The newest copy is noted but not there, or not complete." };
}
/** Tells somebody. A failure to tell is never hidden behind a success. `beat` is called only on success, so that silence is an alarm too. */
export async function report(o: Outcome, to: { alert?: string; beat?: string }, send: typeof fetch = fetch): Promise<boolean> {
  const url = o.ok ? to.beat : to.alert; if (!url) return false;
  try { return (await send(url, { method: "POST", headers: { "content-type": "text/plain" }, body: `FRONTIER backup: ${o.words}`, signal: AbortSignal.timeout(10_000), redirect: "error" })).ok; } catch { return false; }
}

/** How long files stay, as rules for the storage itself (S3 lifecycle format). The plan can be changed by settings; never below a week of days. */
export function lifecycle(env: Record<string, string | undefined> = {}) {
  const n = (name: string, normal: number, least: number) => { const v = env[name] === undefined ? normal : Number(env[name]); if (!Number.isInteger(v) || v < least) throw new Error(`${name} must be a whole number of at least ${least}`); return v; };
  const days = { daily: n("BACKUP_KEEP_DAYS", 30, 7), weekly: n("BACKUP_KEEP_WEEKS", 12, 4) * 7, monthly: n("BACKUP_KEEP_MONTHS", 12, 3) * 31 };
  return { Rules: Object.entries(days).map(([name, Days]) => ({ ID: `frontier-${name}`, Status: "Enabled", Filter: { Prefix: `${name}/` }, Expiration: { Days } })) };
}
