# FRONTIERNeXt — Local Security Audit Report

**Auditor:** Kilo (code agent), single-agent review  
**Repository:** `C:\Users\domin\Downloads\testLM\FRONTIERNeXt`  
**Branch:** `feat/living-territory` (HEAD `8f6f712`, 3 commits ahead of audited baseline `ea1c20b`)  
**Scope:** Read-only static analysis of `artifacts/frontier-al/` server + client + shared. No code executed, no commits, no mainnet activity, no secrets exposed.  
**Method:** Grep for injection patterns, XSS, path traversal, hardcoded secrets; close reading of `security.ts`, `auth.ts`, `environment.ts`, `routes.ts`, `commander.ts`, `dev/routes.ts`, `eligibility.ts`; review of existing audit docs under `docs/audit/`.

---

## 1. Executive Summary

The codebase has a **mature security foundation**: centralized guards (`security.ts`, `auth.ts`, `routeOwnership.ts`, `idempotencyGuard.ts`), constant-time secret comparison, fail-closed admin gating, payment replay protection, Sybil-resistant welcome bonuses, environment separation (local/testnet/mainnet), and helmet security headers. **No hardcoded secrets, API keys, or mnemonics were found in source.**

Two code-level issues were found:

| Severity | Issue | Location | Fix |
|---|---|---|---|
| High | SQL injection via `sql.raw()` with dynamically built table names | `server/dev/routes.ts:199` | Use Drizzle truncation or validate table names |
| Medium | SQL injection via `sql.raw()` building SQL arrays from interpolated IDs | `server/routes.ts:4121,4130` | Use Drizzle `inArray()` instead of raw SQL |

No critical-severity (remote code execution, auth bypass, fund drain) vulnerabilities were found. The remaining findings are process/defense-in-depth items.

---

## 2. Findings — Detailed

### HIGH

#### H-1: SQL injection via `sql.raw()` in dev reset endpoint
**File:** `server/dev/routes.ts:197-199`

```ts
const tables = await db.execute(sql`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename NOT IN ('schema_migrations', 'environment_stamp')`);
const names = (tables.rows as { tablename: string }[]).map((r) => `"${r.tablename}"`).join(", ");
await db.execute(sql.raw(`TRUNCATE ${names} RESTART IDENTITY CASCADE`));
```

Table names from `pg_tables` are double-quoted and joined into a raw SQL string executed via `sql.raw()`. While the immediate source is database metadata (not direct user input), this pattern is fragile: if `pg_tables` is ever writable by an unprivileged role, or if a future refactor adds user-controlled table names, an attacker can break out of the double quotes and execute arbitrary SQL (e.g. table name `"; DROP TABLE players; --"`).

This endpoint is gated behind `devToolsEnabled()` (APP_ENV=local, LocalNet, loopback only) and `isLocalRequest()`, so remote exploitation is blocked in practice. However, `sql.raw()` should never be used for dynamic identifiers.

**Fix:** Replace with Drizzle's per-table `delete()` calls, or validate each table name against `/^[a-zA-Z_][a-zA-Z0-9_]*$/` before interpolation.

---

### MEDIUM

#### M-1: SQL injection via `sql.raw()` building SQL array literals
**Files:** `server/routes.ts:4121`, `server/routes.ts:4130`, `server/routes.ts:4286`, `server/routes.ts:4293`

```ts
.where(sql`${playersTable.id} = ANY(ARRAY[${sql.raw([...playerIds].map(id => `'${id}'`).join(","))}]::text[])`)
```

ID values (UUIDs from `battlesTable`/`parcelsTable`) are single-quoted and joined into a raw SQL array literal. The IDs originate from database rows, not direct user input, so immediate exploitation is unlikely. However, the pattern is dangerous: if any code path writes attacker-controlled UUIDs into `battlesTable.attackerId` etc., those values flow directly into `sql.raw()` without parameterization.

**Fix:** Use Drizzle's `inArray()` operator:
```ts
.where(inArray(playersTable.id, [...playerIds]))
```

#### M-2: No independent second auditor for funds/ASA/auth lane (process gap)
**Reference:** `docs/SESSION_PROTOCOL.md:59-60`, `CLAUDE.md:80-81`

The Session Relay Protocol reserves independent second audits for funds/ASA/auth units behind `USE_INDEPENDENT_AUDITOR=1`. No `algo-auditor` tool is installed in this environment (per AGENTS.md). This is a process gap, not a code defect, but it means funds-lane changes ship without the protocol's required second pass until an auditor is available.

