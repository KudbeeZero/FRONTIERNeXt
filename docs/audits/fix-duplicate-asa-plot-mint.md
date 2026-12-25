# Audit: fix/duplicate-asa-plot-mint

**Verdict: CONCERNS.** Funds/ASA lane. Self-audit only; the independent-auditor pass (`USE_INDEPENDENT_AUDITOR=1`) and `/mainnet-gate` + `algo-auditor` are still required before merge. Do not merge on this audit alone.

- **Branch:** `fix/duplicate-asa-plot-mint`, from `origin/main` `96b0855`.
- **Head SHA:** filled in at PR time (`git rev-parse HEAD`).
- **Scope:** plot mint path in `server/services/chain/land.ts` (`mintLandNft`), plus a new pure module `plotAssetLookup.ts`. Every plot mint caller goes through `mintLandNft` (routes purchase webhook, `purchase/service.ts` `ensureNft`, and the retry worker `mintRetryQueue.ts`), so one guard covers all three.

## Claims vs. evidence

| Claim | Evidence | Result |
|---|---|---|
| `mintLandNft` checks the chain before creating an ASA | `land.ts` guard block: `checkPlotMintExists` runs before `makeAssetCreateTxn` | ✅ verified (code + `land.spec.ts` "does not create a second ASA…") |
| A chain error refuses the mint (fails closed) | `land.ts` throws `chain_unverified` when check is `unverified`; `land.spec.ts` "refuses to mint when the chain cannot be checked" | ✅ verified (test) |
| An existing plot ASA is reused, not re-created | `land.ts` returns `exists` result with the found `assetId`; test asserts zero sends | ✅ verified (test, fake indexer only) |
| Plot 1 does not match plot 11 | `plotAssetLookup.spec.ts` "does not match plot 1 against plot 11" | ✅ verified (test) |
| Oldest duplicate wins | `plotAssetLookup.spec.ts` "returns the oldest…" | ✅ verified (test) |
| Mint transaction bytes unchanged | Existing snapshot tests in `land.spec.ts` (6 original tests) still pass | ✅ verified (tests) |
| Chain-check failure before mint, indexer lag, real node behaviour | Not exercised against a real node or indexer | ⚠️ untested (fakes only) |

## Tests (exact runs)

- Failing-first: before the implementation, `land.spec.ts` 2 new tests failed (create was sent; mint resolved on indexer error) and `plotAssetLookup.spec.ts` failed to import. After: `land.spec.ts` + `plotAssetLookup.spec.ts` 18/18 pass.
- `pnpm --filter @workspace/frontier-al run check` (tsc): exit 0.
- `test:server` with `DATABASE_URL`, `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`, `REDIS_URL` unset (CI-equivalent): **102 files passed, 10 skipped; 920 passed, 49 skipped, 0 failed.**
- `test` (client): **106 files, 624 passed.**
- **Environment caveat:** with `DATABASE_URL` set (this shell points at a Neon host), 5 `*.db.spec.ts` files fail on "column does not exist", and `waitlistStore.spec.ts` fails when `UPSTASH_REDIS_*` is set (its in-memory fallback is bypassed). These are environment, not this change: `waitlistStore` does not import the changed modules, and passes with those variables unset. See the NOT-verified section about the DB.

## Scope creep

Changed: `land.ts`, `land.spec.ts`, new `plotAssetLookup.ts` and `plotAssetLookup.spec.ts`, and this audit + baton + session note. `land.spec.ts` gained an indexer stub in its `client` mock. This is test-only and does not change the transaction-bytes assertions.

## Security (funds / ASA lane)

- **`land.ts:listAdminPlotAssets`** queries the indexer (or algod on LocalNet) for ASAs the admin created with `unit=PLOT` and name `Frontier Plot #N`. Severity: medium — a wrong "clear" would allow a duplicate ASA; a wrong "exists" would skip a mint.
- **Indexer lag (residual, not fixed):** an ASA created seconds earlier may not be indexed yet, so the check can return "clear" for a plot that already has an ASA. The check is fail-closed only for thrown errors. Mitigation not added in this unit.
- **Mainnet:** `mintLandNft` is a mainnet-capable path. This change only adds a guard, but per HARD RULES, any path toward mainnet needs `/mainnet-gate` PASS and `algo-auditor` PASS. Nothing here points at mainnet.

## Untested / known gaps (not covered by this unit)

- **Retry budget:** a `chain_unverified` throw counts as a worker attempt. After `MAX_ATTEMPTS = 5` the row escalates to `refund_needed` and a refund is attempted. A chain outage longer than ~5 minutes can therefore trigger refunds. This is the existing escalation rule for any mint error, unchanged here, but the new guard makes it more likely to fire on an outage. Needs an owner decision.
- **Recovered ASA holder:** the `exists` path records the admin as holder (`mintedToAddress`). If the buyer already received the NFT, the DB would show admin until delivery is re-attempted; delivery then fails `transfer_failed` and does not escalate. Not verified.
- **Weapon ASAs** (`weapon.ts`) and **commander retry after a plain `failed` row** are not covered here.
- **Concurrent mints** for the same plot (worker and route at the same time) are not serialized; the guard narrows but does not close that window.
- **Owner decision still open:** whether a `pending` row with failed attempts should expose Retry Mint (unchanged in this unit).

