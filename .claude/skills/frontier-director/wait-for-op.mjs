#!/usr/bin/env node
/**
 * wait-for-op: the only way a Frontier session waits on a background operation.
 *
 * One operation (`--op` plus `--id`, a run ID or commit SHA) gets one active waiter. A second waiter
 * exits at once with DUPLICATE, so it cannot be started by mistake.
 *
 * Ownership, and why it is exclusive:
 * - Each waiter claims a numbered ticket in the operation's folder with mkdir (atomic: it succeeds or
 *   fails). Tickets are never deleted, so the set of tickets is always 0..N and every claim takes the
 *   smallest free number: claim order equals number order.
 * - A ticket's state is decided from files inside it: owner.json (pid, start, maximum age) and, once
 *   any waiter has judged it finished, a tombstone. A tombstone is permanent, so a reused PID cannot
 *   bring a dead ticket back.
 * - The owner is the lowest ticket that is live. A lower ticket that is dead, expired or released gets
 *   a tombstone. A lower ticket whose owner.json is not written yet is ambiguous: the waiter waits
 *   until it resolves rather than guessing.
 * - The owner re-checks on every poll and before it reports: if its ticket has a tombstone or it is
 *   within OWNER_MARGIN_MS of its maximum age, it stands down with OWNERSHIP_LOST and reports nothing.
 *   So an owner that was paused past its expiry cannot resume as an active owner.
 * - Liveness needs both a live PID and a fresh heartbeat (the owner touches it every poll), so a
 *   hard-killed waiter whose PID was reused stops counting after HEARTBEAT_STALE_MS. A silent owner
 *   that no successor has replaced keeps watching when it wakes.
 * - Every wait says which output counts: --since <epoch ms> captured just before launching the run
 *   (output last written at or after it, less MTIME_TOLERANCE_MS for coarse timestamps), or
 *   --accept-existing (any output). The run must truncate its file at launch (a `>` redirect), so an
 *   earlier run's sentinel is never in it.
 * - A sentinel such as BUILD_EXIT=<n> with a non-zero n exits 10 (OPERATION_FAILED) after printing.
 * - Nothing here signals or kills any process. It only reads and writes its own lock folder
 *   (override with FRONTIER_MONITOR_LOCK_DIR). Lock folders are never deleted automatically; the
 *   folder is safe to delete by hand when no waiter is running.
 *
 * Use it as the body of every Monitor command:
 *   node .claude/skills/frontier-director/wait-for-op.mjs --op build --id <sha-or-runid> \
 *        --file <output file> --until "^BUILD_EXIT=" --since <epoch ms> [--timeout-s 1500] [--window 5] [--tail 6]
 *
 * The run must create (truncate) its output file itself, for example with a `> file` redirect at
 * launch. --until is tested only against the last --window non-empty lines (default 5).
 *
 * Flags: --accept-existing reads output written before the waiter started.
 * Exit codes: 0 matched, 2 timed out, 3 DUPLICATE (reuse the existing monitor), 4 bad arguments,
 * 5 WAITER_ERROR, 6 OWNERSHIP_LOST (expired or superseded; nothing reported), 130 PARENT_EXITED,
 * 143 SIGNALLED (the waiter was stopped), 10 OPERATION_FAILED (the sentinel reported a non-zero exit).
 * Self-test: node wait-for-op.mjs --self-test
 */
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const LOCK_DIR = process.env.FRONTIER_MONITOR_LOCK_DIR || path.join(os.tmpdir(), "frontier-monitor-locks-v2");
/** An owner refreshes its heartbeat every poll; a ticket whose heartbeat is older than this is dead,
 * even if its PID now belongs to another process (a hard-killed waiter whose PID was reused). */
export const HEARTBEAT_STALE_MS = 60_000;

/** A ticket with no owner.json counts as still being written for this long after creation. */
export const UNWRITTEN_GRACE_MS = 10_000;
/** An owner stands down this long before its maximum age, so it never overlaps a successor. */
export const OWNER_MARGIN_MS = 30_000;

