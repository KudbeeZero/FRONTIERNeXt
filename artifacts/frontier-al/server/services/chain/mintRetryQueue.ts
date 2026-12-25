/**
 * server/services/chain/mintRetryQueue.ts
 *
 * Persistent retry queue for Plot NFT mints that fail AFTER the buyer's ALGO
 * payment has already been claimed (redeemed_payments) and land ownership
 * committed. Without this queue a failed mint left the buyer with land, no
 * NFT, no refund, and no automated recovery.
 *
 * Design:
 *  - `enqueuePlotMintRetry` inserts a row into `plot_mint_retry_queue`.
 *  - `drainPlotMintRetries` picks all `pending` rows and attempts each.
 *    If the mint succeeds, attempts delivery; if delivery succeeds or the
 *    buyer hasn't opted in yet, marks `delivered` or leaves `pending` for
 *    the next cycle. After MAX_ATTEMPTS mint failures, escalates to
 *    `refund_needed` and calls `refundAlgoPayment`.
 *  - `startPlotMintRetryWorker` schedules `drainPlotMintRetries` on a
 *    fixed interval. `.unref()` ensures it does not keep the process alive.
 *
 * Constraints:
 *  - No Redis, no BullMQ — plain Postgres + setInterval.
 *  - Never import algosdk directly — use the chain service layer.
 */

import { randomUUID } from "crypto";
import { db } from "../../db";
import { isDbHalted } from "../../dbHaltMiddleware";
import { plotMintRetryQueue, plotNfts, mintIdempotency } from "../../db-schema";
import { eq, and, inArray } from "drizzle-orm";
import { mintLandNft, reconcilePlotAsset } from "./land";
import { attemptDelivery } from "./land";
import { refundAlgoPayment } from "./refund";
import { ChainUnverifiedError } from "./chainErrors";
import { withChainDeadline } from "./chainDeadline";
import { determineRefundAmount } from "./refundAmount";
import { verifyAlgoPayment } from "./commander";
import { claimQueueRow, releaseQueueRow } from "./queueLease";
import { raiseOpsAlert } from "./opsAlerts";

const MAX_ATTEMPTS = 5;
/** A row whose chain check failed waits this long before it is tried again. */
const INFRA_BACKOFF_MS = 5 * 60_000;
/** A row held for infrastructure longer than this goes to manual review with an alert. */
const INFRA_ESCALATE_AFTER_MS = 24 * 60 * 60_000;

// ── Public API ────────────────────────────────────────────────────────────────

export interface EnqueuePlotMintRetryParams {
  plotId: number;
  playerId: string;
  buyerAddress: string;
  algoPaymentTxId?: string;
  amountMicroAlgos?: number;
}

/**
 * Insert a pending plot mint retry row.
 * If a row already exists for this plot_id, update it to pending with reset attempts.
 * The mint is NOT attempted immediately — `drainPlotMintRetries` will pick it up.
 */
export async function enqueuePlotMintRetry(params: EnqueuePlotMintRetryParams): Promise<void> {
  const now = Date.now();

  // Check if a row already exists for this plot_id (handles duplicate enqueues)
  const [existing] = await db
    .select()
    .from(plotMintRetryQueue)
    .where(eq(plotMintRetryQueue.plotId, params.plotId))
    .limit(1);

  if (existing) {
    // A row that has reached a refund or a manual decision is never reset: that would
    // let a refund that may already be sent run again (second review, finding 8).
    const terminal = ["delivered", "refund_needed", "refunding", "refunded", "refund_failed", "manual_review"];
    if (terminal.includes(existing.status)) {
      console.warn(`[mintRetryQueue] plotId=${params.plotId} has a ${existing.status} row; not re-enqueued`);
      return;
    }
    // Update existing row to pending with reset attempts
    await db
      .update(plotMintRetryQueue)
      .set({
        status: "pending",
        attempts: 0,
        lastError: null,
        updatedAt: now,
      })
      .where(eq(plotMintRetryQueue.id, existing.id));
    console.log(
      `[mintRetryQueue] re-enqueued plotId=${params.plotId} buyer=${params.buyerAddress} (existing row reset)`
    );
  } else {
    // Insert new row
    await db.insert(plotMintRetryQueue).values({
      id: randomUUID(),
      plotId: params.plotId,
      playerId: params.playerId,
      buyerAddress: params.buyerAddress,
      algoPaymentTxId: params.algoPaymentTxId ?? null,
      amountMicroAlgos: params.amountMicroAlgos ?? null,
      status: "pending",
      attempts: 0,
      lastError: null,
      refundTxId: null,
      createdAt: now,
      updatedAt: now,
      incidentAt: now, // the original incident time; a re-enqueue never changes it
    });
    console.log(
      `[mintRetryQueue] enqueued plotId=${params.plotId} buyer=${params.buyerAddress}`
    );
  }
}

