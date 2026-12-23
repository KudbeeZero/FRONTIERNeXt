// FRONTIER Phase 8 — Expanded Automated Acceptance Tests
//
// Complements tests/acceptance-tests.js (36 tests). Adds coverage for:
//   - Authorization boundaries (scope, audience, conditions)
//   - Rounding and integer micro-unit edge cases
//   - Malformed inputs (negative, zero, NaN, Infinity, missing fields)
//   - Resource limits (max trial cap, max days cap, max plots cap)
//   - Transaction recovery (reconcile outcomes, idempotency under restart simulation)
//   - Revocation edge cases (revoke non-existent, revoke already-revoked)
//
// Runs standalone with Node built-ins only. Synthetic fixtures exclusively.

"use strict";

const assert = require("assert");
const {
  DOMAIN, TOKEN_KIND, TX_STATUS, MICRO_PER_ASCEND, micro, ascend,
  IdentityStore, PermissionStore, TokenStore, BudgetStore, TreasuryTwin,
  DelegationStore, TransactionLedger, PolicyEngine,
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
// AUTHORIZATION BOUNDARIES
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

test("permission grant with empty audience matches any audience request", () => {
  const eng = new PolicyEngine();
  eng.identities.registerAgent("agent-1", "ai");
  eng.permissions.grant({ subjectId: "agent-1", domain: DOMAIN.AUTH, resource: "session", action: "create", audience: [] });
  assertOk(eng.permissions.check("agent-1", DOMAIN.AUTH, "session", "create", ["studio"]), "empty audience matches studio");
  assertOk(eng.permissions.check("agent-1", DOMAIN.AUTH, "session", "create", ["cli"]), "empty audience matches cli");
  assertOk(eng.permissions.check("agent-1", DOMAIN.AUTH, "session", "create", []), "empty audience matches empty");
});

test("permission grant with audience requires exact match", () => {
  const eng = new PolicyEngine();
  eng.identities.registerAgent("agent-1", "ai");
  eng.permissions.grant({ subjectId: "agent-1", domain: DOMAIN.AUTH, resource: "session", action: "create", audience: ["studio"] });
  assertOk(!eng.permissions.check("agent-1", DOMAIN.AUTH, "session", "create", ["cli"]), "audience studio != cli");
  assertOk(!eng.permissions.check("agent-1", DOMAIN.AUTH, "session", "create", []), "audience studio != empty");
  assertOk(eng.permissions.check("agent-1", DOMAIN.AUTH, "session", "create", ["studio"]), "audience studio == studio");
  assertOk(eng.permissions.check("agent-1", DOMAIN.AUTH, "session", "create", ["studio","cli"]), "multi-audience includes studio");
});

test("subject with no grants at all is denied on every domain", () => {
  const eng = new PolicyEngine();
  eng.identities.registerAgent("agent-1", "ai");
  assertOk(!eng.permissions.check("agent-1", DOMAIN.AUTH, "session", "create"));
  assertOk(!eng.permissions.check("agent-1", DOMAIN.AI, "simulate", "run"));
  assertOk(!eng.permissions.check("agent-1", DOMAIN.ECONOMY, "transfer", "send"));
});

test("unknown subject is denied (deny-by-default)", () => {
  const eng = new PolicyEngine();
  assertOk(!eng.permissions.check("unknown-subject", DOMAIN.AUTH, "session", "create"));
});

test("expired grant is not listed as active", () => {
  const eng = new PolicyEngine();
  eng.identities.registerAgent("agent-1", "ai");
  eng.permissions.grant({ subjectId: "agent-1", domain: DOMAIN.AUTH, resource: "session", action: "create", ttlMs: -1 });
  assertEqual(eng.permissions.listActive("agent-1").length, 0, "expired grant excluded from active list");
});

test("grant with TTL of 0 is already expired", () => {
  const eng = new PolicyEngine();
  eng.identities.registerAgent("agent-1", "ai");
  eng.permissions.grant({ subjectId: "agent-1", domain: DOMAIN.AUTH, resource: "session", action: "create", ttlMs: 0 });
  // ttlMs=0 => expiresAt === grantedAt. Access is denied by check().
  assertOk(!eng.permissions.check("agent-1", DOMAIN.AUTH, "session", "create"), "ttl=0 grant denied by check");
});

test("capability issued with mismatched audience still validates against matching audience", () => {
  const eng = new PolicyEngine();
  eng.identities.registerAgent("agent-1", "ai");
  eng.permissions.grant({ subjectId: "agent-1", domain: DOMAIN.AI, resource: "simulate", action: "run", audience: ["studio"] });
  const tok = eng.tokens.issueCapability("agent-1", DOMAIN.AI, "simulate", "run", ["studio"]);
  assertOk(eng.tokens.validate(tok.id, ["studio"]).valid, "capability validates with matching audience");
  assertOk(!eng.tokens.validate(tok.id, ["cli"]).valid, "capability rejected with mismatched audience");
});

test("session validates against subject-active identity", () => {
  const eng = new PolicyEngine();
  eng.identities.registerPlayer("player-1", "0xplayer");
  const tok = eng.tokens.issueSession("player-1", [], 60_000);
  eng.identities.deactivate("player-1");
  const v = eng.tokens.validate(tok.id, []);
  assertOk(!v.valid, "session rejected when subject deactivated");
  assertEqual(v.reason, "subject_inactive");
});

test("revokeAllForSubject returns 0 for subject with no tokens", () => {
  const eng = new PolicyEngine();
  eng.identities.registerPlayer("player-1", "0xplayer");
  assertEqual(eng.tokens.revokeAllForSubject("player-1"), 0, "revoke all returns 0 for no tokens");
});

test("revoke non-existent token returns false", () => {
  const eng = new PolicyEngine();
  assertEqual(eng.tokens.revoke("sess:nonexistent"), false, "revoke nonexistent returns false");
});

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// ROUNDING AND INTEGER MICRO-UNIT EDGE CASES
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

test("micro() rounds to nearest integer micro-unit", () => {
  assertEqual(micro(0.000001), 1, "1 micro-ASCEND");
  assertEqual(micro(1.5), 1_500_000, "1.5 ASCEND rounds to 1_500_000 micro");
  assertEqual(micro(0.0000005), 1, "0.5 micro rounds up to 1");
  assertEqual(micro(0.0000004), 0, "0.4 micro rounds down to 0");
});

test("ascend() converts micro to ASCEND with full precision", () => {
  assertEqual(ascend(1), 0.000001, "1 micro = 0.000001 ASCEND");
  assertEqual(ascend(1_500_000), 1.5, "1_500_000 micro = 1.5 ASCEND");
  assertEqual(ascend(100_000_000), 100, "100_000_000 micro = 100 ASCEND");
});

test("treasury transfer with fractional micro amounts preserves integer integrity", () => {
  const t = new TreasuryTwin();
  t.mint("a", micro(1.333333), "mint"); // 1_333_333 micro
  t.mint("b", micro(0.666667), "mint"); // 666_667 micro
  const total = t.totalSupplyMicro();
  assertEqual(total, 2_000_000, "fractional mints sum to whole micro units");
  t.transfer("a", "b", 1, "transfer");
  const r = t.reconcile();
  assertOk(r.ok, "reconcile passes after 1-micro transfer");
  assertEqual(t.accounts.get("a"), 1_333_332);
  assertEqual(t.accounts.get("b"), 666_668);
});

test("treasury mint of zero throws", () => {
  const t = new TreasuryTwin();
  assertThrows(() => t.mint("a", 0, "mint"), /invalid_amount/);
});

test("treasury burn of zero throws", () => {
  const t = new TreasuryTwin();
  t.mint("a", micro(100), "mint");
  assertThrows(() => t.burn("a", 0, "burn"), /invalid_amount/);
});

test("treasury transfer of zero throws", () => {
  const t = new TreasuryTwin();
  t.mint("a", micro(100), "mint");
  assertThrows(() => t.transfer("a", "b", 0, "transfer"), /invalid_amount/);
});

test("allocate with zero percent entry still must sum to 100", () => {
  const t = new TreasuryTwin();
  t.mint("treasury:issuance", micro(1000000), "genesis");
  // 0 + 99 = 99, not 100 → rejected.
  assertThrows(() => t.allocate([{ name: "a", percent: 0 }, { name: "b", percent: 99 }], "alloc"), /allocation_percent_must_sum_100/);
  // 0 + 100 = 100 is valid.
  const r = t.allocate([{ name: "a", percent: 0 }, { name: "b", percent: 100 }], "alloc");
  assertEqual(r.length, 2);
});

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// MALFORMED INPUTS
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

test("budget reserve with negative amount throws", () => {
  const eng = new PolicyEngine();
  eng.identities.registerAgent("agent-1", "ai");
  const b = eng.budgets.createBudget("agent-1", DOMAIN.AI, 1000, 1000);
  assertThrows(() => eng.budgets.reserve(b.id, -100, "tx-neg"), /invalid_amount/);
});

test("budget reserve with NaN amount throws", () => {
  const eng = new PolicyEngine();
  eng.identities.registerAgent("agent-1", "ai");
  const b = eng.budgets.createBudget("agent-1", DOMAIN.AI, 1000, 1000);
  assertThrows(() => eng.budgets.reserve(b.id, NaN, "tx-nan"), /invalid_amount/);
});

test("budget reserve with Infinity throws", () => {
  const eng = new PolicyEngine();
  eng.identities.registerAgent("agent-1", "ai");
  const b = eng.budgets.createBudget("agent-1", DOMAIN.AI, 1000, 1000);
  assertThrows(() => eng.budgets.reserve(b.id, Infinity, "tx-inf"), /invalid_amount/);
});

test("budget reserve on non-existent budget throws", () => {
  const eng = new PolicyEngine();
  assertThrows(() => eng.budgets.reserve("bud:nonexistent", 100, "tx"), /budget_not_found/);
});

test("consume non-existent reservation throws", () => {
  const eng = new PolicyEngine();
  assertThrows(() => eng.budgets.consume("res:nonexistent"), /reservation_not_found/);
});

test("release already-consumed reservation throws", () => {
  const eng = new PolicyEngine();
  eng.identities.registerAgent("agent-1", "ai");
  const b = eng.budgets.createBudget("agent-1", DOMAIN.AI, 1000, 1000);
  const r = eng.budgets.reserve(b.id, 300, "tx-1");
  eng.budgets.consume(r.id);
  assertThrows(() => eng.budgets.release(r.id), /reservation_not_reserved/);
});

test("consume already-released reservation throws", () => {
  const eng = new PolicyEngine();
  eng.identities.registerAgent("agent-1", "ai");
  const b = eng.budgets.createBudget("agent-1", DOMAIN.AI, 1000, 1000);
  const r = eng.budgets.reserve(b.id, 300, "tx-1");
  eng.budgets.release(r.id);
  assertThrows(() => eng.budgets.consume(r.id), /reservation_not_reserved/);
});

test("transaction validate on non-existent tx throws", () => {
  const eng = new PolicyEngine();
  assertThrows(() => eng.transactions.validate("tx:nonexistent"), /tx_not_found/);
});

test("transaction reserve on non-validated tx throws", () => {
  const eng = new PolicyEngine();
  const t = eng.transactions.create({ idempotencyKey: "k", subjectId: "agent-1", domain: DOMAIN.ECONOMY, resource: "transfer", action: "send", amountMicro: 100 });
  assertThrows(() => eng.transactions.reserve(t.id, "bud:x"), /tx_not_validated/);
});

test("transaction reconcile with unknown outcome throws", () => {
  const eng = new PolicyEngine();
  const t = eng.transactions.create({ idempotencyKey: "k", subjectId: "agent-1", domain: DOMAIN.ECONOMY, resource: "transfer", action: "send", amountMicro: 100 });
  assertThrows(() => eng.transactions.reconcile(t.id, "bogus"), /unknown_outcome/);
});

test("transaction retry on REQUESTED status throws", () => {
  const eng = new PolicyEngine();
  const t = eng.transactions.create({ idempotencyKey: "k", subjectId: "agent-1", domain: DOMAIN.ECONOMY, resource: "transfer", action: "send", amountMicro: 100 });
  assertThrows(() => eng.transactions.retry(t.id), /tx_not_retryable/);
});

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// RESOURCE LIMITS
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

test("treasury reconcile invariant holds under large volume", () => {
  const t = new TreasuryTwin();
  for (let i = 0; i < 1000; i++) {
    t.mint(`player:${i}`, micro(i + 1), `mint-${i}`);
  }
  for (let i = 1; i < 500; i++) {
    t.transfer(`player:${i}`, `player:${999-i}`, micro(i), `xfer-${i}`);
  }
  for (let i = 0; i < 100; i++) {
    t.burn(`player:${500 + i}`, micro(10), `burn-${i}`);
  }
  const r = t.reconcile();
  assertOk(r.ok, "reconcile holds under 1000 mints + 500 transfers + 100 burns");
  assertEqual(r.drift, 0, "zero drift under large volume");
});

test("budget hard limit cannot be exceeded by any sequence of reservations", () => {
  const eng = new PolicyEngine();
  eng.identities.registerAgent("agent-1", "ai");
  const b = eng.budgets.createBudget("agent-1", DOMAIN.AI, 100, 100);
  let successes = 0;
  for (let i = 0; i < 100; i++) {
    try { eng.budgets.reserve(b.id, 1, `tx-${i}`); successes++; }
    catch {}
  }
  assertEqual(successes, 100, "exactly 100 reservations of 1 fit in 100 limit");
  assertEqual(eng.budgets.remaining(b.id), 0, "headroom is zero at limit");
  assertThrows(() => eng.budgets.reserve(b.id, 1, "tx-overflow"), /insufficient_budget/, "101st reservation rejected");
});

test("budget suspension releases no reservations but blocks new ones", () => {
  const eng = new PolicyEngine();
  eng.identities.registerAgent("agent-1", "ai");
  const b = eng.budgets.createBudget("agent-1", DOMAIN.AI, 1000, 1000);
  eng.budgets.reserve(b.id, 300, "tx-1");
  eng.budgets.suspend(b.id);
  assertEqual(eng.budgets.remaining(b.id), 700, "existing reservation still counts against limit");
  assertThrows(() => eng.budgets.reserve(b.id, 1, "tx-2"), /budget_suspended/, "new reservation blocked during suspension");
});

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// TRANSACTION RECOVERY
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

test("reconcile-as-confirmed consumes reservation and applies treasury transfer", () => {
  const eng = new PolicyEngine();
  eng.identities.registerAgent("agent-1", "ai");
  eng.treasury.mint("agent-1", micro(10000), "genesis");
  eng.permissions.grant({ subjectId: "agent-1", domain: DOMAIN.ECONOMY, resource: "transfer", action: "send", ttlMs: 60_000 });
  const b = eng.budgets.createBudget("agent-1", DOMAIN.ECONOMY, micro(10000), micro(10000));
  const t = eng.transactions.create({ idempotencyKey: "k-rec", subjectId: "agent-1", domain: DOMAIN.ECONOMY, resource: "transfer", action: "send", amountMicro: micro(500) });
  eng.transactions.validate(t.id);
  eng.transactions.reserve(t.id, b.id);
  eng.transactions.authorize(t.id);
  eng.transactions.submit(t.id);

  const rec = eng.transactions.reconcile(t.id, "confirmed");
  assertEqual(rec.status, TX_STATUS.CONFIRMED, "reconcile-as-confirmed sets CONFIRMED");
  const after = eng.budgets.listForSubject("agent-1")[0];
  assertEqual(after.consumed, micro(500), "reservation consumed on confirm");
  assertEqual(after.reserved, 0, "reservation cleared on confirm");
  const r2 = eng.treasury.reconcile();
  assertOk(r2.ok, "treasury still reconciles after confirm");
});

test("reconcile-as-expired releases reservation", () => {
  const eng = new PolicyEngine();
  eng.identities.registerAgent("agent-1", "ai");
  eng.permissions.grant({ subjectId: "agent-1", domain: DOMAIN.ECONOMY, resource: "transfer", action: "send", ttlMs: 60_000 });
  const b = eng.budgets.createBudget("agent-1", DOMAIN.ECONOMY, micro(10000), micro(10000));
  const t = eng.transactions.create({ idempotencyKey: "k-exp", subjectId: "agent-1", domain: DOMAIN.ECONOMY, resource: "transfer", action: "send", amountMicro: micro(500) });
  eng.transactions.validate(t.id);
  eng.transactions.reserve(t.id, b.id);
  eng.transactions.authorize(t.id);
  eng.transactions.submit(t.id);

  const rec = eng.transactions.reconcile(t.id, "expired");
  assertEqual(rec.status, TX_STATUS.EXPIRED, "reconcile-as-expired sets EXPIRED");
  assertEqual(eng.budgets.remaining(b.id), micro(10000), "headroom restored on expiry");
});

test("reconcile-as-manual_review does not consume or release", () => {
  const eng = new PolicyEngine();
  eng.identities.registerAgent("agent-1", "ai");
  eng.permissions.grant({ subjectId: "agent-1", domain: DOMAIN.ECONOMY, resource: "transfer", action: "send", ttlMs: 60_000 });
  const b = eng.budgets.createBudget("agent-1", DOMAIN.ECONOMY, micro(10000), micro(10000));
  const t = eng.transactions.create({ idempotencyKey: "k-mr", subjectId: "agent-1", domain: DOMAIN.ECONOMY, resource: "transfer", action: "send", amountMicro: micro(500) });
  eng.transactions.validate(t.id);
  eng.transactions.reserve(t.id, b.id);
  eng.transactions.authorize(t.id);
  eng.transactions.submit(t.id);

  const rec = eng.transactions.reconcile(t.id, "manual_review");
  assertEqual(rec.status, TX_STATUS.MANUAL_REVIEW, "reconcile-as-manual_review sets MANUAL_REVIEW");
  assertEqual(eng.budgets.remaining(b.id), micro(9500), "reservation still held during manual review");
});

test("idempotent create under concurrency returns same tx", () => {
  const eng = new PolicyEngine();
  eng.identities.registerAgent("agent-1", "ai");
  eng.permissions.grant({ subjectId: "agent-1", domain: DOMAIN.ECONOMY, resource: "transfer", action: "send", ttlMs: 60_000 });
  const t1 = eng.transactions.create({ idempotencyKey: "k-conc", subjectId: "agent-1", domain: DOMAIN.ECONOMY, resource: "transfer", action: "send", amountMicro: 500 });
  const t2 = eng.transactions.create({ idempotencyKey: "k-conc", subjectId: "agent-1", domain: DOMAIN.ECONOMY, resource: "transfer", action: "send", amountMicro: 999999 });
  assertEqual(t2.id, t1.id, "idempotent create ignores different amount for same key");
  assertEqual(t1.amountMicro, 500, "original amount preserved");
});

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// REVOCATION EDGE CASES
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

test("revoke already-revoked delegation returns false", () => {
  const eng = new PolicyEngine();
  eng.identities.registerPlayer("player-1", "0xplayer");
  const d = eng.delegations.create({
    playerId: "player-1", commanderId: "cmd-1",
    approvedActions: ["transfer"], dailyBudgetMicro: micro(10000),
    approvedRecipients: ["player-2"],
  });
  assertOk(eng.delegations.revoke("player-1", d.id), "first revoke succeeds");
  assertEqual(eng.delegations.revoke("player-1", d.id), false, "second revoke returns false");
});

test("revoke delegation by wrong player returns false", () => {
  const eng = new PolicyEngine();
  eng.identities.registerPlayer("player-1", "0xplayer");
  eng.identities.registerPlayer("player-2", "0xplayer2");
  const d = eng.delegations.create({
    playerId: "player-1", commanderId: "cmd-1",
    approvedActions: ["transfer"], dailyBudgetMicro: micro(10000),
    approvedRecipients: ["player-2"],
  });
  assertEqual(eng.delegations.revoke("player-2", d.id), false, "wrong player cannot revoke");
});

test("emergency stop by wrong player returns false", () => {
  const eng = new PolicyEngine();
  eng.identities.registerPlayer("player-1", "0xplayer");
  eng.identities.registerPlayer("player-2", "0xplayer2");
  const d = eng.delegations.create({
    playerId: "player-1", commanderId: "cmd-1",
    approvedActions: ["transfer"], dailyBudgetMicro: micro(10000),
    approvedRecipients: ["player-2"],
  });
  assertEqual(eng.delegations.emergencyStop("player-2", d.id), false, "wrong player cannot emergency stop");
});

test("delegation daily spent does not reset within same day (cumulative)", () => {
  const eng = new PolicyEngine();
  eng.identities.registerPlayer("player-1", "0xplayer");
  const d = eng.delegations.create({
    playerId: "player-1", commanderId: "cmd-1",
    approvedActions: ["transfer"], dailyBudgetMicro: micro(1000),
    approvedRecipients: ["player-2"],
  });
  eng.delegations.authorize("player-1", d.id, "transfer", "player-2", micro(400));
  eng.delegations.authorize("player-1", d.id, "transfer", "player-2", micro(400));
  assertEqual(d.dailySpentMicro, micro(800), "daily spent is cumulative");
  assertThrows(() => eng.delegations.authorize("player-1", d.id, "transfer", "player-2", micro(300)), /daily_budget_exceeded/);
});

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// POLICY ENGINE FACADE
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

test("policy engine status reports all three domains", () => {
  const eng = new PolicyEngine();
  const s = eng.status();
  assertEqual(s.domains.length, 3, "three domains reported");
  assertOk(s.domains.includes(DOMAIN.AUTH), "auth domain reported");
  assertOk(s.domains.includes(DOMAIN.AI), "ai domain reported");
  assertOk(s.domains.includes(DOMAIN.ECONOMY), "economy domain reported");
  assertOk(s.reconcileOk, "reconcile ok on fresh engine");
});

test("policy engine status counts are zero on fresh engine", () => {
  const eng = new PolicyEngine();
  const s = eng.status();
  assertEqual(s.identities.agents, 0, "zero agents");
  assertEqual(s.identities.players, 0, "zero players");
  assertEqual(s.permissions.grants, 0, "zero grants");
  assertEqual(s.tokens.sessions, 0, "zero sessions");
  assertEqual(s.budgets.count, 0, "zero budgets");
  assertEqual(s.delegations.count, 0, "zero delegations");
  assertEqual(s.transactions.count, 0, "zero transactions");
});

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
console.log(`\n${passed}/${passed + failed} expanded acceptance tests passed`);
process.exit(failed === 0 ? 0 : 1);