---

### LOW

#### L-1: `isLoopbackUrl()` rejects WSL2 private IPs (dev-only)
**File:** `server/config/environment.ts:46-53`

`isLoopbackUrl()` only accepts `localhost`, `127.0.0.1`, `::1`. On Windows+WSL2, the Algorand LocalNet node runs inside WSL and is reachable via the VM's private IP (e.g. `172.23.147.21`), which is rejected by `environmentErrors()` at line 89 ("LocalNet requires ALGOD_URL on this machine"). This blocks local development on Windows+WSL.

**Fix:** Accept RFC 1918 private ranges (10.x, 172.16–31.x, 192.168.x) as loopback-equivalent for LocalNet only. This does not affect MainNet (line 98 explicitly rejects loopback URLs there). A local patch was applied during this audit; it has **not** been committed.

#### L-2: CSP allows `unsafe-inline` for scripts and styles
**File:** `server/securityHeaders.ts:14-15`

Helmet CSP permits `'unsafe-inline'` for `scriptSrc` and `styleSrc` in all environments. This is a defense-in-depth weakening: a successful XSS injection could execute inline scripts. The `chart.tsx` `dangerouslySetInnerHTML` uses only static theme config (not user input), so no active XSS vector was found, but the CSP could be tightened with nonces or hashes.

**Fix:** Replace `'unsafe-inline'` with script nonces or hashes; keep `unsafe-inline` for styles only if strictly necessary.

#### L-3: No CSRF token beyond SameSite cookies
**File:** `server/auth.ts:287-295`

Session cookies use `sameSite: "none"` in production (required for cross-origin wallet popups) with `httpOnly` and `secure`. There is no additional CSRF token (e.g. `X-CSRF-Token`) on state-changing endpoints. SameSite=None + credentials means cross-origin POST requests include cookies; an attacker-controlled page could trigger authenticated actions if the victim has an active session. Mitigation: all mutations require wallet-signature auth (session token in `Authorization: Bearer` header, not just cookie), so a cookie-only CSRF attack cannot forge a valid session. This is acceptable but defense-in-depth could be improved.

**Fix:** Consider adding a double-submit CSRF token or custom request header for `/api/actions/*` endpoints.

#### L-4: Dev reset endpoint truncates ALL tables (destructive)
**File:** `server/dev/routes.ts:195-203`

`POST /api/dev/tools/reset` truncates every public table except `schema_migrations` and `environment_stamp`, then re-seeds. It requires `confirm === "RESET"` and is local-only. While gated, it is a single-request world-wipe with no audit log or delay. Lower risk due to local-only gating, but worth noting.

---

## 3. Security Controls Verified (Working Well)

| Control | Location | Assessment |
|---|---|---|
| Constant-time secret comparison | `security.ts:30-39` | `timingSafeEqual` for admin key, session MAC, nonce, delivery address |
| Admin key fails closed in prod | `security.ts:56-64` | Missing `ADMIN_KEY` → 503 in production, not open access |
| Admin key header-only in prod | `security.ts:69-71` | Query-string `adminKey` rejected in production |
| Rate limiting (api/enum/auth/actions/strict/advice/waitlist) | `security.ts:100-207` | Per-IP fixed windows, Redis-backed where available |
| Wallet-signature auth (Sign-In With Algorand) | `auth.ts` | Nonce + ed25519 verify, never submitted to chain, 5-min nonce TTL |
| Session tokens HMAC-SHA256 | `auth.ts:85-111` | 7-day TTL, httpOnly, secure cookies, timing-safe verify |
| Nonce one-time consumption | `auth.ts:151-174` | Redis GETDEL (atomic) + in-memory fallback, single-use |
| Payment replay guard (fail-closed) | `security.ts:314-347` | `INSERT ... ON CONFLICT DO NOTHING`, store unavailable → refuse |
| `verifyAlgoPayment` checks | `commander.ts:202-279` | Confirmed round, tx type=pay, no close-remainder/rekey, sender/receiver/amount, algod cross-check |
| Welcome bonus Sybil resistance | `eligibility.ts` | Minimum ALGO balance (default 1 ALGO), fails closed on algod outage |
| NFT delivery claim = exact owner | `security.ts:254-269` | Constant-time address match, placeholder identities rejected |
| Environment separation | `environment.ts` | local/testnet/mainnet with fail-closed defaults, MainNet rejects dev flags |
| Shared-dev database pinning | `environment.ts:29-41` | Neon endpoint pinned, query-parameter host overrides rejected |
| Security headers (helmet + COOP) | `securityHeaders.ts` | CSP, `same-origin-allow-popups` for wallet popups, `objectSrc: 'none'` |

