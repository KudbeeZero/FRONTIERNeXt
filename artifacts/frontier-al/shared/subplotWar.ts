/**
 * Subplot war records: what both players are told after a strike on a subplot.
 * Pure and shared by server and client. A subplot capture really does move that subplot to the
 * attacker; a main-plot raid never does, and its wording lives in commanderMemory.
 */
export interface SubplotWarRecord {
  /** The battle id; also the idempotency key, so a replay after reconnect cannot duplicate. */
  id: string;
  subParcelId: string;
  parentPlotId: number;
  /** The parent plot's parcel id, used to fly to the territory. */
  parentParcelId: string;
  subIndex: number;
  attackerId: string;
  defenderId: string;
  attackerName: string;
  defenderName: string;
  outcome: "attacker_wins" | "defender_wins";
  /** Deliberately no power numbers: what each side committed is never sent to the other. */
  ownershipChanged: boolean;
  ts: number;
  attackerSeenAt: number | null;
  defenderSeenAt: number | null;
}

/** What one party may see. Deliberately omits ids and the other side's numbers. */
export interface SubplotWarView {
  id: string;
  role: "attacker" | "defender";
  won: boolean;
  headline: string;
  counterpart: string;
  plotId: number;
  subIndex: number;
  parcelId: string;
  ts: number;
  unseen: boolean;
}

export function viewSubplotWar(r: SubplotWarRecord, viewerId: string | null): SubplotWarView | null {
  if (!viewerId || (viewerId !== r.attackerId && viewerId !== r.defenderId)) return null;
  const role = viewerId === r.attackerId ? "attacker" : "defender";
  const captured = r.outcome === "attacker_wins";
  const spot = `subplot ${r.subIndex + 1}`;
  let headline: string;
  if (role === "attacker") {
    headline = captured
      ? `You captured ${spot} of plot #${r.parentPlotId} from ${r.defenderName}`
      : `Your strike on ${r.defenderName}'s ${spot} of plot #${r.parentPlotId} was repelled`;
  } else {
    headline = captured
      ? `${r.attackerName} captured your ${spot} on plot #${r.parentPlotId}`
      : `You held ${spot} on plot #${r.parentPlotId} against ${r.attackerName}`;
  }
  return {
    id: r.id, role, won: role === "attacker" ? captured : !captured, headline,
    counterpart: role === "attacker" ? r.defenderName : r.attackerName,
    plotId: r.parentPlotId, subIndex: r.subIndex, parcelId: r.parentParcelId, ts: r.ts,
    unseen: (role === "attacker" ? r.attackerSeenAt : r.defenderSeenAt) === null,
  };
}

export function unseenFor(records: SubplotWarRecord[], viewerId: string): SubplotWarRecord[] {
  return records.filter((r) => (viewerId === r.attackerId ? r.attackerSeenAt : viewerId === r.defenderId ? r.defenderSeenAt : 0) === null);
}

/** Union by id, newest first. A record already held is kept, so a replay after reconnect adds nothing. */
export function mergeSubplotNotices<T extends { id: string; ts: number }>(held: T[], incoming: T[]): T[] {
  const byId = new Map<string, T>();
  for (const r of [...incoming, ...held]) byId.set(r.id, r);
  return [...byId.values()].sort((a, b) => b.ts - a.ts);
}

/**
 * Whether this hook instance should pop a live toast for a battle. Only an instance that has a handler may claim an id,
 * otherwise a sibling instance without one (War Room, Battles) would mark the battle handled and the toast would never show.
 */
export function claimLiveToast(seen: Set<string>, id: string, hasHandler: boolean): boolean {
  if (!hasHandler || seen.has(id)) return false;
  seen.add(id);
  return true;
}
