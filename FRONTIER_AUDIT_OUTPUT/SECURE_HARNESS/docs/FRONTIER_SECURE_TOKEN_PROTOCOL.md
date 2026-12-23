# FRONTIER Secure Token Protocol

**Status:** Prototype (offline simulation)  
**Location:** `FRONTIER_AUDIT_OUTPUT/SECURE_HARNESS/`  
**Scope:** Agent governance, MCP tool security, game economy, future Algorand integration.  
**Constraints:** No application source changes. No worktrees. No real transactions. No private keys. No paid services. No hosted DB writes. Read-only simulation only.

---

## 1. Purpose

An enforceable security harness for Frontier's AI agents, MCP tools, game economy, and future Algorand integration. It separates concerns into three **never-intersecting** token domains and enforces deny-by-default, short-lived, auditable authorization across all of them.

## 2. Three Token Domains

Privileges must never cross domains implicitly.

| Domain | Purpose | Currency / Unit | Enforced by |
|--------|---------|-----------------|-------------|
| **A — Authentication & capability tokens** | Agent/player identity, scoped permissions, short-lived sessions, audience restrictions, revocation | Session/capability tokens (opaque) | Policy engine (`IdentityStore`, `PermissionStore`, `TokenStore`) |
| **B — AI inference & compute budgets** | AI model tokens, API requests, MCP calls, CPU-intensive simulations, concurrent jobs | Budget credits (integer) | `BudgetStore` — atomic reservations, hard limits, emergency suspension |
| **C — ASCEND economic currency** | ASCEND issuance, circulation, burns, reserves, rewards | Micro-ASCEND (1 ASCEND = 1,000,000 micro, integer) | `TreasuryTwin` — integer smallest-unit accounting, reconcile invariants |

No implicit cross-domain grants. A capability token in domain A does not convey budget in domain B or currency in domain C.

## 3. Policy Engine (executable prototype)

Implemented in `engine/policy-engine.js`, standalone Node (built-ins only), deterministic.

### 3.1 Identities
- `IdentityStore` registers agents and players with `active` flag.
- Deactivation revokes all derived sessions/capabilities (cascade).

### 3.2 Permissions (deny-by-default)
- Grant shape: `{ subjectId, domain, resource, action, audience[], conditions, grantedAt, expiresAt }`.
- `check()` returns `true` ONLY when an active, non-expired, audience-matching grant exists. No implicit privileges.
- `revoke(subjectId, domain, resource, action)` and `revokeAll(subjectId)` supported.

### 3.3 Sessions & Capability Tokens
- Sessions: short-lived (default 7 days), audience-bound, revocable.
- Capabilities: require an existing active permission grant; short-lived (default 24h); audience-bound.
- `validate(tokenId, audience)` rejects expired, revoked, audience-mismatched, or inactive-subject tokens.

### 3.4 Resource Governance (atomic)
- `createBudget(subjectId, domain, total, hardLimit)`.
- `reserve(budgetId, amount, txId)` — atomic: succeeds only if not suspended and sufficient headroom.
- `consume(reservationId)` / `release(reservationId)` move reserved ↔ consumed.
- `reserveIdempotent(budgetId, amount, txId)` — durable idempotency: same `txId` returns existing reservation, no double-charge.
- `suspend(budgetId)` blocks all new reservations (emergency stop).

### 3.5 Treasury Digital Twin (integer accounting)
- All balances in **micro-ASCEND** (integers). No floats.
- `mint(to, amountMicro)`, `burn(from, amountMicro)`, `transfer(from, to, amountMicro)`.
- `allocate([{name, percent}])` — percentages must sum to exactly 100; earmarks supply from issuance account into named reserves.
- `reconcile()` — invariant: `issuance − burned == sum(accounts) + sum(reserves)`. Returns drift; zero drift required.

### 3.6 Commander Delegation
- Player-controlled Commander allowances.
- Fields: `approvedActions`, `dailyBudgetMicro`, `dailySpentMicro`, `approvedRecipients`, `humanConfirmationThresholdMicro`, `expiresAt`, `active`, `revoked`, `emergencyStop`, `history[]`.
- `authorize()` enforces: active+not-revoked+not-stopped+not-expired, action approved, recipient approved, daily cumulative budget, human-confirmation threshold.
- AI agents never receive raw wallet credentials.

### 3.7 Transaction Lifecycle (idempotent)
States: `requested → validated → reserved → authorized → submitted → confirmed → reconciled`, plus terminal `rejected / expired / manual_review`.
- Durable idempotency key: same key returns the original transaction (no duplicate charge).
- `validate()` applies deny-by-default permission check; rejects on missing permission.
- Unknown outcomes must be **reconciled before any retry or refund** (`reconcile(txId, outcome)`).
- Reservation released on rejection/expiry.
- Retry of a confirmed transaction throws (`already_terminal`).

## 4. MCP Security Extension

Extended `.kilo/mcp/server.js` with 11 read-only security/governance tools. No signing, no transaction execution, no secrets.

| Tool | Domain | Purpose |
|------|--------|---------|
| `security.status` | Governance | Overall harness status, reconcile OK, deny-by-default flag |
| `security.permissions` | Governance | List active permission grants for a subject |
| `security.auditSummary` | Governance | Audit summary: sessions, grants, budgets, delegations, treasury drift |
| `budget.remaining` | B — AI/compute | Remaining budget credits for a budget id |
| `budget.forecast` | B — AI/compute | Forecast depletion over N days at a burn rate |
| `treasury.simulate` | C — ASCEND | Simulate supply over N days at issuance/burn rates |
| `treasury.reconcile` | C — ASCEND | Reconcile accounting invariants (drift report) |
| `economy.supply` | C — ASCEND | ASCEND supply snapshot (issued/burned/circulating) |
| `delegation.status` | Governance | Commander delegation status for a player |
| `transaction.preview` | Governance | Preview a transaction (validate only, deny-by-default) |
| `transaction.reconciliationStatus` | Governance | Reconciliation status of a transaction by id |

Permissions registered in `.kilo/kilo.jsonc` under `permission.frontier_*`.

## 5. Simulated vs Enforced

| Item | Simulated (this harness) | Enforced in app |
|------|--------------------------|-----------------|
| Sessions, capabilities, revocation | ✅ prototype | App has HMAC session tokens (`server/auth.ts`), no scopes/revocation |
| Budgets, atomic reservation | ✅ prototype | App has rate limiters (`server/security.ts`), no budget system |
| Treasury twin, reconcile | ✅ prototype | No treasury twin in app |
| Commander delegation | ✅ design | App mints Commander ASAs, no delegation allowances |
| Transaction lifecycle, idempotency | ✅ prototype | App has commander mint lock idempotency only |
| MCP security tools | ✅ prototype | MCP server has no auth/rate-limiting/budgets |

This harness is a **design prototype and offline simulation**. It does not enforce anything in the running application.

## 6. Security Rules (Golden Rules)

- PLAY — interactive policy and treasury simulations (dashboard + engine).
- SEE — visual dashboard demonstrating permissions, budgets, treasury movement, rejected operations.
- RELIABILITY — executable deterministic tests (`tests/acceptance-tests.js`, 36/36 pass).
- No new worktrees. No application source modifications. No real transactions. No private key access. No paid services. No hosted database writes.
- Do not interfere with Claude or Codex.
