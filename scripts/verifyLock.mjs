/**
 * One full verification at a time on this machine.
 *
 * Several agents work in separate clones on one computer. When two or three `verify:full` runs
 * overlapped (2026-12-24/25), tests that pass alone timed out at their limits (dbHalt, client-port,
 * asset-lookup, browserSafeShared) and every run failed. `verify:full` and `verify:release` take this
 * lock before their first step and wait while another live run holds it. `verify:quick` and
 * `verify:status` do not take it.
 *
 * The lock is ~/.frontier/verify.lock, created with O_EXCL. A holder whose process has exited,
 * or that is older than MAX_AGE_MS (a reused PID), is stale and is taken over.
 */
import { closeSync, mkdirSync, openSync, readFileSync, statSync, unlinkSync, writeSync } from "node:fs";
import os from "node:os";
import path from "node:path";

export const MAX_AGE_MS = 2 * 60 * 60 * 1000;
const UNREADABLE_GRACE_MS = 60 * 1000;

// In the home directory, not os.tmpdir(): agents' shells can set TEMP differently, and a lock only
// works if every clone on the machine finds the same file.
export const lockPath = (dir = path.join(os.homedir(), ".frontier")) => path.join(dir, "verify.lock");

export function isAlive(pid) {
  try { process.kill(pid, 0); return true; } catch (err) { return err.code === "EPERM"; }
}

function readHolder(file) {
  try { return JSON.parse(readFileSync(file, "utf8")); } catch { return null; }
}

/**
 * Try once. Returns { ok: true } when this caller now holds the lock, or { ok: false, holder } when a
 * live run holds it (holder is null if the file could not be read yet).
 */
export function tryAcquire(file, me, { alive = isAlive, now = Date.now() } = {}) {
  mkdirSync(path.dirname(file), { recursive: true });
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = openSync(file, "wx");
      // Dated from now, when the lock is taken, not from when the caller began waiting: the age check
      // below would otherwise treat a run that waited long as stale while it is still running.
      try { writeSync(fd, JSON.stringify({ ...me, startedAt: new Date(now).toISOString() })); } finally { closeSync(fd); }
      return { ok: true };
    } catch (err) {
      if (err.code !== "EEXIST") throw err;
    }
    const holder = readHolder(file);
    let stale;
    if (holder) {
      const age = now - Date.parse(holder.startedAt ?? "");
      stale = !alive(holder.pid) || !(age < MAX_AGE_MS);
    } else {
      // Being written right now, or garbage left by a crash: wait a little before treating it as stale.
      let mtime = now;
      try { mtime = statSync(file).mtimeMs; } catch { continue; }
      stale = now - mtime > UNREADABLE_GRACE_MS;
    }
    if (!stale) return { ok: false, holder };
    try { unlinkSync(file); } catch (err) { if (err.code !== "ENOENT") throw err; }
  }
  return { ok: false, holder: readHolder(file) };
}

/** Remove the lock only if this process holds it. */
export function release(file, pid = process.pid) {
  const holder = readHolder(file);
  if (holder?.pid !== pid) return false;
  try { unlinkSync(file); return true; } catch { return false; }
}
