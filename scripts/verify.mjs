#!/usr/bin/env node
/**
 * Local verification gates (owner directive 2026-12-23: local-first development).
 *
 *   pnpm verify:quick    changed-file checks, secret scan, typecheck, related tests
 *   pnpm verify:full     everything CI ran, plus the database suite, build, migrations, audit
 *   pnpm verify:release  full, then the manual gates a release still needs
 *   pnpm verify:status   is the last stamp still valid for the current tree?
 *
 * Each run writes .verify/<mode>.json: the commit, the working-tree fingerprint and every
 * step's result. A stamp is valid only while the fingerprint matches, so any edit to a
 * tracked or untracked file invalidates it. A SKIPPED step is never a pass: the overall
 * result is then INCOMPLETE.
 *
 * Steps run one after another (never in parallel) to keep memory use bounded.
 * DATABASE_URL and NEON_DATABASE_URL are removed from every child process; the database
 * suite runs only through `test:db:local`, which creates and deletes its own PostgreSQL.
 *
 * Options: --base <ref> (default origin/main), --rev <commit> (the commit the tree is compared
 * with, default HEAD: use it with GIT_DIR/GIT_WORK_TREE/GIT_INDEX_FILE to verify an exported
 * tree without a worktree), --skip-db, --skip-build, --skip-audit.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { lockPath, release, tryAcquire } from "./verifyLock.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const APP = "artifacts/frontier-al";
const args = process.argv.slice(2);
// The mode is taken from this fixed list (never the raw argument), so it is safe in a file name.
const MODES = ["quick", "full", "release", "status"];
const mode = MODES.find((m) => m === args[0]);
const opt = (name) => args.includes(`--${name}`);
const optValue = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
if (!mode) {
  console.error("usage: verify.mjs quick|full|release|status [--base ref] [--skip-db] [--skip-build] [--skip-audit]");
  process.exit(2);
}

// ── Environment: never let a hosted database reach a test ────────────────────
const REV = optValue("rev", "HEAD");
const childEnv = { ...process.env };
for (const k of Object.keys(childEnv)) if (/^(DATABASE_URL|NEON_DATABASE_URL|PG(HOST|USER|PASSWORD|DATABASE))$/.test(k)) delete childEnv[k];
childEnv.CI_LOCAL_VERIFY = "1";
// Git plumbing variables are for this script's own git calls, not for the tools it runs.
for (const k of ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE"]) delete childEnv[k];

function git(...a) {
  const r = spawnSync("git", a, { cwd: ROOT, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`git ${a.join(" ")}: ${r.stderr.trim()}`);
  return r.stdout;
}

// Files the test scripts regenerate (precheck/pretest/posttest). They are restored after the
// run and left out of the fingerprint, so running the gate does not invalidate its own stamp.
const GENERATED = [
  `${APP}/client/src/components/mission-control/generated.ts`,
  `${APP}/client/src/components/mission-control/testTotals.json`,
];

// ── Working-tree identity ────────────────────────────────────────────────────
export function fingerprint() {
  const head = git("rev-parse", `${REV}^{commit}`).trim();
  const h = createHash("sha256").update(head);
  const diff = git("diff", REV, "--binary", "--no-ext-diff", "--", ".", ...GENERATED.map((f) => `:(exclude)${f}`));
  h.update(diff);
  const untracked = git("ls-files", "--others", "--exclude-standard", "-z").split("\0").filter((f) => f && !GENERATED.includes(f)).sort();
  for (const f of untracked) {
    h.update(f);
    try { h.update(readFileSync(path.join(ROOT, f))); } catch { h.update("<unreadable>"); }
  }
  return { head, dirty: diff.length > 0 || untracked.length > 0, untracked: untracked.length, fingerprint: h.digest("hex") };
}

function changedFiles(base) {
  let mergeBase;
  try { mergeBase = git("merge-base", base, REV).trim(); } catch { mergeBase = base; }
  const tracked = git("diff", "--name-only", "--diff-filter=ACMR", mergeBase).split("\n");
  const untracked = git("ls-files", "--others", "--exclude-standard").split("\n");
  return { mergeBase, files: [...new Set([...tracked, ...untracked].filter(Boolean))].sort() };
}

// ── Steps ────────────────────────────────────────────────────────────────────
const results = [];
function record(name, status, ms, detail = "") {
  results.push({ name, status, seconds: Math.round(ms / 100) / 10, detail });
  const tag = { PASS: "PASS ", FAIL: "FAIL ", SKIPPED: "SKIP ", WARN: "WARN ", "N/A": "N/A  ", MANUAL: "TODO " }[status];
  console.log(`[verify] ${tag} ${name} (${(ms / 1000).toFixed(1)}s)${detail ? ` — ${detail}` : ""}`);
}
// Call the pnpm that launched us (npm_execpath), else corepack's, so PATH does not matter.
const PNPM = process.env.npm_execpath && /pnpm/.test(process.env.npm_execpath)
  ? [process.execPath, process.env.npm_execpath]
  : ["corepack", "pnpm"];
// Package scripts call bare `pnpm` (e.g. the root typecheck). Where pnpm is only reachable
// through corepack, put a shim for it on the children's PATH (inside the ignored .verify/).
if (PNPM[0] === process.execPath) {
  const shimDir = path.join(ROOT, ".verify", "bin");
  mkdirSync(shimDir, { recursive: true });
  writeFileSync(path.join(shimDir, "pnpm.cmd"), `@"${process.execPath}" "${PNPM[1]}" %*\r\n`);
  writeFileSync(path.join(shimDir, "pnpm"), `#!/bin/sh\nexec "${process.execPath}" "${PNPM[1]}" "$@"\n`, { mode: 0o755 });
  const pathKey = Object.keys(childEnv).find((k) => k.toUpperCase() === "PATH") ?? "PATH";
  childEnv[pathKey] = shimDir + path.delimiter + (childEnv[pathKey] ?? "");
}
function run(name, cmd, cmdArgs, { cwd = ".", warnOnly = false } = {}) {
  if (cmd === "pnpm") { cmdArgs = [...PNPM.slice(1), ...cmdArgs]; cmd = PNPM[0]; }
  console.log(`\n[verify] ▶ ${name}: ${cmdArgs.join(" ")}`);
  const t = Date.now();
  const useShell = process.platform === "win32" && cmd === "corepack";
  const r = spawnSync(cmd, cmdArgs, { cwd: path.join(ROOT, cwd), env: childEnv, stdio: "inherit", shell: useShell });
  const ok = r.status === 0;
  record(name, ok ? "PASS" : warnOnly ? "WARN" : "FAIL", Date.now() - t, ok ? "" : r.error ? `could not start: ${r.error.message}` : `exit ${r.status ?? r.signal}`);
  return ok;
}
function check(name, fn) {
  const t = Date.now();
  try {
    const problems = fn();
    record(name, problems.length ? "FAIL" : "PASS", Date.now() - t, problems.slice(0, 10).join("; ") + (problems.length > 10 ? ` (+${problems.length - 10} more)` : ""));
  } catch (e) {
    record(name, "FAIL", Date.now() - t, String(e.message ?? e));
  }
}

const SECRET_PATTERNS = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, "private key block"],
  [/\bgh[pousr]_[A-Za-z0-9]{36,}\b/, "GitHub token"],
  [/\bsk-ant-[A-Za-z0-9_-]{20,}/, "Anthropic key"],
  [/\bsk-[A-Za-z0-9]{40,}\b/, "API secret key"],
  [/\bAKIA[0-9A-Z]{16}\b/, "AWS access key"],
  [/postgres(?:ql)?:\/\/[^:\s/'"]+:(?!(?:password|secret|pass|pw|postgres|changeme|xxx+|\*+|<[^>]*>|\$\{[^}]*\})@)[^@\s'"]{6,}@(?!(?:localhost|127\.0\.0\.1|\[::1\]|host|postgres|db)(?:[:/]|$))[^\s'"]+/, "database URL with password"],
  [/["'`](?:[a-z]{3,8} ){24}[a-z]{3,8}["'`]/, "25-word mnemonic"],
];
const FORBIDDEN_FILES = [/(^|\/)\.env(\.[^/]*)?$/, /(^|\/)\.local\//, /wallets\.json$/, /\.pem$/];
const ALLOWED_ENV = /\.env\.(example|sample|template)$/;

function secretScan(files) {
  const problems = [];
  for (const f of files) {
    if (FORBIDDEN_FILES.some((re) => re.test(f)) && !ALLOWED_ENV.test(f)) problems.push(`${f}: secret-bearing file name`);
    const p = path.join(ROOT, f);
    if (!existsSync(p)) continue;
    const buf = readFileSync(p);
    if (buf.length > 2_000_000 || buf.includes(0)) continue;
    const text = buf.toString("utf8");
    for (const [re, label] of SECRET_PATTERNS) if (re.test(text)) problems.push(`${f}: ${label}`);
  }
  return problems;
}

function changedFileChecks(files) {
  const problems = [];
  for (const f of files) {
    const p = path.join(ROOT, f);
    if (!existsSync(p)) continue;
    const buf = readFileSync(p);
    if (buf.length > 5_000_000) { problems.push(`${f}: larger than 5 MB`); continue; }
    if (buf.includes(0)) continue;
    const text = buf.toString("utf8");
    if (/^(<{7}|>{7}) /m.test(text)) problems.push(`${f}: merge conflict marker`);
    if (/\.(spec|test)\.[cm]?[jt]sx?$/.test(f) && /\b(it|test|describe)\.only\(/.test(text)) problems.push(`${f}: focused test (.only)`);
    if (f.endsWith(".json")) { try { JSON.parse(text); } catch (e) { problems.push(`${f}: invalid JSON`); } }
  }
  return problems;
}

function migrationCheck() {
  const dir = path.join(ROOT, APP, "migrations");
  const problems = [];
  const seen = new Map();
  for (const f of readdirSync(dir).filter((n) => n.endsWith(".sql"))) {
    const m = /^(\d{4})_[a-z0-9_]+\.sql$/.exec(f);
    if (!m) { problems.push(`${f}: name is not NNNN_snake_case.sql`); continue; }
    if (seen.has(m[1])) problems.push(`migration number ${m[1]} used twice: ${seen.get(m[1])}, ${f}`);
    seen.set(m[1], f);
    const sql = readFileSync(path.join(dir, f), "utf8");
    if (!sql.trim()) problems.push(`${f}: empty`);
  }
  return problems;
}

const FINANCIAL_PATHS = [
  /server\/services\/chain\//, /priceOracle/, /economy-config/, /weapon-economy/, /purchase/i, /redeem/i,
  /treasury/i, /ascend/i, /wallet/i, /payment/i, /mint/i, /transfer/i, /server\/auth/, /migrations\//,
  /\.github\/workflows\//, /fly\.toml$/, /Dockerfile$/,
];

// ── Status ───────────────────────────────────────────────────────────────────
const stampDir = path.join(ROOT, ".verify");
if (mode === "status") {
  const fp = fingerprint();
  let any = false;
  for (const m of ["quick", "full", "release"]) {
    const f = path.join(stampDir, `${m}.json`);
    if (!existsSync(f)) continue;
    any = true;
    const s = JSON.parse(readFileSync(f, "utf8"));
    const valid = s.fingerprint === fp.fingerprint;
    console.log(`${m.padEnd(8)} ${s.result.padEnd(16)} ${valid ? "VALID for current tree" : "STALE (tree changed since)"}  commit ${s.commit.slice(0, 9)}${s.dirty ? " +uncommitted" : ""}  ${s.finishedAt}`);
  }
  if (!any) console.log("no verification stamps yet");
  process.exit(0);
}

// ── Run ──────────────────────────────────────────────────────────────────────
// One full or release run at a time on this machine: overlapping runs made passing tests time out.
let lockWaitedSeconds = 0;
if (mode !== "quick") {
  const lockFile = lockPath();
  const me = { pid: process.pid, root: ROOT, mode, startedAt: new Date().toISOString() };
  let lock = tryAcquire(lockFile, me);
  let lastNotice = -Infinity;
  while (!lock.ok) {
    if (lockWaitedSeconds - lastNotice >= 60) {
      const h = lock.holder;
      console.log(`[verify] waiting: another ${h?.mode ?? "verify"} run holds the machine (${h?.root ?? "unknown clone"}, pid ${h?.pid ?? "?"}, since ${h?.startedAt ?? "?"}); waited ${lockWaitedSeconds}s`);
      lastNotice = lockWaitedSeconds;
    }
    await new Promise((r) => setTimeout(r, 15_000));
    lockWaitedSeconds += 15;
    lock = tryAcquire(lockFile, me);
  }
  process.on("exit", () => release(lockFile, process.pid));
  for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => process.exit(130));
}
const started = Date.now();
const before = fingerprint();
const generatedSnapshot = new Map(GENERATED.filter((f) => existsSync(path.join(ROOT, f))).map((f) => [f, readFileSync(path.join(ROOT, f))]));
const base = optValue("base", "origin/main");
const { mergeBase, files } = changedFiles(base);
console.log(`[verify] ${mode} @ ${before.head.slice(0, 9)}${before.dirty ? " (uncommitted changes included)" : ""} — ${files.length} file(s) changed since ${base}`);

const scope = mode === "quick" ? files : git("ls-files").split("\n").filter(Boolean);
// The installed packages must be the ones the lockfile names, or every later step tests
// something else (a shared node_modules can be upgraded by another contributor).
check("installed packages match pnpm-lock.yaml", () => {
  const lock = path.join(ROOT, "pnpm-lock.yaml");
  const installed = path.join(ROOT, "node_modules", ".pnpm", "lock.yaml");
  if (!existsSync(installed)) return ["node_modules/.pnpm/lock.yaml missing: run pnpm install --frozen-lockfile"];
  const norm = (f) => readFileSync(f, "utf8").replace(/\r\n/g, "\n").trim();
  return norm(lock) === norm(installed) ? [] : ["node_modules was installed from a different lockfile: run pnpm install --frozen-lockfile"];
});
check("changed-file validation", () => changedFileChecks(files));
check(mode === "quick" ? "secret scan (changed files)" : "secret scan (all tracked files)", () => secretScan(scope));

const touchesApp = files.some((f) => f.startsWith(`${APP}/`));
const plainJs = files.filter((f) => /\.(mjs|cjs|js)$/.test(f) && !f.startsWith(`${APP}/`) && existsSync(path.join(ROOT, f)));
if (plainJs.length) check("syntax check (changed .js/.mjs/.cjs)", () => plainJs.flatMap((f) => {
  const r = spawnSync(process.execPath, ["--check", path.join(ROOT, f)], { encoding: "utf8" });
  return r.status === 0 ? [] : [`${f}: ${(r.stderr || "").split("\n").find((l) => /Error/.test(l)) ?? "syntax error"}`];
}));
if (mode === "quick") {
  if (!touchesApp) {
    record("typecheck frontier-al", "N/A", 0, "no frontier-al files changed");
    record("related tests", "N/A", 0, "no frontier-al files changed");
  } else {
    run("typecheck frontier-al", "pnpm", ["--filter", "@workspace/frontier-al", "run", "check"]);
    const rel = files.filter((f) => f.startsWith(`${APP}/`) && /\.[cm]?[jt]sx?$/.test(f)).map((f) => f.slice(APP.length + 1));
    if (!rel.length) record("related tests", "N/A", 0, "no source files changed");
    else {
      run("related client tests", "pnpm", ["exec", "vitest", "related", "--run", "--passWithNoTests", ...rel], { cwd: APP });
      run("related server tests", "pnpm", ["exec", "vitest", "related", "--run", "--passWithNoTests", "--config", "vitest.server.config.ts", ...rel], { cwd: APP });
    }
  }
} else {
  run("typecheck (repository)", "pnpm", ["run", "typecheck"]);
  run("typecheck frontier-al", "pnpm", ["--filter", "@workspace/frontier-al", "run", "check"]);
  run("server tests + coverage gate", "pnpm", ["--filter", "@workspace/frontier-al", "run", "coverage:server"]);
  run("client tests", "pnpm", ["--filter", "@workspace/frontier-al", "run", "test"]);
  if (opt("skip-db")) record("database suite (throwaway PostgreSQL)", "SKIPPED", 0, "--skip-db");
  else run("database suite (throwaway PostgreSQL)", "pnpm", ["--filter", "@workspace/frontier-al", "run", "test:db:local"]);
  check("migration consistency", migrationCheck);
  if (opt("skip-build")) record("production build", "SKIPPED", 0, "--skip-build");
  else run("production build", "pnpm", ["--filter", "@workspace/frontier-al", "run", "build"]);
  if (opt("skip-audit")) record("dependency audit", "SKIPPED", 0, "--skip-audit");
  else {
    // Reported, not blocking: main already carries known advisories. The stamp records the
    // counts so a change that adds critical advisories is visible in the PR.
    const t = Date.now();
    const r = spawnSync(PNPM[0], [...PNPM.slice(1), "audit", "--prod", "--json"], { cwd: ROOT, env: childEnv, encoding: "utf8", maxBuffer: 256 * 1024 * 1024, shell: process.platform === "win32" && PNPM[0] === "corepack" });
    let counts = null;
    try { counts = JSON.parse(r.stdout).metadata?.vulnerabilities ?? null; } catch {}
    if (!counts) record("dependency audit", "WARN", Date.now() - t, `could not read audit output (exit ${r.status ?? r.error?.message})`);
    else record("dependency audit", counts.critical || counts.high ? "WARN" : "PASS", Date.now() - t, `critical ${counts.critical ?? 0}, high ${counts.high ?? 0}, moderate ${counts.moderate ?? 0}, low ${counts.low ?? 0}`);
  }
  if (files.some((f) => f.startsWith(`${APP}/client/`))) record("browser acceptance", "MANUAL", 0, "client files changed: run /frontier-playtest on a local preview and attach screenshots to the PR");
  else record("browser acceptance", "N/A", 0, "no client files changed");
}

const manual = [];
if (mode === "release") {
  const financial = files.filter((f) => FINANCIAL_PATHS.some((re) => re.test(f)));
  manual.push("independent review of the diff (code-review or a second agent)");
  if (financial.length) manual.push(`financial/Algorand gates: /mainnet-gate PASS and algo-auditor pass (sensitive files: ${financial.slice(0, 8).join(", ")}${financial.length > 8 ? ", …" : ""})`);
  manual.push(`manual GitHub CI: gh workflow run ci.yml --ref <branch>, green on ${before.head.slice(0, 9)}`);
  manual.push("owner deployment approval (no production deploy without it)");
}

// ── Result and stamp ─────────────────────────────────────────────────────────
for (const [f, buf] of generatedSnapshot) writeFileSync(path.join(ROOT, f), buf);
const after = fingerprint();
const failed = results.filter((r) => r.status === "FAIL");
const skipped = results.filter((r) => r.status === "SKIPPED");
const manualSteps = results.filter((r) => r.status === "MANUAL");
let result = failed.length ? "FAIL" : skipped.length ? "INCOMPLETE" : "PASS";
if (!failed.length && mode === "release") result = "PENDING-MANUAL";
for (const m of manualSteps) manual.unshift(`${m.name}: ${m.detail}`);
if (result === "PASS" && manualSteps.length) result = "PASS-PENDING-MANUAL";
const warnings = results.filter((r) => r.status === "WARN").map((r) => `${r.name}: ${r.detail}`);
if (after.fingerprint !== before.fingerprint) result = "INVALID-TREE-CHANGED";

const stamp = {
  mode, result, commit: before.head, dirty: before.dirty, untrackedFiles: before.untracked,
  fingerprint: before.fingerprint, base, mergeBase, changedFiles: files.length,
  node: process.version, startedAt: new Date(started).toISOString(), finishedAt: new Date().toISOString(),
  seconds: Math.round((Date.now() - started) / 1000), lockWaitedSeconds, steps: results, warnings, manualGates: manual,
};
mkdirSync(stampDir, { recursive: true });
writeFileSync(path.join(stampDir, `${mode}.json`), JSON.stringify(stamp, null, 2) + "\n");

console.log(`\n[verify] ${mode.toUpperCase()} ${result} in ${stamp.seconds}s @ ${before.head.slice(0, 9)}${before.dirty ? " +uncommitted" : ""}`);
for (const r of results) console.log(`  ${r.status.padEnd(8)} ${r.name}${r.detail ? ` — ${r.detail}` : ""}`);
if (manual.length) { console.log("  Manual gates still required:"); for (const m of manual) console.log(`    [ ] ${m}`); }
if (result === "INVALID-TREE-CHANGED") console.log("  The working tree changed during the run; rerun.");
process.exit(failed.length || result === "INVALID-TREE-CHANGED" ? 1 : 0);
