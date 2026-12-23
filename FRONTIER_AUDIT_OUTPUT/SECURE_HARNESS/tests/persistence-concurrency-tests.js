// FRONTIER Phase 8 — Persistence & Concurrency Test Harness
//
// Isolated, synthetic, disposable local storage. No connection to Frontier's
// actual database. All state is JSON files in a temp directory. Process restart
// is simulated by serialize->destroy->deserialize.
//
// Verifies:
//   1. Budget reservations survive restart.
//   2. Duplicate operations remain rejected after restart.
//   3. Concurrent requests cannot exceed a shared budget.
//   4. Two independent workers cannot spend the same reservation.
//   5. Revoked delegations remain revoked after restart.
//   6. Emergency suspension survives restart.
//   7. Interrupted transactions enter reconciliation.
//   8. Audit history remains consistent across restart.

"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const assert = require("assert");

const {
  PolicyEngine, MICRO_PER_ASCEND, micro, ascend, DOMAIN, TX_STATUS,
} = require("../engine/policy-engine");

let passed = 0;
let failed = 0;

function test(name, fn) {
  try { fn(); passed++; console.log(`PASS: ${name}`); }
  catch (e) { failed++; console.log(`FAIL: ${name} — ${e.message}`); }
}
function assertOk(cond, msg) { assert.ok(cond, msg); }
function assertEqual(a, b, msg) { assert.strictEqual(a, b, msg); }
function assertThrows(fn, msg) { assert.throws(fn, msg); }

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Synthetic persistent store (JSON files in temp dir)
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

const STORE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "frontier-harness-"));
function storePath(name) { return path.join(STORE_DIR, `${name}.json`); }

function writeJson(name, data) {
  fs.writeFileSync(storePath(name), JSON.stringify(data, null, 2));
}
function readJson(name) {
  const p = storePath(name);
  if (!fs.existsSync(p)) return undefined;
  return JSON.parse(fs.readFileSync(p, "utf8"));
}

// Snapshot a PolicyEngine's critical stores to JSON.
function snapshot(eng) {
  return {
    identities: {
      agents: Array.from(eng.identities.agents.entries()).map(([id, v]) => [id, v]),
      players: Array.from(eng.identities.players.entries()).map(([id, v]) => [id, v]),
    },
    permissions: {
      grants: Array.from(eng.permissions.grants.entries()).map(([id, v]) => [id, v]),
    },
    tokens: {
      tokens: Array.from(eng.tokens.tokens.entries()).map(([id, v]) => [id, v]),
    },
    budgets: {
      budgets: Array.from(eng.budgets.budgets.entries()).map(([id, v]) => [id, v]),
      reservations: Array.from(eng.budgets.reservations.entries()).map(([id, v]) => [id, v]),
    },
    treasury: {
      accounts: Array.from(eng.treasury.accounts.entries()).map(([id, v]) => [id, v]),
      issuance: eng.treasury.issuance,
      burned: eng.treasury.burned,
      reserves: Array.from(eng.treasury.reserves.entries()).map(([id, v]) => [id, v]),
      allocations: eng.treasury.allocations,
      history: eng.treasury.history,
    },
    delegations: {
      delegations: Array.from(eng.delegations.delegations.entries()).map(([id, v]) => [
        id, {
          ...v,
          approvedActions: Array.from(v.approvedActions),
          approvedRecipients: Array.from(v.approvedRecipients),
          history: v.history,
        },
      ]),
    },
    transactions: {
      txns: Array.from(eng.transactions.txns.entries()).map(([id, v]) => [id, v]),
      byIdempotencyKey: Array.from(eng.transactions.byIdempotencyKey.entries()).map(([k, v]) => [k, v]),
    },
    ts: Date.now(),
  };
}

