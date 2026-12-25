/**
 * scripts/verifyLock.mjs: one verify:full at a time on this machine. Overlapping runs made tests that
 * pass alone time out (2026-12-24/25). These tests use a private temp directory, never the real lock.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync, writeFileSync, existsSync, readFileSync, utimesSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { lockPath, tryAcquire, release, MAX_AGE_MS } from "../../../../scripts/verifyLock.mjs";

const NOW = Date.parse("2026-12-25T01:00:00Z");
const me = (pid: number, startedAt = new Date(NOW).toISOString()) => ({ pid, root: `clone-${pid}`, mode: "full", startedAt });
const alive = (pids: number[]) => (pid: number) => pids.includes(pid);

describe("verify machine lock", () => {
  let dir: string;
  let file: string;
  beforeEach(() => { dir = mkdtempSync(path.join(os.tmpdir(), "verify-lock-spec-")); file = lockPath(dir); });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("lets the first run in and makes a second live run wait, naming who holds it", () => {
    expect(tryAcquire(file, me(100), { alive: alive([100, 200]), now: NOW })).toEqual({ ok: true });
    const second = tryAcquire(file, me(200), { alive: alive([100, 200]), now: NOW });
    expect(second.ok).toBe(false);
    expect(second.holder).toMatchObject({ pid: 100, root: "clone-100", mode: "full" });
  });

  it("takes over from a run whose process has exited (killed or crashed)", () => {
    tryAcquire(file, me(100), { alive: alive([100]), now: NOW });
    expect(tryAcquire(file, me(200), { alive: alive([200]), now: NOW })).toEqual({ ok: true });
    expect(JSON.parse(readFileSync(file, "utf8")).pid).toBe(200);
  });

  it("takes over from a holder older than the maximum age (a reused PID looks alive)", () => {
    tryAcquire(file, me(100), { alive: alive([100]), now: NOW - MAX_AGE_MS - 1 });
    expect(tryAcquire(file, me(200), { alive: alive([100, 200]), now: NOW })).toEqual({ ok: true });
  });

  it("waits on a lock file that cannot be read yet, but not forever", () => {
    writeFileSync(file, "");
    expect(tryAcquire(file, me(200), { alive: alive([200]), now: Date.now() }).ok).toBe(false);
    const old = (Date.now() - 5 * 60 * 1000) / 1000;
    utimesSync(file, old, old);
    expect(tryAcquire(file, me(200), { alive: alive([200]), now: Date.now() })).toEqual({ ok: true });
  });

  it("dates the lock from when it was taken, so a long wait does not make a running holder stale", () => {
    // Run 200 began waiting more than MAX_AGE_MS ago and takes the lock only now.
    const waitedLong = me(200, new Date(NOW - MAX_AGE_MS - 1).toISOString());
    expect(tryAcquire(file, waitedLong, { alive: alive([200]), now: NOW })).toEqual({ ok: true });
    expect(JSON.parse(readFileSync(file, "utf8")).startedAt).toBe(new Date(NOW).toISOString());
    // A third run a second later must wait, not take over the live run.
    const third = tryAcquire(file, me(300), { alive: alive([200, 300]), now: NOW + 1000 });
    expect(third.ok).toBe(false);
    expect(third.holder).toMatchObject({ pid: 200 });
  });

  it("releases only its own lock", () => {
    tryAcquire(file, me(100), { alive: alive([100]), now: NOW });
    expect(release(file, 200)).toBe(false);
    expect(existsSync(file)).toBe(true);
    expect(release(file, 100)).toBe(true);
    expect(existsSync(file)).toBe(false);
  });
});
