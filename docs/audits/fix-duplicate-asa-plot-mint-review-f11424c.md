# Independent review: PR #302 at f11424c (fix/duplicate-asa-plot-mint)

Reviewed head: `f11424c` (`docs(env): document AUTO_PLOT_REFUND before the #302 merge`), pinned from `origin/fix/duplicate-asa-plot-mint`.
Delta from the earlier review (`86b5e9d`, record in `fix-duplicate-asa-plot-mint-review-86b5e9d.md`): `git diff --stat 86b5e9d f11424c` = `artifacts/frontier-al/ENV_VARS.md` only, one added line (row `AUTO_PLOT_REFUND`, line 62). No code changed, so the code findings and line numbers of the 86b5e9d record hold at f11424c.
Method: read-only. Code read with `git show`; nothing was run (no install, no tests, no database, no `verify:full`). Paths are under `artifacts/frontier-al/`.
Correction to the 86b5e9d record: the chain files it cites as `server/<name>.ts` (land, mintRetryQueue, plotMintOperations, plotMintStatus, refundAmount, transactionObservation, plotAssetLookup) live under `server/services/chain/`. Line numbers are unchanged. This record uses the full paths.

## Verdict at f11424c: CONCERNS

Not a PASS. The gate needs a PASS on this head, so this record does not unblock the merge.

## Concern list (file:line, blocking or not)

1. **Blocking for a financial merge unless the owner accepts the gap.** `server/services/chain/land.ts:43-55` (`searchForAssets`, the indexer listing, used on every network except localnet, `:43-46`) returns `clear` for a plot with no durable mint operation when the indexer lags and returns an empty list. `server/services/chain/mintRetryQueue.ts:535-564` then treats `clear` as permission to refund. A confirmed create made before the durable table (migration 0019) could be refunded. Mitigation: automatic refunds are off by default (`mintRetryQueue.ts:390-391`, exactly `"true"`). Fix options: cross-check the no-operation path with algod before `clear`, or record the owner's acceptance.
2. **Non-blocking, follow-up.** `server/services/chain/mintRetryQueue.ts:653-659`: if the refund send succeeds but the write to `refunded` fails, the row becomes `refund_failed` with no `refundTxId`. Nothing re-sends automatically, but the transaction id is lost from the database.
3. **Non-blocking, test strength.** `server/migrationOrder.spec.ts:14-17` appends 0019 when the file is absent from the directory listing, so the spec still passes if `migrations/0019_plot_mint_operations_and_alerts.sql` is deleted. `:23` checks only that 0020 is present, not its order. Fix: assert on the real `readdirSync` result without appending.
4. **Resolved.** The `AUTO_PLOT_REFUND` documentation gap from 86b5e9d is closed: `ENV_VARS.md:62` documents it as financial, off unless exactly `true`, and not for the shared playtest stack.

## Answers to the five questions at f11424c

- **Q1 (refund while the chain is unverified):** the reachable path is safe. A refund is only reached after `clear` (`mintRetryQueue.ts:535-543`; `unverified` is held at `:535-539`). The indexer gap in concern 1 is the open question.
- **Q2 (two processes mint one plot):** PASS, by reading, given migration 0019 is applied. Partial unique index `migrations/0019_plot_mint_operations_and_alerts.sql:20-22`; `begin` uses `onConflictDoNothing()` at `server/services/chain/plotMintOperations.ts:119-127`.
- **Q3 (second refund of a row with a refund transaction id):** PASS. Guard `mintRetryQueue.ts:604-606`; claim CAS `:620-626`; terminal states `:73`; retry route refuses refund states (`server/services/chain/plotMintStatus.ts:25-31`, `server/routes.ts:1215-1220`). Gap: concern 2.
- **Q4 (`AUTO_PLOT_REFUND` default off):** PASS in code (`mintRetryQueue.ts:390-391`) and now documented (`ENV_VARS.md:62`).
- **Q5 (the 86b5e9d migration-order spec):** CONCERNS. The duplicate check works. The spec cannot detect a missing 0019 file (concern 3).

## What I did not check

- No tests were run at f11424c. Every PASS above is a reading, not a run.
- `plotMintOperations.db.spec.ts`, the full `mintRetryQueue.spec.ts` and `land.spec.ts` were not read beyond grep hits.
- `verifyAlgoPayment` (`server/commander.ts:202`) was not read in full.
- `opsAlerts.ts`, `queueLease.ts`, `chainDeadline.ts` and the `refund.ts` send path were not reviewed in depth.
- The live environment, host dashboards and the real indexer lag were not checked.