/**
 * Drain all `pending` rows in one pass.
 * Called by the background worker interval.
 *
 * Each row is attempted independently:
 *  - If the mint succeeds, attempts delivery.
 *  - If delivery succeeds, marks `delivered`.
 *  - If delivery fails with `not_opted_in`, leaves `pending` for retry.
 *  - If delivery fails with `transfer_failed`, leaves `pending` for retry.
 *  - After MAX_ATTEMPTS mint failures, escalates to `refund_needed` and
 *    calls `refundAlgoPayment`.
 */
let drainInFlight = false;
let drainStartedAt = 0;
let drainRun = 0;
/** A drain running longer than this is treated as hung (every chain call has its own deadline). */
const DRAIN_STALE_MS = 10 * 60_000;
/** Delivery involves a transfer and a confirmation wait. */
const DELIVERY_TIMEOUT_MS = 120_000;
/** A refund is a submit plus a four-round confirmation wait. */
const REFUND_TIMEOUT_MS = 120_000;

const deliver = (assetId: number, toAddress: string, plotId: number) =>
  withChainDeadline("plot NFT delivery", () => attemptDelivery(assetId, toAddress, plotId), DELIVERY_TIMEOUT_MS);

/** Test hook: clear the in-process drain state. */
export function __resetDrainStateForTests(): void {
  drainInFlight = false;
  drainStartedAt = 0;
  drainRun = 0;
}

/**
 * One drain at a time in this process, and recovery from a hung one. The interval
 * can fire while a slow drain is still running; overlapping drains would process
 * the same rows twice. A drain that has run past DRAIN_STALE_MS is treated as hung:
 * an operator alert is raised and a new drain starts. That is safe because a refund
 * can only be claimed once in the database (see handleRefund). Cross-instance
 * coordination of mints is a separate, durable change.
 */
export async function drainPlotMintRetries(): Promise<void> {
  if (drainInFlight) {
    if (Date.now() - drainStartedAt < DRAIN_STALE_MS) {
      console.warn("[mintRetryQueue] previous drain still running; skipping this tick");
      return;
    }
    console.error("[ALERT] mintRetryQueue previous drain appears hung for over 10 minutes; starting a new drain");
    await raiseOpsAlert({ kind: "drain_hung", subject: "drain", message: "a retry drain ran past ten minutes and was superseded" });
  }
  drainInFlight = true;
  drainStartedAt = Date.now();
  const run = ++drainRun;
  try {
    await drainOnce();
  } finally {
    // A stale drain that finishes late must not clear the newer drain's flag.
    if (run === drainRun) drainInFlight = false;
  }
}

async function drainOnce(): Promise<void> {
  let rows: typeof plotMintRetryQueue.$inferSelect[];
  try {
    rows = await db
      .select()
      .from(plotMintRetryQueue)
      .where(eq(plotMintRetryQueue.status, "pending"));
  } catch (err) {
    console.error("[mintRetryQueue] Failed to query pending retries:", err);
    return;
  }

  if (rows.length === 0) return;
  console.log(`[mintRetryQueue] draining ${rows.length} pending retry(ies)`);

  for (const row of rows) {
    const now = Date.now();
    // A chain outage is not a failed mint: wait out the backoff, and do not count it.
    if (row.lastError?.startsWith("infra:") && now - row.updatedAt < INFRA_BACKOFF_MS) continue;
    // Claim the row in the database. One conditional update decides which process works it,
    // so a second instance or a resumed stale drain cannot work the same row at the same time.
    // The lease expires by itself if this process dies.
    const lease = await claimQueueRow(db, row.id, now);
    if (!lease) {
      console.warn(`[mintRetryQueue] plotId=${row.plotId} is leased by another worker, or no longer pending; skipping`);
      continue;
    }
    try {
      await processRow(row, now);
    } finally {
      await releaseQueueRow(db, row.id, lease).catch(() => undefined);
    }
  }
}

