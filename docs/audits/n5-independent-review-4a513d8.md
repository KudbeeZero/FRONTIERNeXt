# N5 independent financial review: head 4a513d8

- **Reviewer:** independent reviewer agent, not an author. I wrote none of the four N5 commits, and I did not prepare the review packet.
- **Exact head:** `4a513d81419062dba04ebe98c8549bff0a745ce4` on `fix/n5-null-price-purchase`, base `7b426cd`. A new commit voids this review.
- **Date:** 2026-12-25.
- **Method:** I read code only, with `git show 4a513d8:<path>` and `git diff 7b426cd 4a513d8` in the read-only clone. I did not run any test, server, wallet, chain or database. Test results below are the authors' logs, and I mark them as claimed. One exception: I ran a pure arithmetic `node -e` check of `Math.floor` against `Math.round` (finding F6).
- **Labels:** **PROVEN** means I read code that shows it. **INFERRED** means it follows from code I read, but I did not confirm every link. **OPEN** means I did not settle it.

## Scope read

All 13 changed files at 4a513d8:

- server: `server/purchase/guard.ts`, `server/purchase/unsellable.spec.ts` and `server/routes.ts`. In `routes.ts` I read the whole `POST /api/actions/purchase` handler (2115–2330), the global ownership middleware (665–693), the rate limiters (517–558) and `GET /api/game/parcel/:id` (1644–1652).
- client: `client/src/lib/{landPurchaseFlow.ts, landPurchaseFlow.test.ts, purchaseGuard.ts, purchaseGuard.test.ts, purchaseMode.ts}`, plus `GameLayout.tsx` (`handlePurchase` at 597–686 and every `handlePurchase` reference), `GlobeHUD.tsx`, `MobilePlotSheet.tsx`, `SelectedPlotPanel.tsx` and `CommandCenterPanel.tsx`.

Supporting code, unchanged by N5:

- `LandSheet.tsx:448–458`
- `lib/queryClient.ts` (`apiRequest`, `throwIfResNotOk`)
- `hooks/useBlockchainActions.ts` (`signPurchaseAction` at 394–440, `guardSigningOperation` at 64–86)
- `lib/algorand.ts:286–292` (`createPurchaseWithAlgoTransaction`)
- `storage/db.ts` (`getParcel` at 686–690, `purchaseLand` at 1522–1550, `getGameState` at 495–500)
- `services/chain/chainEventStore.ts:56–78`, `services/chain/commander.ts:202–240` (`verifyAlgoPayment`), `services/chain/refund.ts` and `mintRetryQueue.ts:321`
- `shared/schema.ts:550–554` and `shared/economy-config.ts:89–114`

Evidence files: `REVIEW_PACKET.md`, the red, green and mutant logs, `lead-review/verify-quick-4a513d8.log` and `lead-acceptance-4a513d8/summary.json`.

## Answers to the five review questions

### 1. Every client purchase entry point goes through `handlePurchase` and its pre-sign checks: PROVEN

- Callers of `handlePurchase` are `GameLayout.tsx` 1321 (CommandCenterPanel `onClaim`), 1562 (PlanetGlobe/GlobeHUD `onPurchase`), 1956 (SelectedPlotPanel, which renders MobilePlotSheet on mobile) and 1990 (LandSheet `onPurchase`).
- `git grep` at the head finds one `signPurchaseAction(` call site, inside `runLandPurchase` (`landPurchaseFlow.ts:73`, wired at `GameLayout.tsx:663`). It finds one `/api/actions/purchase` caller, `useGameState.ts:113` (`usePurchase`), and only `submitPurchase` and its single 401 retry inside `handlePurchase` use it (`GameLayout.tsx:625`, `636`). Two more matches are out of scope: `buyPlotAtomically` is the atomic path, and `SubParcelGrid.tsx:34` is subplots.
- `sendPaymentTransaction` is imported in `GameLayout.tsx:73`, but `handlePurchase` does not use it for land.
- The sequence is: cached check (`landPurchaseFlow.ts:50`), then the atomic hand-off (56), then free mode (61), then the fresh read (66), then signing (73), then submission (80). No path signs before line 66 succeeds.

### 2. The fresh read fails closed, and the amount signed is the server's price: PROVEN, with two edge notes

