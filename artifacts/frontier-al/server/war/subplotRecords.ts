/**
 * Durable subplot battle records. Written inside the strike's own transaction (so a record exists if and only
 * if the battle resolved) and read only through functions that take the viewer's player id: there is no way to
 * list another player's records. Acknowledging marks only the caller's side as seen.
 */
import { and, desc, eq, inArray, isNull, or } from "drizzle-orm";
import { db } from "../db";
import { subplotBattleRecords } from "../db-schema";
import type { SubplotWarRecord } from "@shared/subplotWar";

export const RECORDS_SENT = 50;

type Row = typeof subplotBattleRecords.$inferSelect;
/** Anything with insert(): the global db or an open transaction. */
type Writer = Pick<typeof db, "insert">;

function toRecord(r: Row): SubplotWarRecord {
  return {
    id: r.id, subParcelId: r.subParcelId, parentPlotId: r.parentPlotId, parentParcelId: r.parentParcelId,
    subIndex: r.subIndex, attackerId: r.attackerId, defenderId: r.defenderId,
    attackerName: r.attackerName, defenderName: r.defenderName,
    outcome: r.outcome as SubplotWarRecord["outcome"],
    ownershipChanged: r.ownershipChanged, ts: r.ts, attackerSeenAt: r.attackerSeenAt, defenderSeenAt: r.defenderSeenAt,
  };
}

/**
 * Insert one record. The battle id is the key, so recording the same battle twice is a no-op. The committed power
 * of each side is kept in the table for replay and audit but is never part of the record that is read back or sent.
 */
export async function insertSubplotRecord(
  w: Writer,
  rec: Omit<SubplotWarRecord, "attackerSeenAt" | "defenderSeenAt">,
  powers: { attackerPower: number; defenderPower: number },
): Promise<SubplotWarRecord> {
  await w.insert(subplotBattleRecords).values({ ...rec, ...powers, attackerSeenAt: null, defenderSeenAt: null }).onConflictDoNothing({ target: subplotBattleRecords.id });
  return { ...rec, attackerSeenAt: null, defenderSeenAt: null };
}

/** The viewer's own records, newest first, optionally only those not yet acknowledged. */
export async function listSubplotRecordsFor(playerId: string, opts: { unseenOnly?: boolean; limit?: number } = {}): Promise<SubplotWarRecord[]> {
  const mine = or(eq(subplotBattleRecords.attackerId, playerId), eq(subplotBattleRecords.defenderId, playerId));
  const unseen = or(
    and(eq(subplotBattleRecords.attackerId, playerId), isNull(subplotBattleRecords.attackerSeenAt)),
    and(eq(subplotBattleRecords.defenderId, playerId), isNull(subplotBattleRecords.defenderSeenAt)),
  );
  const rows = await db.select().from(subplotBattleRecords)
    .where(opts.unseenOnly ? and(mine, unseen) : mine)
    .orderBy(desc(subplotBattleRecords.ts))
    .limit(Math.min(opts.limit ?? RECORDS_SENT, 200));
  return rows.map(toRecord);
}

/** Mark the caller's side of the given records as seen. Other players' records and sides are never touched. */
export async function acknowledgeSubplotRecords(playerId: string, ids: string[], now: number = Date.now()): Promise<number> {
  if (ids.length === 0) return 0;
  const a = await db.update(subplotBattleRecords).set({ attackerSeenAt: now })
    .where(and(inArray(subplotBattleRecords.id, ids), eq(subplotBattleRecords.attackerId, playerId), isNull(subplotBattleRecords.attackerSeenAt)))
    .returning({ id: subplotBattleRecords.id });
  const d = await db.update(subplotBattleRecords).set({ defenderSeenAt: now })
    .where(and(inArray(subplotBattleRecords.id, ids), eq(subplotBattleRecords.defenderId, playerId), isNull(subplotBattleRecords.defenderSeenAt)))
    .returning({ id: subplotBattleRecords.id });
  return a.length + d.length;
}