/** Stable, collision-free key: a readable prefix plus a hash of the exact op and id. */
export function keyFor(op, id) {
  const readable = `${op}-${id}`.replace(/[^A-Za-z0-9._-]+/g, "_").slice(0, 60);
  const hash = createHash("sha256").update(JSON.stringify([String(op), String(id)])).digest("hex").slice(0, 16);
  return `${readable}.${hash}`;
}

export function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0); // signal 0: an existence check only, it never terminates anything
    return true;
  } catch (e) {
    return e.code === "EPERM";
  }
}

/**
 * The exit code a sentinel line reports, or null if it is not an exit sentinel. NAME_EXIT=<n> gives n.
 * PowerShell's $? writes True or False: True is 0, False is 1. Any other value counts as a failure (1),
 * so an unreadable result is never reported as success.
 */
export function exitCodeOf(line) {
  const m = /_EXIT=(\S*)/.exec(line);
  if (!m) return null;
  if (/^-?[0-9]+$/.test(m[1])) return Number(m[1]);
  if (/^true$/i.test(m[1])) return 0;
  return 1;
}

/** Read an output file as text: UTF-16 (with a BOM) is decoded and a UTF-8 BOM is dropped. */
export function readOutput(file) {
  const buf = fs.readFileSync(file);
  let text;
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) text = buf.subarray(2).toString("utf16le");
  else if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) text = Buffer.from(buf.subarray(2)).swap16().toString("utf16le");
  else text = buf.toString("utf8");
  return text.split(String.fromCharCode(0xfeff)).join("");
}

/** True when the last `window` non-empty lines of `text` match `re`. */
export function sentinelMatches(text, re, window = 5) {
  const lines = text.replace(/\r/g, "").split("\n").filter((l) => l.trim());
  return lines.slice(-window).some((l) => re.test(l));
}

/** Write a whole file atomically: a reader sees the old content or the new, never a partial one. */
function writeAtomic(file, text) {
  const tmp = `${file}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2)}.tmp`;
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, file);
}

const ticketsIn = (kdir) => fs.readdirSync(kdir).filter((n) => /^\d+$/.test(n)).map(Number).sort((a, b) => a - b);
const readJson = (file) => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return null; } };
const tombstone = (tdir, reason) => { try { fs.writeFileSync(path.join(tdir, "tombstone"), reason, { flag: "wx" }); } catch { /* already */ } };
const hasTombstone = (tdir) => fs.existsSync(path.join(tdir, "tombstone"));
const mtimeOf = (file) => { try { return fs.statSync(file).mtimeMs; } catch { return null; } };

/** Mark this owner as alive now. */
export function heartbeat(tdir, now = Date.now()) {
  const file = path.join(tdir, "heartbeat");
  try {
    fs.writeFileSync(file, String(now));
    const t = new Date(now);
    fs.utimesSync(file, t, t);
  } catch { /* gone */ }
}

/** Claim the next ticket for `key`. Returns its folder. */
export function claim(key, { dir = LOCK_DIR, pid = process.pid, now = Date.now(), maxAgeMs = 60 * 60 * 1000 } = {}) {
  const kdir = path.join(dir, key);
  fs.mkdirSync(kdir, { recursive: true });
  for (let n = Math.max(-1, ...ticketsIn(kdir)) + 1, tries = 0; tries < 100_000; n++, tries++) {
    const tdir = path.join(kdir, String(n));
    try {
      fs.mkdirSync(tdir);
    } catch (e) {
      if (e.code === "EEXIST") continue;
      throw e;
    }
    writeAtomic(path.join(tdir, "owner.json"), JSON.stringify({ pid, startedAt: now, maxAgeMs }));
    return tdir;
  }
  throw new Error(`could not claim a ticket for ${key}`);
}