- `serverParcelReader` calls `apiRequest("GET", "/api/game/parcel/:id")` (`landPurchaseFlow.ts:86`). `apiRequest` throws on any non-2xx (`queryClient.ts`, `throwIfResNotOk`). Network errors and bad JSON reject. `priceToPay` catches all of these (`purchaseGuard.ts:36–40`). The 200-with-empty-body case is tested.
- The signed amount is `fresh.priceAlgo` (`landPurchaseFlow.ts:73`). It is signed only when it is strictly equal to the price the player was shown (`purchaseGuard.ts:44`).
- `selectedParcelId` is the parcel `id` (`GameLayout.tsx:439`: `parcels.find(p => p.id === selectedParcelId)`). The server reads by `parcels.id` (`db.ts:688`). The route expects the same id (`schema.ts:552`): PROVEN.
- **Is the price comparison sound?** INFERRED yes. Both values come from the same Postgres `real` column (`db-schema.ts:321`) through the same driver: `select().from(parcelsTable)` at `db.ts:500` and `db.ts:688`. JSON carries IEEE doubles exactly, so equal stored values compare equal. A representation mismatch (for example a string) makes `!==` true, which stops the purchase: fail-safe. I did not confirm the Postgres `extra_float_digits` setting on the hosted database, but any mismatch it caused would fail closed, not open.
- Edge notes are F4 (a 200 with body `null`) and F6 (floor against round).

### 3. Server middleware ordering and fail-closed behaviour: PROVEN

- The mount is `routes.ts:2115`: `refuseWhenAtomic`, then `refuseUnsellableParcel(storage.getParcel)`, then the handler. Before both, Express runs the global `app.use` middleware registered earlier: rate limiters (`index.ts:130–131`), the halt-db middleware (`routes.ts:427`) and the session ownership check (`routes.ts:671–693`).
- **Atomic first.** With atomic mode on, the request gets a 409 before any parcel read. The atomic route is unchanged.
- **Before payment.** The middleware answers before `verifyAlgoPayment` (2162), before the replay claim (2178) and before `purchaseLand` (2197). It claims no txid, so it cannot burn or double-count a payment.
- **Fail closed.** A read error gives 503 (`guard.ts:36–40`). An unknown parcel or a non-string id passes to the existing 404/400 handling (`guard.ts:34`, `41`).
- **Valid purchases.** A priced, unowned plot that is not under attack calls `next()` (`guard.ts:47`), so the path is unchanged apart from one extra indexed read.
- **No new way to lose or double-count funds:** PROVEN for double-counting, because the middleware never claims or releases. On losing funds, see F1: there is a new loss of *evidence*, not of ALGO.

### 4. Do the tests prove the claims?

| Claim | Test | Kind | Verdict |
|---|---|---|---|
| 409 for null/owned/under-attack before payment verification; 503 on read failure; pass-through for priced, 0, unknown and malformed | `unsellable.spec.ts:58–99` | executed (bare Express app, stand-in handler) | PROVEN for the middleware in isolation |
| Real route mounts it after `refuseWhenAtomic`, before the handler | `unsellable.spec.ts:102–108` | static regex on `routes.ts` | PROVEN as a source pin only; the real route is not executed |
| Client: no signing or submission for null, changed, owned, under-attack, 404, 429, 500, network and non-JSON | `landPurchaseFlow.test.ts:96–165` | executed: real `apiRequest`, stubbed `fetch`, recording wallet | PROVEN for `runLandPurchase` |
| Valid flow: read → sign at the server price → submit that txid | `landPurchaseFlow.test.ts:168–175` | executed | PROVEN |
| `handlePurchase` delegates, with no second path | `landPurchaseFlow.test.ts:219–236` | static source slice (anchors exist: `GameLayout.tsx:597`, `687`) | PROVEN as a source pin; the React handler is not executed |
| Buttons disabled on 4 surfaces | `purchaseGuard.test.ts` (rule only) and browser `summary.json` | rule executed; wiring checked by browser only | Partly: see F5 |

The red evidence is weak. Both "failing-first" logs fail because the function or module does not exist yet: `TypeError` in `n5-red.log`, "Cannot find module" in `lead-review/n5-flow-red.log`. That proves the tests exercise the new code, but not that they discriminate behaviour. The mutant logs (`n5-mutants.log`: N1 null price, N2 not wired, N3 read failure, each killed by exactly one test; client 3/3; flow 4/4 claimed) do show that they discriminate. Claimed, not re-run by me.

Untested:

- the route's own `?? 0` fallback (F3);
- a 200 response with body `null` (F4);
- the button `disabled` wiring in MobilePlotSheet (F5);
- the residual paid-then-refused path (declared out of scope).

