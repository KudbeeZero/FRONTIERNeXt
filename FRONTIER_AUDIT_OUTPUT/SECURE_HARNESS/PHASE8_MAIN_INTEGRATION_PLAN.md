# FRONTIER Main Branch Integration Plan

**Status:** Planning  
**Constraint:** No new worktrees, no commits, no pushes, no merges. Preserve Claude's and Codex's active work. Maximum two open PRs. CI is a merge gate.

---

## 1. Current Branch State (from AGENTS.md)

- PR #298 (`feat/living-territory` → `main`): open, ready for review, head `0e2cdac`, CI green (7/7 checks)
- Working tree: clean. No tracked changes.
- Do not merge `wip/atomic-purchase`. Nothing in `ops/kestra/` may point at mainnet.
- MainNet config requires explicit `ALGOD_URL`, `INDEXER_URL`, pinned `ASCEND_ASA_ID`.

## 2. Existing Modules Reusable for Harness Integration

| Module | Reusable For | Location |
|--------|--------------|----------|
| `server/auth.ts` | Wallet-signature Siwe-style auth, HMAC session, 7-day TTL | `artifacts/frontier-al/server/auth.ts` |
| `server/security.ts` | `requireAdminKey` fail-closed, rate limiters | `artifacts/frontier-al/server/security.ts` |
| `server/securityHeaders.ts` | COOP/CSP headers | `artifacts/frontier-al/server/securityHeaders.ts` |
| `services/chain/asa.ts` | ASCEND ASA ID pinning, `getOrCreateAscendAsa`, clawback, transfer | `artifacts/frontier-al/server/services/chain/asa.ts` |
| `services/chain/client.ts` | Algod/indexer client factory, network detection | `artifacts/frontier-al/server/services/chain/client.ts` |
| `services/chain/commander.ts` | `verifyAlgoPayment`, transfer queue, idempotency | `artifacts/frontier-al/server/services/chain/commander.ts` |
| `services/chain/transferQueue.ts` | Drain claims a row before sending (double-send prevention) | `artifacts/frontier-al/server/services/chain/transferQueue.ts` |
| `.kilo/mcp/server.js` | MCP server with 21 read-only tools | `.kilo/mcp/server.js` |
| `.kilo/kilo.jsonc` | Kilo MCP + tool permissions config | `.kilo/kilo.jsonc` |

## 3. Required Application Changes (would be in a PR)

These require modifying application source — NOT done in this phase:

| Change | File | Purpose |
|--------|------|---------|
| RBAC/scopes on session tokens | `server/auth.ts` | Add scope/audience to Siwe-style sessions |
| Budget middleware for MCP/AI calls | `server/routes.ts` | Reserve budget before expensive operations |
| Treasury twin wired to ASCEND ledger | `services/chain/asa.ts` + new file | Reconcile in-memory twin with on-chain state |
| Commander delegation allowances | `services/chain/commander.ts` | Bind `DelegationStore` to Commander NFT ASA |
| Transaction idempotency keys beyond mint lock | `routes.ts` ~2296 | Extend idempotency to all ASCEND transfers |
| Server-enforced MCP authorization | `.kilo/mcp/server.js` | Validate caller session, scope, rate limit, redact |
| Rate limiting on MCP tools | `.kilo/mcp/server.js` | Token bucket per client per tool |
| Sensitive-data redaction | `.kilo/mcp/server.js` | Redact player addresses, wallet keys in responses |

## 4. Database Migration Requirements

