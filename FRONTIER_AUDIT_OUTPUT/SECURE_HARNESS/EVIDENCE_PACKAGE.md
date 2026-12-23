# FRONTIER Secure Token Harness — Evidence Package

**Date:** 2026-12-22 (PHASE 9G)
**Branch:** `feat/living-territory` (PR #298)
**Scope:** `.kilo/` and `FRONTIER_AUDIT_OUTPUT/SECURE_HARNESS/` only
**Constraints:** No new worktrees, no application source modifications, no real transactions, no private key access, no paid services, no hosted database writes, no branches/commits/pushes. Feature set frozen.

---

## 1. Test Results Summary

All test suites pass (239/239 total):

| # | Suite | File | Tests | Passed | Failed |
|---|-------|------|-------|--------|--------|
| 1 | Acceptance (Phase 7) | `tests/acceptance-tests.js` | 36 | 36 | 0 |
| 2 | Persistence & Concurrency (Phase 8) | `tests/persistence-concurrency-tests.js` | 8 | 8 | 0 |
| 3 | Expanded Acceptance (Phase 8) | `tests/expanded-acceptance-tests.js` | 41 | 41 | 0 |
| 4 | Transactional Storage (Phase 9) | `tests/transactional-storage-tests.js` | 18 | 18 | 0 |
| 5 | Cross-Process Concurrency (PHASE 9D) | `tests/cross-process-concurrency-tests.js` | 21 | 21 | 0 |
| 6 | Regression (PHASE 9E) | `tests/regression-tests.js` | 35 | 35 | 0 |
| 7 | MCP Restart Regression (PHASE 9F/9G) | `tests/mcp-restart-regression-tests.js` | 64 | 64 | 0 |
| 8 | MCP Server Auth | `.kilo/mcp/test-client.js` | 16 | 16 | 0 |
| | **Total** | | **239** | **239** | **0** |

Run individually:
```
node tests/acceptance-tests.js
node tests/persistence-concurrency-tests.js
node tests/expanded-acceptance-tests.js
node tests/transactional-storage-tests.js
node tests/cross-process-concurrency-tests.js
node tests/regression-tests.js
node tests/mcp-restart-regression-tests.js
node .kilo/mcp/test-client.js
```

**Test count changes from PHASE 9F:**
- `mcp-restart-regression-tests.js`: 63 → 64 (added same-synthetic-caller-across-mode-transitions test)
- All other suites unchanged

---

## 2. Corrected Implementation (PHASE 9G)

### Finding 1 — Test-Mode vs Normal-Mode Storage Separation

**Before (PHASE 9F):** Test mode and normal mode could share the same storage directory if explicitly configured. Test-mode grants persisted into normal operation when sharing a directory.

**After (PHASE 9G):** Test mode and normal mode ALWAYS use physically separate storage subdirectories:
- Base dir: `<configured-dir>/test-mode` for test mode
- Base dir: `<configured-dir>/normal-mode` for normal mode

Even when the same `FRONTIER_MCP_STORAGE_DIR` is explicitly configured, test and normal mode write to different subdirectories. Synthetic test data can never leak through a shared directory.

### Finding 2 — Test Grant Tagging (Defense-in-Depth)

Test-mode grants are tagged with `source: "test"`. `PermissionStore.check()` accepts an `allowTestGrants` option (default `false`). Test grants are skipped unless `allowTestGrants === true`.

The MCP server passes `allowTestGrants: TEST_MODE` to `check()`. Normal mode (TEST_MODE=false) rejects all test-source grants even if test data is copied into normal-mode storage.

### Finding 3 — Demo Data Restricted to Simulation Environments

Demo treasury balances, transactions, and identities (mint, transfer, burn, registerAgent, registerPlayer) are restricted to test mode (`FRONTIER_MCP_TEST_MODE=1`) or explicit demo mode (`FRONTIER_MCP_DEMO_DATA=1`). Normal mode starts with empty state — no demo identities, no treasury balance.

### Finding 4 — Same Synthetic Caller Across Mode Transitions

Regression test verifies:
1. Test mode: agent:studio has grants (test mode works)
2. Normal mode: agent:studio (same caller) is denied (test grants isolated)
3. Shared directory: test mode creates grants in `test-mode/` subdir
4. Normal mode against same base dir: reads from `normal-mode/` subdir, grants absent
5. Repeated test→normal transitions: synthetic caller always denied in normal mode

---

## 3. Failing-First Evidence

The regression suites are designed as failing-first:

| Finding | Test | Would fail if reverted |
|---------|------|----------------------|
| F1 | No trusted caller → `authorization_required` | If `callerId` accepted from initialize params |
| F1 | Unauthorized caller → `authorization_denied` | If deny-by-default removed |
| F1 | `subjectId` in args cannot override callerId | If subjectId used as auth identity |
| F2 | All tools have explicit permission mappings | If any tool lacks `TOOL_PERMISSIONS` entry |
| F3a | Reserved state: same txId returns same reservation | If `reserveIdempotent` only checks `status === "reserved"` |
| F3b | Consumed state: same txId returns same reservation | If consumed reservations not recognized |
| F3c | Released state: same txId returns same reservation | If released reservations not recognized |
| F3d | Conflicting amount → `txid_conflicting_amount` | If amount conflict not detected |
| F3e | Different txId → new reservation (allowed) | If all txIds blocked |
| F3f | Restart: idempotency survives engine recreation | If storage not durable |
| F3g | Simultaneous same-txId → same reservation | If no atomic guard |
| F4 | `asaIdAuthoritative === false` | If any ASA ID marked authoritative |
| 9F-1 | 5-cycle persistent restart — state consistent | If seeding not idempotent (`agent_exists` on restart) |
| 9F-2 | Unauthorized denied across restarts | If deny-by-default broken by restart |
| 9F-3 | No duplicate identities across restarts | If seeding runs unconditionally on each start |
| 9F-4 | Test-mode isolation — normal mode has no test grants | If test mode shares storage with normal mode |
| **9G-1** | Test-mode grants tagged with `source: "test"` | If tagging removed |
| **9G-2** | Normal mode rejects test-source grants (subdirectory) | If subdirectory separation removed |
| **9G-3** | Demo data only in simulation environments | If demo seeding runs in normal mode |
| **9G-4** | Same synthetic caller denied in normal mode | If test grants leak across mode transition |

To verify failing-first: revert any fix and re-run the corresponding test suite — the relevant test will fail.

---

## 4. Idempotency Verification

Verified across all lifecycle states:

| State | First txId | Repeat same txId | Budget effect |
|-------|-----------|-------------------|---------------|
| reserved | Creates reservation | Returns same reservation | Charged once |
| consumed | Creates + consume | Returns same consumed reservation | Charged once |
| released | Creates + release | Returns same released reservation | Charged once |
| conflicting amount | Creates reservation | Throws `txid_conflicting_amount` | Not double-charged |
| new txId | Creates reservation | Creates new reservation (different txId) | Charged per txId |

Verified across process restart: engine instance 1 creates reservation, closes; engine instance 2 (same durable DB) returns same reservation on repeat txId.

---

## 5. Restart Verification (MCP Server Entry Point)

Verified using the actual MCP server entry point (`.kilo/mcp/server.js`):

| Test | Cycles | Result |
|------|--------|--------|
| Persistent restart — initialize succeeds | 5 | All cycles pass |
| Persistent restart — authorized calls succeed | 5 | All cycles pass |
| Persistent restart — grant count unchanged | 5 | No drift |
| Persistent restart — treasury supply unchanged | 5 | No drift |
| Unauthorized access denied | 3 | All cycles denied |
| No duplicate identities | 3 | Agent/player counts stable |
| Test-mode isolation | — | Normal mode has no test grants (subdirectory separation) |
| Same synthetic caller across mode transitions | 2 | Denied in normal mode |

Each cycle: start server → initialize → verify calls → stop server → restart against same SQLite DB → verify state consistency.

---

## 6. Complete Test Inventory

### `tests/acceptance-tests.js` (36 tests)
Core policy engine: deny-by-default, TTL, audience, sessions, capabilities, budgets, treasury, delegation, transaction lifecycle.

### `tests/persistence-concurrency-tests.js` (8 tests)
Restart recovery, idempotency after restart, concurrent reservations, revocation durability, treasury/delegation history consistency.

### `tests/expanded-acceptance-tests.js` (41 tests)
Edge cases: zero/negative/NaN/Infinity amounts, empty audience, non-existent subjects, reconcile invariants, delegation edge cases.

### `tests/transactional-storage-tests.js` (18 tests)
Snapshot vs transactional durability, WAL, independent process crash recovery, restart recovery, durable idempotency, revocation durability.

### `tests/cross-process-concurrency-tests.js` (21 tests)
Two independent processes calling actual PolicyEngine methods vs same SQLite DB: concurrent reservations (hard limit enforced), sequential within/over budget, cross-process idempotency, consume/release, accounting reconciliation.

### `tests/regression-tests.js` (35 tests)
F1 caller identity (4 tests), F2 deny-by-default (2 tests), F3 durable idempotency (7 tests: reserved/consumed/released/conflicting/new-txId/restart/simultaneous), F4 network identity (1 test).

### `tests/mcp-restart-regression-tests.js` (64 tests)
5-cycle persistent restart (initialize, authorized calls, grant count, treasury supply), unauthorized denial across restarts (3 cycles), no duplicate identities (3 cycles), test-mode isolation (subdirectory separation, same synthetic caller across mode transitions).

### `.kilo/mcp/test-client.js` (16 tests)
MCP server: 22 tools, auth deny (no trusted caller), auth deny (no grants), tool calls, error handling, network restrictions, storage mode reporting.

---

## 7. Trust Assumptions and Limitations

### Trust Assumptions

1. **Trusted launcher:** The `FRONTIER_MCP_TRUSTED_CALLER_ID` env var is set by a trusted launcher (not by the MCP client). The client cannot self-declare its identity. This is the sole identity trust boundary.

2. **Test-mode storage isolation:** Test mode uses physically separate storage subdirectories. However, if a user explicitly configures `FRONTIER_MCP_STORAGE_DIR` to point at the same directory used by normal mode AND manually copies test-mode data into normal-mode storage, the defense-in-depth (`source: "test"` tagging + `check()` filtering) provides a secondary layer. If both layers are bypassed, test grants would be honored.

3. **Demo data restriction:** Demo treasury/identities only seed in test mode or explicit demo mode. In normal mode, the server starts with empty state. However, if data is manually inserted into normal-mode storage, it would be present.

4. **SQLite file-level locking:** Cross-process concurrency relies on SQLite's built-in locking (`BEGIN IMMEDIATE`). Under extreme contention, SQLite may return `SQLITE_BUSY` (handled by `busy_timeout = 10000`). If the timeout is exceeded, the operation fails rather than silently corrupting data.

### Remaining Limitations

1. **No real LocalNet transfer:** Chain calls are stubbed in tests. Real opt-in, reconciliation, and claim route balance effects not verified against a live Algorand network.
2. **No MainNet/TestNet verification:** ASCEND ASA ID configuration not validated against real network endpoints.
3. **No wallet popup testing:** COOP header not tested with a real wallet popup.
4. **No production database:** All storage uses disposable local files/SQLite. No production DB access.
5. **ASA ID ambiguity:** Two ASCEND ASA IDs circulate (764083761 in `ascendMetadata.ts`, 755818217 in tests/MCP). ASA 1005 observed in live MCP response. No single source of truth established — owner must pin `ASCEND_ASA_ID` env var.

---

## 8. Independent Reviewer Handoff

### For the owner:
1. Apply migrations `0017_living_territory.sql` then `0018_pending_frontier_transfer_fractional_amount.sql` to the target database by hand.
2. Complete `/mainnet-gate` and `algo-auditor` passes.
3. Independent security review.
4. Standing owner security items.
5. Merge approval (PR #298 is `mergeable_state: clean`, CI green on `0e2cdac`).

### Do NOT:
- Do not reintroduce mock/demo data into plot or HUD surfaces.
- Do not merge `wip/atomic-purchase`.
- Nothing in `ops/kestra/` may point at mainnet.
- Do not commit secrets (`.env`, `state.json`, `wallets.json`, mnemonics, tokens).

---

## 9. Feature Set Frozen

The FRONTIER Secure Token Harness feature set is frozen. No new features will be added. The harness enters standby for independent review. All remaining work (migrations, security review, merge approval) is owner-only.
