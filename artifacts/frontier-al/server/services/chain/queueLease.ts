/**
 * Database-backed row lease for the plot mint retry queue.
 *
 * A drain claims a row for a bounded time with a single conditional UPDATE, so exactly one
 * process can work a row at a time, whichever process it is. The claim also requires the row
 * to still be 'pending': a row that another worker already refunded, moved to review or
 * delivered cannot be claimed from a stale snapshot. A lease that is never released (a
 * crash, a hung drain) expires on its own and the row becomes claimable again.
 */
import { and, eq, lte } from "drizzle-orm";
import type { db as DbInstance } from "../../db";
import { plotMintRetryQueue } from "../../db-schema";

type Db = NonNullable<typeof DbInstance>;

/** How long one drain may hold a row. Longer than every chain deadline combined. */
export const QUEUE_LEASE_MS = 10 * 60_000;

/**
 * The lease expiry (the holder's token) when this caller now holds the lease on a pending
 * row, or null when it does not.
 */
export async function claimQueueRow(
  database: Db,
  rowId: string,
  now: number,
  leaseMs: number = QUEUE_LEASE_MS,
): Promise<number | null> {
  const leaseUntil = now + leaseMs;
  const claimed = await database
    .update(plotMintRetryQueue)
    .set({ leaseUntil })
    .where(
      and(
        eq(plotMintRetryQueue.id, rowId),
        eq(plotMintRetryQueue.status, "pending"),
        lte(plotMintRetryQueue.leaseUntil, now),
      ),
    )
    .returning({ id: plotMintRetryQueue.id });
  return claimed.length > 0 ? leaseUntil : null;
}

/** Release only the lease this caller holds: a late finisher cannot clear a newer holder's lease. */
export async function releaseQueueRow(database: Db, rowId: string, leaseUntil: number): Promise<void> {
  await database
    .update(plotMintRetryQueue)
    .set({ leaseUntil: 0 })
    .where(and(eq(plotMintRetryQueue.id, rowId), eq(plotMintRetryQueue.leaseUntil, leaseUntil)));
}
