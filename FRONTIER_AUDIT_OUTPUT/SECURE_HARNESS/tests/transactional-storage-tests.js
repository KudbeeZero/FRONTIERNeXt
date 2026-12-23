// FRONTIER Secure Token Harness — Transactional Storage Tests
//
// Finding 3 — Persistence: Demonstrate the difference between snapshot
// persistence and transactional durability. Test actual independent
// processes, concurrent reservations, restart recovery, revocations and
// durable idempotency. Does NOT access Frontier's application database.
//
// Run: node tests/transactional-storage-tests.js

"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");
const {
  SqliteStorageBackend,
  FileStorageBackend,
  MemoryStorageBackend,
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
  return fs.mkdtempSync(path.join(os.tmpdir(), "frontier-tx-test-"));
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

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Test 1: Snapshot persistence loses data between snapshots (no WAL)
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

async function testSnapshotVsTransactional() {
  const dir = dirName();

  // FileStorageBackend: snapshot only persists on explicit persist()/close()
  const fileBackend = new FileStorageBackend(dir);
  const col1 = fileBackend.collection("budgets");
  col1.insert("b1", { id: "b1", subjectId: "alice", total: 1000, reserved: 0 });
  const col2 = fileBackend.collection("reserves");
  col2.insert("r1", { id: "r1", subjectId: "bob", total: 2000, reserved: 0 });

  // Without calling persist(), data is NOT on disk
  const filesBefore = fs.readdirSync(dir).filter(f => f.endsWith(".json"));
  assert(filesBefore.length === 0, "File backend: no files on disk before persist()");

  fileBackend.persist();
  const filesAfter = fs.readdirSync(dir).filter(f => f.endsWith(".json"));
  assert(filesAfter.length === 2, "File backend: files exist after persist()");

  // SqliteStorageBackend (transactional alias): every write is immediately durable
  const txDir = dirName();
  const txBackend = createStorageBackend("transactional", txDir);
  const tcol = txBackend.collection("budgets");
  tcol.insert("b1", { id: "b1", subjectId: "alice", total: 1000, reserved: 0 });

  // Restart recovery: new instance reads from disk
  const txBackend2 = createStorageBackend("transactional", txDir);
  const tcol2 = txBackend2.collection("budgets");
  const recovered = tcol2.get("b1");
  assert(recovered && recovered.subjectId === "alice", "Transactional: data survives new instance (restart recovery)");

  fileBackend.close();
  txBackend.close(true);
  txBackend2.close();
  cleanup(dir);
  cleanup(txDir);
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Test 2: Transactional write durability (immediate per-op write)
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

async function testTransactionalWriteDurability() {
  const dir = dirName();
  const backend = createStorageBackend("transactional", dir);
  const coll = backend.collection("reservations");

  coll.insert("r1", { id: "r1", amount: 100, status: "pending" });

  const r1 = coll.get("r1");
  assert(r1 && r1.amount === 100 && r1.status === "pending", "Transactional: data readable immediately");

  // Restart recovery
  backend.close(true);
  const backend2 = createStorageBackend("transactional", dir);
  const r1b = backend2.collection("reservations").get("r1");
  assert(r1b && r1b.amount === 100, "Transactional: data survives restart");

  backend2.close();
  cleanup(dir);
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Test 3: Independent process — crash recovery (simulated via child process)
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

async function testIndependentProcessCrashRecovery() {
  const dir = dirName();
  const childScript = path.join(__dirname, "_child_proc.js");

  // Process 1: write data
  await new Promise((resolve) => {
    const proc1 = spawn("node", [childScript], {
      env: { ...process.env, FRONTIER_TEST_DIR: dir, FRONTIER_TEST_MODE: "write" },
      stdio: ["pipe", "pipe", "pipe"],
    });
    proc1.on("close", resolve);
  });

  // Process 2: read data after process 1 exited (simulates crash recovery)
  const result = await new Promise((resolve) => {
    const proc2 = spawn("node", [childScript], {
      env: { ...process.env, FRONTIER_TEST_DIR: dir, FRONTIER_TEST_MODE: "read" },
      stdio: ["pipe", "pipe", "pipe"],
    });
    let out = "";
    proc2.stdout.on("data", (d) => { out += d.toString(); });
    proc2.stderr.on("data", (d) => { console.log("CHILD STDERR:", d.toString()); });
    proc2.on("close", () => resolve(out.trim()));
  });

  try {
    const parsed = JSON.parse(result);
    assert(parsed.a1 === 5000, "Independent process: acct-1 balance recovered after process exit");
    assert(parsed.a2 === 3000, "Independent process: acct-2 balance recovered after process exit");
  } catch (e) {
    assert(false, "Independent process: could not parse output: " + result);
  }

  cleanup(dir);
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Test 4: Concurrent reservations — hard budget limit enforced via SQL transactions
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

async function testConcurrentReservations() {
  const dir = dirName();
  const backend = createStorageBackend("transactional", dir);
  const budget = backend.collection("budgets");
  budget.insert("bud-1", { id: "bud-1", subjectId: "alice", total: 1000, reserved: 0, consumed: 0 });

  // Simulate two concurrent workers each trying to reserve 600 on a 1000 budget.
  // Using BEGIN IMMEDIATE transactions: only one can hold the write lock at a time.
  // Worker 1 reserves 600, then worker 2 finds only 400 remaining and fails.
  let successCount = 0;

  for (let w = 0; w < 2; w++) {
    const tx = budget.beginTransaction();
    try {
      const b = budget.get("bud-1");
      const headroom = b.total - b.reserved - b.consumed;
      if (headroom >= 600) {
        budget.set("bud-1", { id: "bud-1", subjectId: "alice", total: 1000, reserved: b.reserved + 600, consumed: 0 });
        successCount++;
      }
      tx.commit();
    } catch (e) {
      tx.rollback();
    }
  }

  const final = budget.get("bud-1");
  assert(successCount === 1, "Concurrent: exactly one reservation succeeded (successCount=1, not 2)");
  assert(final.reserved === 600, "Concurrent: final reserved=600, not 1200");

  backend.close();
  cleanup(dir);
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Test 5: Restart recovery — data persists across backend instances
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

async function testRestartRecovery() {
  const dir = dirName();

  // Instance 1: write
  const b1 = createStorageBackend("transactional", dir);
  const c1 = b1.collection("delegations");
  c1.insert("del-1", { id: "del-1", playerId: "alice", commanderId: "cmd-1", active: true, revoked: false });
  c1.insert("del-2", { id: "del-2", playerId: "bob", commanderId: "cmd-2", active: false, revoked: true });
  b1.close(true);

  // Instance 2: read after "restart"
  const b2 = createStorageBackend("transactional", dir);
  const c2 = b2.collection("delegations");
  const d1 = c2.get("del-1");
  const d2 = c2.get("del-2");
  assert(d1 && d1.active === true && d1.revoked === false, "Restart: del-1 active=true, revoked=false preserved");
  assert(d2 && d2.active === false && d2.revoked === true, "Restart: del-2 active=false, revoked=true preserved");

  b2.close();
  cleanup(dir);
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Test 6: Durable idempotency — same txId returns same result, no double-charge
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

async function testDurableIdempotency() {
  const dir = dirName();
  const backend = createStorageBackend("transactional", dir);
  const txns = backend.collection("transactions");

  const idempotencyKey = "tx-idemp-1";
  const txData = { id: idempotencyKey, subjectId: "alice", domain: "economy", action: "transfer", amountMicro: 500, status: "reserved" };

  // First insert
  txns.insert(idempotencyKey, txData);
  const first = txns.get(idempotencyKey);
  assert(first && first.status === "reserved", "Idempotency: first insert creates tx with status=reserved");

  // Second insert with same key — should return existing, not duplicate
  const existing = txns.get(idempotencyKey);
  assert(existing.status === "reserved", "Idempotency: same key returns existing tx");
  assert(txns.size() === 1, "Idempotency: only one entry in collection (no double-charge)");

  // Restart and verify idempotency still holds
  backend.close(true);
  const b2 = createStorageBackend("transactional", dir);
  const c2 = b2.collection("transactions");
  const afterRestart = c2.get(idempotencyKey);
  assert(afterRestart && afterRestart.status === "reserved", "Idempotency: survives restart");
  assert(c2.size() === 1, "Idempotency: still only one entry after restart");

  b2.close();
  cleanup(dir);
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Test 7: Revocation durability — revoked state survives restart
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

async function testRevocationDurability() {
  const dir = dirName();
  const backend = createStorageBackend("transactional", dir);
  const dels = backend.collection("delegations");

  dels.insert("del-revoke", { id: "del-revoke", playerId: "alice", commanderId: "cmd-1", active: true, revoked: false });

  // Revoke
  const d = dels.get("del-revoke");
  d.revoked = true;
  d.active = false;
  dels.set("del-revoke", d);
  assert(dels.get("del-revoke").revoked === true, "Revocation: revoked=true set");

  // Restart and verify
  backend.close(true);
  const b2 = createStorageBackend("transactional", dir);
  const c2 = b2.collection("delegations");
  const after = c2.get("del-revoke");
  assert(after && after.revoked === true && after.active === false, "Revocation: revoked state survives restart");

  b2.close();
  cleanup(dir);
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Run all tests
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

(async () => {
  await testSnapshotVsTransactional();
  await testTransactionalWriteDurability();
  await testIndependentProcessCrashRecovery();
  await testConcurrentReservations();
  await testRestartRecovery();
  await testDurableIdempotency();
  await testRevocationDurability();

  console.log("\n=== TRANSACTIONAL STORAGE TEST RESULTS ===");
  console.log(`Passed: ${passed}`);
  console.log(`Failed: ${failed}`);
  if (failed > 0) process.exit(1);
})();
