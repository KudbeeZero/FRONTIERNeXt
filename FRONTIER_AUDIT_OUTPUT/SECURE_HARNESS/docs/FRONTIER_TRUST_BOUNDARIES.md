# FRONTIER Trust Boundaries

**Status:** Prototype (offline simulation)  
**Location:** `FRONTIER_AUDIT_OUTPUT/SECURE_HARNESS/docs/FRONTIER_TRUST_BOUNDARIES.md`

---

## 1. Purpose

Inventory the trust boundaries and protection gaps in the Frontier system as they stand, and define the boundaries the Secure Token Harness enforces (in simulation) across its three token domains.

## 2. Existing Trust Boundaries (application)

| Boundary | What it separates | Current enforcement | Gap |
|----------|-------------------|---------------------|-----|
| Client ↔ API | Browser / wallet ↔ Express server | HTTPS, CORS, CSP, COOP headers | No RBAC; client-supplied playerId historically trusted |
| Unauthenticated ↔ Authenticated | Public routes vs wallet-signature routes | `getAuth()`, `isWalletAuthRequired()` (HMAC session, 7-day TTL) | No scopes, no audience restrictions, no per-operation authorization, no revocation except expiry |
| Authenticated ↔ Admin | Player vs privileged admin | `requireAdminKey()` (fail-closed in prod, constant-time compare) | Admin key from query string in dev (log leakage) |
| App ↔ Chain | Express ↔ algod/indexer (Algorand) | `ALGOD_URL`/`INDEXER_URL` required on MainNet; LocalNet-only ASA auto-creation refused | TestNet reported even locally; no MainNet config validation of endpoint ownership |
| Off-chain state ↔ On-chain state | Postgres game state vs Algorand ASA balances | ASCEND ASA 755818217 (TestNet); commander mint with idempotency lock | No treasury twin; no reconciliation of unknown on-chain outcomes before retry |
| MCP client ↔ MCP server | LLM/tooling ↔ stdio MCP server | None (no auth, no rate limiting, no capabilities) | **Full gap**: 10 read-only tools, zero access control |

## 3. Trust Boundaries Enforced by the Harness (simulated)

| Boundary | Enforcement | Domain |
|----------|-------------|--------|
| Subject ↔ Domain | `PermissionStore.check()` — domain-scoped grant | A |
| Subject ↔ Audience | Audience array on grant/token; mismatch rejected | A |
| Token ↔ Lifetime | `expiresAt`; expired tokens auto-revoked on validate | A |
| Subject ↔ All other subjects | Deny-by-default: no grant = no access | All |
| Reservation ↔ Hard limit | `BudgetStore.reserve()` atomic headroom check | B |
| Reservation ↔ Double-charge | `reserveIdempotent(txId)` returns existing reservation | B |
| Budget ↔ Suspension | `suspend()` blocks new reservations | B |
| Treasury ↔ Invariant | `reconcile()`: `issuance − burned == accounts + reserves` | C |
| Allocation ↔ 100% | `allocate()` rejects percent sums ≠ 100 | C |
| Delegation ↔ Action/Recipient | Approved action + recipient sets; daily budget cap; human threshold | A+C |
| AI Agent ↔ Wallet credentials | Agents never receive raw wallet keys | A |

## 4. Identified Protection Gaps (to be addressed by owner)

1. **MCP server has no authentication, rate limiting, or capability model.** Any process that can spawn the server can invoke all 10 tools. The harness adds security tools but they are simulated; real enforcement requires an MCP auth layer.
2. **Auth has no RBAC/scopes/audience.** Session tokens bind `{address, playerId}` but carry no permission grants. Per-operation authorization is absent.
3. **No budget/reservation system.** AI token usage, MCP call volume, and CPU-heavy simulations are not metered or atomically reserved.
4. **No treasury twin.** ASCEND supply, burns, and reserves are not reconciled against an invariant.
5. **No Commander delegation allowances.** Players cannot scope what a Commander may spend or to whom.
6. **Unknown on-chain outcomes not reconciled before retry.** Retry logic must confirm/reconcile before resubmitting.
7. **TestNet vs LocalNet ambiguity.** Server reports TestNet even when running locally; could mislead operators about network exposure.

## 5. Data Classification

| Classification | Examples | Handling |
|----------------|----------|----------|
| Public | ASCEND ASA ID (TestNet), battle tuning constants, biome mods | Publishable |
| Internal | Session tokens, admin key, nonces, player balances | Never log; constant-time compare; HMAC |
| Secret | Mnemonics, private keys, SESSION_SECRET | Never stored in repo; `artifacts/frontier-al/.local/` excluded |

Never print or commit secrets: `artifacts/frontier-al/.local/` (state.json, wallets.json), `.env` files, mnemonics, tokens (per AGENTS.md).
