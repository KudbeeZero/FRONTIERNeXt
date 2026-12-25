/**
 * server/util/debuffCleanup.ts
 *
 * Single bounded UPDATE that clears BOTH expired EMP and expired sabotage
 * debuffs in one pass. Previously this ran as two unconditional
 * `UPDATE parcels ... WHERE ... < now` statements every 5 seconds (17,280
 * scans/day even with no debuffs active). It is now moved to its own
 * configurable cadence (DEBUFF_CLEANUP_INTERVAL_MS, default 60s) and the
 * two statements are combined into one UPDATE with conditional field
 * clearing, so a parcel that has only an expired EMP does NOT lose its
 * active sabotage timer (and vice versa).
 *
 * The WHERE clause covers EITHER expired debuff; the SET uses CASE so each
 * field is only mutated when its own debuff is the expired one.
 */
import { and, eq, isNotNull, lt, sql } from "drizzle-orm";
import type { drizzle } from "drizzle-orm/node-postgres";
import { parcels as parcelsTable, territoryBases } from "../db-schema";
import { lockSite } from "../territory/rateChange";

/**
 * The combined WHERE for the debuff cleanup UPDATE. Exported so it can be
 * unit-tested structurally without a live database.
 */
export function buildDebuffCleanupWhere(now = Date.now()) {
  return sql`(
    ${parcelsTable.empDebuffUntil} IS NOT NULL
    AND ${parcelsTable.empDebuffUntil} < ${now}
  ) OR (
    ${parcelsTable.sabotageDebuffUntil} IS NOT NULL
    AND ${parcelsTable.sabotageDebuffUntil} < ${now}
  )`;
}

/**
 * The combined SET clause for the debuff cleanup UPDATE. Each field uses a
 * CASE that only mutates it when its own debuff is the expired one.
 */
export function buildDebuffCleanupSet(now = Date.now()) {
  return {
    defenseLevel: sql`CASE
      WHEN ${parcelsTable.empDebuffUntil} IS NOT NULL
       AND ${parcelsTable.empDebuffUntil} < ${now}
      THEN LEAST(${parcelsTable.defenseLevel} + 2, 10)
      ELSE ${parcelsTable.defenseLevel}
    END`,
    empDebuffUntil: sql`CASE
      WHEN ${parcelsTable.empDebuffUntil} IS NOT NULL
       AND ${parcelsTable.empDebuffUntil} < ${now}
      THEN NULL
      ELSE ${parcelsTable.empDebuffUntil}
    END`,
    yieldMultiplier: sql`CASE
      WHEN ${parcelsTable.sabotageDebuffUntil} IS NOT NULL
       AND ${parcelsTable.sabotageDebuffUntil} < ${now}
      THEN LEAST(${parcelsTable.yieldMultiplier} * 2, 2.0)
      ELSE ${parcelsTable.yieldMultiplier}
    END`,
    sabotageDebuffUntil: sql`CASE
      WHEN ${parcelsTable.sabotageDebuffUntil} IS NOT NULL
       AND ${parcelsTable.sabotageDebuffUntil} < ${now}
      THEN NULL
      ELSE ${parcelsTable.sabotageDebuffUntil}
    END`,
  } as const;
}

/**
 * Clear every debuff that has expired. The end of a sabotage doubles the yield again, so a plot with a base is settled
 * first, in a transaction of its own (rateChange.ts); everything else takes the single bounded UPDATE.
 */
export async function runDebuffCleanup(db: ReturnType<typeof drizzle>): Promise<void> {
  const now = Date.now(); // one instant for both steps, so no plot falls between them
  const withBase = await db
    .select({ id: parcelsTable.id })
    .from(parcelsTable)
    .innerJoin(territoryBases, eq(territoryBases.parcelId, parcelsTable.id))
    .where(and(isNotNull(parcelsTable.sabotageDebuffUntil), lt(parcelsTable.sabotageDebuffUntil, now)));
  for (const { id } of withBase) {
    await db.transaction(async (tx) => {
      const site = await lockSite(tx, id);
      const due = and(eq(parcelsTable.id, id), buildDebuffCleanupWhere(now));
      const [still] = await tx.select({ id: parcelsTable.id }).from(parcelsTable).where(due);
      if (!still) return; // another server ended it, or a new sabotage extended it
      await site.settle(now);
      await tx.update(parcelsTable).set(buildDebuffCleanupSet(now)).where(due);
    });
  }
  await db.update(parcelsTable).set(buildDebuffCleanupSet(now)).where(buildDebuffCleanupWhere(now));
}
