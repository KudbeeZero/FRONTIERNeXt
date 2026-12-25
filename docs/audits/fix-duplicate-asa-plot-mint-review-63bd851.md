# Independent re-review: PR #302 at 63bd851 (fix/duplicate-asa-plot-mint)

Reviewed head: `63bd8515531a06008496ab2ec80f1b3b09d464e6` (`fix(nft): ask algod as well as the indexer before a plot is "clear" (review f11424c)`), pinned with `git ls-remote origin refs/heads/fix/duplicate-asa-plot-mint` before the review.
Delta from my previous review (`ace26c1`, record `fix-duplicate-asa-plot-mint-review-f11424c.md`): `git diff --stat ace26c1 63bd851` = `server/services/chain/land.ts`, `server/services/chain/land.spec.ts`, `server/migrationOrder.spec.ts` (3 files, +81 / -21). Nothing else changed; `mintRetryQueue.ts`, `plotAssetLookup.ts`, `chainDeadline.ts` and the migrations are byte-identical to the previous review.
Method: read-only. Code read with `git show`/`git diff` at the pinned commit; **nothing was run** (no install, no tests, no database, no chain, no `verify:full`). Every "PASS" below is a reading of the code, not a run. Paths are under `artifacts/frontier-al/`; the chain files are in `server/services/chain/`.

## Verdict at 63bd851: CONCERNS

Concerns 1 and 3 from the f11424c review are fixed in the code. Concern 2 is unchanged and still non-blocking. One **new** concern comes from the fix itself: it reads the admin's whole created-asset list from algod on every network, which has a scale limit (d). It fails closed, so it cannot lose or duplicate money, but it can stop all minting. It is not a PASS until someone confirms the limit does not apply to the target network's admin account, or accepts it.

## a. Concern 1: can a lagging indexer still produce "clear" on testnet or mainnet?

**No, not from the indexer alone.** MEASURED by reading, at 63bd851:

- `listAdminPlotAssets` reads algod unconditionally: `land.ts:54` (`getAlgodClient().accountInformation(admin).do()`), result `:55`. On LocalNet it returns that list (`:56`). Off LocalNet it starts from the algod list (`:57`) and adds the indexer pages (`:58-70`), so either source finding the plot's ASA gives "exists".
- "clear" needs both sources to answer and neither to hold the plot's ASA: `findPlotAssetId` returns null for no match (`plotAssetLookup.ts:38-52`), which `checkPlotMintExists` reports as `clear` (`plotAssetLookup.ts:65-66`). Duplicate entries from the two sources are harmless: the lowest asset id wins (`plotAssetLookup.ts:49`).
- A failure in either source gives "unverified": an algod error at `land.ts:54` or an indexer error at `land.ts:60-67` propagates out of `listAdminPlotAssets`, and `checkPlotMintExists` maps any throw to `{kind:"unverified"}` (`plotAssetLookup.ts:68-70`). A hang is bounded: every caller wraps the lookup in `withChainDeadline` (`land.ts:164`, `:208`, `:271`), which rejects with `ChainUnverifiedError` after 30 s (`chainDeadline.ts:13`, `:23-27`).
- Downstream, an unverified check is held and never refunded: `mintRetryQueue.ts:535-539`. A refund still needs `clear` plus the gate at `:554-564` and `AUTO_PLOT_REFUND` exactly `"true"` (`:390-391`).
- Tests added: `land.spec.ts:504` (algod shows the ASA, indexer empty gives `exists`), `:520` (algod unreadable gives `unverified` although the indexer answers empty), `:527` (both empty gives `clear`). Indexer failure was already covered: `land.spec.ts:211`, `:404`. NOT RUN.

Residual (OPEN): algod reports the confirmed state of the node asked. A node itself behind the network would lag in the same way; this is not addressed and not tested. The durable operation layer (`land.ts:240-265`, `:184-205`) still outranks the listing for creates made through this code.

## b. Does the mint path use the same combined lookup?

**Yes.** `mintLandNftUnlocked` calls `checkPlotMintExists(plotId, () => withChainDeadline("plot ASA lookup", () => listAdminPlotAssets(plotId)))` at `land.ts:270-272`. `unverified` throws `ChainUnverifiedError` (`:273-277`), `exists` reuses the asset after a holder check and creates nothing (`:278-291`), and only `clear` reaches `store.begin` (`:296`). So an empty indexer cannot lead to a second ASA while algod shows the first. The same lookup serves `reconcilePlotAsset` (`:207-210`, returns the check unless it is `exists`) and the fallback in `resolveCreatedAssetId` (`:163-166`; that one swallows errors and returns "unknown", which keeps the operation held). Test: `land.spec.ts:511` (mint with algod showing the ASA sends nothing). NOT RUN.

