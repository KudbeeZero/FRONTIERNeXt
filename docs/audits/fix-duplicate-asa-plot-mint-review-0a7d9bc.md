# Independent re-review: PR #302 at 0a7d9bc (fix/duplicate-asa-plot-mint)

Reviewed head: `0a7d9bc57b9f9cf2dc5488e79b9086c25554309d` (`fix(nft): trust the indexer only at algod's round, drop the whole-account read (review 63bd851 d)`), pinned with `git ls-remote origin refs/heads/fix/duplicate-asa-plot-mint` before reading.
Delta from my previous review (`47ee6ac`, record `fix-duplicate-asa-plot-mint-review-63bd851.md`): `git diff --stat 47ee6ac 0a7d9bc` = `server/services/chain/land.ts` (97 lines changed) and `server/services/chain/land.spec.ts` (75 lines changed). Nothing else.
Method: code read with `git diff` / `git show` at the pinned commit. Two things were run, in my own clone, with `DATABASE_URL` and `NEON_DATABASE_URL` stripped: `land.spec.ts` once, and two throwaway mutants of the round check (restored afterwards; `git status` clean, HEAD still `0a7d9bc`). No database, no chain, no `verify:full`, no edits to #302 code. Labels: MEASURED = run or read with the line cited; INFERRED = reasoned from the code, not run; OPEN = not decided or not tested.

## Verdict at 0a7d9bc: PASS for the questions asked (a to e), with two residual notes

The 63bd851 concern (whole-account algod read vs `MaxAPIResourcesPerAccount`) is closed: off LocalNet the lookup no longer reads the account. The guarantee "a confirmed create at or before algod's round is never read as clear" now rests on a round comparison that I could not defeat by reading, and both mutants of it are caught by the tests. Concern 2 from the earlier reviews is unchanged and stays a follow-up. The residual notes are an availability cost (an indexer more than about 2 rounds behind stalls minting) and an untested multi-page path. Neither is a funds-safety defect.

## a. Can a confirmed create at or before round L be missed and read as "clear"?

**No.** MEASURED by reading, `land.ts` at 0a7d9bc:

- L is algod's last round, read first: `land.ts:83` (`status().do()`, field `lastRound`); a missing round throws at `:84`, so the lookup fails (unverified), it does not continue.
- Each indexer page is accepted only if its own `currentRound` is at least L: `:100-101` (`lastSeen = roundOf(page.currentRound ?? page["current-round"])`, then `lastSeen === undefined || lastSeen < algodRound` sets `fresh = false` and breaks).
- **Every page is checked, not only the first.** The check sits inside the `do ... while (next)` loop (`:91-104`), so a later page that reports an older round discards the whole attempt. `found` is reset per attempt (`:88`), so assets from a stale attempt are never mixed into a fresh answer.
- **A page with no round is unverified.** `roundOf` returns `undefined` for anything that is not a bigint or a finite number (`:53-57`); `undefined` fails the check at `:101`. After the attempts are used up the function throws `IndexerBehindError` (`:110`), and `checkPlotMintExists` turns any throw into `{ kind: "unverified" }` (`plotAssetLookup.ts:68-70`). Nothing is created and nothing is refunded on `unverified` (`land.ts:312-316` for the mint; `mintRetryQueue.ts:535-539` for the refund decision, as recorded in my 63bd851 review).
- Why this is sound (INFERRED, ordinary indexer behaviour): an indexer answer computed at round R >= L contains every asset create confirmed at or before R, hence at or before L. Assets are only added by creates, so a later page or a later round can add rows but never remove one confirmed by L.
- Tests that pin it (MEASURED, see the run below): `land.spec.ts` "is unverified when the indexer stays behind algod, however empty its answer", "a mint with a lagging indexer creates nothing" (asserts `sent` is empty), "is unverified when the indexer reports no round", "waits for a lagging indexer to catch up, then reports what it sees", "is clear only when the indexer has reached algod's round and holds no plot ASA".
- Mutants (MEASURED, run in my clone, restored): M1 removed the `lastSeen < algodRound` comparison: 2 failed / 29 passed (the lagging-indexer pair). M2 accepted a page with no round: 1 failed / 30 passed ("reports no round"). Both killed.
- **OPEN (not tested):** the mock indexer returns a single page with no `nextToken`, so multi-page behaviour is read, not run. The loop is simple (one check per page, `:99-104`), and a plot name filter returns one asset in practice, so pagination is unlikely to matter; a test that serves two pages with rounds [50, 40] would prove it.
- **OPEN (not tested):** algod's L comes from the node asked. If that node itself trails the network, L is lower than the true head and a create confirmed in between is "after L". That is the case in (d); it is covered there by the durable record, not by this check.