| Migration | Purpose | Status |
|-----------|---------|--------|
| `0017_living_territory.sql` | Living territory schema | Owner-applied by hand (blocks PR #298 merge) |
| `0018_pending_frontier_transfer_fractional_amount.sql` | `numeric(20,6)` + `first_valid_round`/`last_valid_round` | Owner-applied by hand |
| New: `security_sessions` table | Persist session tokens, expiry, revocation | Not yet created |
| New: `security_budgets` table | Persist budget reservations, idempotency keys | Not yet created |
| New: `security_delegations` table | Persist Commander delegation allowances | Not yet created |
| New: `security_transactions` table | Persist transaction lifecycle state | Not yet created |

**Migration verification requirement:** Before applying migrations `0017` or `0018` to any target database, verify the actual target database migration history against the repo's `migrations/` directory. Do not assume migrations have not already been applied, or that they apply cleanly. Confirm each migration's checksum/version against the database's migration tracking table. Apply only unapplied migrations, in order, on a disposable copy first.

Migrations `0017` then `0018` must be applied to the target database by hand before merge (per deploy checklist), and only after verifying the target database migration history.

## 5. Dependencies on PR #302

PR #302 is not referenced in AGENTS.md as a dependency. PR #298 is the open PR. No evidence of PR #302 in this repo state. Integration plan assumes no hard dependency on PR #302; if PR #302 exists and touches auth/chain/security, re-evaluate conflicts.

## 6. Conflicts with Active Development

- Claude and Codex are actively working on `feat/living-territory` (PR #298).
- Do not create new branches or modify `main` directly.
- Do not touch `ops/kestra/` (must not point at mainnet).
- Do not touch `wip/atomic-purchase` (do not merge).
- The Secure Token Harness lives entirely in `.kilo/` and `FRONTIER_AUDIT_OUTPUT/` — no overlap with active source.

## 7. Integration Risks

| Risk | Severity | Mitigation |
|------|----------|------------|
| ASA ID not single-sourced (764083761 vs 755818217) | High | Resolve from `ASCEND_ASA_ID` env only; fail-closed on mismatch |
| In-memory state lost on restart | High | Add DB persistence layer before production use |
| No server-enforced MCP auth | High | Implement session + scope + rate limit + redaction in `.kilo/mcp/server.js` |
| MainNet requires explicit ASCEND_ASA_ID | Medium | Already enforced in `environment.ts:68`; keep |
| Concurrent server processes | Medium | Database-level locks for cross-process budget safety |
| Treasury `allocate()` over-allocation | Low | Document behavior; restrict to initialization |

## 8. Recommended Implementation Sequence (focused PRs)

**PR A: Security session + budget persistence** (first)
- Add `security_sessions`, `security_budgets` tables + migration
- Wire `PolicyEngine` stores to Postgres (load/save)
- Idempotency key persistence

**PR B: MCP server authorization** (second)
- Session validation on all security/budget/treasury/delegation/transaction tools
- Rate limiting per client per tool
- Sensitive-data redaction
- Update `.kilo/kilo.jsonc` permissions

**PR C: Commander delegation + treasury integration** (third)
- Bind `DelegationStore` to Commander NFT ASA
- Wire `TreasuryTwin` to ASCEND ledger (reconcile invariant)
- Transaction lifecycle idempotency keys beyond mint lock

**PR D: MainNet gate review** (owner-only, blocks mainnet)
- `/mainnet-gate` PASS + `algo-auditor` PASS
- Independent security review
- Merge approval

## 9. Rollback Procedures

| Component | Rollback |
|-----------|----------|
| MCP server changes | Revert `.kilo/mcp/server.js` + `.kilo/kilo.jsonc`; MCP server is read-only, no app state |
| Database migrations | Do not run migrations on production without owner approval; test on disposable Postgres first |
| Auth changes | Revert `server/auth.ts`; existing HMAC sessions remain valid until 7-day TTL expiry |
| Chain changes | Revert `services/chain/asa.ts`; ASA ID pinning is env-var driven, revert by unsetting `ASCEND_ASA_ID` |

## 10. Independent Review Requirements

Before any PR is merged:
- [ ] Independent security review of deny-by-default model
- [ ] Review of MCP tool surface for over-permissioning
- [ ] Review of persistence layer design
- [ ] Review of ASA ID single-source resolution
- [ ] Verify target database migration history before applying migrations `0017` + `0018`
- [ ] Owner approval for migrations `0017` + `0018`
- [ ] `/mainnet-gate` PASS + `algo-auditor` PASS (for any MainNet-facing funds/ASA/transfer code)

## 11. Maximum Two Open PRs

Only PRs A and B should be open simultaneously. PR C depends on A/B. PR D is owner-only. Do not exceed two open PRs at any time.
