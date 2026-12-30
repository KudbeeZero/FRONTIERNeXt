# Paid land purchase recovery (P0-1)

LOCAL BRANCH ONLY until a coordinated release.

## Scope
The non-atomic paid path only (free purchases off and atomic purchase off). The atomic path settles from the chain already.

## Changed
- Server: the payment id is claimed in the same database transaction as the grant, so a failure or a stopped server never uses it up. A repeat of a completed purchase answers success. The payment's note must name the plot.
- Client: the id is stored on the device before the payment is sent and kept until the server confirms the plot. While one is kept, no new payment is signed for that plot.

## Remaining
- The id is kept on one device only; recovery on another device needs a server-side purchase intent (schema change).
- A plot taken by someone else after payment needs a manual refund; the screen shows the reference once, and after that the plot no longer offers Buy.
- Officer minting takes a payment the same way and is not changed (source reading only).
- Verification reads the indexer and requires the node to confirm the same round (an earlier line here said
  indexer only; that was wrong).
- No schema change, no real transaction, not run against a chain or in a browser.

## Later the same day: refund review and offline actions

- A confirmed payment that can never grant its plot (owned by someone, or off sale) is kept for manual review:
  `server/purchase/recovery.ts`. No migration: it uses `redeemed_payments`, `purchase_intents` and `chain_events`.
  An attack on the plot is temporary and opens no review.
- `GET /api/purchase-recovery?playerId=` (that player only). Operator, with `x-admin-key`:
  `GET /api/admin/purchase-recovery` and `POST /api/admin/purchase-recovery/resolve`
  `{txId, resolution: "refunded" | "closed", refundTxId, note}`. Nothing sends money. "refunded" is accepted only
  when the chain confirms the admin wallet paid the buyer at least the amount paid; one refund settles one payment.
- The client shows open reviews and unfinished payments with a reference to copy.
- Offline, an action fails at once and is never queued. A dropped reply is reported as unknown, not as failed.
- Tests: `server/purchase/paidPurchase.e2e.db.spec.ts` runs the real server against `script/local/mock-chain.ts`
  (TestNet configuration, both chain addresses on this machine, a disposable database).

Still open: the operator has no screen (API only); the unfinished-payment list lives on one device until the server
opens a review; nothing has run against a real chain or in a browser.

## Officer minting

The same faults existed there: the client dropped the payment id after a failed mint, the claim and the officer were
two writes, a land payment was accepted, the client always sent 0.5 ALGO (production prices are 1, 2 and 5) and had
a fallback address written into the code. Now: the id is kept until the mint succeeds, the claim is in the mint's
transaction, the payment's note must name the tier, and the amount and address come from the server. No review is
opened for officers: every refusal after a good payment can be retried. Not run in a browser.
