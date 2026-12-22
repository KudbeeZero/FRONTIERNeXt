#!/usr/bin/env node
/**
 * wait-for-op: the only way a Frontier session waits on a background operation.
 *
 * One operation gets one waiter. The key is `<op>-<id>`: the operation name plus its run ID or
 * commit SHA. A second waiter for the same key exits at once with DUPLICATE, so it cannot be started
 * by mistake.
 *
 * The lock is created atomically: the full JSON is written to a private temp file and hard-linked
 * into place, so no waiter can ever see a half-written lock. A lock is stale, and replaced, when its
 * process is dead or it is older than its own maximum age (which also covers a reused process ID).
 *
 * Use it as the body of every Monitor command:
 *   node .claude/skills/frontier-director/wait-for-op.mjs --op build --id <sha-or-runid> \
 *        --file <output file> --until "^BUILD_EXIT=" [--timeout-s 1500] [--window 5] [--tail 6]
 *
 * --until is tested only against the last --window non-empty lines (default 5), so an earlier line
 * that happens to contain "FAILED" cannot end the wait early. End the output with a sentinel line.
 *
 * The output file must be created (truncated) by the run itself, for example with a `> file` redirect at
 * launch, so an earlier run's sentinel cannot satisfy this wait.
 *
 * Exit codes: 0 matched, 2 timed out, 3 DUPLICATE (reuse the existing monitor), 4 bad arguments,
 * 130 the waiter's parent process ended (it prints PARENT_EXITED; the operation is not reported done),
 * 5 an unexpected error (for example a file system that refuses hard links); it prints WAITER_ERROR.
 * Self-test: node wait-for-op.mjs --self-test
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const LOCK_DIR = path.join(os.tmpdir(), "frontier-monitor-locks");

export function keyFor(op, id) {
  const clean = (s) => String(s).replace(/[^A-Za-z0-9._-]+/g, "_");
  return `${clean(op)}-${clean(id)}`;
}

export function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === "EPERM";
  }
}

/** True when the last `window` non-empty lines of `text` match `re`. */
export function sentinelMatches(text, re, window = 5) {
  const lines = text.replace(/\r/g, "").split("\n").filter((l) => l.trim());
  return lines.slice(-window).some((l) => re.test(l));
}

/**
 * Take the lock for `key`. Returns { ok: true, file } or { ok: false, holder, file }.
 * `maxAgeMs` bounds how long a lock can be trusted, whatever its process ID now belongs to.
 */
