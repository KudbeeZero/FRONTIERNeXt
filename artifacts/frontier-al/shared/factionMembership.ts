/**
 * Faction membership over time (owner decision 2026-12-25, AI civilization plan §8 item 7).
 *
 * `players` keeps only the CURRENT faction and the time it was joined; leaving clears both. That cannot answer
 * "which faction was this player in when X happened?", which the AI rules (membership at the time of an attack) and
 * faction memory both need. Table faction_membership_history (migration 0024) is append-only: one row per change,
 * written in the same transaction as the change, plus one "baseline" row per member at migration time.
 *
 * Pure and deterministic. Before a player's first row the answer is UNKNOWN, never "no faction".
 */

export const MEMBERSHIP_KINDS = ["baseline", "join", "switch", "leave"] as const;
export type MembershipKind = (typeof MEMBERSHIP_KINDS)[number];

export interface MembershipRow {
  id: number;
  /** Faction in force from ts on; null after leaving. */
  faction: string | null;
  previousFaction: string | null;
  kind: MembershipKind;
  ts: number;
}

export type MembershipAt = { known: true; faction: string | null } | { known: false; faction: null };

/** The faction in force at time ts: the latest row with row.ts <= ts (ties broken by id). Unknown before the first row. */
export function membershipAt(rows: readonly MembershipRow[], ts: number): MembershipAt {
  let best: MembershipRow | null = null;
  for (const r of rows) {
    if (r.ts > ts) continue;
    if (!best || r.ts > best.ts || (r.ts === best.ts && r.id > best.id)) best = r;
  }
  return best ? { known: true, faction: best.faction } : { known: false, faction: null };
}

/** What kind of change moving from `from` to `to` is; null when membership does not change (nothing to record). */
export function classifyChange(from: string | null, to: string | null): Exclude<MembershipKind, "baseline"> | null {
  if (from === to) return null;
  if (from === null) return "join";
  if (to === null) return "leave";
  return "switch";
}