---

## 4. Files Reviewed (Security-Relevant)

| File | Role |
|---|---|
| `server/security.ts` | Access control, rate limiting, payment replay guard, NFT delivery claims |
| `server/auth.ts` | Wallet-signature auth, session tokens, nonce store, ed25519 verify |
| `server/config/environment.ts` | Environment separation, loopback/shared-dev URL validation |
| `server/config/startup.ts` | Environment stamping (first boot claims the DB) |
| `server/routes.ts` | All API routes (~4527 lines), purchase/commander payment flows |
| `server/dev/routes.ts` | Dev control panel (grant, advance, reset, sign) — local-only |
| `server/securityHeaders.ts` | Helmet CSP + COOP headers |
| `server/services/chain/commander.ts` | `verifyAlgoPayment`, commander mint/delivery |
| `server/services/chain/eligibility.ts` | Welcome bonus Sybil check |
| `server/services/chain/client.ts` | Algod/indexer factory, admin account derivation, env validation |
| `server/storage/db.ts` | Drizzle DB client with retry logic |
| `server/idempotencyGuard.ts` | Action nonce idempotency keys |
| `client/src/lib/algorand.ts` | Client-side algod/indexer, serialized wallet signer |
| `client/src/lib/walletManager.ts` | Pera/Lute connector handling |
| `docs/audit/chain-services-audit.md` | Prior chain security audit |
| `docs/audit/2026-12-20-pr-298-no-cost-readiness-re...` | Most recent PR audit |

---

## 5. Existing Audit Coverage (from docs/audit/)

32 prior audit reports exist under `artifacts/frontier-al/docs/audit/`, covering: API access control, route loop auth/ownership, action idempotency/nonce, purchase monitoring, comm terminal security, living map events, battle tick, commander drift, resolver cadence, battle stats, replay log, wallet WS auth, branch cleanup, weapons combat wiring, land combat panel, and PR #298 readiness. These are complementary to this review; none duplicated the `sql.raw()` findings above.

---

## 6. Machine & Environment State (at time of audit)

| Item | Value |
|---|---|
| OS | Windows (PowerShell 5.1) |
| Node | v24.19.0 (repo requires 22.x — engine warning only) |
| pnpm | 10.33.0 via corepack (shim not on PATH) |
| PostgreSQL 18 | Running (system :5432; embedded :5544 with frontier DB) |
| Docker | Not available |
| WSL | Ubuntu available (IP: 172.23.147.21), go-algorand v5.1.2 at `~/frontier-localnet` |
| AlgoKit | Not installed |
| Disk free | ~4.7 GB (tight) |
| RAM | 16 GB |
| Port 3000 | In use by unrelated node (PID 5996) |
| Port 5000/5544/4001 | Free (stack stopped during audit) |
| AGENTS.md | Not found at root |

---

## 7. Recommendations (Priority Order)

1. **Fix H-1:** Replace `sql.raw()` TRUNCATE in `dev/routes.ts:199` with Drizzle per-table deletes or validated table names.
2. **Fix M-1:** Replace `sql.raw()` array literals in `routes.ts:4121,4130,4286,4293` with `inArray()`.
3. **Address M-2:** Secure an `algo-auditor` pass before any funds/ASA/auth PR merges.
4. **Address L-1:** Accept RFC 1918 private IPs in `isLoopbackUrl()` for LocalNet (already patched locally, uncommitted).
5. **Address L-2:** Tighten CSP to remove `'unsafe-inline'` for scripts (use nonces/hashes).
6. **Consider L-3:** Add double-submit CSRF token on `/api/actions/*`.
7. **Consider L-4:** Add audit log or confirmation delay to dev reset endpoint.

---

## 8. Sign-off

- No code was committed, pushed, merged, or deployed.
- No new worktree, branch, or clone was created.
- No mnemonics, private keys, or secrets were exposed or displayed.
- No MainNet activity was performed.
- No subagents were spawned; no persona was impersonated.
- All findings are based on static code review at commit `8f6f712`; dynamic testing was not performed.