// Restore a PolicyEngine from a JSON snapshot.
function restore(snap) {
  const eng = new PolicyEngine();

  // Identities
  for (const [id, v] of snap.identities.agents) eng.identities.agents.set(id, v);
  for (const [id, v] of snap.identities.players) eng.identities.players.set(id, v);

  // Permissions
  const grantsBySubject = {};
  for (const [id, g] of snap.permissions.grants) {
    if (!grantsBySubject[g.subjectId]) grantsBySubject[g.subjectId] = [];
    grantsBySubject[g.subjectId].push(id);
  }
  for (const [subj, ids] of Object.entries(grantsBySubject)) {
    eng.permissions.bySubject.set(subj, { subjectId: subj, grantIds: ids });
  }

  // Tokens
  const tokensBySubject = {};
  for (const [id, t] of snap.tokens.tokens) {
    if (!tokensBySubject[t.subjectId]) tokensBySubject[t.subjectId] = [];
    tokensBySubject[t.subjectId].push(id);
  }
  for (const [subj, ids] of Object.entries(tokensBySubject)) {
    eng.tokens.bySubject.set(subj, { subjectId: subj, tokenIds: ids });
  }

  // Budgets + reservations
  for (const [id, v] of snap.budgets.budgets) eng.budgets.budgets.set(id, v);
  for (const [id, v] of snap.budgets.reservations) eng.budgets.reservations.set(id, v);
  const budgetBySubject = {};
  for (const [id, b] of snap.budgets.budgets) {
    if (!budgetBySubject[b.subjectId]) budgetBySubject[b.subjectId] = [];
    budgetBySubject[b.subjectId].push(id);
  }
  for (const [subj, ids] of Object.entries(budgetBySubject)) {
    eng.budgets.bySubject.set(subj, { subjectId: subj, budgetIds: ids });
  }

  // Treasury
  for (const [id, v] of snap.treasury.accounts) eng.treasury.accounts.set(id, v);
  eng.treasury.issuance = snap.treasury.issuance;
  eng.treasury.burned = snap.treasury.burned;
  for (const [id, v] of snap.treasury.reserves) eng.treasury.reserves.set(id, v);
  eng.treasury.allocations = snap.treasury.allocations;
  eng.treasury.history = snap.treasury.history;

  // Delegations
  for (const [id, v] of snap.delegations.delegations) {
    eng.delegations.delegations.set(id, {
      ...v,
      approvedActions: Array.isArray(v.approvedActions) ? v.approvedActions : [],
      approvedRecipients: Array.isArray(v.approvedRecipients) ? v.approvedRecipients : [],
      history: v.history,
    });
  }
  const delegationsByPlayer = {};
  for (const [id, d] of snap.delegations.delegations) {
    if (!delegationsByPlayer[d.playerId]) delegationsByPlayer[d.playerId] = [];
    delegationsByPlayer[d.playerId].push(d.id);
  }
  for (const [player, ids] of Object.entries(delegationsByPlayer)) {
    eng.delegations.byPlayer.set(player, { playerId: player, delegationIds: ids });
  }

  // Transactions
  for (const [id, v] of snap.transactions.txns) eng.transactions.txns.set(id, v);
  for (const [k, v] of snap.transactions.byIdempotencyKey) eng.transactions.byIdempotencyKey.set(k, v);

  return eng;
}

function persist(eng, tag) { writeJson(`state-${tag}`, snapshot(eng)); }
function loadPersisted(tag) { return restore(readJson(`state-${tag}`)); }

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// TESTS
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

// 1. Budget reservations survive restart.
test("budget reservation survives simulated restart", () => {
  const eng = new PolicyEngine();
  eng.identities.registerAgent("agent-1", "ai");
  const b = eng.budgets.createBudget("agent-1", DOMAIN.AI, micro(1000), micro(1000));
  const r = eng.budgets.reserve(b.id, micro(300), "tx-survive");
  assertEqual(eng.budgets.remaining(b.id), micro(700));

  persist(eng, "restart-1");
  const eng2 = loadPersisted("restart-1");

  const b2 = eng2.budgets.listForSubject("agent-1")[0];
  assertEqual(b2.reserved, micro(300), "reserved amount persisted");
  assertEqual(b2.consumed, 0, "consumed persisted as zero");
  assertEqual(eng2.budgets.remaining(b2.id), micro(700), "remaining headroom persisted");
  const r2 = eng2.budgets.reservations.get(r.id);
  assertOk(!!r2, "reservation record persisted");
  assertEqual(r2.status, "reserved", "reservation status persisted");
});

