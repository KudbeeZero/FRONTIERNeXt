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
  if (status === "under_review") return { kind: "refund", label: "Under review — support is checking this purchase" };
  if (status === "refunded") return { kind: "refund", label: "Mint failed — your payment was refunded" };
  return { kind: "none" };
}
