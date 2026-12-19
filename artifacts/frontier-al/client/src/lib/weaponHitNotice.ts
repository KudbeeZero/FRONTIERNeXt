/**
 * The message a player gets when a missile has hit one of their plots.
 */
import type { GameEvent } from "@shared/schema";

export interface WeaponHitNotice {
  title: string;
  description: string;
  /** Timestamp of the newest hit covered; store it to avoid repeating the message. */
  seenUpTo: number;
}

export function weaponHitNotice(events: GameEvent[], playerId: string, seenUpTo: number): WeaponHitNotice | null {
  const unseen = events
    .filter((e) => e.type === "weapon_hit" && e.playerId === playerId && e.timestamp > seenUpTo)
    .sort((a, b) => b.timestamp - a.timestamp);
  const latest = unseen[0];
  if (!latest) return null;
  return {
    title: unseen.length === 1 ? "Your plot was hit" : `Your plots were hit ${unseen.length} times`,
    description: unseen.length === 1 ? latest.description : `${latest.description} The rest are listed under Events.`,
    seenUpTo: latest.timestamp,
  };
}
