#!/usr/bin/env node
/**
 * wait-for-op: the only way a Frontier session waits on a background operation.
 *
 * One operation gets one waiter. The key is `<op>-<id>`: the operation name plus its run ID or
 * commit SHA. A second waiter for the same key exits at once with DUPLICATE, so it cannot be started
 * by mistake. The lock belongs to a live process: a waiter that died (monitor stopped, parent gone)
 * leaves a stale lock that the next waiter replaces.
 *
 * Use it as the body of every Monitor command:
 *   node .claude/skills/frontier-director/wait-for-op.mjs --op build --id <sha-or-runid> \
 *        --file <output file> --until "BUILD_EXIT=|FAILED" [--timeout-s 1500] [--tail 6]
 *
 * Exit codes: 0 matched, 2 timed out, 3 DUPLICATE (reuse the existing monitor), 4 bad arguments.
 * Self-test: node wait-for-op.mjs --self-test
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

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

/** Take the lock for `key`. Returns { ok: true } or { ok: false, holder }. */
export function acquire(key, { dir = LOCK_DIR, pid = process.pid, now = Date.now(), alive = pidAlive } = {}) {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${key}.json`);
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      fs.writeFileSync(file, JSON.stringify({ pid, startedAt: now }), { flag: "wx" });
      return { ok: true, file };
    } catch (e) {
      if (e.code !== "EEXIST") throw e;
      let holder = null;
      try { holder = JSON.parse(fs.readFileSync(file, "utf8")); } catch { /* unreadable lock counts as stale */ }
      if (holder && alive(holder.pid)) return { ok: false, holder, file };
      try { fs.unlinkSync(file); } catch { /* another waiter replaced it first; retry */ }
    }
  }
  return { ok: false, holder: null, file };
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

function selfTest() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wfo-test-"));
  const results = [];
  const check = (name, cond) => { results.push([name, !!cond]); };
  const key = keyFor("ci", "abc123");
  const first = acquire(key, { dir, pid: process.pid });
  check("first waiter acquires", first.ok);
  const second = acquire(key, { dir, pid: 999999, alive: (p) => p === process.pid });
  check("second waiter for the same operation is refused", !second.ok && second.holder.pid === process.pid);
  const other = acquire(keyFor("ci", "def456"), { dir, pid: 999999 });
  check("a different commit gets its own waiter", other.ok);
  release(first.file, process.pid);
  check("release frees the key", acquire(key, { dir, pid: 4242, alive: () => false }).ok);
  const stale = acquire(key, { dir, pid: 5151, alive: () => false });
  check("a lock held by a dead process is replaced", stale.ok);
  check("keys are filesystem-safe", keyFor("a b/c", "x:y") === "a_b_c-x_y");
  let failed = 0;
  for (const [name, ok] of results) { console.log((ok ? "PASS " : "FAIL ") + name); if (!ok) failed++; }
  fs.rmSync(dir, { recursive: true, force: true });
  process.exit(failed ? 1 : 0);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args["self-test"]) return selfTest();
  if (!args.op || !args.id || !args.file || !args.until) {
    console.error("usage: wait-for-op.mjs --op <name> --id <run-id|sha> --file <output> --until <regex> [--timeout-s N] [--tail N]");
    process.exit(4);
  }
  const key = keyFor(args.op, args.id);
  const lock = acquire(key);
  if (!lock.ok) {
    const since = lock.holder ? new Date(lock.holder.startedAt).toISOString() : "unknown time";
    console.log(`DUPLICATE: ${key} is already watched (waiter pid ${lock.holder?.pid ?? "?"} since ${since}). Reuse that monitor; do not start another.`);
    process.exit(3);
  }
  const cleanup = () => release(lock.file);
  for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(sig, () => { cleanup(); process.exit(130); });
  process.on("exit", cleanup);

  const done = new RegExp(String(args.until));
  const deadline = Date.now() + Number(args["timeout-s"] || 1500) * 1000;
  const tail = Number(args.tail || 6);
  const parent = process.ppid;
  while (Date.now() < deadline) {
    if (!pidAlive(parent)) process.exit(130); // the monitor was stopped: release the lock and leave
    let text = "";
    try { text = fs.readFileSync(args.file, "utf8"); } catch { /* not written yet */ }
    if (done.test(text)) {
      const lines = text.replace(/\r/g, "").split("\n").filter((l) => l.trim());
      console.log(lines.slice(-tail).map((l) => l.slice(0, 400)).join("\n"));
      process.exit(0);
    }
    await new Promise((r) => setTimeout(r, 3000));
  }
  console.log(`TIMEOUT: ${key} did not match /${args.until}/ in ${args["timeout-s"] || 1500}s`);
  process.exit(2);
}

if (import.meta.url === `file://${process.argv[1].replace(/\\/g, "/").replace(/^([A-Za-z]):/, "/$1:")}` || process.argv[1]?.endsWith("wait-for-op.mjs")) {
  main();
}
