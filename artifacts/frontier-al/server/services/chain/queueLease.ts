/**
 * Database-backed row lease for the plot mint retry queue.
 *
 * A drain claims a row for a bounded time with a single conditional UPDATE, so exactly one
 * process can work a row at a time, whichever process it is. A lease that is never
 * released (a crash, a hung drain) expires on its own and the row becomes claimable again.
 */
import { and, eq, lte } from "drizzle-orm";
import type { db as DbInstance } from "../../db";
import { plotMintRetryQueue } from "../../db-schema";

type Db = NonNullable<typeof DbInstance>;

/** How long one drain may hold a row. Longer than every chain deadline combined. */
export const QUEUE_LEASE_MS = 10 * 60_000;

/** True when this caller now holds the lease. */
export async function claimQueueRow(
  database: Db,
  rowId: string,
  now: number,
  leaseMs: number = QUEUE_LEASE_MS,
): Promise<boolean> {
  const claimed = await database
    .update(plotMintRetryQueue)
    .set({ leaseUntil: now + leaseMs })
    .where(and(eq(plotMintRetryQueue.id, rowId), lte(plotMintRetryQueue.leaseUntil, now)))
    .returning({ id: plotMintRetryQueue.id });
  return claimed.length > 0;
}

export async function releaseQueueRow(database: Db, rowId: string): Promise<void> {
  await database.update(plotMintRetryQueue).set({ leaseUntil: 0 }).where(eq(plotMintRetryQueue.id, rowId));
}
