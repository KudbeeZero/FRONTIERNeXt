/**
 * What happened to this player, worked out by comparing two readings of state the game already loads. Nothing is asked of
 * the server for it, nothing is guessed, and each thing has one id, so it can only be reported once.
 */
import { BUILDING_INFO, BUILDING_TYPES, TERRITORY_RESOURCES, type Buildings, type TerritoryOverview } from "@shared/territory";
import type { Battle, Player, TradeOrder } from "@shared/schema";

export type FeedPlace = { to: "base"; parcelId: string } | { to: "battle"; battleId: string } | { to: "officers" } | { to: "market" } | { to: "campaign" } | { to: "armory" };
export type FeedKind = "attack" | "battle" | "base" | "officer" | "market" | "campaign";
export interface FeedItem {
  id: string;
  kind: FeedKind;
  /** 2 needs an answer now, 1 worth a short notice, 0 only kept in the list. */
  weight: 0 | 1 | 2;
  title: string;
  detail: string;
  at: number;
  place: FeedPlace;
  /** What the button says. */
  go: string;
}

/** Only what the comparison needs, small enough to keep between visits. */
export interface Reading {
  at: number;
  bases: Record<string, { plotId: number; buildings: Partial<Buildings>; full: string[]; collections: number }>;
  battles: Record<string, { status: Battle["status"]; mine: boolean; plotId: number | null; won: boolean | null; at: number; rival: string }>;
  officers: Record<string, { name: string; until: number }>;
  regroup: number;
  trades: Record<string, { text: string; at: number }>;
  /** When the trade list itself was last read; it is read far less often than the rest. */
  tradesAt?: number;
  chapters: string[];
}

export function read(input: {
  player: Player; overview: TerritoryOverview; battles: readonly Battle[]; plotOf: (id: string) => number | undefined; nameOf: (id: string | null) => string | undefined;
  trades: readonly TradeOrder[]; tradesAt?: number; chapters: readonly { title: string; complete: boolean }[]; now: number;
}): Reading {
  const { player, overview, now } = input;
  return {
    at: now,
    tradesAt: input.tradesAt ?? now,
    bases: Object.fromEntries(overview.territories.map((t) => [t.parcelId, {
      plotId: t.plotId, buildings: { ...t.base.buildings }, collections: overview.collections,
      full: TERRITORY_RESOURCES.filter((r) => t.rates[r] > 0 && t.base.stock[r] >= t.capacity),
    }])),
    battles: Object.fromEntries(input.battles.filter((b) => b.attackerId === player.id || b.defenderId === player.id).map((b) => {
      const mine = b.attackerId === player.id;
      return [b.id, {
        status: b.status, mine, plotId: input.plotOf(b.targetParcelId) ?? null, at: b.status === "resolved" ? b.resolveTs : b.startTs,
        won: b.status === "resolved" && b.outcome ? (b.outcome === "attacker_wins") === mine : null, rival: input.nameOf(mine ? b.defenderId : b.attackerId) ?? "another commander",
      }];
    })),
    officers: Object.fromEntries((player.commanders ?? []).map((c) => [c.id, { name: c.name, until: c.lockedUntil ?? 0 }])),
    regroup: player.attackCooldownUntil ?? 0,
    // Only offers this player posted: accepting one is the player's own click and needs no notice.
    trades: Object.fromEntries(input.trades.filter((o) => o.status === "filled" && o.offererId === player.id && o.filledAt).map((o) => [o.id, { text: `${o.giveAmount} ${o.giveResource} for ${o.wantAmount} ${o.wantResource}${o.filledByName ? `, with ${o.filledByName}` : ""}.`, at: Number(o.filledAt) }])),
    chapters: input.chapters.filter((c) => c.complete).map((c) => c.title),
  };
}

