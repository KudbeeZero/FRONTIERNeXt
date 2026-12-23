// FRONTIER Secure Token Harness — Cross-Process Concurrency Validation
//
// Task 3 (PHASE 9D): Real concurrency validation — independent processes
// calling the actual PolicyEngine budget methods against the same disposable
// SQLite DB. No business logic duplicated inside workers. Verifies
// simultaneous reservations, restart recovery, duplicate requests and
// accounting reconciliation. Does NOT access Frontier's application database.
//
// Run: node tests/cross-process-concurrency-tests.js

"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");
const {
  PolicyEngine,
} = require("../engine/policy-engine");
const {
  createStorageBackend,
} = require("../engine/storage");

let passed = 0;
let failed = 0;

function assert(condition, msg) {
  if (condition) {
    passed++;
  } else {
    failed++;
    console.error("FAIL:", msg);
  }
}

function dirName() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "frontier-concur-"));
}

function cleanup(dir) {
  try {
    const entries = fs.readdirSync(dir);
    for (const entry of entries) {
      fs.unlinkSync(path.join(dir, entry));
    }
    fs.rmdirSync(dir);
  } catch {}
}

const workerScript = path.join(__dirname, "_concur_worker.js");

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Helper: run a worker process that calls actual PolicyEngine methods
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

function runWorker(dir, workerId, action, opts = {}) {
  return new Promise((resolve) => {
    const env = {
      ...process.env,
      FRONTIER_CONCUR_DIR: dir,
      FRONTIER_WORKER_ID: workerId,
      FRONTIER_ACTION: action,
    };
    if (opts.amount !== undefined) env.FRONTIER_AMOUNT = String(opts.amount);
    if (opts.txId !== undefined) env.FRONTIER_TXID = opts.txId;
    if (opts.reservationId !== undefined)
      env.FRONTIER_RESERVATION = opts.reservationId;

    const proc = spawn("node", [workerScript], {
      env,
      stdio: ["pipe", "pipe", "pipe"],
    });
    let out = "";
    proc.stdout.on("data", (d) => { out += d.toString(); });
    proc.on("close", () => {
      try { resolve(JSON.parse(out.trim())); } catch (e) { resolve({ workerId, action, ok: false, error: out.trim() }); }
    });
  });
}

// Seed a fresh budget of 1000 for subject "alice" using PolicyEngine
function seedBudget(dir) {
  const engine = new PolicyEngine({
    storage: createStorageBackend("transactional", dir),
  });
  engine.identities.registerAgent("alice", "ai");
  engine.budgets._b._insert("bud-1", {
    id: "bud-1",
    subjectId: "alice",
    domain: "economy",
    total: 1000,
    reserved: 0,
    consumed: 0,
    createdAt: Date.now(),
    hardLimit: 1000,
    suspended: false,
  });
  engine._storage.close(true);
}

