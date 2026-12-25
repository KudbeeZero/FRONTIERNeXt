# PR #302 — Final Financial Clearance Package

**Branch:** `fix/duplicate-asa-plot-mint`
**Reviewed commit:** `5c625e6d622f10e025ddd7a46bca11d675b6cde6` (current head)
**Reviewed by:** Kilo (independent-reviewer package only — NOT self-certified)
**Status:** Prepared for independent review. **DO NOT MERGE** until `/mainnet-gate` PASS + `algo-auditor` PASS + explicit owner approval.

## Scope

Duplicate-ASA guard for plot mints plus durable mint-operation records (migration 0019). Financial / ASA lane only. LocalNet + disposable fixtures only — no TestNet, no MainNet, no real funds.

Commit `5c625e6` ("chore(tooling): adopt TypeScript 7.0.2 on PR #302 branch") is **orthogonal TypeScript tooling**, NOT part of the financial change. Per owner item 1 it will be split out (TS7 PR #330 opened separately) and #302 rebased onto TS7 main once that lands, so the final financial diff excludes the compiler migration.

## Requirement verdicts

| # | Financial requirement | Verdict | Evidence |
|---|----------------------|---------|----------|
| 1 | Duplicate land ASA prevention | PASS | `server/services/chain/plotAssetLookup.ts` — `findPlotAssetId` exact name+`url` match (plot 1 != plot 11); `checkPlotMintExists` fail-closed (`exists`/`clear`/`unverified`; `unverified` refuses the mint). `land.ts` `mintLandNft` asks the chain before creating any ASA, reuses an existing ASA, refuses `chain_unverified`. |
| 2 | Concurrent mint submissions | PASS | `plotMintOperations.ts` `begin()` — cross-process lease, exactly one live op per plot. DB spec: "allows exactly one live operation per plot when two processes begin at once" → 1 started, 2 busy. |
| 3 | Durable operation records | PASS | Phase state machine (reserved→submitted→confirmed→abandoned), records txId/firstValid/lastValid/assetId/holder. DB spec persists txId+window+confirmation. |
| 4 | Indexer lag | PASS (safe hold) | `verifyAlgoPayment` requires confirmation by both indexer AND algod. `refundAmount.ts` → `hold` (never `review`/`refund`) when payment can't be verified; nothing refunded on a guess. Lag drives safe holds → manual review. |
| 5 | Chain outages and timeouts | PASS | `chainDeadline.ts` — `CHAIN_CALL_TIMEOUT_MS=30s`, `CHAIN_CONFIRM_TIMEOUT_MS=90s`; hang → `ChainUnverifiedError` (unknown outcome → hold, never count, never refund). **Owner decision codified:** outages/timeouts/unverified outcomes NEVER consume the 5-attempt refund budget (`holdForInfrastructure`, never counted, never refunded; escalate to manual review with actionable alert after 24h `INFRA_ESCALATE_AFTER_MS=24h`). |
| 6 | Unknown transaction outcomes | PASS | `ChainUnverifiedError` → hold operation; never refund; settled by reconciliation, not the in-flight call. `plotMintStatus.ts` blocks retries in `refund_blocked` states (`refund_needed`/`refunding`/`manual_review`/`refund_failed`). |
| 7 | Restart recovery | PASS | DB spec + dedicated validation: confirmed operation persists in a fresh store/pool (`phase=confirmed`, `assetId` intact) — 6/6 custom DB scenarios pass. |
| 8 | Refund eligibility | PASS | `refundAmount.ts` — amount = confirmed on-chain payment (sender=buyer, receiver=admin, no close/rekey), never a price table. `amount`/`hold`/`review` decisions; ambiguous → person decides, nothing auto-refunded. |
| 9 | Duplicate refund prevention | PASS | `mintRetryQueue.ts` — row with `refundTxId` never refunded again ("already refunded ... no second refund"); DB compare-and-set claim (`refund_needed`→`refunding`) so only one process wins; stale snapshot can't overwrite. |
| 10 | Buyer retry during refund processing | PASS | `plotMintStatus.ts` refund_blocked prevents retry/double-payout; route refuses `refund_needed` rows. MintRetryQueue CAS claim prevents duplicate sends. |
| 11 | Cross-process database coordination | PASS | `queueLease.ts` claim/release with `lease_until` expiry; stale-holder release ignored; lease expires. DB spec lease exclusivity/expiry — PASS. |
| 12 | ASA holder verification | PASS | `mintRetryQueue.ts` — ASA held by another address → manual review + alert, never touched, no refund. `plotMintOperations` stores `holder`. |
| 13 | Stuck transfers and alerting | PASS | `opsAlerts.ts` — `ops_alerts` table, unique open alert per (kind, subject), occurrence count refreshes, acknowledged → new alert. Stuck refund > 24h → alert + manual review, no automatic refund. DB spec: one open alert per (kind, subject) — PASS. |
| 14 | Automatic refunds disabled by default | PASS | `mintRetryQueue.ts` `isAutoRefundEnabled()` → opt-in via `AUTO_PLOT_REFUND=true`, default OFF. Unit test: "automatic refunds are off by default: a verified, chain-clear failure goes to manual review with the amount recorded, and nothing is sent." |

## Test evidence

- Chain unit specs (8 files): **137 passed / 0 failed** — `land`, `plotMintOperations`, `mintRetryQueue`, `chainDeadline`, `refundAmount`, `transactionObservation`, `plotMintStatus`, `plotAssetLookup`
- Migration 0019 DB spec vs real disposable PostgreSQL: **9 passed / 9** — tables/columns/indexes, cross-process lease/CAS, alert dedup, restart recovery
- Custom migration validation vs real disposable PostgreSQL: **6 passed / 6** — clean install applies 0019, idempotent incremental re-migrate (no-op), restart recovery, rollback safety (failing later migration does not damage 0019), cleanup re-migrate succeeds
- Real LocalNet validation (algod 4001 / indexer 4002, isolated admin + Alice/Bravo/Charlie accounts, disposable fixtures): **6 passed / 6** — mint creates ASA on real LocalNet; duplicate mint reuses same ASA (no 2nd create); exactly one ASA on chain; delivery to non-opted-in account fails cleanly; recovery after failed delivery reuses same ASA; still exactly one ASA after recovery
- TypeScript 7.0.2 typecheck: clean on all 9 tsconfigs

## Residual risks / open items (not blockers to review, must be tracked)

- **Indexer lag** → safe holds, refunds delayed until manual review. Acceptable; no funds at risk.
- **Chain-outage refund-attempt accounting** — RESOLVED by owner decision: `holdForInfrastructure` never counts toward the 5-attempt budget; escalate to manual review after 24h. Codified in `mintRetryQueue.ts`.
- **Weapon ASAs** (`weapon.ts`) — same mint pattern, not examined (flagged in `docs/HANDOFF.md`).
- **Commander retry after a plain `failed` row** — open item (flagged in `docs/HANDOFF.md`).
- **TS7 separation** — TS7 PR #330 opened separately; #302 rebase onto TS7 main awaits TS7 merge + Claude coordination. Not merged, not deployed.

## PR size / split recommendation

Current #302 exceeds the normal size cap and carries an orthogonal TS7 tooling commit (`5c625e6`, now split into PR #330).

**Recommended split** — do NOT arbitrarily separate interdependent financial safeguards; keep correctness-critical units atomic:

- **PR A (core, atomic — migration dependency chain):** migration `0019` + duplicate-ASA guard (`plotAssetLookup`) + `plotMintOperations` durable store + `chainDeadline` + `refundAmount`. These share the `0019` tables and must ship together to preserve transactional correctness.
- **PR B (depends on A):** retry-queue refund policy + claim/CAS + `opsAlerts` + worker leasing. Only after PR A's tables exist.

The duplicate-ASA guard must remain with `0019` (it writes/reads the ASA records); splitting it out would orphan the guard from its durability layer.

## Gates required before merge (independent reviewer — do not self-certify)

- `USE_INDEPENDENT_AUDITOR=1` independent-auditor pass
- `/mainnet-gate` PASS
- `algo-auditor` PASS

An independent reviewer must verify the implementation against this package. I have not self-certified. Do not merge #302 without independent clearance and explicit final owner approval.

## Files changed (financial, excluding TS7 tooling commit `5c625e6`)

`server/services/chain/land.ts`, `plotAssetLookup.ts`, `plotMintOperations.ts`, `opsAlerts.ts`, `queueLease.ts`, `chainDeadline.ts`, `refundAmount.ts`, `refund.ts`, `mintRetryQueue.ts`, `mintRetryQueue.spec.ts`, `land.spec.ts`, `plotMintOperations.db.spec.ts`, `plotMintStatus.ts`, `plotMintStatus.spec.ts`, `server/db-schema.ts`, `migrations/0019_plot_mint_operations_and_alerts.sql`, `docs/HANDOFF.md` (conflict resolution), plus audit records.

## Reviewer sign-off

Independent reviewer: __________  `/mainnet-gate`: __________  `algo-auditor`: __________  Owner approval: __________