export function acquire(key, { dir = LOCK_DIR, pid = process.pid, now = Date.now(), alive = pidAlive, maxAgeMs = 60 * 60 * 1000 } = {}) {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${key}.json`);
  const guard = `${file}.takeover`;
  const tmp = path.join(dir, `${key}.${pid}.${now}.${Math.random().toString(36).slice(2)}.tmp`);
  fs.writeFileSync(tmp, JSON.stringify({ pid, startedAt: now, maxAgeMs }));
  const isHeld = (holder) => !!holder && now - holder.startedAt < (holder.maxAgeMs ?? maxAgeMs) && alive(holder.pid);
  const readHolder = () => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return null; } };
  try {
    for (let attempt = 0; attempt < 60; attempt++) {
      try {
        fs.linkSync(tmp, file); // atomic: fails with EEXIST if a lock exists, never exposes a partial file
        return { ok: true, file };
      } catch (e) {
        if (e.code !== "EEXIST") throw e;
      }
      const holder = readHolder();
      if (isHeld(holder)) return { ok: false, holder, file };
      // The lock looks stale. Only the waiter that holds the takeover guard may replace it, and it
      // re-reads the lock under the guard, so a fresh lock taken in the meantime is never deleted.
      try {
        fs.linkSync(tmp, guard);
      } catch (e) {
        if (e.code !== "EEXIST") throw e;
        // Reclaim a guard only if the waiter that made it is dead, and only if it is still that guard.
        try {
          const g = JSON.parse(fs.readFileSync(guard, "utf8"));
          if (!alive(g.pid)) {
            const again = JSON.parse(fs.readFileSync(guard, "utf8"));
            if (again.pid === g.pid && again.startedAt === g.startedAt) fs.unlinkSync(guard);
          }
        } catch { /* gone or being written: retry */ }
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20); // another waiter is taking over: back off
        continue;
      }
      try {
        const current = readHolder();
        if (isHeld(current)) return { ok: false, holder: current, file };
        try { fs.unlinkSync(file); } catch { /* already gone */ }
        try {
          fs.linkSync(tmp, file);
          return { ok: true, file };
        } catch (e) {
          if (e.code !== "EEXIST") throw e;
        }
      } finally {
        // Release the guard only if it is still ours (it is a hard link of our own temp file).
        try {
          const g = JSON.parse(fs.readFileSync(guard, "utf8"));
          if (g.pid === pid && g.startedAt === now) fs.unlinkSync(guard);
        } catch { /* already gone */ }
      }
    }
    return { ok: false, holder: readHolder(), file };
  } finally {
    try { fs.unlinkSync(tmp); } catch { /* already gone */ }
  }
}

export function release(file, pid = process.pid) {
  try {
    const holder = JSON.parse(fs.readFileSync(file, "utf8"));
    if (holder.pid === pid) fs.unlinkSync(file);
  } catch { /* already gone */ }
}

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith("--")) {
      const k = argv[i].slice(2);
      const v = argv[i + 1] !== undefined && !argv[i + 1].startsWith("--") ? argv[++i] : true;
      out[k] = v;
    }
  }
  return out;
}

function positive(value, fallback, name) {
  if (value === undefined) return fallback;
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) {
    console.error(`bad ${name}: ${value}`);
    process.exit(4);
  }
  return n;
}

async function selfTest() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wfo-test-"));
  const results = [];
  const check = (name, cond) => { results.push([name, !!cond]); };
  const key = keyFor("ci", "abc123");
  const first = acquire(key, { dir, pid: process.pid });
  check("first waiter acquires", first.ok);
  const second = acquire(key, { dir, pid: 999999, alive: (p) => p === process.pid });
  check("second waiter for the same operation is refused", !second.ok && second.holder.pid === process.pid);
  check("a different commit gets its own waiter", acquire(keyFor("ci", "def456"), { dir, pid: 999999 }).ok);
  release(first.file, process.pid);
  check("release frees the key", acquire(key, { dir, pid: 4242, alive: () => false }).ok);
  check("a lock held by a dead process is replaced", acquire(key, { dir, pid: 5151, alive: () => false }).ok);
  // A reused process ID: the PID is alive but the lock is older than its maximum age.
  const old = acquire(keyFor("ci", "old"), { dir, pid: 7001, now: 1_000, maxAgeMs: 5_000 });
  check("a lock older than its maximum age is replaced even if its PID is alive",
    old.ok && acquire(keyFor("ci", "old"), { dir, pid: 7002, now: 10_000, alive: () => true }).ok);
  check("an unreadable lock file is replaced", (() => {
    fs.writeFileSync(path.join(dir, `${keyFor("ci", "bad")}.json`), "{not json");
    return acquire(keyFor("ci", "bad"), { dir, pid: 7003 }).ok;
  })());
  check("keys are filesystem-safe", keyFor("a b/c", "x:y") === "a_b_c-x_y");
  // The sentinel is read from the tail only: an earlier FAILED must not end the wait.
  const re = /FAILED|^BUILD_EXIT=/;
  const log = "test FAILED_LOGIN retried\n" + Array.from({ length: 12 }, (_, i) => `line ${i}`).join("\n");
  check("an old FAILED line does not match", !sentinelMatches(log, re, 5));
  check("the sentinel at the end matches", sentinelMatches(log + "\nBUILD_EXIT=0\n", re, 5));

  // Six waiters started at the same instant: exactly one holds the key.
  const self = fileURLToPath(import.meta.url);
  const file = path.join(dir, "race.txt");
  fs.writeFileSync(file, "working\n");
  const lockDir = dir; // children use the default LOCK_DIR; use a unique op so nothing else collides
  const op = `race${process.pid}`;
  const run = () => new Promise((resolve) => {
    const p = spawn(process.execPath, [self, "--op", op, "--id", "x", "--file", file, "--until", "^DONE$", "--timeout-s", "20"]);
    let out = "";
    p.stdout.on("data", (d) => (out += d));
    p.on("exit", (code) => resolve({ code, out }));
  });
  const children = Array.from({ length: 6 }, run);
  await new Promise((r) => setTimeout(r, 3500));
  fs.appendFileSync(file, "DONE\n");
  const outcomes = await Promise.all(children);
  const winners = outcomes.filter((o) => o.code === 0).length;
  const duplicates = outcomes.filter((o) => o.code === 3).length;
  check(`six simultaneous waiters: exactly one wins (won=${winners}, duplicate=${duplicates})`, winners === 1 && duplicates === 5);
  void lockDir;

  // Six waiters against a stale lock left by a crashed waiter: still exactly one wins.
  const staleOp = `stale${process.pid}`;
  fs.mkdirSync(LOCK_DIR, { recursive: true });
  fs.writeFileSync(path.join(LOCK_DIR, `${keyFor(staleOp, "x")}.json`), JSON.stringify({ pid: 999999, startedAt: Date.now() - 1000, maxAgeMs: 3_600_000 }));
  const file2 = path.join(dir, "stale-race.txt");
  fs.writeFileSync(file2, "working\n");
  const runStale = () => new Promise((resolve) => {
    const p = spawn(process.execPath, [self, "--op", staleOp, "--id", "x", "--file", file2, "--until", "^DONE$", "--timeout-s", "20"]);
    p.stdout.on("data", () => {});
    p.on("exit", (code) => resolve(code));
  });
  const staleChildren = Array.from({ length: 6 }, runStale);
  await new Promise((r) => setTimeout(r, 3500));
  fs.appendFileSync(file2, "DONE\n");
  const staleCodes = await Promise.all(staleChildren);
  const staleWinners = staleCodes.filter((c) => c === 0).length;
  check(`six waiters racing a stale lock: exactly one wins (won=${staleWinners}, duplicate=${staleCodes.filter((c) => c === 3).length})`,
    staleWinners === 1 && staleCodes.filter((c) => c === 3).length === 5);

  let failed = 0;
  for (const [name, ok] of results) { console.log((ok ? "PASS " : "FAIL ") + name); if (!ok) failed++; }
  fs.rmSync(dir, { recursive: true, force: true });
  process.exit(failed ? 1 : 0);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args["self-test"]) return selfTest();
  if (!args.op || !args.id || !args.file || !args.until || args.op === true || args.id === true || args.file === true || args.until === true) {
    console.error("usage: wait-for-op.mjs --op <name> --id <run-id|sha> --file <output> --until <regex> [--timeout-s N] [--window N] [--tail N]");
    process.exit(4);
  }
  const timeoutS = positive(args["timeout-s"], 1500, "--timeout-s");
  const window = positive(args.window, 5, "--window");
  const tail = positive(args.tail, 6, "--tail");
  let done;
  try { done = new RegExp(String(args.until)); } catch { console.error(`bad --until pattern: ${args.until}`); process.exit(4); }

  const key = keyFor(args.op, args.id);
  const lock = acquire(key, { maxAgeMs: (timeoutS + 120) * 1000 });
  if (!lock.ok) {
    const since = lock.holder ? new Date(lock.holder.startedAt).toISOString() : "unknown time";
    console.log(`DUPLICATE: ${key} is already watched (waiter pid ${lock.holder?.pid ?? "?"} since ${since}). Reuse that monitor; do not start another.`);
    process.exit(3);
  }
  const cleanup = () => release(lock.file);
  for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(sig, () => { cleanup(); process.exit(130); });
  process.on("exit", cleanup);

  const deadline = Date.now() + timeoutS * 1000;
  const parent = process.ppid;
  while (Date.now() < deadline) {
    if (!pidAlive(parent)) {
      console.log(`PARENT_EXITED: the waiter for ${key} left because its parent process ended. The operation was not reported done.`);
      process.exit(130); // the monitor was stopped: release the lock and leave
    }
    let text = "";
    try { text = fs.readFileSync(args.file, "utf8"); } catch { /* not written yet */ }
    if (sentinelMatches(text, done, window)) {
      const lines = text.replace(/\r/g, "").split("\n").filter((l) => l.trim());
      console.log(lines.slice(-tail).map((l) => l.slice(0, 400)).join("\n"));
      process.exit(0);
    }
    await new Promise((r) => setTimeout(r, 3000));
  }
  console.log(`TIMEOUT: ${key} did not match /${args.until}/ in ${timeoutS}s`);
  process.exit(2);
}

if (process.argv[1] && path.basename(process.argv[1]) === "wait-for-op.mjs") {
  main().catch((e) => {
    console.log(`WAITER_ERROR: ${e && e.message ? e.message : e}`);
    process.exit(5);
  });
}