/**
 * Decide ownership for a claimed ticket.
 * Returns "owner", "ambiguous" (a lower ticket is still being written: retry shortly) or
 * { lost: holderRecordOrNull }.
 */
export function decide(tdir, { now = Date.now(), alive = pidAlive } = {}) {
  const kdir = path.dirname(tdir);
  const mine = Number(path.basename(tdir));
  let inherited = null;
  if (hasTombstone(tdir)) return { lost: null };
  for (const n of ticketsIn(kdir)) {
    if (n >= mine) break;
    const other = path.join(kdir, String(n));
    if (hasTombstone(other)) continue;
    const ownerFile = path.join(other, "owner.json");
    const owner = readJson(ownerFile);
    if (!owner && fs.existsSync(ownerFile)) {
      // Written once and atomically, so an unreadable record is corrupt (for example after a crash);
      // wait out the grace period, then treat it as abandoned.
      const written = mtimeOf(ownerFile);
      if (written !== null && now - written < UNWRITTEN_GRACE_MS) return "ambiguous";
      tombstone(other, "corrupt");
      continue;
    }
    if (!owner) {
      const created = mtimeOf(other);
      const age = created === null ? Infinity : now - created;
      if (age < UNWRITTEN_GRACE_MS) return "ambiguous";
      tombstone(other, "never-written");
      continue;
    }
    if (owner.released) { tombstone(other, "released"); continue; }
    const wasOwner = fs.existsSync(path.join(other, "heartbeat"));
    const replace = (reason) => {
      tombstone(other, reason);
      if (wasOwner) inherited = lineageOf(other) ?? n; // the same watch continues under this ticket
    };
    if (now - owner.startedAt >= owner.maxAgeMs) { replace("expired"); continue; }
    if (!alive(owner.pid)) { replace("dead"); continue; }
    const beat = mtimeOf(path.join(other, "heartbeat")) ?? owner.startedAt;
    if (now - beat >= HEARTBEAT_STALE_MS) { replace("silent"); continue; }
    return { lost: owner };
  }
  if (inherited !== null) {
    try { fs.writeFileSync(path.join(tdir, "lineage"), String(inherited), { flag: "wx" }); } catch { /* already recorded */ }
  }
  return "owner";
}

/**
 * Claim the single right to report this watch. A successor that replaced a silent or expired owner
 * shares its lineage, so if the old owner wakes and both reach this point, only one prints.
 */
function lineageOf(tdir) {
  try { return Number(fs.readFileSync(path.join(tdir, "lineage"), "utf8")); } catch { return null; }
}

export function claimReport(tdir) {
  const kdir = path.dirname(tdir);
  const lineage = lineageOf(tdir) ?? Number(path.basename(tdir));
  try {
    fs.writeFileSync(path.join(kdir, `reported.${lineage}`), String(process.pid), { flag: "wx" });
    return true;
  } catch {
    return false;
  }
}

/**
 * Whether an owner may still act (and report). Only a tombstone (a successor judged this ticket dead)
 * or the expiry margin ends ownership. An owner that was silent (a sleep or stall) but has no
 * successor keeps watching: its next heartbeat makes it live again.
 */
export function stillOwner(tdir, { now = Date.now() } = {}) {
  if (hasTombstone(tdir)) return false;
  const owner = readJson(path.join(tdir, "owner.json"));
  return !!owner && !owner.released && now - owner.startedAt < owner.maxAgeMs - OWNER_MARGIN_MS;
}

/** Give up a ticket. It gets a tombstone and is never deleted, so ticket numbers are never reused. */
export function release(tdir) {
  tombstone(tdir, "released");
}

const VALUE_FLAGS = new Set(["op", "id", "file", "until", "timeout-s", "window", "tail", "since"]);
/** Output this much older than --since still counts (coarse file timestamps). */
export const MTIME_TOLERANCE_MS = 2_000;
const BOOLEAN_FLAGS = new Set(["accept-existing", "self-test"]);

