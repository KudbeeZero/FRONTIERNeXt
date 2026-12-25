/**
 * The amount to refund for a failed plot purchase.
 *
 * It is what the buyer actually paid, read from the confirmed on-chain payment: the
 * sender must be the buyer, the receiver the admin account, with no close-remainder
 * or rekey rider, confirmed by both indexer and algod (see verifyAlgoPayment).
 *
 * It is never computed from a price table. The legacy `redeemed_payments` record
 * carries no amount, and a stored amount that the chain does not confirm is not
 * trusted: a disagreement goes to a person. If the payment cannot be verified now,
 * the refund waits; nothing is refunded on a guess.
 */

export type RefundAmountDecision =
  /** The chain confirms this amount was paid by the buyer. Safe to refund. */
  | { kind: "amount"; microAlgos: number }
  /** The payment cannot be verified right now. Hold and retry; do not refund. */
  | { kind: "hold"; reason: string }
  /** Ambiguous or inconsistent. A person decides; nothing is refunded automatically. */
  | { kind: "review"; reason: string };

export interface RefundableRow {
  algoPaymentTxId?: string | null;
  buyerAddress: string;
  amountMicroAlgos?: number | null;
}

export type VerifyPayment = (params: {
  txId: string;
  expectedSender: string;
  minMicroAlgo: number;
}) => Promise<{ amountMicroAlgo: number }>;

export async function determineRefundAmount(
  row: RefundableRow,
  verify: VerifyPayment,
): Promise<RefundAmountDecision> {
  if (!row.algoPaymentTxId) {
    return { kind: "review", reason: "no payment transaction is recorded for this purchase" };
  }

  let paid: number;
  try {
    const verified = await verify({
      txId: row.algoPaymentTxId,
      expectedSender: row.buyerAddress,
      minMicroAlgo: 1,
    });
    paid = verified.amountMicroAlgo;
  } catch (error) {
    // Could be an outage or a real mismatch; either way nothing is refunded yet.
    const reason = error instanceof Error ? error.message : String(error);
    return { kind: "hold", reason: `payment ${row.algoPaymentTxId} could not be verified: ${reason}` };
  }

  if (!Number.isSafeInteger(paid) || paid <= 0) {
    return { kind: "review", reason: `the on-chain payment amount is not a usable value (${paid})` };
  }
  if (row.amountMicroAlgos != null && row.amountMicroAlgos !== paid) {
    return {
      kind: "review",
      reason: `stored amount ${row.amountMicroAlgos} disagrees with the amount paid on chain ${paid}`,
    };
  }
  return { kind: "amount", microAlgos: paid };
}
