// FRONTIER Secure Token Harness — Regression Tests for Phase 9E Findings
//
// Failing-first regression tests for each finding. These tests verify the
// remediation is in place. If any finding were reverted, these tests would fail.
//
// Run: node tests/regression-tests.js

"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");

const SERVER_PATH = path.join("C:\\Users\\domin\\Downloads\\testLM\\FRONTIERNeXt\\.kilo\\mcp\\server.js");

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

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// MCP client helper — server identity comes from env vars, NOT initialize params
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

function spawnServer(opts = {}) {
  const env = {
    ...process.env,
    FRONTIER_MCP_TEST_MODE: opts.testMode === false ? "0" : "1",
    // Each test run gets its own disposable storage dir — never contaminates
    // persistent application state. Tests that need cross-restart persistence
    // pass their own FRONTIER_MCP_STORAGE_DIR.
    FRONTIER_MCP_STORAGE_DIR: opts.storageDir || fs.mkdtempSync(path.join(os.tmpdir(), "frontier-regress-")),
  };
  if (opts.trustedCallerId !== undefined) {
    env.FRONTIER_MCP_TRUSTED_CALLER_ID = opts.trustedCallerId;
  } else {
    delete env.FRONTIER_MCP_TRUSTED_CALLER_ID;
  }
  const proc = spawn("node", [SERVER_PATH], { stdio: ["pipe", "pipe", "pipe"], env });
  const state = { buf: "" };
  proc.stdout.on("data", (d) => { state.buf += d.toString(); });
  proc.stderr.on("data", () => {});
  return { proc, state, env };
}

function sendAndWait(proc, state, obj, timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    proc.stdin.write(JSON.stringify(obj) + "\n");
    const start = Date.now();
    const check = () => {
      const idx = state.buf.indexOf("\n");
      if (idx >= 0) {
        const line = state.buf.substring(0, idx);
        state.buf = state.buf.substring(idx + 1);
        try { resolve(JSON.parse(line)); } catch (e) { reject(new Error("Parse: " + line)); }
        return;
      }
      if (Date.now() - start > timeoutMs) { reject(new Error("Timeout")); return; }
      setTimeout(check, 100);
    };
    check();
  });
}

async function initServer(proc, state) {
  // callerId and setupTestGrants are NOT accepted from initialize params.
  // Identity comes from FRONTIER_MCP_TRUSTED_CALLER_ID env var (set at spawn).
  const init = await sendAndWait(proc, state, {
    jsonrpc: "2.0", id: 1, method: "initialize",
    params: {
      protocolVersion: "2024-11-05",
      capabilities: {},
      clientInfo: { name: "test", version: "1.0" },
    },
  });
  proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "initialized", params: {} }) + "\n");
  return init;
}

async function callTool(proc, state, name, args = {}, timeoutMs = 5000) {
  return await sendAndWait(proc, state, {
    jsonrpc: "2.0", id: Date.now(), method: "tools/call",
    params: { name, arguments: args },
  }, timeoutMs);
}

