# Independent review: PR #302 at 86b5e9d (fix/duplicate-asa-plot-mint)

Reviewed commit: `86b5e9d7e9dc18fb27c4723c3a821549185b68f9` (pinned from `git ls-remote origin refs/heads/fix/duplicate-asa-plot-mint` before review).
Method: read-only. Code read at this commit with `git show`/`grep`; nothing was run (no install, no tests, no database). Paths are under `artifacts/frontier-al/`.

## Verdict

- **86b5e9d: CONCERNS.** It fixes the failure it names (a duplicate `0019` once the file is on the branch), but it also removes the spec's ability to fail when the 0019 file is missing. See Q5.
- **PR #302 refund and mint safety (Q1–Q4): CONCERNS.** The core guarantees hold in the code (no refund before the chain says there is no ASA, a refund is claimed once, the retry route cannot reset a refund). Three gaps remain: a plot with no durable mint record depends on the indexer for the "no ASA" verdict; a refund whose send succeeded but whose record failed loses its transaction id; and `AUTO_PLOT_REFUND` is not documented in `ENV_VARS.md`.

## Q1. Can a refund be sent while the chain is unverified?

Trace (refund is only reachable from `escalate`):

1. `escalate` calls `reconcilePlotAsset` (`mintRetryQueue.ts:488`). Any error becomes `{kind:"unverified"}` (`:489-492`).
2. `reconcilePlotAsset` (`land.ts:171-204`):
   - a live durable operation is settled first (`land.ts:174-195`). `wait` returns `unverified` (`:189`).
   - for a `submitted` operation the chain is asked by `inspectTransactionWindow` (`transactionObservation.ts:27-48`, algod pending-pool info, then a block scan of the whole signed validity window; any read error throws, which becomes `unverified`). Only `expired` (never in a block by `lastValid`) releases the slot (`land.ts:215-217`).
   - `reserved` older than 10 minutes is abandoned and proceeds (`plotMintOperations.ts:191-199`). That is safe because `recordSubmitted` runs before the send (`land.ts:326`, send at `:338`).
   - only then the listing `checkPlotMintExists` (`land.ts:197-199`, `plotAssetLookup.ts:60-71`) returns `clear` when the list has no asset.
3. `unverified` is held, never refunded (`mintRetryQueue.ts:535-539`).
4. Only `clear` continues to `determineRefundAmount` (`:543`). A payment that cannot be verified is `hold` (`refundAmount.ts:50-53`); an inconsistent amount is `review` (`:56-63`). The refund amount is the verified on-chain payment, never a table (`refundAmount.ts:4-11`).
5. Automatic refunds are off by default: `isAutoRefundEnabled` (`mintRetryQueue.ts:390-391`) and the gate at `:554-564`, which goes to manual review.
6. Only then `refund_needed` (CAS from `pending`, `:568-578`) and `handleRefund` (`:583`).

**Gap (CONCERN):** the listing used for `clear` is the indexer (`land.ts:47-55`, `searchForAssets`) on every network except localnet (`:43-46`). For a plot with no durable operation, a lagging indexer returns an empty list, which is `clear`, so a confirmed create could be refunded. Every create made through `begin` → `recordSubmitted` → send (`land.ts:286-340`) is protected, because its live operation is settled by algod before the listing is consulted. Creates made before the durable table (migration 0019) have no such record. This PR does not cross-check that path with algod.

## Q2. Can two processes mint one plot?

- Schema: partial unique index `plot_mint_operations_live_uidx` on `plot_id` where `phase in ('reserved','submitted','confirmed')` (`migrations/0019_plot_mint_operations_and_alerts.sql:20-22`).
- `begin` inserts with `onConflictDoNothing()` and no conflict target (`plotMintOperations.ts:119-124`), so any unique violation, including the partial index, leaves exactly one winner. The loser reads the live row and gets `busy` (`:126-127`). The land path throws `ChainUnverifiedError` on `busy` (`land.ts:286-288`).
- The in-process lock (`withPlotMintLock`) is an optimisation only; the cross-process guarantee is the database index.