## NOT verified

- Anything against a real LocalNet node, a real indexer, or TestNet.
- Behaviour after a crash between create and DB write on a real chain.
- Whether `Frontier Plot #N` names are unique on the live admin account (the check assumes they are).
- **The shell's `DATABASE_URL` points at a hosted Neon database (`neondb`).** Earlier full-suite runs in this session connected to it before I unset the variable. The DB specs failed on missing columns; whether any test rows were written is **not verified**. This needs the owner's check.

---

## Reviews after the refund correction (fb51503, then 7ed3355)

Two read-only independent reviews. The first (on `fb51503`) returned FAIL. The
second commit `7ed3355` addresses its findings as listed below. The verdict for
`7ed3355` is pending a repeat review. **Merge is blocked until the open items are
fixed or accepted by the owner.**

| # | Finding | Status in `7ed3355` | Evidence |
|---|---|---|---|
| 1 | A create sent but unconfirmed could be refunded (indexer lag reads "clear") | **Fixed.** A rejected submission or unconfirmed create is an unknown outcome: held, not refunded | `land.ts` send/confirm `try`, `land.spec.ts` "unknown outcome" |
| 2 | Overlapping drains refund twice | **Fixed in-process.** One drain at a time | `mintRetryQueue.ts` `drainInFlight` |
| 3 | Infra rows never escalate or alert | **Fixed.** Held rows older than 24 h go to manual review with an [ALERT] | `holdForInfrastructure`, test "older than a day" |
| 4 | Branches that hit an existing ASA loop on `transfer_failed` silently | **Open** | not changed |
| 5 | Recovered ASA recorded with null holder | **Fixed.** Recorded with the admin (custody convention) | `reconcilePlotAsset` `holder`, test "admin as holder" |
| 6 | A hung chain call wedges the plot lock forever | **Open.** No timeout exists in the chain client | not changed |
| 7 | Escalation and refund run outside the plot lock | **Open** | not changed |
| 8 | Re-enqueue resets a refunding row, enabling a second refund | **Fixed.** Terminal rows are not reset | `enqueuePlotMintRetry` guard |
| 9 | Refund failure may have sent money, then an operator retries | **Mitigated.** Alert says to check the chain before any retry | alert text |
| 10 | Config failure (no PUBLIC_BASE_URL) refunds after five failures | **Fixed.** Held, not refunded | test "PUBLIC_BASE_URL outage never refunds" |
| 11 | Mislabelled idempotency status and 500 for an unverified chain | **Open** (harmless: re-entry re-checks the chain) | not changed |
| 12 | Empty txId written to idempotency | **Open** | not changed |

**Still open for the funds gate:** the indexer-lag window for a plot whose create
was rejected before submission; cross-instance coordination (the drain and the lock
are per process); a durable in-flight record; a timeout on every chain call; and the
release of a plot from the buyer on refund (economic policy decision, owner).

## Third independent review (d306fef) and the fix in 00609fc

Verdict on d306fef: FAIL. The fix in `00609fc` addresses the in-scope findings below. The
verdict for `00609fc` is not yet reviewed. **Merge is blocked until the open items are fixed or the owner accepts them.**

| # | Finding | Status in `00609fc` |
|---|---|---|
| 1 | Buyer retry route resets a refunding or manual_review row to pending (second refund) | **Fixed.** `plotRetryDecision` refuses refunding and manual_review (test: `plotMintStatus.spec.ts`) |
| 2 | DB error on an already-minted row (idempotency or plot_nfts) counted toward refund | **Fixed.** Those branches set `mintSucceeded`, so the error is held (test: idempotency-hit) |
| 3 | A hung chain call wedges the drain flag and the plot lock forever | **Open.** The chain client has no timeout; a watchdog is needed |
| 4 | transfer_failed and not_opted_in loop silently | **Open** (unchanged) |
| 5 | Recovered ASA holder is the admin constant, not read from the chain | **Partly.** Custody convention, not verified on chain |
| 6 | refund_needed and delivered could be reset by re-enqueue | **Fixed** (terminal list) |
| 7 | Re-enqueued row keeps its old clock and goes to manual review at once | **Fixed.** Re-enqueue restarts `createdAt` |
| 8 | Two server instances can both pass the refund check | **Open.** Per-process guard only; needs a conditional claim in the database |
| 9 | Confirmed create without an asset index treated as a plain error | **Fixed.** Now an unknown outcome (ChainUnverifiedError); no test (not reachable with the current mock) |
| 10 | Indexer lag: a held create reads "clear" after five minutes and a second ASA is created | **Open** (the indexer-lag item above) |

Not touched: `server/routes.ts` has uncommitted weapon-delivery work from another workstream and is excluded from this PR.
