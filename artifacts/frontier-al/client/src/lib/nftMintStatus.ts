/**
 * How the NFT claim card presents a plot's mint status from `GET /api/nft/plot/:id`.
 * Only "failed" offers Retry Mint: the retry route refuses rows that are owed a
 * refund, so those states must never show a button that can only fail.
 */

export type PlotMintCard =
  | { kind: "retry"; label: string }
  | { kind: "refund"; label: string }
  | { kind: "minting"; label: string }
  | { kind: "none" };

export function plotMintCard(status: string | undefined): PlotMintCard {
  if (status === "failed") return { kind: "retry", label: "Mint failed — tap Retry" };
  if (status === "minting") return { kind: "minting", label: "Minting…" };
  if (status === "refund_pending") return { kind: "refund", label: "Mint failed — a refund is owed" };
  if (status === "refund_failed") return { kind: "refund", label: "Mint failed — refund did not go through, needs support" };
  return { kind: "none" };
}

/**
 * How long to wait before asking again for a collectible that has no record. Right after a purchase one can appear at any moment, so the
 * first three answers come 5 seconds apart; after that once a minute. Asking every 5 seconds for ever, once per officer, used up the
 * request limit of a player with eight officers. A new purchase or a retry asks at once (its own invalidation).
 */
export const missingRecordInterval = (answers: number): number => (answers < 3 ? 5_000 : 60_000);