async function processRow(row: typeof plotMintRetryQueue.$inferSelect, now: number): Promise<void> {
    const attempts = row.attempts + 1;
    // Set once the ASA exists. A failure after that point must never count toward a refund.
    let mintSucceeded = false;

    try {
      // Check if already minted (idempotency or plot_nfts)
      const [existingIdempotency] = await db
        .select()
        .from(mintIdempotency)
        .where(eq(mintIdempotency.key, `mint:${row.playerId}:${row.plotId}`))
        .limit(1);

      if (existingIdempotency?.status === "confirmed" && existingIdempotency.assetId) {
        // The ASA exists: any failure from here is held, never refunded (third review, finding 2).
        mintSucceeded = true;
        // Already minted — attempt delivery
        const assetId = Number(existingIdempotency.assetId);
        const delivery = await deliver(assetId, row.buyerAddress, row.plotId);
        if (delivery.delivered) {
          await db
            .update(plotMintRetryQueue)
            .set({ status: "delivered", attempts, lastError: null, updatedAt: now })
            .where(eq(plotMintRetryQueue.id, row.id));
          await db
            .update(plotNfts)
            .set({ mintedToAddress: row.buyerAddress })
            .where(eq(plotNfts.plotId, row.plotId));
          console.log(`[mintRetryQueue] plotId=${row.plotId} delivered (idempotency hit)`);
          return;
        } else if (delivery.reason === "not_opted_in") {
          await db
            .update(plotMintRetryQueue)
            .set({ attempts, lastError: "not_opted_in", updatedAt: now })
            .where(eq(plotMintRetryQueue.id, row.id));
          return;
        } else {
          await recordDeliveryFailure(row, attempts, now);
          return;
        }
      }

      // Check plot_nfts directly
      const [existingPlotNft] = await db
        .select()
        .from(plotNfts)
        .where(eq(plotNfts.plotId, row.plotId))
        .limit(1);

      if (existingPlotNft?.assetId) {
        mintSucceeded = true; // the ASA exists (third review, finding 2)
        // Already minted — attempt delivery
        const assetId = Number(existingPlotNft.assetId);
        const delivery = await deliver(assetId, row.buyerAddress, row.plotId);
        if (delivery.delivered) {
          await db
            .update(plotMintRetryQueue)
            .set({ status: "delivered", attempts, lastError: null, updatedAt: now })
            .where(eq(plotMintRetryQueue.id, row.id));
          await db
            .update(plotNfts)
            .set({ mintedToAddress: row.buyerAddress })
            .where(eq(plotNfts.plotId, row.plotId));
          console.log(`[mintRetryQueue] plotId=${row.plotId} delivered (plot_nfts hit)`);
          return;
        } else if (delivery.reason === "not_opted_in") {
          await db
            .update(plotMintRetryQueue)
            .set({ attempts, lastError: "not_opted_in", updatedAt: now })
            .where(eq(plotMintRetryQueue.id, row.id));
          return;
        } else {
          await recordDeliveryFailure(row, attempts, now);
          return;
        }
      }

      // Attempt the mint
      const rawBase =
        process.env.PUBLIC_BASE_URL ||
        (process.env.REPLIT_DOMAINS ? `https://${process.env.REPLIT_DOMAINS.split(",")[0]}` : "");
      const PUBLIC_BASE_URL = rawBase.replace(/\/+$/, "");

      if (!PUBLIC_BASE_URL) {
        // A server configuration error: no mint was attempted, so nothing is refunded.
        await holdForInfrastructure(row, now, "PUBLIC_BASE_URL not set");
        return;
      }

      const result = await mintLandNft({
        plotId: row.plotId,
        receiverAddress: row.buyerAddress,
        metadataBaseUrl: PUBLIC_BASE_URL,
      });

      mintSucceeded = true;

      // Persist to plot_nfts (upsert)
      await db
        .insert(plotNfts)
        .values({
          plotId: row.plotId,
          assetId: result.assetId,
          mintedToAddress: result.mintedToAddress,
          mintedAt: Date.now(),
        })
        .onConflictDoUpdate({
          target: plotNfts.plotId,
          set: { assetId: result.assetId, mintedToAddress: result.mintedToAddress, mintedAt: Date.now() },
        });

      // Mark idempotency confirmed
      const idempotencyKey = `mint:${row.playerId}:${row.plotId}`;
      await db
        .insert(mintIdempotency)
        .values({
          key: idempotencyKey,
          status: "confirmed",
          assetId: result.assetId,
          txId: result.createTxId,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        })
        .onConflictDoUpdate({
          target: mintIdempotency.key,
          set: { status: "confirmed", assetId: result.assetId, txId: result.createTxId, updatedAt: Date.now() },
        });

      console.log(`[mintRetryQueue] plotId=${row.plotId} minted assetId=${result.assetId}`);

      // Attempt delivery
      const delivery = await deliver(result.assetId, row.buyerAddress, row.plotId);
      if (delivery.delivered) {
        await db
          .update(plotMintRetryQueue)
          .set({ status: "delivered", attempts, lastError: null, updatedAt: now })
          .where(eq(plotMintRetryQueue.id, row.id));
        await db
          .update(plotNfts)
          .set({ mintedToAddress: row.buyerAddress })
          .where(eq(plotNfts.plotId, row.plotId));
        console.log(`[mintRetryQueue] plotId=${row.plotId} delivered`);
      } else if (delivery.reason === "not_opted_in") {
        await db
          .update(plotMintRetryQueue)
          .set({ attempts, lastError: "not_opted_in", updatedAt: now })
          .where(eq(plotMintRetryQueue.id, row.id));
        console.log(`[mintRetryQueue] plotId=${row.plotId} awaiting opt-in`);
      } else {
        await recordDeliveryFailure(row, attempts, now);
      }
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      console.error(
        `[mintRetryQueue] Retry ${row.id} attempt ${attempts} failed (plotId=${row.plotId}):`,
        errMsg
      );

      if (err instanceof ChainUnverifiedError || mintSucceeded) {
        // The outcome is unknown, or the ASA exists and only our bookkeeping failed.
        // Never counted, never refunded.
        await holdForInfrastructure(row, now, errMsg);
        return;
      }

      if (attempts >= MAX_ATTEMPTS) {
        await escalate(row, attempts, now, errMsg);
      } else {
        await db
          .update(plotMintRetryQueue)
          .set({ attempts, lastError: errMsg.slice(0, 500), updatedAt: now })
          .where(eq(plotMintRetryQueue.id, row.id));
      }
    }
}

