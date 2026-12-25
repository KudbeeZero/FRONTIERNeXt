/**
 * What the plot NFT status route reports for a row in the mint retry queue, and
 * whether the retry route will accept a retry for that row. Kept together so the
 * "Retry Mint" button can never be offered for a state the route refuses.
 *
 * Queue lifecycle (db-schema.ts): pending -> delivered
 *                                 pending -> refund_needed -> refunded | refund_failed
 */

export interface PlotQueueRow {
  status: string;
  buyerAddress: string;
  updatedAt: number | bigint | string;
  lastError: string | null;
  refundTxId: string | null;
}

export type PlotRetryDecision =
  | "allow"
  | "already_delivered"
  | "already_refunded"
  | "refund_blocked";

/** The retry route's rule for a queue row in this status. */
export function plotRetryDecision(status: string): PlotRetryDecision {
  if (status === "delivered") return "already_delivered";
  if (status === "refunded") return "already_refunded";
  // A refund in progress or awaiting a person must never be reset to pending (third review, finding 1).
  if (["refund_needed", "refund_failed", "refunding", "manual_review"].includes(status)) return "refund_blocked";
  return "allow";
}

/**
 * The JSON body the plot NFT status route returns when no NFT exists yet but a
 * queue row does. Returns null for a status the route does not recognise (the
 * route then answers 404).
 */
export function plotStatusFromQueueRow(plotId: number, row: PlotQueueRow): Record<string, unknown> | null {
  const empty = { plotId, assetId: null, mintedToAddress: null, mintedAt: null, explorerUrl: null };
  switch (row.status) {
    case "pending":
      return { ...empty, status: "minting" };
    case "delivered":
      return { ...empty, status: "delivered", mintedToAddress: row.buyerAddress, mintedAt: row.updatedAt };
    case "refunded":
      return { ...empty, status: "refunded", refundTxId: row.refundTxId };
    // Not "failed": the client offers Retry Mint on "failed", and the retry route
    // refuses these rows (a second mint could deliver the NFT and refund the buyer).
    case "refund_needed":
      return { ...empty, status: "refund_pending", error: row.lastError };
    case "refunding":
      // A refund is being sent; to the player it is the same as one that is owed.
      return { ...empty, status: "refund_pending", error: row.lastError };
    case "refund_failed":
      return { ...empty, status: "refund_failed", error: row.lastError };
    case "manual_review":
      // A person must look at this purchase. Never shown as retryable.
      return { ...empty, status: "under_review", error: row.lastError };
    default:
      return null;
  }
}
