/**
 * server/services/chain/transferQueue.ts
 *
 * Persistent retry queue for on-chain FRONTIER (ASCEND) ASA transfers.
 *
 * Design:
 *  - `enqueueAscendTransfer` inserts a row into `pending_frontier_transfers`.
 *  - `drainAscendTransfers` attempts pending rows and reconciles interrupted rows.
 *    The ASA ID is resolved lazily at drain time (fixes SEV2 #6 race condition).
 *    If the recipient is not opted-in, `last_error` is set to "not_opted_in"
 *    and the row stays `pending` for the next drain cycle.
 *  - `startAscendTransferWorker` schedules `drainAscendTransfers` on a
 *    fixed interval. `.unref()` ensures it does not keep the process alive.
 *
 * Constraints:
 *  - No Redis, no BullMQ — plain Postgres + setInterval.
 *  - Never import algosdk directly — use the chain service layer.
 */

import { randomUUID } from "crypto";
import { db } from "../../db";
import { isDbHalted } from "../../dbHaltMiddleware";
import { pendingAscendTransfers } from "../../db-schema";
import { and, eq, inArray } from "drizzle-orm";
import { getAscendAsaId, inspectAscendTransfer, isAddressOptedIn, transferAsa } from "./asa";

const MAX_ATTEMPTS = 20;
const PREPARATION_LEASE_MS = 60_000;
const ASCEND_MICRO_UNITS = 1_000_000;

function formatAscendAmount(amount: number): string {
  const microUnits = Math.floor(amount * ASCEND_MICRO_UNITS);
  const absoluteMicroUnits = Math.abs(microUnits);
  const wholeUnits = Math.floor(absoluteMicroUnits / ASCEND_MICRO_UNITS);
  const fractionalUnits = String(absoluteMicroUnits % ASCEND_MICRO_UNITS).padStart(6, "0");
  return `${microUnits < 0 ? "-" : ""}${wholeUnits}.${fractionalUnits}`;
}

// ── Public API ────────────────────────────────────────────────────────────────

export interface EnqueueParams {
  recipientAddress:  string;
  recipientPlayerId?: string;
  /** ASCEND tokens (not micro-units), up to six decimal places. */
  amount:            number;
  /** Descriptive tag, e.g. "welcome_bonus" | "claim_ascend" | "mining_yield" */
  reason:            string;
}

/**
 * Insert a pending FRONTIER transfer row.
 * The transfer is NOT sent immediately — `drainAscendTransfers` will pick it up.
 */
export async function enqueueAscendTransfer(params: EnqueueParams): Promise<void> {
  const now = Date.now();
  await db.insert(pendingAscendTransfers).values({
    id:                randomUUID(),
    recipientAddress:  params.recipientAddress,
    recipientPlayerId: params.recipientPlayerId ?? null,
    amount:            formatAscendAmount(params.amount),
    reason:            params.reason,
    status:            "pending",
    attempts:          0,
    lastError:         null,
    txId:              null,
    createdAt:         now,
    updatedAt:         now,
  });
  console.log(
    `[transferQueue] enqueued ${params.amount} ASCEND → ${params.recipientAddress} (${params.reason})`
  );
}

/**
 * Process pending rows and reconcile interrupted submissions in one pass.
 * Called by the background worker interval.
 *
 * Each row is attempted independently:
 *  - If the ASA ID is not yet available, the entire drain is skipped
 *    (all rows stay pending for the next cycle).
 *  - If the recipient is not opted-in, `last_error` is set and the row
 *    stays `pending` for a future retry.
 *  - On success, `status` is set to `sent` and `tx_id` is recorded.
 *  - Missing opt-in increments attempts up to MAX_ATTEMPTS but leaves the row
 *    pending so it can be sent if the recipient opts in later.
 *  - A successful conditional `pending` → `preparing` update claims each row.
 *    The signed transaction ID and validity rounds are persisted as `sending`
 *    before submission. Uncertain outcomes are checked against chain history
 *    before a retry is allowed.
 */
