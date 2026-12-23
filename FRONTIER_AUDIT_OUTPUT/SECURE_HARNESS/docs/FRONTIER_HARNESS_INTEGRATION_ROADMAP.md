# FRONTIER Harness Integration Roadmap

**Status:** Planning  
**Location:** `FRONTIER_AUDIT_OUTPUT/SECURE_HARNESS/docs/FRONTIER_HARNESS_INTEGRATION_ROADMAP.md`  
**Constraints:** No application source changes. No worktrees. Owner-only items marked below — do not execute without approval.

---

## Phase 1 — Prototype (complete)

- [x] Policy engine executable prototype (`engine/policy-engine.js`)
- [x] Three token domains: auth/capability, AI/compute budget, ASCEND treasury
- [x] Deterministic acceptance tests (36/36 pass)
- [x] MCP server extended with 11 read-only security tools (`.kilo/mcp/server.js`)
- [x] Security dashboard HTML (`FRONTIER_TOKEN_HARNESS.html`)
- [x] Deliverable docs (protocol, trust boundaries, permissions CSV, treasury, commander delegation, acceptance tests, roadmap)

## Phase 2 — Independent review (owner)

- [ ] Owner reviews `SECURE_HARNESS/` prototype for correctness and gaps
- [ ] Security review of deny-by-default model and MCP tool surface
- [ ] Confirm no application source was modified (`.kilo/` and `SECURE_HARNESS/` only)

## Phase 3 — MCP hardening (owner, future)

These are **out of scope for this prototype** and would require changes to the MCP server / app:

- [ ] Add MCP authentication (bearer token or session binding) for HTTP/stdio transport
- [ ] Add per-client rate limiting on expensive tools (montecarlo, treasury.simulate)
- [ ] Add capabilities model so MCP tool invocation requires a grant
- [ ] Add audit logging of all tool calls (no secrets)

## Phase 4 — App integration (owner, future)

These would require application source changes and are **not done here**:

- [ ] RBAC/scopes on `server/auth.ts` session tokens
- [ ] Budget/reservation system for AI tokens and MCP calls
- [ ] Treasury twin wired to real ASCEND ledger
- [ ] Commander delegation allowances
- [ ] Transaction lifecycle reconciliation before retry (idempotency keys beyond commander mint lock)

## Phase 5 — MainNet gate (owner, blocks mainnet)

Per AGENTS.md: funds/ASA/transfer code toward MainNet needs `/mainnet-gate` PASS and `algo-auditor` PASS. No `algo-auditor` installed in this environment. Do not claim one.

## 6. Order of work (per mission)

1. Policy engine and accounting invariants (done)
2. Resource governance (done)
3. Treasury digital twin (done)
4. Commander delegation (done)
5. Transaction lifecycle (done)
6. MCP security tools (done)
7. Security dashboard (done)
8. Defensive acceptance tests (done)
9. Deliverable docs (done)

## 7. Non-goals (explicitly excluded)

- No new worktrees.
- No application source modifications.
- No real transactions.
- No private key access.
- No paid services.
- No hosted database writes.
- No interference with Claude or Codex.