/**
 * Automatic refunds are opt-in (AUTO_PLOT_REFUND=true). The owner's policy requires a confirmed
 * refund to also release the territory from the buyer; until that exists a refund would leave the
 * buyer with both the money and the land, so none is sent automatically.
 */
function isAutoRefundEnabled(): boolean {
  return process.env.AUTO_PLOT_REFUND === "true";
}

/** A refund claimed but not finished for this long needs a person. */
const STUCK_REFUND_AFTER_MS = 15 * 60_000;

/**
 * Raise a persistent alert for any refund left in refund_needed or refunding. Those states are
 * never picked up automatically (a crash may have sent the money), so without this they would
 * sit silently.
 */
export async function sweepStuckRefunds(): Promise<void> {
  let rows: { plotId: number; status: string; updatedAt: number }[];
  try {
    rows = await db
      .select()
      .from(plotMintRetryQueue)
      .where(inArray(plotMintRetryQueue.status, ["refund_needed", "refunding"]));
  } catch (error) {
    console.error("[mintRetryQueue] could not sweep stuck refunds:", error instanceof Error ? error.message : error);
    return;
  }
  if (!Array.isArray(rows)) return;
  const now = Date.now();
  for (const r of rows) {
    if (now - r.updatedAt <= STUCK_REFUND_AFTER_MS) continue;
    const message = `refund is ${r.status} and has not finished; the money may have been sent. Check the chain, then settle it by hand`;
    console.error(`[ALERT] mintRetryQueue plotId=${r.plotId} ${message}`);
    await raiseOpsAlert({ kind: "refund_stuck", subject: `plot-${r.plotId}`, message });
  }
}