## b. Is the wait bounded inside the 30 s deadline on every caller?

**Yes, and a slow indexer cannot hang a caller.** MEASURED by reading:

- Wait budget: `indexerFreshness = { attempts: 5, delayMs: 1500 }` (`land.ts:39`), so at most 4 sleeps of 1.5 s = 6 s of waiting (`:106-108` sleeps only between attempts) plus the request times. The `withChainDeadline` default is `CHAIN_CALL_TIMEOUT_MS = 30_000` (`chainDeadline.ts:13`).
- The whole lookup is inside a deadline at every call site: the mint path `land.ts:309-311` (`withChainDeadline("plot ASA lookup", () => listAdminPlotAssets(plotId))`), the reconcile path `land.ts:246-248`, and `resolveCreatedAssetId` `land.ts:202-203`. These are the three callers; there is no other caller of `listAdminPlotAssets` (it is not exported).
- `withChainDeadline` races the call against a timer and rejects with `ChainUnverifiedError` (`chainDeadline.ts:23-30`). So if the algod status call, an indexer page or the sleeps stretch past 30 s, the caller gets an unverified result at 30 s, not a hang. The caller (`checkPlotMintExists`) maps that to unverified, and the mint holds.
- INFERRED, small: when the deadline fires first, the abandoned `listAdminPlotAssets` keeps running in the background (the race does not cancel it) and may issue up to the remaining attempts' indexer requests, at most 5 attempts in total. It holds no lock and no operation slot (the lookup runs before `store.begin`, `land.ts:335`), and it cannot be restarted by itself. This costs a few extra requests, never a stall. The same pattern already existed for the 63bd851 version.
- Test setup shortens the wait to `setIndexerFreshness({ attempts: 3, delayMs: 0 })` (`land.spec.ts` `beforeEach`), so the real 1.5 s delay is not exercised by a test (OPEN, low risk: it is a constant in a `setTimeout`).

## c. Does anything off LocalNet still call `accountInformation` in this lookup?

**No.** MEASURED:

- In `land.ts` the only call is `land.ts:80`, inside the `getNetwork() === "localnet"` branch (`:79`), which returns at `:81`. Off LocalNet the function goes straight to `status()` (`:83`) and the indexer.
- The test "never reads the admin's whole account off LocalNet (no resource-limit stall)" sets `algodAccountFail = true` and asserts `algodAccountCalls` is 0 and the result is `clear` (`land.spec.ts`). It passed in my run, and the call counter is incremented in the mock (`algodAccountCalls++`), so a regression would fail it.
- Scope of this answer: the plot lookup path (`mintLandNft`, `reconcilePlotAsset`, `resolveCreatedAssetId`). Other server files call `accountInformation` for balances and opt-ins (`asa.ts`, `commander.ts`, `eligibility.ts`, `factions.ts`, `client.ts`, `routes.ts`, `purchase/service.ts`, `veritas/wallet.ts`, `dev/routes.ts`, `economicsSnapshotSampler.ts`); I did not trace those. They read a player's or the admin's ASA holding for other purposes, not the plot-duplicate decision. The admin account's resource count would matter to any of them on a large admin account (INFERRED, not tested).

## d. Is a create confirmed after L covered by the per-plot lock and the durable operation record?

**Yes, across processes, as long as the database store is wired.** MEASURED by reading:

- Same process: `mintLandNft` runs under `withPlotMintLock(plotId, ...)` (`land.ts:261-263`, lock at `:123-136`), so a second in-process mint for that plot waits for the first, then re-reads the chain.
- Across processes: the lookup happens before the slot is taken, but the slot is taken before anything is sent. `store.begin(plotId, ...)` (`land.ts:335`) either returns the plot's single live operation or reports `busy`, which throws `ChainUnverifiedError` (`:336-338`). The database enforces it: `plot_mint_operations_live_uidx` is a partial unique index on `plot_id` where `phase in ('reserved','submitted','confirmed')` (`migrations/0019_plot_mint_operations_and_alerts.sql:20-22`). `confirmed` stays live (`plotMintOperations.ts:15`), so a process whose lookup ran at L and which then calls `begin` after another process confirmed a create gets `busy`, and no second ASA is made.
- The identity is recorded before sending: `recordSubmitted` with the transaction id and validity window (`land.ts:375-383`), then submit (`:387`). Any process can settle an unknown outcome by transaction id (`:279-304`, `resolveLiveOperation`). A pre-existing live operation is read first, before the listing (`:278-304`); `reconcilePlotAsset` does the same (`:225-244`).
- So a create confirmed after L is either (i) from a concurrent mint, stopped by the slot as above, or (ii) from an earlier mint of this plot, which has a live record and is settled by transaction id before the indexer is asked at all.
- OPEN (unchanged from earlier reviews): with no database store wired (`setMintOperationStore` never called, the in-memory store at `land.ts:172`), the slot is process-local only. The server wires the database store at startup (the comment at `:168-171` says `server/index.ts`); I did not re-verify that wiring in this review.

## e. New risks

1. **Indexer permanently behind: minting stalls, fails closed.** INFERRED, not run. L is fixed at the start of the lookup and the indexer only has to reach that fixed round, so a normally lagging indexer catches up within a round or two. The wait is about 6 s, which is roughly two rounds. An indexer more than about two rounds behind, or stuck, makes every lookup end `unverified`: no mint, and no refund (a refund still needs `clear`). That is the safe direction. The cost is availability, visible as `ChainUnverifiedError` and the existing retry/alert path; there is no separate metric for "indexer behind" (the error text carries both rounds, `land.ts:48`). A public TestNet or MainNet indexer commonly runs a round or two behind, so slow minting under load is plausible (OPEN: not measured against a real indexer).
2. **algosdk v3 field names.** MEASURED in my clone's `node_modules` (algosdk 3.5.2): `AssetsResponse.currentRound: bigint` and `nextToken?: string` in the indexer models, `NodeStatusResponse.lastRound: bigint` in the algod models. The code reads `currentRound` first and falls back to `"current-round"` (`land.ts:100`), and `lastRound` (`:83`); `roundOf` accepts bigint or number (`:53-57`). So the v3 name is the one read, and a v2-style hyphenated name is also tolerated. I did not run it against a real node, so "real indexer response carries `currentRound`" is MEASURED from the SDK types only.
3. **Partial unique index relies on `confirmed` staying live.** Already true at 63bd851; unchanged.

## Test run (MEASURED)

`env -u DATABASE_URL -u NEON_DATABASE_URL corepack pnpm exec vitest run -c vitest.server.config.ts server/services/chain/land.spec.ts --pool=forks`, from `artifacts/frontier-al` in my own clone, detached at `0a7d9bc`: **1 file, 31 passed / 31** (14.05 s). This matches the lead's figure. I did **not** re-run the "4 new tests fail on 63bd851" red: the new spec imports `setIndexerFreshness`, which does not exist at 63bd851, so the old code cannot run the new spec as a like-for-like red; I take the lead's number as the lead's measurement.

## Concern 2 (restated, unchanged, still a follow-up)

When the refund transaction was sent but the database write that records it fails, the refund transaction id is lost: `mintRetryQueue.ts:657-660` sets `status: "refund_failed"` and `lastError` without a `refundTxId`, after raising the operator alert `refund_failed` ("the refund may have been sent; check the chain before any retry") at `:656`. Non-blocking: there is no re-send path from `refund_failed` (the compare-and-set at `:620-626` blocks a second send), the retry route (`plotMintStatus.ts:25-31`, `routes.ts:1215-1220`) does not re-send, `AUTO_PLOT_REFUND` is off by default (`:390-391`, documented at `ENV_VARS.md:62`), and an operator has the alert. Not touched by 0a7d9bc.

## What I did not check

- A real indexer or real algod: nothing here ran against a network, only the SDK types and the mocked spec.
- Multi-page indexer results and the real 1.5 s delay (neither is exercised by a test).
- Wiring of the database store in `server/index.ts` at this head (read earlier, not re-read now).
- Other `accountInformation` callers (listed above), the full `verify:full` gate, the DB-backed specs, and anything outside the two files in the delta.
- Whether `MaxAPIResourcesPerAccount` would actually bite at the real admin account size: the lookup no longer depends on it, so I did not test it.
