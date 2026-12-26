import { sql } from "drizzle-orm";
import { personalCommanders, players } from "../db-schema";

/** Part of the dev clock: a rest after a deployment passes with the rest of the world, for officers and personal Commanders. */
export async function advanceCommanderRest(tx: any, ms: number): Promise<void> {
  await tx.update(personalCommanders).set({ lockedUntil: sql`${personalCommanders.lockedUntil} - ${ms}` }).where(sql`${personalCommanders.lockedUntil} IS NOT NULL`);
  for (const row of await tx.select({ id: players.id, commanders: players.commanders }).from(players).where(sql`jsonb_array_length(${players.commanders}) > 0`).for("update")) {
    const commanders = (row.commanders as { lockedUntil?: number | null }[]).map((c) => (c.lockedUntil ? { ...c, lockedUntil: c.lockedUntil - ms } : c));
    await tx.update(players).set({ commanders }).where(sql`${players.id} = ${row.id}`);
  }
}