### 5. Limitations stated in the packet

- **(a) The read-to-sign race remains:** CONFIRMED, PROVEN. Nothing re-checks between `priceToPay` (`landPurchaseFlow.ts:66`) and the end of the wallet dialog (`:73`). `signPurchaseAction` submits and confirms the payment on chain before it returns the txid (`useBlockchainActions.ts:404–428`, `algorand.ts:286+`), and only then does `submitPurchase` run.
- **(b) The server middleware protects no funds in the pay-first flow:** CONFIRMED, PROVEN. The request reaches the server only after the payment has confirmed. The middleware changes only the response code and message, and, see F1, whether the attempt is recorded.
- **(c) There is no refund for paid-then-refused purchases:** CONFIRMED, with one precision. A refund mechanism does exist (`services/chain/refund.ts`, `refundAlgoPayment`), but its only caller is the mint-retry queue (`mintRetryQueue.ts:321`), for purchases whose ownership was committed and whose NFT mint failed. No refused purchase reaches it, before or after N5.
- **Over-claims and omissions in the packet:**
  - (i) It does not disclose F1.
  - (ii) Its claims table lists "mobile sheet" as covered by browser screenshots. `summary.json` shows `mobile-plot-sheet: absent` in all four runs (F5).
  - (iii) "Failing-first, 8 of 8 red" is true but non-discriminating, as noted above.
  - Otherwise the packet's statements match the code.

## Findings