// 2. Duplicate operations remain rejected after restart (idempotency).
test("idempotent duplicate reserve rejected after restart", () => {
  const eng = new PolicyEngine();
  eng.identities.registerAgent("agent-1", "ai");
  const b = eng.budgets.createBudget("agent-1", DOMAIN.AI, micro(1000), micro(1000));
  const r1 = eng.budgets.reserveIdempotent(b.id, micro(300), "tx-idem");
  const r2 = eng.budgets.reserveIdempotent(b.id, micro(300), "tx-idem");
  assertEqual(r1.id, r2.id, "same reservation returned pre-restart");
  assertEqual(eng.budgets.remaining(b.id), micro(700), "charged once pre-restart");

  persist(eng, "restart-2");
  const eng2 = loadPersisted("restart-2");

  const b2 = eng2.budgets.listForSubject("agent-1")[0];
  assertEqual(b2.reserved, micro(300), "still reserved after restart");
  const r3 = eng2.budgets.reserveIdempotent(b2.id, micro(300), "tx-idem");
  assertEqual(r3.id, r1.id, "idempotent returns same reservation post-restart");
  assertEqual(eng2.budgets.remaining(b2.id), micro(700), "not double-charged after restart");
});

// 3. Concurrent requests cannot exceed shared budget.
test("concurrent reservations cannot exceed shared budget", () => {
  const eng = new PolicyEngine();
  eng.identities.registerAgent("agent-1", "ai");
  const b = eng.budgets.createBudget("agent-1", DOMAIN.AI, micro(1000), micro(1000));

  const results = [];
  for (let i = 0; i < 5; i++) {
    try { eng.budgets.reserve(b.id, micro(300), `tx-conc-${i}`); results.push("ok"); }
    catch (e) { results.push("rejected"); }
  }
  const okCount = results.filter(r => r === "ok").length;
  assertEqual(okCount, 3, "exactly 3 succeed within 1000 limit");
  assertEqual(eng.budgets.remaining(b.id), micro(100), "headroom correct after concurrent");
});

// 4. Two independent workers cannot spend the same reservation.
test("two workers cannot double-consume the same reservation", () => {
  const eng = new PolicyEngine();
  eng.identities.registerAgent("agent-1", "ai");
  const b = eng.budgets.createBudget("agent-1", DOMAIN.AI, micro(1000), micro(1000));
  const r = eng.budgets.reserve(b.id, micro(300), "tx-shared");

  // Worker A consumes.
  const a = eng.budgets.consume(r.id);
  assertEqual(a.consumed, micro(300), "worker A consumes");

  // Worker B attempts to consume same reservation — must fail (already consumed).
  assertThrows(() => eng.budgets.consume(r.id), /not_reserved/);

  const after = eng.budgets.listForSubject("agent-1")[0];
  assertEqual(after.consumed, micro(300), "consumed once only");
  assertEqual(after.reserved, 0, "reservation cleared after consume");
});

// 5. Revoked delegations remain revoked after restart.
test("revoked delegation stays revoked after restart", () => {
  const eng = new PolicyEngine();
  eng.identities.registerPlayer("player-1", "0xplayer");
  const d = eng.delegations.create({
    playerId: "player-1", commanderId: "cmd-1",
    approvedActions: ["transfer"], dailyBudgetMicro: micro(10000),
    approvedRecipients: ["player-2"],
  });
  assertOk(eng.delegations.revoke("player-1", d.id), "revoke pre-restart");

  persist(eng, "restart-3");
  const eng2 = loadPersisted("restart-3");

  const d2 = eng2.delegations.delegations.get(d.id);
  assertOk(!!d2, "delegation record persisted");
  assertEqual(d2.revoked, true, "revoked flag persisted");
  assertEqual(d2.active, false, "active flag persisted");
  assertThrows(() => eng2.delegations.authorize("player-1", d2.id, "transfer", "player-2", micro(100)),
    /delegation_not_active/, "revoked delegation rejects auth after restart");
});

// 6. Emergency suspension survives restart.
test("emergency stop survives restart", () => {
  const eng = new PolicyEngine();
  eng.identities.registerPlayer("player-1", "0xplayer");
  const d = eng.delegations.create({
    playerId: "player-1", commanderId: "cmd-1",
    approvedActions: ["transfer"], dailyBudgetMicro: micro(10000),
    approvedRecipients: ["player-2"],
  });
  assertOk(eng.delegations.emergencyStop("player-1", d.id), "emergency stop pre-restart");

  persist(eng, "restart-4");
  const eng2 = loadPersisted("restart-4");

  const d2 = eng2.delegations.delegations.get(d.id);
  assertEqual(d2.emergencyStop, true, "emergencyStop persisted");
  assertEqual(d2.active, false, "active false after emergency stop");
  assertThrows(() => eng2.delegations.authorize("player-1", d2.id, "transfer", "player-2", micro(100)),
    /delegation_not_active/, "emergency-stopped delegation rejects auth after restart");
});