## c. Concern 3: does migrationOrder.spec.ts now fail when 0019 is missing?

**Yes, by reading.** The spec asserts on the real directory without appending anything (`migrationOrder.spec.ts:16`). With the 0019 file deleted: `ordered.filter(name => name.startsWith("0019_"))` is `[]`, which is not `[plotMintFile]` (`:18`), and `indexOf(plotMintFile)` is `-1` (`:19`); both assertions fail. A duplicate or renamed 0019 file also fails `:18`. Genesis must sort after it (`:20`); the ordering helper is a plain sort (`script/local/migrationOrder.ts:2-4`). Both files exist at 63bd851 (`migrations/0019_plot_mint_operations_and_alerts.sql`, `migrations/0020_commander_genesis_profiles.sql`). The spec is now coupled to the exact 0020 file name, so renaming that file would fail it too. NOT RUN, and no mutation was executed.

## d. New risk: algod account limit, response size, LocalNet

1. **Account resource limit (new CONCERN).** `land.ts:48-50` says algod "refuses accounts above its resource limit (MaxAPIResourcesPerAccount)" and treats the refusal as an error, so the plot is unverified. That is fail-closed and cannot refund or double-mint. But the admin account creates one ASA per plot, and the game has 21,000 plots. INFERRED from algod's documented default (1000 resources per account; the account endpoint answers with a "result limit exceeded" error above it) and NOT verified here: once the admin holds more created assets than the node allows, every lookup throws, so every mint attempt, retry and refund decision for every plot ends as unverified and is held. Funds are safe; minting and refunds stop. Nothing in the repo handles or tests that case: `git grep MaxAPIResourcesPerAccount` finds only the comment at `land.ts:49`, and the new mock only simulates a generic error (`land.spec.ts:520`). OPEN: how many ASAs the target admin account holds now, and the limit of the target node (a public node operator may use a different value).
2. **Response size and cost (INFERRED, not measured).** Every lookup now downloads the admin's whole created-asset list from algod (`land.ts:54`) before the narrow indexer query, on each mint attempt (`:270`), reconcile (`:207`) and fallback (`:163`), under the 30 s deadline. The cost grows with the number of plots minted, up to the refusal limit in item 1.
3. **LocalNet unchanged (MEASURED by diff).** The old LocalNet branch was `accountInformation(admin).do()` returning `info["created-assets"] ?? info.createdAssets ?? []`; the new code runs the same call and expression (`land.ts:54-56`) and returns it. Behaviour on LocalNet is the same. Off LocalNet the added algod read means an algod outage now blocks mint decisions there too (already needed to send transactions).
4. Response shape: `info["created-assets"] ?? info.createdAssets ?? []` (`land.ts:55`) treats an unexpected algod response shape as "no assets" (existing expression, now also used off LocalNet). Off LocalNet the indexer still answers; on LocalNet this is the old behaviour.

Suggestion for the author, not an edit: record the limit in the PR or `ENV_VARS.md`, or check the target network before enabling, or use an indexer freshness check (indexer round against algod's last round) instead of reading the whole account.

## e. Concern 2 (refund transaction id lost when the DB write fails): still not fixed; still non-blocking

`mintRetryQueue.ts` is unchanged by 63bd851. When a refund send may have succeeded but the write fails, the row becomes `refund_failed` with no `refundTxId` (`mintRetryQueue.ts:657-660`), after an ops alert that says the refund may have been sent and the chain must be checked first (`:652-656`). It stays non-blocking because nothing re-sends from that state: the claim is a compare-and-set from `refund_needed` (`:620-626`), the retry route refuses refund states (`plotMintStatus.ts:25-31`, `routes.ts:1215-1220`), and automatic refunds are off unless `AUTO_PLOT_REFUND` is exactly `"true"` (`:390-391`, documented at `ENV_VARS.md:62`). The cost is an audit-trail gap: the transaction id is missing from the database. Follow-up, not a merge condition.

## What I did not check

- No tests were run at 63bd851 (`land.spec.ts`, `migrationOrder.spec.ts`, `mintRetryQueue.spec.ts`), no install, no `verify:full`, no database, no chain call. The behaviours in a–c are readings of the code and the mocks.
- The real algod and indexer: actual resource limits, error shapes, response sizes and lag were not measured. The algod mock returns `createdAssets` only (`land.spec.ts` new `accountInformation` mock), not the hyphenated key.
- The target admin account's current created-asset count and the target node's configuration.
- `verifyAlgoPayment`, `opsAlerts.ts`, `queueLease.ts`, the `refund.ts` send path and the full `mintRetryQueue.spec.ts` were not reviewed in depth, as in the previous records.
- Anything outside the three files of the delta was assumed unchanged from the f11424c review (confirmed by `git diff --stat ace26c1 63bd851`).
