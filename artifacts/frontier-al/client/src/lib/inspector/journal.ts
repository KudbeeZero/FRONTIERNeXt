/**
 * What this browser saw of the player's territories: the answers to the game's own territory query and the actions sent
 * through the game's own mutations. It sends nothing, computes no production and has no opinion about the engine. Times are
 * the server's for state and the browser's for actions.
 */
import type { QueryClient } from "@tanstack/react-query";
import { BUILDING_INFO, TERRITORY_RESOURCES, type Stock, type TerritoryOverview, type TerritoryView } from "@shared/territory";

export const MAX_ENTRIES = 200;
const MAX_SEGMENTS = 200;
/** The game asks every 4 s. A longer silence means the tab slept, the page was closed or the server did not answer. */
export const GAP_MS = 30_000;
const KEY = "continuum-inspector/v1";

export type EntryKind = "first-seen" | "gap" | "construction-finished" | "rate-changed" | "store-full" | "collect" | "build" | "yield-upgrade" | "refused";
export interface Entry { seq: number; atMs: number; kind: EntryKind; parcelId: string; label: string }
/** A watched stretch. `ratePerMinute` is null when the rate changed somewhere inside it. */
export interface Segment { parcelId: string; fromMs: number; toMs: number; ratePerMinute: Stock | null; capacity: number; from: Stock; to: Stock }
interface Seen { atMs: number; view: TerritoryView }
type Store = Pick<Storage, "getItem" | "setItem">;

const same = (a: Stock, b: Stock) => TERRITORY_RESOURCES.every((r) => a[r] === b[r]);
const full = (v: TerritoryView) => TERRITORY_RESOURCES.filter((r) => v.base.stock[r] >= v.capacity);
const amounts = (s: Stock) => TERRITORY_RESOURCES.filter((r) => s[r]).map((r) => `${s[r]} ${r}`).join(", ");
const name = (b: unknown) => BUILDING_INFO[b as keyof typeof BUILDING_INFO]?.name ?? String(b);

export function createJournal(storage?: Store) {
  let entries: Entry[] = [], segments: Segment[] = [], seen: Record<string, Seen> = {};
  try {
    const saved = JSON.parse(storage?.getItem(KEY) ?? "null");
    if (Array.isArray(saved?.entries) && Array.isArray(saved.segments) && saved.seen) ({ entries, segments, seen } = saved);
  } catch { /* unreadable storage starts an empty journal */ }
  const listeners = new Set<() => void>();

  const changed = () => {
    entries = entries.slice(-MAX_ENTRIES);
    segments = segments.slice(-MAX_SEGMENTS);
    try { storage?.setItem(KEY, JSON.stringify({ entries, segments, seen })); } catch { /* full or blocked storage: keep in memory */ }
    listeners.forEach((l) => l());
  };
  const add = (kind: EntryKind, parcelId: string, atMs: number, label: string) => {
    entries = [...entries, { seq: (entries[entries.length - 1]?.seq ?? 0) + 1, atMs, kind, parcelId, label }];
  };

  function watch(atMs: number, v: TerritoryView) {
    const id = v.parcelId, prev = seen[id];
    if (prev && atMs <= prev.atMs) return;
    seen = { ...seen, [id]: { atMs, view: v } };
    if (!prev) return add("first-seen", id, atMs, "Started watching this territory");
    if (atMs - prev.atMs > GAP_MS) return add("gap", id, atMs, `Not watched for ${Math.round((atMs - prev.atMs) / 1000)} s; what happened in between was not observed here`);

    const c = prev.view.base.construction;
    if (c && c.completesAt <= atMs && (v.base.buildings[c.type] ?? 0) >= c.level) add("construction-finished", id, c.completesAt, `${name(c.type)} level ${c.level} finished`);
    const rateChanged = !same(prev.view.rates, v.rates);
    if (rateChanged) add("rate-changed", id, atMs, `Iron rate ${prev.view.rates.iron.toFixed(1)} to ${v.rates.iron.toFixed(1)} per minute`);
    const newlyFull = full(v).filter((r) => !full(prev.view).includes(r));
    if (newlyFull.length) add("store-full", id, atMs, `Store full: ${newlyFull.join(", ")}. Further production is lost; the amount lost is not measured here`);

    const rate = rateChanged ? null : v.rates;
    const last = segments[segments.length - 1];
    const fell = TERRITORY_RESOURCES.some((r) => v.base.stock[r] < prev.view.base.stock[r]);
    if (!fell && rate && last?.parcelId === id && last.toMs === prev.atMs && last.ratePerMinute && same(last.ratePerMinute, rate) && last.capacity === v.capacity) {
      segments = [...segments.slice(0, -1), { ...last, toMs: atMs, to: v.base.stock }];
    } else segments = [...segments, { parcelId: id, fromMs: prev.atMs, toMs: atMs, ratePerMinute: rate, capacity: v.capacity, from: prev.view.base.stock, to: v.base.stock }];
  }

  function overview(o: TerritoryOverview) {
    const before = entries.length, stretches = segments;
    for (const t of o.territories) watch(o.serverNow, t);
    if (entries.length !== before || segments !== stretches) changed();
  }

  function action(kind: string, variables: unknown, data: unknown, error: unknown, atMs: number) {
    const v = (typeof variables === "string" ? { parcelId: variables } : variables ?? {}) as { parcelId?: string; building?: string; targetLevel?: number; upgradeType?: string };
    const what = kind === "build" ? `Started ${name(v.building)} level ${v.targetLevel}` : kind === "collect" ? "Collect" : `Upgrade ${v.upgradeType ?? ""}`.trim();
    if (error) add("refused", v.parcelId ?? "", atMs, `${what} was not done: ${String((error as Error).message ?? error).slice(0, 160)}`);
    else {
      const moved = (data as { moved?: Stock })?.moved;
      add(kind as EntryKind, v.parcelId ?? "", atMs, kind === "collect" && moved ? `Collected ${amounts(moved) || "nothing"}` : what);
    }
    changed();
  }

  return {
    entries: () => entries,
    segments: (parcelId: string) => segments.filter((s) => s.parcelId === parcelId),
    overview,
    subscribe: (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; },
    attach(client: QueryClient) {
      const read = (query: { queryKey: readonly unknown[]; state: { data: unknown } }) => {
        const data = query.state.data as TerritoryOverview | undefined;
        if (query.queryKey[0] === "territory" && Array.isArray(data?.territories)) overview(data);
      };
      client.getQueryCache().getAll().forEach(read);
      const stopQueries = client.getQueryCache().subscribe((e) => { if (e.type === "updated" && e.action.type === "success") read(e.query); });
      const stopActions = client.getMutationCache().subscribe((e) => {
        if (e.type !== "updated" || (e.action.type !== "success" && e.action.type !== "error")) return;
        const [scope, kind] = (e.mutation.options.mutationKey ?? []) as string[];
        if (scope !== "territory-action") return;
        action(kind, e.mutation.state.variables, e.mutation.state.data, e.action.type === "error" ? e.action.error : null, Date.now());
      });
      return () => { stopQueries(); stopActions(); };
    },
  };
}
export type Journal = ReturnType<typeof createJournal>;
