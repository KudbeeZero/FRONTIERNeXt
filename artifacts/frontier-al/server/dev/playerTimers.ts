import { sql } from "drizzle-orm";
import { personalCommanders, players } from "../db-schema";

/** Part of the dev clock: rests, cooldowns and morale pass with the rest of the world. */
export async function advancePlayerTimers(tx: any, ms: number): Promise<void> {
  await tx.update(personalCommanders).set({ lockedUntil: sql`${personalCommanders.lockedUntil} - ${ms}` }).where(sql`${personalCommanders.lockedUntil} IS NOT NULL`);
  await tx.update(players).set({
    attackCooldownUntil: sql`GREATEST(0, ${players.attackCooldownUntil} - ${ms})`,
    moraleDebuffUntil: sql`GREATEST(0, ${players.moraleDebuffUntil} - ${ms})`,
  }).where(sql`${players.attackCooldownUntil} > 0 OR ${players.moraleDebuffUntil} > 0`);
  const rows = await tx.select({ id: players.id, commanders: players.commanders, specialAttacks: players.specialAttacks }).from(players)
    .where(sql`jsonb_array_length(${players.commanders}) > 0 OR jsonb_array_length(${players.specialAttacks}) > 0`).for("update");
  for (const row of rows) {
    const commanders = (row.commanders as { lockedUntil?: number | null }[]).map((c) => (c.lockedUntil ? { ...c, lockedUntil: c.lockedUntil - ms } : c));
    const specialAttacks = (row.specialAttacks as { lastUsedTs: number }[]).map((a) => ({ ...a, lastUsedTs: a.lastUsedTs - ms }));
    await tx.update(players).set({ commanders, specialAttacks }).where(sql`${players.id} = ${row.id}`);
  }
}