/** Deliveries that fail this many times in a row raise a persistent alert. */
const DELIVERY_ALERT_AFTER_ATTEMPTS = 20;

/**
 * A delivery that fails is recorded, logged with its count, and, once it keeps failing,
 * raised as a persistent alert. After a day it goes to manual review instead of looping silently.
 */
async function recordDeliveryFailure(
  row: typeof plotMintRetryQueue.$inferSelect,
  attempts: number,
  now: number,
): Promise<void> {
  console.warn(`[mintRetryQueue] delivery failed plotId=${row.plotId} attempts=${attempts}`);
  const stuck = now - (row.incidentAt || row.createdAt) > INFRA_ESCALATE_AFTER_MS;
  await db
    .update(plotMintRetryQueue)
    .set({ attempts, lastError: "transfer_failed", updatedAt: now, ...(stuck ? { status: "manual_review" } : {}) })
    .where(eq(plotMintRetryQueue.id, row.id));
  if (attempts >= DELIVERY_ALERT_AFTER_ATTEMPTS) {
    console.error(`[ALERT] mintRetryQueue plotId=${row.plotId} delivery has failed ${attempts} times`);
    await raiseOpsAlert({ kind: "delivery_failing", subject: `plot-${row.plotId}`, message: `delivery failed ${attempts} times` });
  }
}

/**
 * The outcome is unknown or the infrastructure is down. Never counted, never
 * refunded. A row held longer than a day needs a person: it goes to manual review.
 */
async function holdForInfrastructure(
  row: typeof plotMintRetryQueue.$inferSelect,
  now: number,
  errMsg: string,
): Promise<void> {
  // Measured from the original incident. A re-enqueue never resets it, so review cannot be postponed.
  const stuck = now - (row.incidentAt || row.createdAt) > INFRA_ESCALATE_AFTER_MS;
  await db
    .update(plotMintRetryQueue)
    .set({
      lastError: `infra:${errMsg}`.slice(0, 500),
      updatedAt: now,
      ...(stuck ? { status: "manual_review" } : {}),
    })
    .where(eq(plotMintRetryQueue.id, row.id));
  if (stuck) {
    console.error(
      `[ALERT] mintRetryQueue plotId=${row.plotId} unresolved for over 24 hours (${errMsg}); needs manual review, no automatic refund`
    );
    await raiseOpsAlert({ kind: "manual_review", subject: `plot-${row.plotId}`, message: `unresolved over 24 hours: ${errMsg}` });
  } else {
    console.warn(`[mintRetryQueue] plotId=${row.plotId} outcome unknown; held, retried after backoff (not counted, not refunded)`);
  }
}

/**
 * Retry budget spent. Decide from the chain, never from the database alone:
 *  - the ASA exists  -> record it and deliver it (the buyer gets the plot; no refund)
 *  - the chain is unverifiable -> do not refund; wait and try again later
 *  - the chain holds no ASA -> the mint did not happen; refund (see handleRefund)
 */
