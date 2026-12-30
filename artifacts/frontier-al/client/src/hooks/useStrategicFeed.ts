/** Keeps the player's feed up to date from state that is already loaded, and remembers it on this device per player. */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { Battle, Player, TradeOrder } from "@shared/schema";
import { campaign, type GuideFacts } from "@shared/onboarding";
import { resolveApiUrl } from "@/lib/queryClient";
import { serverNow } from "@/lib/serverClock";
import { advance, dismiss, emptyFeed, read, type Feed, type FeedItem } from "@/lib/strategicEvents";

const key = (playerId: string) => `frontier:feed:${playerId}`;
function load(playerId: string): Feed {
  try { const v = JSON.parse(window.localStorage.getItem(key(playerId)) ?? "null"); return v && Array.isArray(v.items) && Array.isArray(v.gone) ? { ...emptyFeed, ...v } : emptyFeed; } catch { return emptyFeed; }
}
const save = (playerId: string, feed: Feed) => { try { window.localStorage.setItem(key(playerId), JSON.stringify(feed)); } catch { /* this visit only */ } };

/** Filled trades: read once a visit, and again whenever the Trade Station reads them. Never polled for this. */
export function useFilledTrades(enabled: boolean): TradeOrder[] | undefined {
  return useQuery<TradeOrder[]>({
    queryKey: ["/api/trade/history"], enabled, staleTime: Infinity, retry: false,
    queryFn: async () => { const r = await fetch(resolveApiUrl("/api/trade/history")); if (!r.ok) throw new Error("Trades unavailable"); return r.json(); },
  }).data;
}

export interface StrategicFeed { items: FeedItem[]; unread: number; markRead: () => void; remove: (ids: string[]) => void }

export function useStrategicFeed({ player, facts, battles, trades, plotOf, nameOf, onFresh }: {
  player: Player | null; facts: GuideFacts | null; battles: readonly Battle[] | undefined; trades: TradeOrder[] | undefined;
  plotOf: (id: string) => number | undefined; nameOf: (id: string | null) => string | undefined;
  /** Called with things that happened while the player is here, never with the catch-up after opening the game. */
  onFresh: (items: FeedItem[]) => void;
}): StrategicFeed {
  const id = player?.id ?? null;
  const [state, setState] = useState<{ id: string | null; feed: Feed }>({ id: null, feed: emptyFeed });
  const held = useRef(state);
  const put = useCallback((next: { id: string | null; feed: Feed }) => { held.current = next; if (next.id) save(next.id, next.feed); setState(next); }, []);
  // The end of a rest or a cooldown arrives by the clock, so look again now and then; no request is made for it.
  const [tick, setTick] = useState(0);
  useEffect(() => { const t = setInterval(() => setTick((n) => n + 1), 15_000); return () => clearInterval(t); }, []);
  const caught = useRef<string | null>(null);
  // Changes only when the list does: an offer accepted since then is news however much later it is seen.
  const tradesAt = useMemo(() => serverNow(), [trades]);

  useEffect(() => {
    // An overview still on its way from the last account must not be read as this one's.
    if (!player || !facts || !battles) return;
    const feed = held.current.id === player.id ? held.current.feed : load(player.id);
    const next = read({ player, overview: facts.overview, battles, plotOf, nameOf, trades: trades ?? [], tradesAt, chapters: campaign(facts), now: serverNow() });
    const known = trades === undefined && feed.last ? { ...next, trades: feed.last.trades, tradesAt: feed.last.tradesAt ?? feed.last.at } : next;
    const result = advance(feed, known);
    put({ id: player.id, feed: result.feed });
    if (caught.current === player.id && result.fresh.length) onFresh(result.fresh);
    caught.current = player.id;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [player, facts, battles, trades, tick]);

  const feed = state.id === id ? state.feed : emptyFeed;
  const change = (f: (feed: Feed) => Feed) => { if (id && held.current.id === id) put({ id, feed: f(held.current.feed) }); };
  return {
    items: feed.items, unread: feed.items.filter((i) => i.at > feed.read).length,
    markRead: () => change((f) => ({ ...f, read: Math.max(serverNow(), ...f.items.map((i) => i.at)) })), remove: (ids) => change((f) => dismiss(f, ids)),
  };
}
