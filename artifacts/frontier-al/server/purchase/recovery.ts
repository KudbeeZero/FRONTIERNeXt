// A confirmed land payment that can never grant its plot goes to manual review. Nothing here moves money:
// an operator refunds by hand, and the server only records it once the chain confirms it.

import { randomUUID } from "node:crypto";
import { and, desc, eq, inArray, like } from "drizzle-orm";
import { db } from "../db";
import { chainEvents, purchaseIntents, redeemedPayments } from "../db-schema";

export type RecoveryState = "recovery_required" | "refunded" | "closed";

export interface RecoveryItem {
  txId: string;
  playerId: string;
  parcelId: string;
  state: RecoveryState;
  amountMicroAlgo: number;
  network: string;
  refundTxId: string | null;
  createdAt: number;
}

export class RefundAlreadyRecorded extends Error {}
export class ReviewNotOpen extends Error {}

const rowId = (txId: string) => `recovery:${txId}`;
const network = () => process.env.ALGORAND_NETWORK ?? "testnet";

const event = (name: string, state: RecoveryState, item: { txId: string; playerId: string; parcelId: string; amountMicroAlgo: number }, metadata?: object) => ({
  id: randomUUID(), event: name, status: state, txId: item.txId, playerId: item.playerId, itemType: "plot", itemId: item.parcelId,
  network: network(), amount: item.amountMicroAlgo, metadataJson: metadata ? JSON.stringify(metadata) : null, createdAt: Date.now(),
});

/**
 * Puts the payment under review and claims it in the same transaction, so it can never also buy something.
 * A repeat for the same buyer and plot changes nothing. False when the payment already belongs elsewhere.
 */
export async function openRefundReview(input: { txId: string; playerId: string; parcelId: string; amountMicroAlgo: number; reason: string }): Promise<boolean> {
  if (!db) return false;
  return db.transaction(async (tx) => {
    const claimed = await tx.insert(redeemedPayments)
      .values({ txId: input.txId, purpose: "refund_review", refId: input.parcelId, playerId: input.playerId, redeemedAt: Date.now() })
      .onConflictDoNothing()
      .returning({ txId: redeemedPayments.txId });
    if (!claimed.length) {
      const [used] = await tx.select().from(redeemedPayments).where(eq(redeemedPayments.txId, input.txId));
      return used?.purpose === "refund_review" && used.playerId === input.playerId && used.refId === input.parcelId;
    }
    const now = Date.now();
    await tx.insert(purchaseIntents).values({
      id: rowId(input.txId), playerId: input.playerId, kind: "plot", refId: input.parcelId, txId: input.txId,
      state: "recovery_required", amount: input.amountMicroAlgo, lastError: input.reason, createdAt: now, updatedAt: now,
    });
    await tx.insert(chainEvents).values(event("recovery_opened", "recovery_required", input, { reason: input.reason }));
    return true;
  });
}

/** One player's reviews, or all of them for the operator. */
export async function listRefundReviews(filter: { playerId?: string; txId?: string } = {}): Promise<RecoveryItem[]> {
  if (!db) return [];
  const rows = await db.select().from(purchaseIntents)
    .where(and(
      like(purchaseIntents.id, "recovery:%"),
      filter.playerId ? eq(purchaseIntents.playerId, filter.playerId) : undefined,
      filter.txId ? eq(purchaseIntents.id, rowId(filter.txId)) : undefined,
    ))
    .orderBy(desc(purchaseIntents.createdAt))
    .limit(200);
  if (!rows.length) return [];
  const refunds = await db.select().from(redeemedPayments)
    .where(and(eq(redeemedPayments.purpose, "refund_out"), inArray(redeemedPayments.refId, rows.map((r) => r.txId!))));
  return rows.map((r) => ({
    txId: r.txId!, playerId: r.playerId, parcelId: r.refId!, state: r.state as RecoveryState, amountMicroAlgo: r.amount ?? 0,
    network: network(), refundTxId: refunds.find((f) => f.refId === r.txId)?.txId ?? null, createdAt: r.createdAt,
  }));
}

/** Settles an open review exactly once. A refund transaction can settle only one payment. */
export async function settleRefundReview(item: RecoveryItem, resolution: "refunded" | "closed", refundTxId: string | null, note: string): Promise<void> {
  if (!db) throw new ReviewNotOpen();
  await db.transaction(async (tx) => {
    const settled = await tx.update(purchaseIntents)
      .set({ state: resolution, updatedAt: Date.now() })
      .where(and(eq(purchaseIntents.id, rowId(item.txId)), eq(purchaseIntents.state, "recovery_required")))
      .returning({ id: purchaseIntents.id });
    if (!settled.length) throw new ReviewNotOpen();
    if (refundTxId) {
      const recorded = await tx.insert(redeemedPayments)
        .values({ txId: refundTxId, purpose: "refund_out", refId: item.txId, playerId: item.playerId, redeemedAt: Date.now() })
        .onConflictDoNothing()
        .returning({ txId: redeemedPayments.txId });
      if (!recorded.length) throw new RefundAlreadyRecorded();
    }
    await tx.insert(chainEvents).values(event("recovery_resolved", resolution, item, { refundTxId, note }));
  });
}