export async function drainAscendTransfers(): Promise<void> {
  // HALT_DB: also covers the one-off startup drain, which bypasses the interval guard.
  if (isDbHalted()) return;
  // Lazily resolve ASA ID at drain time — this is the SEV2 #6 fix.
  const asaId = getAscendAsaId();
  if (!asaId) {
    // ASA not yet bootstrapped; try again next cycle.
    return;
  }

  let rows: typeof pendingAscendTransfers.$inferSelect[];
  try {
    rows = await db
      .select()
      .from(pendingAscendTransfers)
      .where(inArray(pendingAscendTransfers.status, ["pending", "preparing", "sending"]));
  } catch (err) {
    console.error("[transferQueue] Failed to query pending transfers:", err);
    return;
  }

  if (rows.length === 0) return;
  console.log(`[transferQueue] draining ${rows.length} pending transfer(s)`);

  for (const row of rows) {
    const now      = Date.now();
    const attempts = Math.min(row.attempts + 1, MAX_ATTEMPTS);

    if (row.status === "preparing") {
      // The transfer service persists its transaction identity before submit.
      // A stale preparing row never reached that callback, so it is safe to
      // release. Keep a fresh claim for its active drain to avoid a race.
      if (now - row.updatedAt < PREPARATION_LEASE_MS) continue;
      try {
        await db
          .update(pendingAscendTransfers)
          .set({
            status: "pending",
            txId: null,
            firstValidRound: null,
            lastValidRound: null,
            lastError: "transfer_preparation_interrupted",
            updatedAt: now,
          })
          .where(and(
            eq(pendingAscendTransfers.id, row.id),
            eq(pendingAscendTransfers.status, "preparing"),
            eq(pendingAscendTransfers.updatedAt, row.updatedAt),
          ));
      } catch (err) {
        console.error(`[transferQueue] Could not release interrupted preparation ${row.id}:`, err);
      }
      continue;
    }

    if (row.status === "sending") {
      if (row.txId == null || row.firstValidRound == null || row.lastValidRound == null) {
        // Rows written by the earlier drain have no durable transaction
        // identity. Guessing could duplicate a transfer, so require manual review.
        console.warn(`[transferQueue] Transfer ${row.id} needs manual reconciliation: missing tx validity data`);
        continue;
      }

      try {
        const observation = await inspectAscendTransfer(
          row.txId,
          row.firstValidRound,
          row.lastValidRound,
        );

        if (observation === "confirmed") {
          await db
            .update(pendingAscendTransfers)
            .set({ status: "sent", lastError: null, updatedAt: Date.now() })
            .where(and(
              eq(pendingAscendTransfers.id, row.id),
              eq(pendingAscendTransfers.status, "sending"),
              eq(pendingAscendTransfers.txId, row.txId),
            ));
        } else if (observation === "expired") {
          await db
            .update(pendingAscendTransfers)
            .set({
              status: "pending",
              txId: null,
              firstValidRound: null,
              lastValidRound: null,
              lastError: "submitted_transaction_expired_unconfirmed",
              updatedAt: Date.now(),
            })
            .where(and(
              eq(pendingAscendTransfers.id, row.id),
              eq(pendingAscendTransfers.status, "sending"),
              eq(pendingAscendTransfers.txId, row.txId),
            ));
        }
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : String(err);
        console.error(`[transferQueue] Could not reconcile transfer ${row.id}:`, errMsg);
        await db
          .update(pendingAscendTransfers)
          .set({ lastError: `reconciliation: ${errMsg}`.slice(0, 500), updatedAt: Date.now() })
          .where(and(
            eq(pendingAscendTransfers.id, row.id),
            eq(pendingAscendTransfers.status, "sending"),
          ));
      }
      // Still-pending transactions remain sending. Expired ones are attempted
      // on the next drain, after their full signed window was checked.
      continue;
    }

    let submissionPersisted = false;
    try {
      // Check opt-in before claiming the row so it remains retryable later.
      const optedIn = await isAddressOptedIn(row.recipientAddress, asaId);
      if (!optedIn) {
        await db
          .update(pendingAscendTransfers)
          .set({
            attempts,
            lastError: "not_opted_in",
            updatedAt: now,
          })
          .where(and(
            eq(pendingAscendTransfers.id, row.id),
            eq(pendingAscendTransfers.status, "pending"),
          ));

        if (attempts >= MAX_ATTEMPTS) {
          console.warn(
            `[transferQueue] Transfer ${row.id} remains pending after ${attempts} ` +
            `not-opted-in checks (${row.reason} → ${row.recipientAddress})`
          );
        }
        continue;
      }

      // Atomically claim this row before calling the chain. A concurrent drain
      // that selected the same pending row will get zero updated rows here.
      const claim = await db
        .update(pendingAscendTransfers)
        .set({ status: "preparing", attempts, lastError: null, updatedAt: now })
        .where(and(
          eq(pendingAscendTransfers.id, row.id),
          eq(pendingAscendTransfers.status, "pending"),
        ));
      if (!claim.rowCount) continue;

      // Attempt the on-chain transfer.
      const amount = Number(row.amount);
      const txId = await transferAsa(row.recipientAddress, amount, {
        assetId: asaId,
        note:    JSON.stringify({
          game: "FRONTIER", v: 1, type: row.reason,
          amt: amount, to: row.recipientAddress, ts: now,
          queueId: row.id,
        }),
        onSubmitted: async (submission) => {
          const prepared = await db
            .update(pendingAscendTransfers)
            .set({
              status: "sending",
              txId: submission.txId,
              firstValidRound: submission.firstValidRound,
              lastValidRound: submission.lastValidRound,
              updatedAt: Date.now(),
            })
            .where(and(
              eq(pendingAscendTransfers.id, row.id),
              eq(pendingAscendTransfers.status, "preparing"),
            ));
          if (!prepared.rowCount) {
            throw new Error("Could not persist ASCEND transaction identity before submission");
          }
          submissionPersisted = true;
        },
      });
      if (!submissionPersisted) {
        throw new Error("transferAsa returned without persisting transaction identity before submission");
      }

      const sent = await db
        .update(pendingAscendTransfers)
        .set({ status: "sent", txId, attempts, lastError: null, updatedAt: now })
        .where(and(
          eq(pendingAscendTransfers.id, row.id),
          eq(pendingAscendTransfers.status, "sending"),
          eq(pendingAscendTransfers.txId, txId),
        ));
      if (!sent.rowCount) throw new Error("Transfer confirmed but queue row lost its sending claim");

      console.log(
        `[transferQueue] sent ${row.amount} ASCEND → ${row.recipientAddress} ` +
        `(${row.reason}) txId=${txId}`
      );
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      console.error(
        `[transferQueue] Transfer ${row.id} attempt ${attempts} failed ` +
        `(${row.reason} → ${row.recipientAddress}):`,
        errMsg
      );

      if (submissionPersisted) {
        // The chain may have accepted this transaction. Retain its identity and
        // validity window so the next drain can reconcile before any retry.
        await db
          .update(pendingAscendTransfers)
          .set({ lastError: errMsg.slice(0, 500), updatedAt: Date.now() })
          .where(and(
            eq(pendingAscendTransfers.id, row.id),
            eq(pendingAscendTransfers.status, "sending"),
          ));
      } else {
        // transferAsa invokes onSubmitted before sendRawTransaction. Without a
        // committed identity, no chain submit began and this claim can retry.
        await db
          .update(pendingAscendTransfers)
          .set({ status: "pending", lastError: errMsg.slice(0, 500), updatedAt: Date.now() })
          .where(and(
            eq(pendingAscendTransfers.id, row.id),
            eq(pendingAscendTransfers.status, "preparing"),
          ));
      }
    }
  }
}

/**
 * Start the background worker.
 * @param intervalMs  Poll interval in ms (default 30 s).
 * @returns The interval handle (already `.unref()`-ed).
 */
export function startAscendTransferWorker(intervalMs = 30_000): ReturnType<typeof setInterval> {
  console.log(`[transferQueue] worker started (interval=${intervalMs}ms)`);
  // Run one immediate drain so any queued transfers from startup are sent quickly.
  drainAscendTransfers().catch((err) =>
    console.error("[transferQueue] Initial drain failed:", err)
  );

  const handle = setInterval(() => {
    if (isDbHalted()) return;
    drainAscendTransfers().catch((err) =>
      console.error("[transferQueue] Drain failed:", err)
    );
  }, intervalMs);

  handle.unref();
  return handle;
}
