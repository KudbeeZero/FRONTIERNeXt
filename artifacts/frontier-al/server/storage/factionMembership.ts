/**
 * Faction join/switch/leave with an append-only history (migrations/0024, shared/factionMembership.ts).
 *
 * One transaction per change: the player row is locked (SELECT ... FOR UPDATE), the 24 h switch cooldown is checked
 * under that lock, `players` is updated and the history row is appended. Concurrent changes for one player are
 * therefore serialized, and the history always ends at the player's current faction.
 */
import { and, desc, eq, lte } from "drizzle-orm";
import { db } from "../db";
import { players, factionMembershipHistory } from "../db-schema";
import { classifyChange, membershipAt, type MembershipAt, type MembershipKind, type MembershipRow } from "@shared/factionMembership";

export const FACTION_SWITCH_COOLDOWN_MS = 24 * 60 * 60 * 1000;

export type ChangeFactionResult =
  | { ok: true; previousFaction: string | null; recorded: MembershipKind | null }
  | { ok: false; status: 400 | 404; error: string; cooldownEndsAt?: number };

/** Move a player to `to` (a faction name) or out of any faction (`null`). The caller has already checked the faction exists. */
export async function changeFaction(playerId: string, to: string | null, now: number = Date.now()): Promise<ChangeFactionResult> {
  return db.transaction(async (tx) => {
    const [p] = await tx
      .select({ isAi: players.isAi, faction: players.playerFactionId, joinedAt: players.factionJoinedAt })
      .from(players).where(eq(players.id, playerId)).for("update");
    if (!p) return { ok: false, status: 404, error: "Player not found" };
    if (to !== null && p.isAi) return { ok: false, status: 400, error: "AI players cannot join factions" };
    const from = p.faction ?? null;
    // Switching to a different faction waits 24 h from the last join (first joins and leaving are always allowed).
    if (to !== null && from !== null && from !== to) {
      const joinedAt = p.joinedAt ? Number(p.joinedAt) : 0;
      if (now - joinedAt < FACTION_SWITCH_COOLDOWN_MS) return { ok: false, status: 400, error: "Faction switch cooldown active", cooldownEndsAt: joinedAt + FACTION_SWITCH_COOLDOWN_MS };
    }
    await tx.update(players).set({ playerFactionId: to, factionJoinedAt: to === null ? null : now }).where(eq(players.id, playerId));
    const kind = classifyChange(from, to);
    if (kind) await tx.insert(factionMembershipHistory).values({ playerId, faction: to, previousFaction: from, kind, ts: now });
    return { ok: true, previousFaction: from, recorded: kind };
  });
}

const toRow = (r: typeof factionMembershipHistory.$inferSelect): MembershipRow =>
  ({ id: r.id, faction: r.faction, previousFaction: r.previousFaction, kind: r.kind as MembershipKind, ts: r.ts });

/** One player's membership history, oldest first. */
export async function listMembershipHistory(playerId: string): Promise<MembershipRow[]> {
  const rows = await db.select().from(factionMembershipHistory).where(eq(factionMembershipHistory.playerId, playerId))
    .orderBy(factionMembershipHistory.ts, factionMembershipHistory.id);
  return rows.map(toRow);
}

/** The player's faction at time ts (unknown before their first recorded row). One indexed lookup. */
export async function membershipAtTime(playerId: string, ts: number): Promise<MembershipAt> {
  const rows = await db.select().from(factionMembershipHistory)
    .where(and(eq(factionMembershipHistory.playerId, playerId), lte(factionMembershipHistory.ts, ts)))
    .orderBy(desc(factionMembershipHistory.ts), desc(factionMembershipHistory.id)).limit(1);
  return membershipAt(rows.map(toRow), ts);
}