function stopServer(proc) {
  try { proc.stdin.end(); } catch {}
  try { proc.kill(); } catch {}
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
// FINDING 1: Caller identity — subjectId from args cannot determine auth identity
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

async function testFinding1CallerIdentity() {
  console.log("\n--- Finding 1: Caller Identity ---");

  // Test 1a: No trusted caller → authorization_required
  {
    const { proc, state } = spawnServer({ trustedCallerId: undefined });
    try {
      await initServer(proc, state);
      const res = await callTool(proc, state, "combat.simulate", {
        attacker: { troops: 1 }, defender: { defenseLevel: 1 },
      });
      assert(res.error && res.error.message && res.error.message.includes("authorization_required"),
        "F1a: No trusted caller → authorization_required");
    } finally { stopServer(proc); }
  }

  // Test 1b: Unauthorized caller → authorization_denied
  {
    const { proc, state } = spawnServer({ trustedCallerId: "agent:unknown" });
    try {
      await initServer(proc, state);
      const res = await callTool(proc, state, "combat.simulate", {
        attacker: { troops: 1 }, defender: { defenseLevel: 1 },
      });
      assert(res.error && res.error.message && res.error.message.includes("authorization_denied"),
        "F1b: Unauthorized caller → authorization_denied");
    } finally { stopServer(proc); }
  }

  // Test 1c: subjectId in args cannot override callerId
  {
    const { proc, state } = spawnServer({ trustedCallerId: "agent:unknown" });
    try {
      await initServer(proc, state);
      const res = await callTool(proc, state, "combat.simulate", {
        subjectId: "agent:studio", // trying to use subjectId as auth identity
        attacker: { troops: 1 }, defender: { defenseLevel: 1 },
      });
      assert(res.error && res.error.message && res.error.message.includes("authorization_denied"),
        "F1c: subjectId in args cannot override callerId for authorization");
    } finally { stopServer(proc); }
  }

  // Test 1d: Authorized caller succeeds (test grants via FRONTIER_MCP_TEST_MODE=1)
  {
    const { proc, state } = spawnServer({ trustedCallerId: "agent:studio" });
    try {
      await initServer(proc, state);
      const res = await callTool(proc, state, "combat.simulate", {
        attacker: { troops: 10, iron: 100, fuel: 100, commanderBonus: 30 },
        defender: { defenseLevel: 3, commanderBonus: 10 }, biome: "plains", seed: 42,
      });
      assert(!res.error, "F1d: Authorized caller + test grants → success");
      assert(res.result && res.result.content, "F1d: Valid result returned");
    } finally { stopServer(proc); }
  }
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// FINDING 2: Deny by default — all tools have explicit permission mappings
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

async function testFinding2DenyByDefault() {
  console.log("\n--- Finding 2: Deny By Default ---");

  // Test 2a: All registered tools return results when called with authorized caller
  {
    const { proc, state } = spawnServer({ trustedCallerId: "agent:studio" });
    try {
      await initServer(proc, state);
      const list = await sendAndWait(proc, state, {
        jsonrpc: "2.0", id: 1, method: "tools/list",
      });
      const tools = (list.result?.tools || []).map((t) => t.name);
      assert(tools.length >= 10, "F2a: At least 10 tools registered");

      let allHaveMapping = true;
      for (const tool of tools) {
        const res = await callTool(proc, state, tool, {});
        if (res.error && res.error.message && res.error.message.includes("no explicit permission policy")) {
          allHaveMapping = false;
          console.error("  Tool without permission mapping:", tool);
        }
      }
      assert(allHaveMapping, "F2a: All registered tools have explicit permission mappings");
    } finally { stopServer(proc); }
  }

  // Test 2b: Unauthorized caller on any tool → authorization_denied (not silent pass)
  {
    const { proc, state } = spawnServer({ trustedCallerId: "agent:unknown" });
    try {
      await initServer(proc, state);
      const res = await callTool(proc, state, "security.status", {});
      assert(res.error && res.error.message && res.error.message.includes("authorization_denied"),
        "F2b: Unauthorized caller denied on security.status");
    } finally { stopServer(proc); }
  }
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// FINDING 3: Durable transaction idempotency across all reservation states
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

async function testFinding3DurableIdempotency() {
  console.log("\n--- Finding 3: Durable Transaction Idempotency ---");
  const { PolicyEngine } = require("../engine/policy-engine");
  const { createStorageBackend } = require("../engine/storage");

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "frontier-regress-idem-"));

  // Helper: register an agent only if not already present (persistent dir
  // may already contain the agent from a previous sub-test engine instance).
  function safeRegister(engine, agentId, type = "ai") {
    try {
      engine.identities.registerAgent(agentId, type);
    } catch (e) {
      if (e.message !== "agent_exists") throw e;
    }
  }

  try {
    // F3a: Reserved state — repeat txId returns existing reservation
    {
      const engine = new PolicyEngine({
        storage: createStorageBackend("transactional", dir),
      });
      safeRegister(engine, "alice", "ai");
      engine.budgets._b._insert("bud-1", {
        id: "bud-1", subjectId: "alice", domain: "economy",
        total: 1000, reserved: 0, consumed: 0,
        createdAt: Date.now(), hardLimit: 1000, suspended: false,
      });

      const r1 = engine.budgets.reserveIdempotent("bud-1", 300, "tx-reserved");
      assert(r1.status === "reserved", "F3a: First reserve creates reserved reservation");
      assert(r1.amount === 300, "F3a: Amount is 300");

      const r2 = engine.budgets.reserveIdempotent("bud-1", 300, "tx-reserved");
      assert(r2.id === r1.id, "F3a: Same txId returns same reservation (reserved state)");
      assert(r2.status === "reserved", "F3a: Returned reservation still reserved");

      // Budget not double-charged
      const b = engine.budgets._b._get("bud-1");
      assert(b.reserved === 300, "F3a: Budget reserved=300, not 600 (got " + b.reserved + ")");

      engine._storage.close(true);
    }

    // F3b: Consumed state — repeat txId returns existing reservation (no new charge)
    {
      const engine = new PolicyEngine({
        storage: createStorageBackend("transactional", dir),
      });
      safeRegister(engine, "alice", "ai");
      engine.budgets._b._insert("bud-1", {
        id: "bud-1", subjectId: "alice", domain: "economy",
        total: 1000, reserved: 0, consumed: 0,
        createdAt: Date.now(), hardLimit: 1000, suspended: false,
      });

      const r1 = engine.budgets.reserveIdempotent("bud-1", 200, "tx-consumed");
      assert(r1.status === "reserved", "F3b: First reserve succeeds");

      const consumed = engine.budgets.consume(r1.id);
      assert(consumed.status === undefined || consumed.consumed === 200, "F3b: Consume succeeds");

      // Repeat same txId — must return existing consumed reservation, not create new
      const r2 = engine.budgets.reserveIdempotent("bud-1", 200, "tx-consumed");
      assert(r2.id === r1.id, "F3b: Same txId returns same reservation (consumed state)");
      assert(r2.status === "consumed", "F3b: Returned reservation is consumed");

      const b = engine.budgets._b._get("bud-1");
      assert(b.reserved === 0, "F3b: reserved=0 after consume (got " + b.reserved + ")");
      assert(b.consumed === 200, "F3b: consumed=200 (got " + b.consumed + ")");

      engine._storage.close(true);
    }

    // F3c: Released state — repeat txId returns existing reservation
    {
      const engine = new PolicyEngine({
        storage: createStorageBackend("transactional", dir),
      });
      safeRegister(engine, "alice", "ai");
      engine.budgets._b._insert("bud-1", {
        id: "bud-1", subjectId: "alice", domain: "economy",
        total: 1000, reserved: 0, consumed: 0,
        createdAt: Date.now(), hardLimit: 1000, suspended: false,
      });

      const r1 = engine.budgets.reserveIdempotent("bud-1", 150, "tx-released");
      assert(r1.status === "reserved", "F3c: First reserve succeeds");

      const released = engine.budgets.release(r1.id);
      assert(released.released === 150, "F3c: Release succeeds");

      const r2 = engine.budgets.reserveIdempotent("bud-1", 150, "tx-released");
      assert(r2.id === r1.id, "F3c: Same txId returns same reservation (released state)");
      assert(r2.status === "released", "F3c: Returned reservation is released");

      engine._storage.close(true);
    }

    // F3d: Conflicting amount reuse — same txId, different amount → error
    {
      const engine = new PolicyEngine({
        storage: createStorageBackend("transactional", dir),
      });
      safeRegister(engine, "alice", "ai");
      engine.budgets._b._insert("bud-1", {
        id: "bud-1", subjectId: "alice", domain: "economy",
        total: 1000, reserved: 0, consumed: 0,
        createdAt: Date.now(), hardLimit: 1000, suspended: false,
      });

      const r1 = engine.budgets.reserveIdempotent("bud-1", 100, "tx-conflict");
      assert(r1.status === "reserved", "F3d: First reserve of 100 succeeds");

      let conflictError = false;
      try {
        engine.budgets.reserveIdempotent("bud-1", 500, "tx-conflict");
      } catch (e) {
        conflictError = e.message === "txid_conflicting_amount";
      }
      assert(conflictError, "F3d: Conflicting amount for same txId throws txid_conflicting_amount");

      // Budget not double-charged
      const b = engine.budgets._b._get("bud-1");
      assert(b.reserved === 100, "F3d: Budget reserved=100, not 600 (got " + b.reserved + ")");

      engine._storage.close(true);
    }

    // F3e: New txId for genuinely new reservation — allowed
    {
      const engine = new PolicyEngine({
        storage: createStorageBackend("transactional", dir),
      });
      safeRegister(engine, "alice", "ai");
      engine.budgets._b._insert("bud-1", {
        id: "bud-1", subjectId: "alice", domain: "economy",
        total: 1000, reserved: 0, consumed: 0,
        createdAt: Date.now(), hardLimit: 1000, suspended: false,
      });

      const r1 = engine.budgets.reserveIdempotent("bud-1", 100, "tx-new-1");
      const r2 = engine.budgets.reserveIdempotent("bud-1", 100, "tx-new-2");
      assert(r1.id !== r2.id, "F3e: Different txId creates different reservation");

      const b = engine.budgets._b._get("bud-1");
      assert(b.reserved === 200, "F3e: Budget reserved=200 (got " + b.reserved + ")");

      engine._storage.close(true);
    }

    // F3f: Process restart — idempotency survives engine instance recreation
    {
      const engine1 = new PolicyEngine({
        storage: createStorageBackend("transactional", dir),
      });
      safeRegister(engine1, "alice", "ai");
      engine1.budgets._b._insert("bud-1", {
        id: "bud-1", subjectId: "alice", domain: "economy",
        total: 1000, reserved: 0, consumed: 0,
        createdAt: Date.now(), hardLimit: 1000, suspended: false,
      });
      engine1.budgets.reserveIdempotent("bud-1", 75, "tx-restart");
      engine1._storage.close(true);

      // New engine instance (simulates process restart) — same durable DB
      const engine2 = new PolicyEngine({
        storage: createStorageBackend("transactional", dir),
      });
      const r2 = engine2.budgets.reserveIdempotent("bud-1", 75, "tx-restart");
      assert(r2.status === "reserved", "F3f: Restart — same txId returns existing reservation");
      assert(r2.amount === 75, "F3f: Restart — amount preserved");

      const b = engine2.budgets._b._get("bud-1");
      assert(b.reserved === 75, "F3f: Restart — reserved=75, not 150 (got " + b.reserved + ")");

      engine2._storage.close(true);
    }

    // F3g: Simultaneous retries — two processes, same txId, only one wins
    // (tested via cross-process-concurrency-tests.js; here we verify the
    // engine-level guard against same-txId duplicate creation)
    {
      const engine = new PolicyEngine({
        storage: createStorageBackend("transactional", dir),
      });
      safeRegister(engine, "alice", "ai");
      engine.budgets._b._insert("bud-1", {
        id: "bud-1", subjectId: "alice", domain: "economy",
        total: 1000, reserved: 0, consumed: 0,
        createdAt: Date.now(), hardLimit: 1000, suspended: false,
      });

      const r1 = engine.budgets.reserveIdempotent("bud-1", 50, "tx-simul");
      const r2 = engine.budgets.reserveIdempotent("bud-1", 50, "tx-simul");
      assert(r1.id === r2.id, "F3g: Simultaneous same-txId returns same reservation");

      const b = engine.budgets._b._get("bud-1");
      assert(b.reserved === 50, "F3g: Simultaneous — reserved=50, not 100 (got " + b.reserved + ")");

      engine._storage.close(true);
    }

  } finally {
    cleanup(dir);
  }
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// FINDING 4: Network identity — ASA IDs categorized, not hardcoded as authoritative
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

async function testFinding4NetworkIdentity() {
  console.log("\n--- Finding 4: Network Identity ---");

  // Test 4a: chain.localnetStatus does not mark any ASA ID as authoritative
  {
    const { proc, state } = spawnServer({ trustedCallerId: "agent:studio" });
    try {
      await initServer(proc, state);
      const res = await callTool(proc, state, "chain.localnetStatus", {});
      assert(!res.error, "F4a: chain.localnetStatus call succeeds");
      const data = JSON.parse(res.result.content[0].text);
      assert(data.asaIdAuthoritative === false,
        "F4a: asaIdAuthoritative is false");
    } finally { stopServer(proc); }
  }
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Run all tests
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

(async () => {
  await testFinding1CallerIdentity();
  await testFinding2DenyByDefault();
  await testFinding3DurableIdempotency();
  await testFinding4NetworkIdentity();

  console.log("\n=== REGRESSION TEST RESULTS ===");
  console.log(`Passed: ${passed}`);
  console.log(`Failed: ${failed}`);
  if (failed > 0) process.exit(1);
})();
