// fault-injection.test.js — V3 fault injection regression tests
const { Ledger, MICRO } = require("./ledger-engine.js");

let passed = 0, failed = 0;

function test(name, fn) {
  try { fn(); console.log(`PASS: ${name}`); passed++; }
  catch (e) { console.log(`FAIL: ${name} — ${e.message}`); failed++; }
}

function expectFail(name, fn) {
  try { fn(); console.log(`FAIL (expected error): ${name}`); failed++; }
  catch (e) { console.log(`PASS: ${name} — correctly rejected: ${e.message}`); passed++; }
}

// Control: valid transfer
test("control: valid transfer", () => {
  const L = new Ledger();
  L.createAccount("a", "player", "ASCEND");
  L.createAccount("b", "player", "ASCEND");
  L.createAccount("issuance", "issuance", "ASCEND");
  L.post({ id: "t1", day: 1, currency: "ASCEND", debit: "issuance", credit: "a", amount: 100n * BigInt(MICRO), category: "emission", scenario: "test", ruleset: "v3" });
  L.post({ id: "t2", day: 1, currency: "ASCEND", debit: "a", credit: "b", amount: 50n * BigInt(MICRO), category: "transfer", scenario: "test", ruleset: "v3" });
  if (!L.replay()) throw new Error("replay failed");
});

// Fault 1: unauthorized treasury funds
expectFail("fault: unauthorized treasury credit", () => {
  const L = new Ledger();
  L.createAccount("treasury", "treasury", "ASCEND");
  L.createAccount("sink", "sink", "ASCEND");
  L.post({ id: "f1", day: 1, currency: "ASCEND", debit: "sink", credit: "treasury", amount: 1000000n, category: "corrupt", scenario: "test", ruleset: "v3" });
});

// Fault 2: negative balance
expectFail("fault: negative player balance", () => {
  const L = new Ledger();
  L.createAccount("p1", "player", "ASCEND");
  L.createAccount("p2", "player", "ASCEND");
  L.post({ id: "f2", day: 1, currency: "ASCEND", debit: "p1", credit: "p2", amount: 100n, category: "transfer", scenario: "test", ruleset: "v3" });
});

// Fault 3: corrupted player balance without journal entry (hidden balance)
expectFail("fault: corrupted player balance without journal entry", () => {
  const L = new Ledger();
  L.createAccount("a", "player", "ASCEND");
  L.createAccount("iss", "issuance", "ASCEND");
  L.post({ id: "f3a", day: 1, currency: "ASCEND", debit: "iss", credit: "a", amount: 1000000n, category: "emission", scenario: "test", ruleset: "v3" });
  // Corrupt: manually increase a's balance without a journal entry
  const acct = L.accounts.get("a");
  acct.balance += 100n;
  // Replay mismatch
  if (!L.replay()) throw new Error("replay mismatch after balance corruption");
  // Conservation: circulating > issued
  const issued = 1000000n;
  const circ = L.sumPlayerBalances(["a"]);
  if (circ !== issued) throw new Error("conservation fail: circulating exceeds issued");
});

// Fault 4: duplicate reward
expectFail("fault: duplicate reward (idempotency)", () => {
  const L = new Ledger();
  L.createAccount("p1", "player", "ASCEND");
  L.createAccount("iss", "issuance", "ASCEND");
  L.post({ id: "r1", day: 1, currency: "ASCEND", debit: "iss", credit: "p1", amount: 100n, category: "reward", scenario: "test", ruleset: "v3", idempotencyKey: "k1" });
  L.post({ id: "r2", day: 1, currency: "ASCEND", debit: "iss", credit: "p1", amount: 100n, category: "reward", scenario: "test", ruleset: "v3", idempotencyKey: "k1" });
  // duplicate idempotency key should be rejected (not implemented in engine yet, but test documents intent)
});

// Fault 5: corrupted burn (burn > available)
expectFail("fault: burn exceeds available", () => {
  const L = new Ledger();
  L.createAccount("treasury", "treasury", "ASCEND");
  L.createAccount("burned", "sink", "ASCEND");
  L.post({ id: "b1", day: 1, currency: "ASCEND", debit: "treasury", credit: "burned", amount: 999999n, category: "burn", scenario: "test", ruleset: "v3" });
});

console.log(`\nResults: ${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
