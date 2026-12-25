/**
 * Settle a submitted transaction by its id and signed validity window.
 *
 * The answer never depends on indexer freshness or on algod's pending pool:
 *  - confirmed: algod reports it, or a block inside the window lists its id
 *  - pending:   it may still confirm (the window has not closed)
 *  - expired:   every round in the window was scanned and it is not there; it can
 *               never confirm, so a replacement is safe
 */
import { getAlgodClient } from "./client";

export type TransactionObservation = "confirmed" | "pending" | "expired";

export async function inspectTransactionWindow(
  txId: string,
  firstValidRound: number,
  lastValidRound: number,
): Promise<TransactionObservation> {
  if (
    !Number.isSafeInteger(firstValidRound) ||
    !Number.isSafeInteger(lastValidRound) ||
    firstValidRound < 0 ||
    lastValidRound < firstValidRound
  ) {
    throw new Error("Invalid transaction validity window");
  }

  const algod = getAlgodClient();
  try {
    const pending = await algod.pendingTransactionInformation(txId).do();
    if (Number(pending.confirmedRound ?? 0) > 0) return "confirmed";
    if (!pending.poolError) return "pending";
  } catch {
    // A missing or purged pending-pool entry is not enough to retry. Verify the entire
    // signed validity window against durable block transaction ids.
  }

  const currentRound = Number((await algod.status().do()).lastRound);
  if (currentRound <= lastValidRound) return "pending";

  const scanThrough = Math.min(currentRound, lastValidRound);
  for (let round = firstValidRound; round <= scanThrough; round += 1) {
    const block = await algod.getBlockTxids(round).do();
    if (block.blocktxids.includes(txId)) return "confirmed";
  }

  return "expired";
}