**Precondition:** migration 0019 must be applied. Without it there is no index and no guarantee. **Verdict: PASS**, not run.

## Q3. Does a row with a refund transaction id get refunded again?

- `handleRefund` returns early when the row already has `refundTxId` (`mintRetryQueue.ts:604-606`).
- The claim is a CAS from `refund_needed` to `refunding` (`:620-626`). After success, the row is `refunded` with the txid in one update (`:643`), so a second claim matches nothing.
- No path returns a refunded row to a refundable state:
  - the drain treats refund states as terminal (`mintRetryQueue.ts:73`);
  - `escalate` only moves `pending` → `refund_needed` (CAS, `:577`);
  - the retry route refuses refund states (`plotMintStatus.ts:25-31`, `routes.ts:1215-1220`) and resets with a compare-and-set on the status it read (`routes.ts:1226-1229`).

**Gap (CONCERN, minor):** if the refund is sent but the write to `refunded` fails, the row goes to `refund_failed` with no `refundTxId` (`mintRetryQueue.ts:653-659`). Nothing re-sends automatically, and the alert says to check the chain, but the transaction id is lost from the database. **Verdict: PASS** for the double-refund question; the lost-id gap is recorded.

## Q4. Does AUTO_PLOT_REFUND default to off everywhere?

- Code: `isAutoRefundEnabled` returns true only for exactly `"true"` (`mintRetryQueue.ts:390-391`). Unset, empty and any other value are off.
- Repository: no `.env` or deployment file sets it. The only `"true"` settings are in `mintRetryQueue.spec.ts:82`, `:1070`, `:1078`, `:1081` (tests).
- **Gap (CONCERN):** `AUTO_PLOT_REFUND` is not listed in `ENV_VARS.md` or the deployment checklist, which the repository conventions require for every flag.
- Not checked: the owner's live stack environment and host dashboards.

**Verdict: PASS** in code and in the repository; the documentation gap is recorded.

## Q5. Does 86b5e9d (migrationOrder.spec.ts) test what it claims?

Claim (the test title): "reserves 0019 for plot mint operations and runs Genesis as 0020". Code (`server/migrationOrder.spec.ts:11-24`):

- Before 86b5e9d the spec always appended the 0019 name to the directory listing. With the file already on the branch that gave two `0019_` entries, and the single-entry expectation failed. The commit's failing-first claim (on `112d21f`) is consistent with that code; it was not re-run here.
- After 86b5e9d the spec adds 0019 only when absent (`:14-18`). The 0019 check now reads the real directory: it catches a duplicate `0019_` file, which is a real improvement.
- **What it can no longer catch:** if the 0019 file is deleted from `migrations/`, the spec adds the name back and still passes. The test can no longer fail for a missing migration. Migration consistency is in `verify:full`, which this review did not run.
- `toContain("0020_commander_genesis_profiles.sql")` (`:23`) checks presence only. It does not check that 0020 sorts after 0019. Ordering is a plain lexicographic sort (`script/local/migrationOrder.ts:2-4`), so this is low-risk.

**Verdict: CONCERNS.** The duplicate check works. The spec would not detect a missing 0019 file. Recommended follow-up: assert `readdirSync(migrationDir)` contains the 0019 name without appending it.

## What I did not check

- No tests were run, no package install, no database, no `verify:full`. Every "PASS" above is a reading of the code, not a run.
- `plotMintOperations.db.spec.ts`, `mintRetryQueue.spec.ts` and `land.spec.ts` were not read beyond the grep hits.
- `verifyAlgoPayment` (`commander.ts:202`, outside the PR diff): its receiver and sender checks were not read in full.
- `opsAlerts.ts`, `queueLease.ts`, `chainDeadline.ts` and the `refund.ts` send path were not reviewed in depth.
- The retry route was read at `routes.ts:1215-1232` only.
- The owner's live environment, host dashboards and the indexer's real lag behaviour.
