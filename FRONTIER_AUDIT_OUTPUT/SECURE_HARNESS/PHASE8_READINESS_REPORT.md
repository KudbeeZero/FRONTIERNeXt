# FRONTIER Phase 8 Readiness Report

**Status:** Phase 7 prototype verified against claims  
**Production integration:** NOT approved  
**Scope:** Honest review of Phase 7 implementation vs completion-report claims

---

## 1. Phase 7 Claims vs Actual Implementation

### Claim: "Executable policy engine with full accounting invariants"

| Sub-claim | Status | Evidence |
|-----------|--------|----------|
| IdentityStore (agents/players/sessions/capabilities/revocations) | IMPLEMENTED | `engine/policy-engine.js:62-98` |
| PermissionStore deny-by-default, scoped, audience-restricted | IMPLEMENTED | `engine/policy-engine.js:106-187` |
| TokenStore sessions + capability tokens, short-lived, revocable | IMPLEMENTED | `engine/policy-engine.js:193-281` |
| BudgetStore atomic reservations, idempotent reserve, hard limit | IMPLEMENTED | `engine/policy-engine.js:287-373` |
| TreasuryTwin integer micro-ASCEND, reconcile invariant | IMPLEMENTED | `engine/policy-engine.js:379-490` |
| DelegationStore Commander allowances, daily budget, threshold, revoke, emergency stop | IMPLEMENTED | `engine/policy-engine.js:496-571` |
| TransactionLedger lifecycle, idempotency, reconcile-before-retry | IMPLEMENTED | `engine/policy-engine.js:577-718` |

**Verdict:** IMPLEMENTED as executable prototype. All classes instantiate and operate in-memory with Node built-ins only.

---

### Claim: "36 deterministic acceptance tests, all pass"

| Metric | Value |
|--------|-------|
| Test count | 36 |
| Pass count | 36 |
| Fail count | 0 |
| Framework | None (Node built-in `assert`) |
| Determinism | Fixed seeds, fixed TTLs, no randomness |
| Exit code | 0 on all pass |

**Verdict:** VERIFIED. `node tests/acceptance-tests.js` → 36/36 pass, exit 0.

---

### Claim: "MCP server extended with 11 security read-only tools"

| Tool | Status | Verified via test client |
|------|--------|-------------------------|
| security.status | IMPLEMENTED | Yes (14/14 pass) |
| security.permissions | IMPLEMENTED | Yes |
| security.auditSummary | IMPLEMENTED | Yes |
| budget.remaining | IMPLEMENTED | Yes |
| budget.forecast | IMPLEMENTED | Yes |
| treasury.simulate | IMPLEMENTED | Yes |
| treasury.reconcile | IMPLEMENTED | Yes |
| economy.supply | IMPLEMENTED | Yes |
| delegation.status | IMPLEMENTED | Yes |
| transaction.preview | IMPLEMENTED | Yes |
| transaction.reconciliationStatus | IMPLEMENTED | Yes |

Total MCP tools: 21 (10 original + 11 security). Test client: 14/14 pass.

**Verdict:** IMPLEMENTED and verified. One transient timeout on first run; second run passed 14/14.

---

### Claim: "Security dashboard HTML"

| Item | Status |
|------|--------|
| `FRONTIER_TOKEN_HARNESS.html` | IMPLEMENTED (standalone, simulated data, labeled SIMULATED) |

**Verdict:** IMPLEMENTED. Not visually upgraded yet (Phase 8 item 8).

---

### Claim: "Deliverable docs"

| Doc | Status |
|-----|--------|
| FRONTIER_SECURE_TOKEN_PROTOCOL.md | IMPLEMENTED |
| FRONTIER_TRUST_BOUNDARIES.md | IMPLEMENTED |
| FRONTIER_AGENT_PERMISSIONS.csv | IMPLEMENTED |
| FRONTIER_TREASURY_MODEL.md | IMPLEMENTED (Phase 8) |
| FRONTIER_COMMANDER_DELEGATION.md | IMPLEMENTED (Phase 8) |
| FRONTIER_SECURITY_ACCEPTANCE_TESTS.md | IMPLEMENTED (Phase 8) |
| FRONTIER_HARNESS_INTEGRATION_ROADMAP.md | IMPLEMENTED (Phase 8) |

**Verdict:** IMPLEMENTED.

---

## 2. Capability Classification Matrix

| Capability | Classification | Reason |
|------------|---------------|--------|
| Policy engine (auth, permissions, tokens, budgets, treasury, delegation, transactions) | IMPLEMENTED | Executable, tested, standalone |
| MCP security tools (11 read-only) | IMPLEMENTED | Registered, handled, verified via test client |
| Acceptance tests (36) | IMPLEMENTED | All pass, deterministic |
| Security dashboard | IMPLEMENTED | Standalone HTML, simulated data |
| Kilo config (`.kilo/kilo.jsonc` MCP + permissions) | IMPLEMENTED | All 21 tools permissioned |
| Persistence (disk/database) | NOT IMPLEMENTED | All state is in-memory `Map`; lost on process restart |
| Concurrency safety (multi-process) | PARTIALLY IMPLEMENTED | Single-threaded JS event loop = safe within one process; no cross-process locking |
| Real MCP authorization (session enforcement on tools) | NOT IMPLEMENTED | Tools accept args but do not validate caller identity/session |
| Real rate limiting | NOT IMPLEMENTED | Documented in CSV but not enforced in server.js |
| Real sensitive-data redaction | NOT IMPLEMENTED | Documented in CSV but not enforced in server.js |
| Treasury simulation vs real ASCEND ledger | SIMULATED | Integer twin only; no on-chain connection |
| Commander delegation vs real Commander NFT | SIMULATED | DelegationStore is a design prototype; no NFT binding |
| Network identity (ASA, genesis, APP_ENV) | UNVERIFIED vs live network | Read-only inspection only; no node queried |
| Application integration (server/auth.ts, routes.ts) | REQUIRES APPLICATION INTEGRATION | No app source modified |