export function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith("--")) { out.unknown = [...(out.unknown ?? []), arg]; continue; }
    const eq = arg.indexOf("=");
    const name = eq > 0 ? arg.slice(2, eq) : arg.slice(2);
    if (eq > 0) {
      const value = arg.slice(eq + 1);
      if (VALUE_FLAGS.has(name)) out[name] = value;
      else if (BOOLEAN_FLAGS.has(name) && (value === "true" || value === "false")) out[name] = value === "true";
      else out.unknown = [...(out.unknown ?? []), arg.slice(2)];
    } else if (VALUE_FLAGS.has(name)) out[name] = argv[++i]; // a value may itself start with "--"
    else if (BOOLEAN_FLAGS.has(name)) out[name] = true;
    else out.unknown = [...(out.unknown ?? []), name];
  }
  return out;
}

function positive(value, fallback, name, integer = false) {
  if (value === undefined) return fallback;
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0 || (integer && !Number.isInteger(n))) {
    console.error(`bad ${name}: ${value}`);
    process.exit(4);
  }
  return n;
}

const LF_ = String.fromCharCode(10);

async function selfTest() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wfo-test-"));
  const results = [];
  const check = (name, cond) => { results.push([name, !!cond]); };
  const opts = (extra) => ({ dir, ...extra });

  // Deterministic, single-process scenarios (time and liveness injected).
  {
    const key = keyFor("ci", "simple");
    const a = claim(key, opts({ pid: 1, now: 0 }));
    const b = claim(key, opts({ pid: 2, now: 0 }));
    check("simultaneous claims: the lower ticket owns", decide(a, { now: 1, alive: () => true }) === "owner");
    check("simultaneous claims: the higher ticket is a duplicate", decide(b, { now: 1, alive: () => true }).lost?.pid === 1);
  }
  {
    const key = keyFor("ci", "crash");
    claim(key, opts({ pid: 10, now: 0 }));
    const b = claim(key, opts({ pid: 11, now: 0 }));
    check("crash: a dead owner does not block", decide(b, { now: 1, alive: (p) => p !== 10 }) === "owner");
  }
  {
    const key = keyFor("ci", "pause");
    const a = claim(key, opts({ pid: 20, now: 0, maxAgeMs: 60_000 }));
    const b = claim(key, opts({ pid: 21, now: 70_000, maxAgeMs: 60_000 }));
    check("pause: an owner past its maximum age is superseded", decide(b, { now: 70_000, alive: () => true }) === "owner");
    check("pause: the expired owner cannot resume as owner", !stillOwner(a, { now: 70_001 }) && decide(a, { now: 70_001, alive: () => true }).lost !== undefined);
  }
  {
    const key = keyFor("ci", "margin");
    const a = claim(key, opts({ pid: 30, now: 0, maxAgeMs: 60_000 }));
    check("an owner stands down before its expiry margin", stillOwner(a, { now: 29_000 }) && !stillOwner(a, { now: 31_000 }));
  }
  {
    const key = keyFor("ci", "reuse");
    claim(key, opts({ pid: 40, now: 0 }));
    const b = claim(key, opts({ pid: 41, now: 0 }));
    decide(b, { now: 1, alive: (p) => p !== 40 }); // 40 judged dead: tombstoned
    const c = claim(key, opts({ pid: 42, now: 2 }));
    check("a reused PID cannot revive a tombstoned ticket", decide(c, { now: 2, alive: () => true }).lost?.pid === 41);
  }
  {
    const key = keyFor("ci", "restart");
    const a = claim(key, opts({ pid: 50, now: 0 }));
    release(a);
    const b = claim(key, opts({ pid: 51, now: 1 }));
    check("restart: after release a new waiter owns (every PID treated alive)", decide(b, { now: 1, alive: () => true }) === "owner");
    check("released tickets are kept, so numbers are never reused", fs.existsSync(a) && path.basename(b) === "1");
  }
  {
    const key = keyFor("ci", "ambiguous");
    const kdir = path.join(dir, key);
    fs.mkdirSync(path.join(kdir, "0"), { recursive: true }); // claimed, owner.json not written yet
    const b = claim(key, opts({ pid: 61, now: 0 }));
    const created = fs.statSync(path.join(kdir, "0")).mtimeMs;
    check("ambiguous: a lower ticket still being written makes the next waiter wait", decide(b, { now: created + 1, alive: () => true }) === "ambiguous");
    check("ambiguous: once past the grace period (injected clock) it is treated as abandoned", decide(b, { now: created + UNWRITTEN_GRACE_MS + 1, alive: () => true }) === "owner");
  }
  {
    const key = keyFor("ci", "killed");
    const a = claim(key, opts({ pid: 70, now: 0 }));
    heartbeat(a, 1_000);
    const b = claim(key, opts({ pid: 71, now: 2_000 }));
    check("a hard-killed owner whose PID was reused blocks only while its heartbeat is fresh", decide(b, { now: 2_000, alive: () => true }).lost?.pid === 70);
    check("...and stops counting once its heartbeat is stale", decide(b, { now: 1_000 + HEARTBEAT_STALE_MS + 1, alive: () => true }) === "owner");
    check("...and once a successor has replaced it, the silent owner cannot resume", !stillOwner(a, { now: 1_000 + HEARTBEAT_STALE_MS + 2 }));
  }
  {
    const key = keyFor("ci", "sleep");
    const a = claim(key, opts({ pid: 80, now: 0, maxAgeMs: 3_600_000 }));
    heartbeat(a, 0);
    check("a silent owner that nobody replaced keeps watching after a long sleep", stillOwner(a, { now: 5 * HEARTBEAT_STALE_MS }));
  }
  {
    const key = keyFor("ci", "double");
    const a = claim(key, opts({ pid: 90, now: 0 }));
    decide(a, { now: 0, alive: () => true });
    heartbeat(a, 0);
    const b = claim(key, opts({ pid: 91, now: HEARTBEAT_STALE_MS + 10 }));
    check("a successor replacing a silent owner owns", decide(b, { now: HEARTBEAT_STALE_MS + 10, alive: () => true }) === "owner");
    check("...and only one of the old owner and the successor can report", [claimReport(a), claimReport(b)].filter(Boolean).length === 1);
  }
  {
    const key = keyFor("ci", "again");
    const a = claim(key, opts({ pid: 95, now: 0 }));
    decide(a, { now: 0, alive: () => true });
    heartbeat(a, 0);
    check("a finished watch reports", claimReport(a));
    release(a);
    const b = claim(key, opts({ pid: 96, now: 10 }));
    decide(b, { now: 10, alive: () => true });
    check("a new watch on the same operation after release can report again", claimReport(b));
  }

  check("a stray word is reported", JSON.stringify(parseArgs(["--until", "^BUILD", "EXIT="]).unknown) === JSON.stringify(["EXIT="]));
  {
    const self2 = fileURLToPath(import.meta.url);
    const code = await new Promise((resolve) => {
      const p = spawn(process.execPath, [self2, "--op", "w", "--id", "x", "--file", "f", "--until", "^X$", "--window", "0.5", "--accept-existing"],
        { env: { ...process.env, FRONTIER_MONITOR_LOCK_DIR: dir } });
      p.on("exit", resolve);
    });
    check("a fractional --window exits 4", code === 4);
    const code2 = await new Promise((resolve) => {
      const p = spawn(process.execPath, [self2, "--op", "w", "--id", "y", "--file", "f", "--until", "^X$"],
        { env: { ...process.env, FRONTIER_MONITOR_LOCK_DIR: dir } });
      p.on("exit", resolve);
    });
    check("a wait without --since or --accept-existing exits 4", code2 === 4);
  }
  check("a failed operation's sentinel is recognised", exitCodeOf("BUILD_EXIT=1") === 1 && exitCodeOf("BUILD_EXIT=0") === 0 && exitCodeOf("DONE") === null);
  check("PowerShell True/False and unreadable values: only True is success", exitCodeOf("BUILD_EXIT=True") === 0 && exitCodeOf("BUILD_EXIT=False") === 1 && exitCodeOf("BUILD_EXIT=") === 1 && exitCodeOf("BUILD_EXIT=x") === 1);
  {
    const u16 = path.join(dir, "u16.txt");
    fs.writeFileSync(u16, Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from("build ok" + LF_ + "BUILD_EXIT=0" + LF_, "utf16le")]));
    const bom8 = path.join(dir, "bom8.txt");
    fs.writeFileSync(bom8, Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from("BUILD_EXIT=0", "utf8")]));
    check("UTF-16 and UTF-8-with-BOM output files match the sentinel",
      sentinelMatches(readOutput(u16), /^BUILD_EXIT=/, 5) && sentinelMatches(readOutput(bom8), /^BUILD_EXIT=/, 5));
  }
  check("keys are stable", keyFor("ci", "abc") === keyFor("ci", "abc"));
  check("keys cannot collide across op and id", keyFor("ci-build", "abc") !== keyFor("ci", "build-abc") && keyFor("a", "x:y") !== keyFor("a", "x/y"));
  check("keys are filesystem-safe", /^[A-Za-z0-9._-]+$/.test(keyFor("a b/c", "x:y")));
  const re = /FAILED|^BUILD_EXIT=/;
  const log = "test FAILED_LOGIN retried\n" + Array.from({ length: 12 }, (_, i) => `line ${i}`).join("\n");
  check("an old FAILED line does not match", !sentinelMatches(log, re, 5));
  check("the sentinel at the end matches", sentinelMatches(log + "\nBUILD_EXIT=0\n", re, 5));
  check("a value starting with -- is accepted", parseArgs(["--until", "--- DONE", "--op", "x"]).until === "--- DONE");
  check("--flag=value is accepted", parseArgs(["--timeout-s=30"])["timeout-s"] === "30");
  check("a misspelt --name=value flag is reported", JSON.stringify(parseArgs(["--timeout=60"]).unknown) === JSON.stringify(["timeout=60"]));
  check("--accept-existing=false turns it off", parseArgs(["--accept-existing=false"])["accept-existing"] === false);
  check("an unknown or misspelt flag is reported", JSON.stringify(parseArgs(["--timeout", "60", "--accept_existing"]).unknown) === JSON.stringify(["timeout", "60", "accept_existing"]));

  // Real processes started at the same instant.
  const self = fileURLToPath(import.meta.url);
  const race = async (op, prepare) => {
    prepare?.();
    const file = path.join(dir, `${op}.txt`);
    fs.writeFileSync(file, "working" + String.fromCharCode(10));
    const run = () => new Promise((resolve) => {
      const p = spawn(process.execPath, [self, "--op", op, "--id", "x", "--file", file, "--until", "^DONE$", "--timeout-s", "60", "--since", String(Date.now())],
        { env: { ...process.env, FRONTIER_MONITOR_LOCK_DIR: dir } });
      p.stdout.on("data", () => {});
      p.on("exit", (code) => resolve(code));
    });
    const children = Array.from({ length: 8 }, run);
    const kdir = path.join(dir, keyFor(op, "x"));
    const claimed = () => { try { return fs.readdirSync(kdir).filter((n) => /^[0-9]+$/.test(n)).length; } catch { return 0; } };
    const already = claimed();
    for (let i = 0; i < 200 && claimed() < already + 8; i++) await new Promise((r) => setTimeout(r, 100));
    await new Promise((r) => setTimeout(r, 1000));
    fs.appendFileSync(file, "DONE" + String.fromCharCode(10));
    const codes = await Promise.all(children);
    return { won: codes.filter((c) => c === 0).length, dup: codes.filter((c) => c === 3).length, codes };
  };
  for (let round = 0; round < 3; round++) {
    const free = await race(`race${process.pid}r${round}`);
    check(`eight processes at once (round ${round + 1}): exactly one reports (won=${free.won}, duplicate=${free.dup})`, free.won === 1 && free.dup === 7);
  }
  const staleOp = `stale${process.pid}`;
  const stale = await race(staleOp, () => {
    // A crashed owner: silent for two minutes, so it is dead whatever its PID now belongs to.
    const t = path.join(dir, keyFor(staleOp, "x"), "0");
    fs.mkdirSync(t, { recursive: true });
    fs.writeFileSync(path.join(t, "owner.json"), JSON.stringify({ pid: process.pid, startedAt: Date.now() - 120_000, maxAgeMs: 3_600_000 }));
  });
  check(`eight processes with a crashed owner present: exactly one reports (won=${stale.won}, duplicate=${stale.dup})`, stale.won === 1 && stale.dup === 7);

  let failed = 0;
  for (const [name, ok] of results) { console.log((ok ? "PASS " : "FAIL ") + name); if (!ok) failed++; }
  fs.rmSync(dir, { recursive: true, force: true });
  process.exit(failed ? 1 : 0);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args["self-test"]) return selfTest();
  if (args.unknown) {
    console.error(`unknown or stray argument(s): ${args.unknown.join(", ")} (quote a --until pattern that contains spaces)`);
    process.exit(4);
  }
  for (const k of ["op", "id", "file", "until"]) {
    if (typeof args[k] !== "string" || !args[k]) {
      console.error("usage: wait-for-op.mjs --op <name> --id <run-id|sha> --file <output> --until <regex> (--since <epoch ms> | --accept-existing) [--timeout-s N] [--window N] [--tail N]");
      process.exit(4);
    }
  }
  const timeoutS = positive(args["timeout-s"], 1500, "--timeout-s");
  const window = positive(args.window, 5, "--window", true);
  const tail = positive(args.tail, 6, "--tail", true);
  let done;
  try { done = new RegExp(args.until); } catch { console.error(`bad --until pattern: ${args.until}`); process.exit(4); }

  // Freshness: --since (the run's launch time, epoch ms) or --accept-existing must be given.
  if (args.since === undefined && !args["accept-existing"]) {
    console.error("say which output counts: --since <epoch ms captured just before launching the run>, or --accept-existing");
    process.exit(4);
  }
  if (args.since !== undefined && !/^[0-9]+$/.test(String(args.since))) {
    console.error(`bad --since: "${args.since}" (epoch milliseconds, for example from date +%s%3N)`);
    process.exit(4);
  }
  const since = args.since === undefined ? 0 : Number(args.since);
  if (args.since !== undefined && (since < 1e12 || since > Date.now() + 60_000)) {
    console.error(`bad --since: ${args.since} is not a launch time in epoch milliseconds (seconds or a future time?)`);
    process.exit(4);
  }
  // Output last written at or after the launch time counts (less a tolerance for coarse timestamps).
  const launchedAt = since - MTIME_TOLERANCE_MS;
  const tdir = claim(keyFor(args.op, args.id), { maxAgeMs: (timeoutS + 120) * 1000 + OWNER_MARGIN_MS });
  process.on("exit", () => release(tdir));
  for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(sig, () => {
    console.log(`SIGNALLED: the waiter for ${args.op} ${args.id} was stopped (${sig}); the operation was not reported done.`);
    process.exit(143);
  });

  let verdict = decide(tdir);
  for (let i = 0; verdict === "ambiguous" && i < (UNWRITTEN_GRACE_MS + 2000) / 250; i++) {
    await sleep(250);
    verdict = decide(tdir);
  }
  if (verdict === "ambiguous") {
    console.log(`WAITER_ERROR: ownership of ${args.op} ${args.id} stayed ambiguous; nothing is watching it from here.`);
    process.exit(5);
  }
  if (verdict !== "owner" && verdict.lost === null) {
    console.log(`OWNERSHIP_LOST: the ticket for ${args.op} ${args.id} was taken over before this waiter decided (it stalled); it reports nothing. Check for an active monitor before starting another.`);
    process.exit(6);
  }
  if (verdict !== "owner") {
    const h = verdict.lost;
    console.log(`DUPLICATE: ${args.op} ${args.id} is already watched (waiter pid ${h?.pid ?? "?"} since ${h ? new Date(h.startedAt).toISOString() : "?"}). Reuse that monitor; do not start another.`);
    process.exit(3);
  }

  heartbeat(tdir);
  const deadline = Date.now() + timeoutS * 1000;
  const parent = process.ppid;
  while (Date.now() < deadline) {
    if (!pidAlive(parent)) {
      console.log(`PARENT_EXITED: the waiter for ${args.op} ${args.id} left because its parent process ended. The operation was not reported done.`);
      process.exit(130);
    }
    if (!stillOwner(tdir)) {
      console.log(`OWNERSHIP_LOST: the waiter for ${args.op} ${args.id} expired or was superseded; it reports nothing.`);
      process.exit(6);
    }
    let text = "";
    const written = mtimeOf(args.file);
    const fresh = args["accept-existing"] || (written !== null && written > launchedAt);
    if (fresh) { try { text = readOutput(args.file); } catch { /* not written yet */ } }
    if (sentinelMatches(text, done, window)) {
      if (!stillOwner(tdir)) {
        console.log(`OWNERSHIP_LOST: the waiter for ${args.op} ${args.id} expired before reporting; it reports nothing.`);
        process.exit(6);
      }
      const lines = text.replace(/\r/g, "").split("\n").filter((l) => l.trim());
      if (!claimReport(tdir)) {
        console.log(`OWNERSHIP_LOST: another waiter in this watch already reported ${args.op} ${args.id}; this one reports nothing.`);
        process.exit(6);
      }
      console.log(lines.slice(-tail).map((l) => l.slice(0, 400)).join("\n"));
      const matched = [...lines].reverse().find((l) => done.test(l)) ?? "";
      const code = exitCodeOf(matched);
      process.exit(code !== null && code !== 0 ? 10 : 0);
    }
    await sleep(3000);
    heartbeat(tdir);
  }
  {
    const written = mtimeOf(args.file);
    if ((args["accept-existing"] || (written !== null && written > launchedAt)) && stillOwner(tdir)) {
      let text = "";
      try { text = readOutput(args.file); } catch { /* none */ }
      if (sentinelMatches(text, done, window)) {
        const lines = text.replace(/\r/g, "").split("\n").filter((l) => l.trim());
        if (!claimReport(tdir)) {
          console.log(`OWNERSHIP_LOST: another waiter in this watch already reported ${args.op} ${args.id}; this one reports nothing.`);
          process.exit(6);
        }
        console.log(lines.slice(-tail).map((l) => l.slice(0, 400)).join("\n"));
        const matched = [...lines].reverse().find((l) => done.test(l)) ?? "";
        const code = exitCodeOf(matched);
        process.exit(code !== null && code !== 0 ? 10 : 0);
      }
    }
  }
  if (!stillOwner(tdir)) {
    console.log(`OWNERSHIP_LOST: the waiter for ${args.op} ${args.id} was replaced while it slept; it reports nothing.`);
    process.exit(6);
  }
  console.log(`TIMEOUT: ${args.op} ${args.id} did not match /${args.until}/ in ${timeoutS}s`);
  process.exit(2);
}

if (process.argv[1] && path.basename(process.argv[1]) === "wait-for-op.mjs") {
  main().catch((e) => {
    console.log(`WAITER_ERROR: ${e && e.message ? e.message : e}`);
    process.exit(5);
  });
}