/** What `next` shows that `prev` did not. Without an earlier reading there is nothing to report: old state is not news. */
export function happened(prev: Reading | null, next: Reading): FeedItem[] {
  if (!prev) return [];
  const items: FeedItem[] = [];
  const plot = (n: number | null) => (n === null ? "a plot" : `plot #${n}`);

  for (const [id, base] of Object.entries(next.bases)) {
    const before = prev.bases[id];
    if (!before) continue;
    const place: FeedPlace = { to: "base", parcelId: id };
    for (const b of BUILDING_TYPES) {
      const level = base.buildings[b] ?? 0;
      if (level > (before.buildings[b] ?? 0)) items.push({ id: `built:${id}:${b}:${level}`, kind: "base", weight: 1, title: `${BUILDING_INFO[b].name} ${level === 1 ? "finished" : `reached level ${level}`}`, detail: `On ${plot(base.plotId)}. The base can build again.`, at: next.at, place, go: "Open base" });
    }
    // One notice each time the stores fill up; what follows a collection counts as new.
    if (base.full.length && !before.full.length) items.push({ id: `full:${id}:${base.collections}`, kind: "base", weight: 1, title: "Storage is full", detail: `${plot(base.plotId)[0].toUpperCase()}${plot(base.plotId).slice(1)} has stopped producing ${base.full.join(", ")}.`, at: next.at, place, go: "Collect" });
  }

  for (const [id, b] of Object.entries(next.battles)) {
    const before = prev.battles[id];
    const place: FeedPlace = { to: "battle", battleId: id };
    if (!before && b.status === "pending") {
      items.push(b.mine
        ? { id: `sent:${id}`, kind: "battle", weight: 0, title: `Your raid on ${plot(b.plotId)} is under way`, detail: `Against ${b.rival}.`, at: b.at, place, go: "Watch" }
        : { id: `raid:${id}`, kind: "attack", weight: 2, title: `${b.rival} is attacking ${plot(b.plotId)}`, detail: "You can still empty the stores and reinforce.", at: b.at, place, go: "Defend" });
    }
    if (b.status === "resolved" && b.won !== null && before?.status !== "resolved" && (before || b.at > prev.at)) {
      items.push({
        id: `end:${id}`, kind: "battle", weight: 1, at: b.at, place, go: "See the result",
        title: b.mine ? (b.won ? `Raid on ${plot(b.plotId)} won` : `Raid on ${plot(b.plotId)} repelled`) : b.won ? `${plot(b.plotId)[0].toUpperCase()}${plot(b.plotId).slice(1)} defended` : `Defence of ${plot(b.plotId)} lost`,
        detail: b.mine || b.won ? `Against ${b.rival}.` : "The plot is still yours. See what was taken.",
      });
    }
  }

  // Rest ends by the clock, not by an update: compare it with the time of each reading.
  for (const [id, o] of Object.entries(next.officers)) {
    if (o.until > prev.at && o.until <= next.at) items.push({ id: `officer:${id}:${o.until}`, kind: "officer", weight: 1, title: `${o.name} is ready again`, detail: "Free to lead an attack.", at: o.until, place: { to: "officers" }, go: "Officers" });
  }
  if (next.regroup > prev.at && next.regroup <= next.at) items.push({ id: `regroup:${next.regroup}`, kind: "officer", weight: 1, title: "Your forces have regrouped", detail: "You can attack again.", at: next.regroup, place: { to: "officers" }, go: "Officers" });

  for (const [id, t] of Object.entries(next.trades)) if (!prev.trades[id] && t.at > (prev.tradesAt ?? prev.at)) items.push({ id: `trade:${id}`, kind: "market", weight: 1, title: "Your offer was accepted", detail: t.text, at: t.at, place: { to: "market" }, go: "Marketplace" });
  for (const title of next.chapters) if (!prev.chapters.includes(title)) items.push({ id: `chapter:${title}`, kind: "campaign", weight: 1, title: `Chapter complete: ${title}`, detail: "The next one is open.", at: next.at, place: { to: "campaign" }, go: "Objectives" });
  return items;
}

export const FEED_MAX = 60;
export interface Feed { items: FeedItem[]; read: number; gone: string[]; last: Reading | null }
export const emptyFeed: Feed = { items: [], read: 0, gone: [], last: null };

/** The feed with a new reading in it, and which items are new. */
export function advance(feed: Feed, next: Reading): { feed: Feed; fresh: FeedItem[] } {
  const known = new Set([...feed.items.map((i) => i.id), ...feed.gone]);
  const fresh = happened(feed.last, next).filter((i) => !known.has(i.id));
  const items = [...fresh, ...feed.items].sort((a, b) => b.at - a.at).slice(0, FEED_MAX);
  return { feed: { ...feed, items, last: next }, fresh };
}
export const dismiss = (feed: Feed, ids: readonly string[]): Feed => ({ ...feed, items: feed.items.filter((i) => !ids.includes(i.id)), gone: [...ids, ...feed.gone].slice(0, 200) });

/** One short notice for whatever came together; attacks have their own banner. */
export function noticeFor(fresh: readonly FeedItem[]): { title: string; detail: string; item: FeedItem | null } | null {
  const loud = fresh.filter((i) => i.weight === 1);
  if (loud.length === 0) return null;
  if (loud.length === 1) return { title: loud[0].title, detail: loud[0].detail, item: loud[0] };
  return { title: `${loud.length} things happened`, detail: loud.slice(0, 3).map((i) => i.title).join(" · "), item: null };
}