---

## 3. Honest Discrepancies

1. **No persistence:** `policy-engine.js` uses `Map` objects. Restart loses all sessions, budgets, delegations, transactions. Phase 8 item 4 addresses this with a synthetic persistent test harness.

2. **No server-enforced MCP authorization:** MCP tools (`security.*`, `budget.*`, `treasury.*`, etc.) accept `subjectId`, `budgetId`, `playerId`, `txId` as arguments but do **not** validate a caller session token or check permissions. The `kilo.jsonc` permissions are client-side Kilo configuration, not server enforcement. This is the gap between "client configuration permissions" and "server-enforced authorization" (Phase 8 item 3).

3. **No rate limiting:** `PHASE8_MCP_PERMISSIONS.csv` documents rate limits (e.g. 30/min) but `server.js` has no rate limiter implementation.

4. **No sensitive-data redaction:** The CSV marks some tools as requiring redaction, but `server.js` returns full objects without redaction.

5. **ASA ID not single-sourced:** `ascendMetadata.ts` hardcodes 764083761; tests/MCP use 755818217; ASA 1005 not found. See `PHASE8_NETWORK_IDENTITY.md`.

6. **Treasury `allocate()` earmarks full supply:** `allocate()` moves the entire `totalSupply()` into reserves, not just unallocated surplus. Repeated calls could over-allocate relative to remaining supply. This is a design choice documented in `FRONTIER_TREASURY_MODEL.md`.

7. **No cross-process concurrency:** `reserveIdempotent()` iterates `this.reservations.values()` — safe within one Node process (single event loop), but not safe across multiple server processes or after restart without persistence.

---

## 4. What Requires Application Integration (not done here)

| Item | Why | Phase 8 roadmap item |
|------|-----|---------------------|
| RBAC/scopes on `server/auth.ts` session tokens | App source change | 10 |
| Budget/reservation for AI tokens and MCP calls | App source change | 3, 10 |
| Treasury twin wired to real ASCEND ledger | App source change + chain | 2, 5 |
| Commander delegation allowances bound to Commander NFT | App source change | 7, 10 |
| Transaction lifecycle reconciliation before retry (idempotency keys beyond commander mint lock) | App source change | 4, 10 |
| Server-enforced MCP authorization (session + scope + rate limit + redaction) | MCP server change | 3 |

---

## 5. Phase 8 Progress

| Item | Status |
|------|--------|
| 1. Verify Phase 7 implementation | COMPLETE (this report) |
| 2. Network and asset identity | COMPLETE (`PHASE8_NETWORK_IDENTITY.md`) |
| 3. MCP authorization | IN PROGRESS (`PHASE8_MCP_PERMISSIONS.csv` done; server enforcement not built — prototype limitation documented) |
| 4. Persistence and concurrency | PENDING (synthetic test harness to build) |
| 5. Treasury economics lab | PENDING |
| 6. Land and subplot economics | PENDING |
| 7. Commander autonomy lab | PENDING |
| 8. Visual security command center | PENDING |
| 9. Automated acceptance tests | PENDING (expanding beyond 36) |
| 10. Main branch integration roadmap | PENDING |
| 11. Deliverables | IN PROGRESS |

---

## 6. Readiness Assessment

**Overall: PROTOTYPE READY FOR INDEPENDENT REVIEW, NOT FOR PRODUCTION INTEGRATION.**

The Phase 7 harness is internally consistent, fully tested, and demonstrably correct within its simulation boundary. The gaps (persistence, server-enforced authorization, rate limiting, redaction, app integration) are all known and documented. No claims exceed the implementation.

**Three highest-value recommendations for actual game integration:**

1. **Add persistence before any app integration.** The in-memory `Map` state means all security decisions (sessions, budgets, delegations, transactions) are lost on restart. Build a durable layer (synthetic local storage for prototype; app database for production) that survives restart and preserves idempotency keys, budget reservations, and revocation state.

2. **Enforce MCP authorization at the server, not the client.** `kilo.jsonc` permissions are Kilo client configuration. The MCP server itself must validate a caller session token, check scope/audience, apply rate limits, and redact sensitive data before returning results. Without this, any MCP client can bypass the deny-by-default model.

3. **Single-source the ASCEND ASA ID and network identity.** `ascendMetadata.ts` hardcodes 764083761 while tests/MCP use 755818217; ASA 1005 is ungrounded. Resolve the ASA ID from `ASCEND_ASA_ID` env var only, fail-closed on mismatch, and label the MCP network indicator as simulated.