async function escalate(
  row: typeof plotMintRetryQueue.$inferSelect,
  attempts: number,
  now: number,
  errMsg: string,
): Promise<void> {
  const check = await reconcilePlotAsset(row.plotId).catch(
    (err): { kind: "unverified"; reason: string } => ({
      kind: "unverified",
      reason: err instanceof Error ? err.message : String(err),
    }),
  );

  if (check.kind === "exists") {
    // The ASA is on chain. What happens next depends on who actually holds it, read from the
    // chain. An asset someone else holds is never touched, and no holder is ever assumed.
    if (!check.holder) {
      await holdForInfrastructure(row, now, `ASA ${check.assetId} exists but its holder cannot be verified`);
      return;
    }
    if (check.holder !== row.buyerAddress && !check.custody) {
      await sendToManualReview(row, `ASA ${check.assetId} is held by another address (${check.holder}); not delivered, not refunded`);
      return;
    }
    await db
      .insert(plotNfts)
      .values({ plotId: row.plotId, assetId: check.assetId, mintedToAddress: check.holder, mintedAt: now })
      .onConflictDoUpdate({
        target: plotNfts.plotId,
        set: { assetId: check.assetId, mintedToAddress: check.holder, mintedAt: now },
      });
    if (check.holder === row.buyerAddress) {
      // The buyer already holds it: the purchase is complete. Nothing to deliver, nothing to refund.
      await db
        .update(plotMintRetryQueue)
        .set({ status: "delivered", lastError: null, updatedAt: now })
        .where(eq(plotMintRetryQueue.id, row.id));
      console.warn(`[mintRetryQueue] plotId=${row.plotId} ASA ${check.assetId} is already held by the buyer; marked delivered`);
      return;
    }
    await db
      .update(plotMintRetryQueue)
      .set({
        status: "pending",
        attempts: 0,
        lastError: "recovered: ASA in admin custody; awaiting delivery",
        updatedAt: now,
      })
      .where(eq(plotMintRetryQueue.id, row.id));
    console.warn(`[mintRetryQueue] plotId=${row.plotId} ASA ${check.assetId} already on chain in custody; recovered, not refunded`);
    return;
  }

  if (check.kind === "unverified") {
    // Never a refund. Held, retried after the backoff, and escalated to a person after a day.
    await holdForInfrastructure(row, now, `chain unverified at escalation: ${check.reason}`);
    return;
  }

  // The chain holds no ASA for this plot: the mint did not happen. The refund is the amount
  // the chain confirms the buyer paid, never a price table and never an unconfirmed stored value.
  const decision = await determineRefundAmount(row, (params) =>
    withChainDeadline("payment verification", () => verifyAlgoPayment(params)),
  );
  if (decision.kind === "hold") {
    await holdForInfrastructure(row, now, decision.reason);
    return;
  }
  if (decision.kind === "review") {
    await sendToManualReview(row, decision.reason);
    return;
  }
  if (!isAutoRefundEnabled()) {
    // The owner's policy: a confirmed refund must also release the territory from the buyer.
    // Until that release exists, nothing is refunded automatically; the verified amount is
    // recorded so an operator can settle the purchase deliberately.
    await sendToManualReview(
      row,
      `the chain holds no ASA and the buyer paid ${decision.microAlgos} microAlgos, but automatic refunds are off until the territory release is implemented; refund by hand and release the territory`,
      { amountMicroAlgos: decision.microAlgos },
    );
    return;
  }

  // Move to refund_needed only if the row is still pending: a stale snapshot cannot overwrite a
  // row another worker already refunded or sent to review.
  const moved = await db
    .update(plotMintRetryQueue)
    .set({
      status: "refund_needed",
      attempts,
      amountMicroAlgos: decision.microAlgos,
      lastError: errMsg.slice(0, 500),
      updatedAt: now,
    })
    .where(and(eq(plotMintRetryQueue.id, row.id), eq(plotMintRetryQueue.status, "pending")))
    .returning({ id: plotMintRetryQueue.id });
  if (moved.length === 0) {
    console.warn(`[mintRetryQueue] plotId=${row.plotId} is no longer pending; escalation skipped`);
    return;
  }
  await handleRefund({ ...row, status: "refund_needed", amountMicroAlgos: decision.microAlgos });
}