// 7. Interrupted transactions enter reconciliation.
test("submitted-but-unknown transaction enters reconciliation", () => {
  const eng = new PolicyEngine();
  eng.identities.registerAgent("agent-1", "ai");
  eng.treasury.mint("agent-1", micro(10000), "genesis");
  eng.permissions.grant({ subjectId: "agent-1", domain: DOMAIN.ECONOMY, resource: "transfer", action: "send", ttlMs: 60_000 });
  const b = eng.budgets.createBudget("agent-1", DOMAIN.ECONOMY, micro(10000), micro(10000));
  const t = eng.transactions.create({ idempotencyKey: "k-interrupt", subjectId: "agent-1", domain: DOMAIN.ECONOMY, resource: "transfer", action: "send", amountMicro: micro(500) });
  eng.transactions.validate(t.id);
  eng.transactions.reserve(t.id, b.id);
  eng.transactions.authorize(t.id);
  eng.transactions.submit(t.id);

  // Simulate interruption: process dies after SUBMITTED, before confirm.
  // On restart, the tx is in SUBMITTED (non-terminal) → must reconcile before retry.
  const tx = eng.transactions.get(t.id);
  assertEqual(tx.status, TX_STATUS.SUBMITTED, "tx is SUBMITTED pre-restart");

  persist(eng, "restart-5");
  const eng2 = loadPersisted("restart-5");
  const tx2 = eng2.transactions.get(t.id);
  assertEqual(tx2.status, TX_STATUS.SUBMITTED, "tx remains SUBMITTED post-restart (non-terminal)");
  assertEqual(tx2.reservationId, t.reservationId, "reservation link persisted");

  // Reconcile as rejected → reservation released.
  const rec = eng2.transactions.reconcile(t.id, "rejected");
  assertEqual(rec.status, TX_STATUS.REJECTED, "reconcile sets REJECTED");
  assertEqual(eng2.budgets.remaining(b.id), micro(10000), "headroom restored after reconcile-reject");

  // Retry allowed (same idempotency key → original tx back to REQUESTED).
  const retried = eng2.transactions.retry(t.id);
  assertEqual(retried.status, TX_STATUS.REQUESTED, "retry returns to REQUESTED");
});

// 8. Audit history remains consistent across restart.
test("treasury + delegation history consistent after restart", () => {
  const eng = new PolicyEngine();
  eng.identities.registerPlayer("player-1", "0xplayer");
  eng.treasury.mint("treasury:issuance", micro(1000000), "genesis");
  eng.treasury.transfer("treasury:issuance", "player-1", micro(500000), "airdrop");
  eng.treasury.burn("player-1", micro(50000), "fee");

  const d = eng.delegations.create({
    playerId: "player-1", commanderId: "cmd-1",
    approvedActions: ["transfer"], dailyBudgetMicro: micro(10000),
    approvedRecipients: ["player-2"],
  });
  eng.delegations.authorize("player-1", d.id, "transfer", "player-2", micro(1000));

  const h0 = eng.treasury.history.length;
  const d0 = eng.delegations.delegations.get(d.id).history.length;

  persist(eng, "restart-6");
  const eng2 = loadPersisted("restart-6");

  const h1 = eng2.treasury.history.length;
  const d1 = eng2.delegations.delegations.get(d.id).history.length;
  assertEqual(h1, h0, "treasury history count preserved");
  assertEqual(d1, d0, "delegation history count preserved");

  // Reconcile invariant still holds post-restart.
  const r = eng2.treasury.reconcile();
  assertOk(r.ok, "treasury reconciles after restart");
  assertEqual(r.drift, 0, "zero drift after restart");
});

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Cleanup temp store
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

function cleanup() {
  try { fs.rmSync(STORE_DIR, { recursive: true, force: true }); } catch {}
}

console.log(`\n${passed}/${passed + failed} persistence & concurrency tests passed`);
cleanup();
process.exit(failed === 0 ? 0 : 1);
