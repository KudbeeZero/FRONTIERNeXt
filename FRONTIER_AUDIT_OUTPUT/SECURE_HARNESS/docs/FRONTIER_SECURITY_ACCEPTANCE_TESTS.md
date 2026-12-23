# FRONTIER Security Acceptance Tests

**Status:** Executable, 36/36 pass  
**Location:** `tests/acceptance-tests.js` (standalone Node, built-ins only)  
**Engine under test:** `engine/policy-engine.js`

---

## 1. Test Criteria Covered

| # | Criterion | Status |
|---|-----------|--------|
| 1 | Expired authorization rejection | PASS |
| 2 | Missing permission rejection (deny-by-default) | PASS |
| 3 | Budget enforcement (hard limit, atomic) | PASS |
| 4 | Duplicate operation prevention (idempotency) | PASS |
| 5 | Concurrent budget reconciliation | PASS |
| 6 | Revocation (session + all-for-subject) | PASS |
| 7 | Treasury accounting consistency (reconcile zero drift) | PASS |
| 8 | Invalid allocation rejection (percent ≠ 100) | PASS |
| 9 | Unknown transaction handling (reconcile before retry) | PASS |
| 10 | Emergency suspension | PASS |

Plus: session audience mismatch, capability-requires-grant, consume/release, transfer insufficient balance, delegation unapproved action/recipient/daily-budget/threshold, retry-of-confirmed, policy engine status.

## 2. Running

```
node FRONTIER_AUDIT_OUTPUT/SECURE_HARNESS/tests/acceptance-tests.js
```

No external dependencies, no network, no test framework. Exits 0 on all pass, 1 on any fail.

## 3. Determinism

All tests use fixed seed subjects, amounts, and TTLs. No randomness. Results are identical every run.

## 4. Coverage Notes

- **Untested in app:** these tests validate the prototype engine, not the running application. The app (Express + Postgres + Algorand) is not modified.
- MCP server security tools are verified separately via `.kilo/mcp/test-client.js` (tools/list = 21 tools; 14/14 original checks pass).

## 5. What Is Not Tested (prototype limitations)

- Real on-chain ASCEND transfers / opt-in / reconciliation.
- Real wallet popups or COOP header behavior.
- MainNet / TestNet / production.
- Whether algod retains a payment long enough for a late retry.