/** A person must decide. Nothing is refunded automatically, and the alert says why. */
async function sendToManualReview(
  row: typeof plotMintRetryQueue.$inferSelect,
  reason: string,
  extra: { amountMicroAlgos?: number } = {},
): Promise<void> {
  await db
    .update(plotMintRetryQueue)
    .set({ status: "manual_review", lastError: reason.slice(0, 500), updatedAt: Date.now(), ...extra })
    .where(eq(plotMintRetryQueue.id, row.id));
  console.error(
    `[ALERT] mintRetryQueue plotId=${row.plotId} needs manual review: ${reason}; no automatic refund`
  );
  await raiseOpsAlert({ kind: "manual_review", subject: `plot-${row.plotId}`, message: reason });
}

async function handleRefund(row: typeof plotMintRetryQueue.$inferSelect): Promise<void> {
  // Never refund twice.
  if (row.refundTxId) {
    console.warn(`[mintRetryQueue] plotId=${row.plotId} already refunded (${row.refundTxId}); no second refund`);
    return;
  }

  if (!row.algoPaymentTxId || !row.amountMicroAlgos) {
    // Nothing automatic can be done without the payment record. Make it visible.
    await sendToManualReview(row, "missing payment record");
    return;
  }

  // Claim the refund in the database before sending. Only one process can move the row from
  // refund_needed to refunding, so a stale, parallel or second-instance drain cannot send
  // a second refund. If the process dies after sending, the row stays 'refunding' and is
  // never picked up automatically: an operator decides.
  const claimed = await db
    .update(plotMintRetryQueue)
    .set({ status: "refunding", updatedAt: Date.now() })
    .where(and(eq(plotMintRetryQueue.id, row.id), eq(plotMintRetryQueue.status, "refund_needed")))
    .returning({ id: plotMintRetryQueue.id });
  if (claimed.length === 0) {
    console.warn(`[mintRetryQueue] plotId=${row.plotId} refund already claimed elsewhere; not sending`);
    return;
  }

  try {
    const refundTxId = await withChainDeadline(
      "refund submit and confirmation",
      () =>
        refundAlgoPayment({
          toAddress: row.buyerAddress,
          amountMicroAlgos: row.amountMicroAlgos as number,
          note: `FRONTIER plot mint refund plotId=${row.plotId}`,
        }),
      REFUND_TIMEOUT_MS,
    );

    await db
      .update(plotMintRetryQueue)
      .set({ status: "refunded", refundTxId, updatedAt: Date.now() })
      .where(eq(plotMintRetryQueue.id, row.id));

    console.log(
      `[mintRetryQueue] plotId=${row.plotId} refunded ${row.amountMicroAlgos} microAlgos to ${row.buyerAddress} txId=${refundTxId}`
    );
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    // The send may have gone out before the error: verify the payment on chain before any manual retry.
    console.error(
      `[ALERT] mintRetryQueue refund failed for plotId=${row.plotId}; the refund may have been sent. Check the chain before any manual retry:`,
      errMsg,
    );
    await raiseOpsAlert({ kind: "refund_failed", subject: `plot-${row.plotId}`, message: `the refund may have been sent; check the chain before any retry: ${errMsg}` });
    await db
      .update(plotMintRetryQueue)
      .set({ status: "refund_failed", lastError: errMsg.slice(0, 500), updatedAt: Date.now() })
      .where(eq(plotMintRetryQueue.id, row.id));
  }
}

/**
 * Start the background worker.
 * @param intervalMs  Poll interval in ms (default 60 s).
 * @returns The interval handle (already `.unref()`-ed).
 */
export function startPlotMintRetryWorker(intervalMs = 60_000): ReturnType<typeof setInterval> {
  console.log(`[mintRetryQueue] worker started (interval=${intervalMs}ms)`);
  // Run one immediate drain so any queued retries from startup are processed quickly.
  drainPlotMintRetries().catch((err) =>
    console.error("[mintRetryQueue] Initial drain failed:", err)
  );

  const handle = setInterval(() => {
    if (isDbHalted()) return;
    drainPlotMintRetries()
      .then(() => sweepStuckRefunds())
      .catch((err) => console.error("[mintRetryQueue] Drain failed:", err));
  }, intervalMs);

  handle.unref();
  return handle;
}