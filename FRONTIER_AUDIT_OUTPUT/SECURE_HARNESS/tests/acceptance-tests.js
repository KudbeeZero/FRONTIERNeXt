// FRONTIER Secure Token Harness — Deterministic Acceptance Tests
//
// Runs standalone with Node built-ins only. No external test framework.
// Verifies all 10 defensive acceptance criteria from the mission spec.

const assert = require("assert");
const {
  DOMAIN, TOKEN_KIND, TX_STATUS, MICRO_PER_ASCEND, micro, ascend,
  IdentityStore, PermissionStore, TokenStore, BudgetStore, TreasuryTwin,
  DelegationStore, TransactionLedger, PolicyEngine,
} = require("../engine/policy-engine");

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`PASS: ${name}`);
  } catch (e) {
    failed++;
    console.log(`FAIL: ${name} — ${e.message}`);
  }
}

function assertEqual(a, b, msg) {
  assert.strictEqual(a, b, msg);
}
function assertOk(cond, msg) {
  assert.ok(cond, msg);
}
function assertThrows(fn, msg) {
  assert.throws(fn, msg);
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// DENY-BY-DEFAULT / MISSING PERMISSION
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

test("missing permission is denied by default (no implicit privileges)", () => {
  const eng = new PolicyEngine();
  eng.identities.registerAgent("agent-1", "ai");
  // No permission grant exists → check must return false.
  assertOk(!eng.permissions.check("agent-1", DOMAIN.AUTH, "session", "create"), "deny-by-default");
});

test("expired authorization is rejected", () => {
  const eng = new PolicyEngine();
  eng.identities.registerAgent("agent-1", "ai");
  // Grant with negative TTL → already expired.
  eng.permissions.grant({
    subjectId: "agent-1", domain: DOMAIN.AUTH, resource: "session", action: "create",
    ttlMs: -1000,
  });
  const grants = eng.permissions.listActive("agent-1");
  assertOk(grants.length === 0, "expired grant not listed as active");
});

test("active non-expired authorization is allowed", () => {
  const eng = new PolicyEngine();
  eng.identities.registerAgent("agent-1", "ai");
  eng.permissions.grant({
    subjectId: "agent-1", domain: DOMAIN.AUTH, resource: "session", action: "create",
    audience: ["studio"], ttlMs: 60_000,
  });
  assertOk(eng.permissions.check("agent-1", DOMAIN.AUTH, "session", "create", ["studio"]), "active grant allowed");
});

test("audience restriction blocks mismatched audience", () => {
  const eng = new PolicyEngine();
  eng.identities.registerAgent("agent-1", "ai");
  eng.permissions.grant({
    subjectId: "agent-1", domain: DOMAIN.AUTH, resource: "session", action: "create",
    audience: ["studio"], ttlMs: 60_000,
  });
  assertOk(!eng.permissions.check("agent-1", DOMAIN.AUTH, "session", "create", ["cli"]), "audience mismatch denied");
});

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// SESSION / CAPABILITY TOKENS (short-lived, revocable)
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

test("session token is short-lived and validates", () => {
  const eng = new PolicyEngine();
  eng.identities.registerPlayer("player-1", "0xplayer");
  const tok = eng.tokens.issueSession("player-1", ["studio"], 60_000);
  const v = eng.tokens.validate(tok.id, ["studio"]);
  assertOk(v.valid, "session validates");
  assertEqual(v.token.subjectId, "player-1");
});

test("session token expires and is rejected", () => {
  const eng = new PolicyEngine();
  eng.identities.registerPlayer("player-1", "0xplayer");
  const tok = eng.tokens.issueSession("player-1", [], -1000); // already expired
  const v = eng.tokens.validate(tok.id, []);
  assertOk(!v.valid, "expired session rejected");
  assertEqual(v.reason, "token_expired");
});

test("session token audience mismatch is rejected", () => {
  const eng = new PolicyEngine();
  eng.identities.registerPlayer("player-1", "0xplayer");
  const tok = eng.tokens.issueSession("player-1", ["studio"], 60_000);
  const v = eng.tokens.validate(tok.id, ["cli"]);
  assertOk(!v.valid, "audience mismatch rejected");
  assertEqual(v.reason, "audience_mismatch");
});

test("revocation invalidates a session token", () => {
  const eng = new PolicyEngine();
  eng.identities.registerPlayer("player-1", "0xplayer");
  const tok = eng.tokens.issueSession("player-1", [], 60_000);
  assertOk(eng.tokens.revoke(tok.id), "revoke returns true");
  const v = eng.tokens.validate(tok.id, []);
  assertOk(!v.valid, "revoked session rejected");
});

test("revokeAllForSubject invalidates all tokens for a subject", () => {
  const eng = new PolicyEngine();
  eng.identities.registerPlayer("player-1", "0xplayer");
  eng.tokens.issueSession("player-1", [], 60_000);
  eng.tokens.issueSession("player-1", [], 60_000);
  const n = eng.tokens.revokeAllForSubject("player-1");
  assertEqual(n, 2, "both tokens revoked");
  for (const t of eng.tokens.listActive("player-1")) {
    assertOk(false, "no active tokens should remain");
  }
});

test("capability token requires existing permission grant", () => {
  const eng = new PolicyEngine();
  eng.identities.registerAgent("agent-1", "ai");
  // No permission grant → issuing capability must throw.
  assertThrows(() => eng.tokens.issueCapability("agent-1", DOMAIN.AI, "simulate", "run"), /no_permission_grant/);
});

test("capability token issued when permission grant exists", () => {
  const eng = new PolicyEngine();
  eng.identities.registerAgent("agent-1", "ai");
  eng.permissions.grant({ subjectId: "agent-1", domain: DOMAIN.AI, resource: "simulate", action: "run", ttlMs: 60_000 });
  const tok = eng.tokens.issueCapability("agent-1", DOMAIN.AI, "simulate", "run", [], 60_000);
  assertOk(tok.active, "capability active");
  const v = eng.tokens.validate(tok.id, []);
  assertOk(v.valid, "capability validates");
});

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// RESOURCE GOVERNANCE (atomic budget reservations, no double-charge)
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

test("budget reservation is atomic and enforces hard limit", () => {
  const eng = new PolicyEngine();
  eng.identities.registerAgent("agent-1", "ai");
  const b = eng.budgets.createBudget("agent-1", DOMAIN.AI, 1000, 1000);
  const r1 = eng.budgets.reserve(b.id, 600, "tx-1");
  assertEqual(eng.budgets.remaining(b.id), 400, "remaining after reserve");
  // Reserve exceeding headroom must throw.
  assertThrows(() => eng.budgets.reserve(b.id, 500, "tx-2"), /insufficient_budget/);
});

test("budget consume moves reserved to consumed", () => {
  const eng = new PolicyEngine();
  eng.identities.registerAgent("agent-1", "ai");
  const b = eng.budgets.createBudget("agent-1", DOMAIN.AI, 1000, 1000);
  const r = eng.budgets.reserve(b.id, 300, "tx-1");
  eng.budgets.consume(r.id);
  const after = eng.budgets.listForSubject("agent-1")[0];
  assertEqual(after.consumed, 300, "consumed tracked");
  assertEqual(after.reserved, 0, "reserved cleared after consume");
  assertEqual(after.total, 1000);
});

test("budget release frees reservation without consuming", () => {
  const eng = new PolicyEngine();
  eng.identities.registerAgent("agent-1", "ai");
  const b = eng.budgets.createBudget("agent-1", DOMAIN.AI, 1000, 1000);
  const r = eng.budgets.reserve(b.id, 300, "tx-1");
  eng.budgets.release(r.id);
  const after = eng.budgets.listForSubject("agent-1")[0];
  assertEqual(after.reserved, 0, "reserved cleared on release");
  assertEqual(after.consumed, 0, "nothing consumed");
  assertEqual(eng.budgets.remaining(b.id), 1000, "full headroom restored");
});

test("budget suspension blocks new reservations", () => {
  const eng = new PolicyEngine();
  eng.identities.registerAgent("agent-1", "ai");
  const b = eng.budgets.createBudget("agent-1", DOMAIN.AI, 1000, 1000);
  eng.budgets.suspend(b.id);
  assertThrows(() => eng.budgets.reserve(b.id, 10, "tx-1"), /budget_suspended/);
});

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// IDEMPOTENCY / DUPLICATE PREVENTION
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

test("idempotent reserve does not double-charge for same txId", () => {
  const eng = new PolicyEngine();
  eng.identities.registerAgent("agent-1", "ai");
  const b = eng.budgets.createBudget("agent-1", DOMAIN.AI, 1000, 1000);
  const r1 = eng.budgets.reserveIdempotent(b.id, 300, "tx-same");
  const r2 = eng.budgets.reserveIdempotent(b.id, 300, "tx-same");
  assertEqual(r1.id, r2.id, "same reservation returned for idempotent retry");
  assertEqual(eng.budgets.remaining(b.id), 700, "charged only once");
});

test("transaction ledger idempotency returns original tx for same key", () => {
  const eng = new PolicyEngine();
  eng.identities.registerAgent("agent-1", "ai");
  eng.permissions.grant({ subjectId: "agent-1", domain: DOMAIN.ECONOMY, resource: "transfer", action: "send", ttlMs: 60_000 });
  const b = eng.budgets.createBudget("agent-1", DOMAIN.ECONOMY, 10000, 10000);
  const t1 = eng.transactions.create({ idempotencyKey: "key-1", subjectId: "agent-1", domain: DOMAIN.ECONOMY, resource: "transfer", action: "send", amountMicro: 500 });
  eng.transactions.validate(t1.id);
  eng.transactions.reserve(t1.id, b.id);
  const t2 = eng.transactions.create({ idempotencyKey: "key-1", subjectId: "agent-1", domain: DOMAIN.ECONOMY, resource: "transfer", action: "send", amountMicro: 500 });
  assertEqual(t2.id, t1.id, "idempotent create returns original tx");
});

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// TREASURY ACCOUNTING CONSISTENCY (integer smallest-unit accounting)
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

test("treasury mint increases supply and balance", () => {
  const t = new TreasuryTwin();
  t.mint("player-1", micro(100), "genesis");
  assertEqual(t.accounts.get("player-1"), micro(100));
  assertEqual(t.issuance, micro(100));
  const r = t.reconcile();
  assertOk(r.ok, "reconcile passes after mint");
});

test("treasury burn reduces balance and increases burned", () => {
  const t = new TreasuryTwin();
  t.mint("player-1", micro(100), "genesis");
  t.burn("player-1", micro(30), "fee");
  assertEqual(t.accounts.get("player-1"), micro(70));
  assertEqual(t.burned, micro(30));
  const r = t.reconcile();
  assertOk(r.ok, "reconcile passes after burn");
});

test("treasury transfer conserves supply", () => {
  const t = new TreasuryTwin();
  t.mint("player-1", micro(100), "genesis");
  t.mint("player-2", micro(50), "genesis");
  t.transfer("player-1", "player-2", micro(40), "payment");
  assertEqual(t.accounts.get("player-1"), micro(60));
  assertEqual(t.accounts.get("player-2"), micro(90));
  const r = t.reconcile();
  assertOk(r.ok, "reconcile passes after transfer");
});

test("treasury transfer rejects insufficient balance", () => {
  const t = new TreasuryTwin();
  t.mint("player-1", micro(10), "genesis");
  assertThrows(() => t.transfer("player-1", "player-2", micro(50), "payment"), /insufficient_balance/);
});

test("allocation percentages must sum to 100 (invalid allocation rejected)", () => {
  const t = new TreasuryTwin();
  t.mint("treasury", micro(10000), "genesis");
  assertThrows(
    () => t.allocate([{ name: "a", percent: 60 }, { name: "b", percent: 30 }], "alloc-1"),
    /allocation_percent_must_sum_100/
  );
});

test("valid allocation reconciles exactly", () => {
  const t = new TreasuryTwin();
  t.mint("treasury:issuance", micro(1000000), "genesis"); // 1000 ASCEND
  const allocs = t.allocate([
    { name: "player_rewards", percent: 50 },
    { name: "faction_treasury", percent: 30 },
    { name: "reserve", percent: 20 },
  ], "alloc-1");
  assertEqual(allocs.length, 3);
  const total = allocs.reduce((s, a) => s + a.amountMicro, 0);
  assertEqual(total, micro(1000000), "allocation totals reconcile exactly");
  const r = t.reconcile();
  assertOk(r.ok, "reconcile passes after allocation");
  assertEqual(r.drift, 0, "zero drift");
});

test("treasury supply is tracked in integer micro-units", () => {
  const t = new TreasuryTwin();
  t.mint("a", micro(1.5), "mint"); // 1.5 ASCEND = 1_500_000 micro
  assertEqual(t.issuance, 1_500_000, "micro-unit precision");
  assertEqual(t.totalSupplyMicro(), 1_500_000);
  assertEqual(ascend(t.totalSupplyMicro()), 1.5);
});

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// COMMANDER DELEGATION
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

test("commander delegation authorizes within daily budget", () => {
  const eng = new PolicyEngine();
  eng.identities.registerPlayer("player-1", "0xplayer");
  const d = eng.delegations.create({
    playerId: "player-1", commanderId: "cmd-1",
    approvedActions: ["transfer", "mint"], dailyBudgetMicro: micro(1000),
    approvedRecipients: ["player-2"], humanConfirmationThresholdMicro: micro(500),
  });
  const r = eng.delegations.authorize("player-1", d.id, "transfer", "player-2", micro(300));
  assertOk(r.ok, "authorization ok");
  assertEqual(r.dailySpentMicro, micro(300));
  assertEqual(r.remaining, micro(700));
});

test("commander delegation rejects unapproved action", () => {
  const eng = new PolicyEngine();
  eng.identities.registerPlayer("player-1", "0xplayer");
  const d = eng.delegations.create({
    playerId: "player-1", commanderId: "cmd-1",
    approvedActions: ["transfer"], dailyBudgetMicro: micro(1000),
    approvedRecipients: ["player-2"],
  });
  assertThrows(
    () => eng.delegations.authorize("player-1", d.id, "burn", "player-2", micro(100)),
    /action_not_approved/
  );
});

test("commander delegation rejects unapproved recipient", () => {
  const eng = new PolicyEngine();
  eng.identities.registerPlayer("player-1", "0xplayer");
  const d = eng.delegations.create({
    playerId: "player-1", commanderId: "cmd-1",
    approvedActions: ["transfer"], dailyBudgetMicro: micro(1000),
    approvedRecipients: ["player-2"],
  });
  assertThrows(
    () => eng.delegations.authorize("player-1", d.id, "transfer", "player-99", micro(100)),
    /recipient_not_approved/
  );
});

test("commander delegation enforces daily cumulative budget", () => {
  const eng = new PolicyEngine();
  eng.identities.registerPlayer("player-1", "0xplayer");
  const d = eng.delegations.create({
    playerId: "player-1", commanderId: "cmd-1",
    approvedActions: ["transfer"], dailyBudgetMicro: micro(1000),
    approvedRecipients: ["player-2"],
  });
  eng.delegations.authorize("player-1", d.id, "transfer", "player-2", micro(600));
  eng.delegations.authorize("player-1", d.id, "transfer", "player-2", micro(400));
  // 1000 used → next exceeds.
  assertThrows(
    () => eng.delegations.authorize("player-1", d.id, "transfer", "player-2", micro(1)),
    /daily_budget_exceeded/
  );
});

test("commander delegation human confirmation threshold", () => {
  const eng = new PolicyEngine();
  eng.identities.registerPlayer("player-1", "0xplayer");
  const d = eng.delegations.create({
    playerId: "player-1", commanderId: "cmd-1",
    approvedActions: ["transfer"], dailyBudgetMicro: micro(10000),
    approvedRecipients: ["player-2"], humanConfirmationThresholdMicro: micro(5000),
  });
  // Below threshold OK without confirm.
  eng.delegations.authorize("player-1", d.id, "transfer", "player-2", micro(4000));
  // At/above threshold without confirm → rejected.
  assertThrows(
    () => eng.delegations.authorize("player-1", d.id, "transfer", "player-2", micro(5000)),
    /human_confirmation_required/
  );
});

test("commander delegation revocation and emergency stop", () => {
  const eng = new PolicyEngine();
  eng.identities.registerPlayer("player-1", "0xplayer");
  const d = eng.delegations.create({
    playerId: "player-1", commanderId: "cmd-1",
    approvedActions: ["transfer"], dailyBudgetMicro: micro(10000),
    approvedRecipients: ["player-2"],
  });
  assertOk(eng.delegations.revoke("player-1", d.id), "revoke ok");
  assertThrows(
    () => eng.delegations.authorize("player-1", d.id, "transfer", "player-2", micro(100)),
    /delegation_not_active/
  );

  // Emergency stop on a fresh delegation.
  const d2 = eng.delegations.create({
    playerId: "player-1", commanderId: "cmd-1",
    approvedActions: ["transfer"], dailyBudgetMicro: micro(10000),
    approvedRecipients: ["player-2"],
  });
  assertOk(eng.delegations.emergencyStop("player-1", d2.id), "emergency stop ok");
  assertThrows(
    () => eng.delegations.authorize("player-1", d2.id, "transfer", "player-2", micro(100)),
    /delegation_not_active/
  );
});

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// TRANSACTION LIFECYCLE
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

test("transaction lifecycle progresses REQUESTED → CONFIRMED", () => {
  const eng = new PolicyEngine();
  eng.identities.registerAgent("agent-1", "ai");
  eng.treasury.mint("agent-1", micro(10000), "genesis"); // fund the subject
  eng.permissions.grant({ subjectId: "agent-1", domain: DOMAIN.ECONOMY, resource: "transfer", action: "send", ttlMs: 60_000 });
  const b = eng.budgets.createBudget("agent-1", DOMAIN.ECONOMY, 10000, 10000);
  const t = eng.transactions.create({ idempotencyKey: "k1", subjectId: "agent-1", domain: DOMAIN.ECONOMY, resource: "transfer", action: "send", amountMicro: 500 });
  assertEqual(t.status, TX_STATUS.REQUESTED);
  const v = eng.transactions.validate(t.id);
  assertEqual(v.status, TX_STATUS.VALIDATED);
  const r = eng.transactions.reserve(t.id, b.id);
  assertEqual(r.status, TX_STATUS.RESERVED);
  const a = eng.transactions.authorize(t.id);
  assertEqual(a.status, TX_STATUS.AUTHORIZED);
  const s = eng.transactions.submit(t.id);
  assertEqual(s.status, TX_STATUS.SUBMITTED);
  const c = eng.transactions.confirm(t.id);
  assertEqual(c.status, TX_STATUS.CONFIRMED);
});

test("permission-denied transaction is rejected at validate", () => {
  const eng = new PolicyEngine();
  eng.identities.registerAgent("agent-1", "ai");
  // No permission grant.
  const t = eng.transactions.create({ idempotencyKey: "k2", subjectId: "agent-1", domain: DOMAIN.ECONOMY, resource: "transfer", action: "send", amountMicro: 100 });
  const v = eng.transactions.validate(t.id);
  assertEqual(v.status, TX_STATUS.REJECTED);
  assertEqual(v.reason, "permission_denied");
});

test("unknown transaction outcome must be reconciled before retry", () => {
  const eng = new PolicyEngine();
  eng.identities.registerAgent("agent-1", "ai");
  eng.permissions.grant({ subjectId: "agent-1", domain: DOMAIN.ECONOMY, resource: "transfer", action: "send", ttlMs: 60_000 });
  const b = eng.budgets.createBudget("agent-1", DOMAIN.ECONOMY, 10000, 10000);
  const t = eng.transactions.create({ idempotencyKey: "k3", subjectId: "agent-1", domain: DOMAIN.ECONOMY, resource: "transfer", action: "send", amountMicro: 500 });
  eng.transactions.validate(t.id);
  eng.transactions.reserve(t.id, b.id);
  eng.transactions.authorize(t.id);
  eng.transactions.submit(t.id);
  // SUBMITTED but unknown outcome → reconcile.
  const rec = eng.transactions.reconcile(t.id, "rejected");
  assertEqual(rec.status, TX_STATUS.REJECTED);
  // Reservation released on rejection.
  assertEqual(eng.budgets.remaining(b.id), 10000, "headroom restored after rejection");
  // Retry is allowed (same idempotency key → original tx).
  const retried = eng.transactions.retry(t.id);
  assertEqual(retried.status, TX_STATUS.REQUESTED);
});

test("retry of confirmed transaction throws (already terminal)", () => {
  const eng = new PolicyEngine();
  eng.identities.registerAgent("agent-1", "ai");
  eng.treasury.mint("agent-1", micro(10000), "genesis");
  eng.permissions.grant({ subjectId: "agent-1", domain: DOMAIN.ECONOMY, resource: "transfer", action: "send", ttlMs: 60_000 });
  const b = eng.budgets.createBudget("agent-1", DOMAIN.ECONOMY, 10000, 10000);
  const t = eng.transactions.create({ idempotencyKey: "k4", subjectId: "agent-1", domain: DOMAIN.ECONOMY, resource: "transfer", action: "send", amountMicro: 500 });
  eng.transactions.validate(t.id);
  eng.transactions.reserve(t.id, b.id);
  eng.transactions.authorize(t.id);
  eng.transactions.submit(t.id);
  eng.transactions.confirm(t.id);
  assertThrows(() => eng.transactions.retry(t.id), /already_terminal/);
});

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// CONCURRENT BUDGET RECONCILIATION
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

test("concurrent reservations do not double-charge beyond hard limit", () => {
  const eng = new PolicyEngine();
  eng.identities.registerAgent("agent-1", "ai");
  const b = eng.budgets.createBudget("agent-1", DOMAIN.AI, 1000, 1000);
  const results = [];
  // Simulate 5 concurrent reservations of 300 each (total 1500 > 1000 limit).
  // Only floor(1000/300) = 3 should succeed.
  for (let i = 0; i < 5; i++) {
    try {
      eng.budgets.reserve(b.id, 300, `tx-conc-${i}`);
      results.push("ok");
    } catch (e) {
      results.push("rejected:" + e.message);
    }
  }
  const okCount = results.filter(r => r === "ok").length;
  assertEqual(okCount, 3, "exactly 3 reservations succeed within 1000 limit");
  assertEqual(eng.budgets.remaining(b.id), 100, "remaining headroom correct");
});

test("policy engine status reports reconcile OK", () => {
  const eng = new PolicyEngine();
  eng.treasury.mint("treasury", micro(1000000), "genesis");
  eng.treasury.transfer("treasury", "player-1", micro(500000), "airdrop");
  const s = eng.status();
  assertOk(s.reconcileOk, "treasury reconciles");
  assertEqual(s.domains.length, 3, "three token domains reported");
});

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
console.log(`\n${passed}/${passed + failed} acceptance tests passed`);
process.exit(failed === 0 ? 0 : 1);