| # | Severity | File:line at 4a513d8 | Evidence | Suggested fix |
|---|---|---|---|---|
| F1 | **major** | `server/purchase/guard.ts:42–46`, `server/routes.ts:2155`, `2168`, `2171` | PROVEN. Before N5, every paid attempt on this route was persisted to `purchase_intents`/`chain_events` with its txid. That happened at `purchase_submitted` (2155) and then at `payment_verified` (2168) or `payment_failed` (2171), via `recordPurchaseTransition` (`chainEventStore.ts:56–78`, a DB upsert). The race case therefore left a `confirmed` intent with the txid and no `ownership_committed`. That is the only server-side evidence that a buyer paid and got no plot. The middleware now answers 409 before any of this, and it writes no record and no log line. So the one residual loss case that N5 acknowledges (paid, then refused because the plot sold or changed during the wallet dialog) is now **invisible on the server**. A manual refund then depends on the player reporting the txid. The client toast shows only the first 8 characters (`useBlockchainActions.ts:424`). | In `refuseUnsellableParcel`, before each 409, and when `req.body.algoPaymentTxId` is a non-empty string, write a record without claiming anything. Use a `console.warn('[purchase] refused unsellable … txId=… parcelId=… playerId=…')` and/or a `recordPurchaseTransition` with `state: "failed"` and an event such as `refused_unsellable`, using a `lastError` that says the txid is unverified. Use the existing state union if a new event name would need a schema change. Add one spec assertion that the refusal is recorded when a txid is present. Make the 409 text say "If you already paid, keep this transaction id: …". Small change, no new financial behaviour. |
| F2 | minor | `client/src/lib/landPurchaseFlow.ts:66–73` | PROVEN. Nothing disables the buy button while the fresh read is awaited (`isClaiming = purchaseMutation.isPending \|\| isSigningBusy \|\| isBuyingAtomically`, `GameLayout.tsx:1957`). A double click can start two flows. The global wallet lock (`guardSigningOperation`, `useBlockchainActions.ts:64–82`) makes the second signature return null, so the second flow shows "Payment Required" and does not pay twice. INFERRED: no double payment, but there is a spurious error toast. | Set an in-flight flag around `runLandPurchase`, or OR the existing busy flags with a `isCheckingPrice` state. |
| F3 | minor (defence in depth, pre-existing) | `server/routes.ts:2143` | PROVEN. The handler still computes `Math.round((purchasePriceAlgo ?? 0) * 1e6)`. If the plot is bought between the middleware read (`guard.ts:37`) and the handler read (2139), the expected amount becomes 0. Then any confirmed payment verifies and is claimed, `purchaseLand` refuses (`db.ts:1532–1533`) and the claim is released (2203). That is the same outcome as before N5, so no new loss, but the coercion that N5 targets still exists. | Replace `?? 0` with an explicit 409 when the price is null in the non-free branch, so the route does not depend on middleware order. |
| F4 | minor | `client/src/lib/purchaseGuard.ts:36–43` | PROVEN. Only `readParcel()` sits inside `try`. A 2xx response with body `null` makes `purchaseBlockReason(null)` (line 41) throw a `TypeError`, which escapes `runLandPurchase` and becomes an unhandled rejection in the click handler. The flow still fails closed (nothing is signed), but the player gets no message. The current server never sends that (404 for a missing parcel, `routes.ts:1647`). | Wrap validation in the `try`, or check `typeof fresh === "object" && fresh !== null` before line 41. Add the `null` body to the `it.each` table. |
| F5 | minor (evidence over-claim) | `MobilePlotSheet.tsx:261`; `REVIEW_PACKET.md` claims table | PROVEN. `summary.json` reports `mobile-plot-sheet: absent` in all four runs, so the browser did not verify the MobilePlotSheet `disabled` state. The globe HUD was verified on mobile; the desktop panel and command center on desktop. Owned and under-attack plots were not browser-tested; only the null-price plot 220 was. The handler-level block still covers these cases (PROVEN, `landPurchaseFlow.ts:50`). | Correct the packet wording, or capture the mobile plot sheet for plot 220. |
| F6 | note (pre-existing, outside N5) | `client/src/lib/algorand.ts:292` against `server/routes.ts:2143` | PROVEN arithmetic. The client pays `Math.floor(algo*1e6)`; the server requires `Math.round(algo*1e6)`. They differ for some prices, for example 2.01, 2.03, 4.1 and 8.2 (20 of the 1,000 two-decimal prices from 0.01 to 10.00). For those prices the server would reject the payment with 402 *after* it confirmed. None of the current tables (`economy-config.ts:89–110`: 0.1 test; 0.2–1.5 production) is affected. | Use one shared `algoToMicro` (round) on both sides. Raise this with the `algo-auditor` before any price change. |
| F7 | note (pre-existing) | `GameLayout.tsx:659–661`; `routes.ts:2115` | INFERRED. If the client's cached `atomicPurchase` flag is false while the server has atomic mode on, the client pays first and `refuseWhenAtomic` then refuses: another paid-then-refused case. The fresh read does not check the mode. | Re-read `/api/blockchain/status` before signing, or have the parcel read return the mode. Same family as the race; out of N5 scope. |
| F8 | note | `server/routes.ts:2115`; `services/chain/commander.ts:202–240` | PROVEN. `verifyAlgoPayment` checks the sender, the receiver, the minimum amount and confirmation, but does not bind the payment to the plot (no note or plotId check). A txid released after a refused purchase stays redeemable on any plot that costs no more. That is not a double count (one claim per txid), and N5 does not change it. | For the algo-auditor and MainNet review, not for N5. |
| F9 | note | `LandSheet.tsx:448–452`, `GlobeHUD.tsx:397` | PROVEN. LandSheet already hides its buy button when the price is null, but it stays enabled for a plot under attack. The handler-level block catches this (`landPurchaseFlow.ts:50`). The GlobeHUD `disabled` is new and correct. | Optional: use `purchaseBlockReason` in LandSheet for consistency. |

No blocker found. **No finding shows a new way to lose ALGO or to double-count a payment** (PROVEN for the server middleware; INFERRED for the client, through the global wallet lock).

## Gate status as I observed it (not verified by me)

- `verify:quick` PASS at `4a513d814` (log).
- `verify:full` on this exact head: OPEN (no log in the evidence folder).
- Green manual CI (required for financial PRs): OPEN.
- Owner's explicit financial merge approval: OPEN.

## Verdict for merging to TestNet `main` only

**CHANGES REQUESTED, limited to F1.**

N5 is a clear net improvement: for every cached and freshly read unsellable state, no client path signs, and the server refuses before it verifies or claims anything. I would approve if:

- F1 is fixed: record or log the txid of a refused paid attempt, with a spec assertion. Alternatively the owner may explicitly accept F1 as a known gap, and then this becomes **APPROVE WITH NOTES**.
- The open gates above pass on the final head.

F2–F5 are recommended but not required. F6–F9 are pre-existing and belong on the algo-auditor and MainNet list. Any new commit, including the F1 fix, needs a re-review of its diff by a non-author.

**MainNet:** this review does not cover MainNet. Enabling MainNet still requires a `/mainnet-gate` PASS and an `algo-auditor` pass (CLAUDE.md HARD RULES; PR_RULES §6). Nothing here authorizes any MainNet, chain, wallet or production action.