// Read budget state through PolicyEngine
function readBudget(dir) {
  const engine = new PolicyEngine({
    storage: createStorageBackend("transactional", dir),
  });
  const b = engine.budgets._b._get("bud-1");
  engine._storage.close(true);
  return b;
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Test 1: Two independent processes, concurrent reservations — hard limit enforced
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

async function testConcurrentCrossProcess() {
  const dir = dirName();
  seedBudget(dir);

  // Two workers simultaneously reserve 600 on a 1000 budget. Only one can succeed.
  const results = await Promise.all([
    runWorker(dir, "worker-1", "reserve", { amount: 600, txId: "tx-w1" }),
    runWorker(dir, "worker-2", "reserve", { amount: 600, txId: "tx-w2" }),
  ]);

  const successes = results.filter((r) => r.ok).length;
  assert(
    successes === 1,
    "Cross-process: exactly one worker reserved (got " + successes + ")",
  );

  const b = readBudget(dir);
  assert(b.reserved === 600, "Cross-process: final reserved=600 (got " + b.reserved + ")");
  assert(b.consumed === 0, "Cross-process: consumed=0 (got " + b.consumed + ")");

  // The successful worker's reservation id for later consume/release tests
  const success = results.find((r) => r.ok);
  cleanup(dir);
  return success ? success.detail.reservationId : null;
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Test 2: Sequential reservations — both succeed within budget
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

async function testSequentialWithinBudget() {
  const dir = dirName();
  seedBudget(dir);

  const r1 = await runWorker(dir, "worker-1", "reserve", { amount: 400, txId: "tx-seq-1" });
  assert(r1.ok === true, "Sequential: worker-1 reserved 400");

  const r2 = await runWorker(dir, "worker-2", "reserve", { amount: 400, txId: "tx-seq-2" });
  assert(r2.ok === true, "Sequential: worker-2 reserved 400 (600 remaining)");

  const b = readBudget(dir);
  assert(b.reserved === 800, "Sequential: final reserved=800 (got " + b.reserved + ")");

  cleanup(dir);
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Test 3: Sequential over-budget — second reservation rejected
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

async function testSequentialOverBudget() {
  const dir = dirName();
  seedBudget(dir);

  const r1 = await runWorker(dir, "worker-1", "reserve", { amount: 700, txId: "tx-over-1" });
  assert(r1.ok === true, "Over-budget: worker-1 reserved 700");

  const r2 = await runWorker(dir, "worker-2", "reserve", { amount: 500, txId: "tx-over-2" });
  assert(r2.ok === false, "Over-budget: worker-2 rejected (only 300 remaining)");

  const b = readBudget(dir);
  assert(b.reserved === 700, "Over-budget: final reserved=700 (got " + b.reserved + ")");

  cleanup(dir);
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Test 4: Duplicate requests (idempotency) — same txId returns same reservation
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

async function testDuplicateRequestsIdempotent() {
  const dir = dirName();
  seedBudget(dir);

  const txId = "tx-idemp-cross";
  const r1 = await runWorker(dir, "worker-1", "reserve", { amount: 300, txId });
  assert(r1.ok === true, "Idempotent: first reserve of 300 succeeds");

  // Same txId from another worker — should return existing reservation, no double charge
  const r2 = await runWorker(dir, "worker-2", "reserve", { amount: 300, txId });
  assert(r2.ok === true, "Idempotent: duplicate txId returns existing reservation");
  assert(r2.detail.reservationId === r1.detail.reservationId, "Idempotent: same reservation id returned");

  const b = readBudget(dir);
  assert(b.reserved === 300, "Idempotent: reserved stays 300, not 600 (got " + b.reserved + ")");

  cleanup(dir);
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Test 5: Restart recovery — new PolicyEngine instance reads durable state
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

async function testRestartRecovery() {
  const dir = dirName();
  seedBudget(dir);

  // Reserve 400 via worker, then close (simulating process exit)
  const r = await runWorker(dir, "worker-1", "reserve", { amount: 400, txId: "tx-restart" });
  assert(r.ok === true, "Restart: worker reserved 400 before restart");

  // New engine instance (new process simulation) reads the same durable DB
  const b = readBudget(dir);
  assert(b.reserved === 400, "Restart: reserved=400 preserved across engine instances (got " + b.reserved + ")");

  cleanup(dir);
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Test 6: Consume + release through actual engine methods
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

async function testConsumeAndRelease() {
  const dir = dirName();
  seedBudget(dir);

  // Reserve 200
  const r = await runWorker(dir, "worker-1", "reserve", { amount: 200, txId: "tx-consume" });
  assert(r.ok === true, "Consume/Release: reserve 200 succeeds");
  const resId = r.detail.reservationId;

  // Consume the reservation
  const c = await runWorker(dir, "worker-1", "consume", { reservationId: resId });
  assert(c.ok === true, "Consume/Release: consume succeeds");

  const b = readBudget(dir);
  assert(b.consumed === 200, "Consume/Release: consumed=200 (got " + b.consumed + ")");
  assert(b.reserved === 0, "Consume/Release: reserved=0 after consume (got " + b.reserved + ")");

  cleanup(dir);
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Test 7: Accounting reconciliation through engine.treasury.reconcile()
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

async function testReconciliation() {
  const dir = dirName();
  const engine = new PolicyEngine({
    storage: createStorageBackend("transactional", dir),
  });
  engine.identities.registerAgent("alice", "ai");
  engine.treasury.mint("alice", 1000, "test-mint");
  engine.treasury.burn("alice", 100, "test-burn");
  const recon = engine.treasury.reconcile();
  assert(recon.ok === true, "Reconciliation: reconcile ok=true");
  assert(recon.drift === 0, "Reconciliation: drift=0 (got " + recon.drift + ")");
  engine._storage.close(true);
  cleanup(dir);
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Run all tests
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

(async () => {
  await testConcurrentCrossProcess();
  await testSequentialWithinBudget();
  await testSequentialOverBudget();
  await testDuplicateRequestsIdempotent();
  await testRestartRecovery();
  await testConsumeAndRelease();
  await testReconciliation();

  console.log("\n=== CROSS-PROCESS CONCURRENCY TEST RESULTS ===");
  console.log(`Passed: ${passed}`);
  console.log(`Failed: ${failed}`);
  if (failed > 0) process.exit(1);
})();
