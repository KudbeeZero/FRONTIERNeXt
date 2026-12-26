/**
 * Continuum observer (`continuum-observe/2`): the real local game, watched. Frontier decides and writes everything; after each
 * committed change the external engine works out the same history and the two are compared. Local developer servers only, off
 * by default. This file is the contract between the game server and the developer panel.
 *
 * Every path needs the player's session and shows only that player's own territories (401 without a session, 403 for another's).
 * GET  /api/dev/continuum/observe            -> ObserveList, most recently active first
 * GET  /api/dev/continuum/observe?parcelId=X[&after=seq] -> ObserveView, or 404 { error } when that territory is not watched
 * GET  /api/dev/continuum/observe/history?parcelId=X -> ObserveHistory: the committed rows themselves, for an independent check
 * POST /api/dev/continuum/observe/restart {} -> the player's comparisons start again from what the game holds now
 * 404 on the first path means the observer is off.
 *
 * An event is first sent as `pending` and gets its verdict when the engine has answered, so a reader must ask again from the
 * oldest pending event (`after` = its seq - 1), and replace events it holds by `seq`.
 */
import type { Buildings, Construction, TerritoryResource } from "./territory";
import { quantity, radd, rsub, verdictOf, type Quantity, type Rat, type ShadowRow, type ShadowVerdict } from "./continuumShadow";

export const OBSERVE_SCHEMA = "continuum-observe/2" as const;
export const OBSERVE_API = "/api/dev/continuum/observe";
/** The last events kept per territory. */
export const OBSERVE_MAX_EVENTS = 200;

/**
 * `timing`: further apart than rounding, but no further than the listed `uncertainty` can explain. Never used without a reason.
 * `missing`: the engine gave no answer; `missingReason` says why. `pending` (events only): it has not answered yet.
 */
export type ObserveRowVerdict = ShadowVerdict | "timing";
export type ObserveVerdict = ObserveRowVerdict | "pending";
export interface ObserveRow extends Omit<ShadowRow, "verdict"> { timingBound: Quantity; verdict: ObserveRowVerdict }

/**
 * `overlapping-actions`: the game timed an action before a change that had already been committed. `engine-milliseconds`: the
 * commit time is known to a microsecond, the engine takes whole milliseconds. `commit-time-unavailable`: the database does not
 * keep commit times, so the time of the statement is used and the bound runs to when the change was seen.
 */
export type ObserveReason = "overlapping-actions" | "engine-milliseconds" | "commit-time-unavailable";
export interface ObserveUncertainty { eventId: string; reason: ObserveReason; ms: number; bound: Record<TerritoryResource, Quantity> }

/** `unexplained`: the game's rows changed in a way that neither its own rule nor a reported action accounts for. */
export type ObserveKind =
  | "watching" | "build" | "collect" | "terms-changed" | "construction-completed" | "unexplained" | "restarted"
  /** The developer tools, not play. */
  | "construction-finished" | "clock-moved";
export interface ObserveTerms { biome: string; richness: number; yield: number; ratesPerMinute: Record<TerritoryResource, number>; capacity: number }
export interface ObserveEvent {
  seq: number;
  /** Stable: the database transaction's number, or `start-`/`done-` for the two kinds that no commit causes. */
  id: string;
  /** Counts this territory's committed changes, in commit order. */
  version: number;
  /** The instant used for the comparison, wall clock. */
  atMs: string;
  /** Where that instant comes from: written by the game itself, the database's commit time, a statement's time, or the observer. */
  atSource: "game" | "commit" | "statement" | "observer";
  /** When the database committed it, in microseconds, and how long after that the observer had it (by two clocks, so it can be slightly negative; see `clockSkewMs`). Null when no commit caused it. */
  committedAtUs: string | null;
  lagMs: number | null;
  kind: ObserveKind;
  label: string;
  /**
   * Over the totals since the comparison began, up to this event; not over `gained`. The two can differ: after an outage the
   * totals can be compared again while the step cannot, and a difference can vanish when a store fills up.
   */
  verdict: ObserveVerdict;
  missingReason: string | null;
  /** Set when this is the first event after which the two sides differ. */
  firstDifference: boolean;
  /** What each side gave the player since the event before (stored plus collected). Empty while pending; `missing` when this event or the one before got no answer. */
  gained: ObserveRow[];
  /** What the game's stored amounts did at this instant, with no time passing. Not zero: a change was applied to past time. */
  jump: Record<TerritoryResource, Quantity> | null;
  /** The plot's terms on both sides of the event; equal when it did not change them. */
  terms: { before: ObserveTerms; after: ObserveTerms };
  /** Only what this event itself added. */
  uncertainty: ObserveUncertainty[];
  /** The time since the event before. Null for the first event of a comparison. */
  interval: ObserveInterval | null;
  cost: ObserveCost;
}
export interface ObserveInterval {
  fromMs: string;
  /** The game's own rates and capacity at the start of the interval. */
  ratesPerMinute: Record<TerritoryResource, number>;
  capacity: number;
  /** The engine's ledger for the interval; `overflow` was lost because the store was full. The game does not record losses. Null without an answer. */
  engine: Record<TerritoryResource, { produced: Quantity; overflow: Quantity; collected: Quantity }> | null;
}
export interface ObserveCost {
  /** The game's whole action, database included. Null for a change that no watched action reported. */
  gameMs: number | null;
  /** What the observer added to that action. */
  hookMs: number | null;
  /** Events replayed from the start of the comparison, and the engine's own times. Null without an answer. */
  engine: { events: number; computeMs: number; roundTripMs: number } | null;
}

export interface ObserveStat { median: number; p95: number; max: number; samples: number }
export interface ObserveHealth {
  /** The database connection that reports commits. */
  feed: { state: "connecting" | "connected" | "lost" | "stopped"; reason: string | null; commitTimes: boolean; reconnects: number; clockSkewMs: number | null; queries: number };
  engine: { state: "ready" | "restarting" | "down"; timeouts: number; malformed: number; restarts: number };
  queues: Record<"changes" | "comparisons", { depth: number; max: number; limit: number }>;
  /** Since the server started. `lostChanges` were never compared; the territories concerned started again and say so. */
  counts: { received: number; processed: number; duplicates: number; lostChanges: number; droppedComparisons: number; reportsMissing: number };
}
export interface ObserveSummary { parcelId: string; plotId: number; ownerId: string; verdict: ObserveVerdict; events: number; lastEventMs: string }
interface ObserveHead {
  schema: typeof OBSERVE_SCHEMA;
  source: "live-local-game" | "synthetic-fixture";
  engine: { connected: boolean; sha: string | null; reason: string | null };
  health: ObserveHealth;
  /** In ms, over the last 500. `lagMs`: commit until seen. `compareMs`: seen until compared. */
  performance: Record<"gameMs" | "hookMs" | "engineRoundTripMs" | "engineComputeMs" | "lagMs" | "compareMs", ObserveStat | null>;
}
export interface ObserveList extends ObserveHead { territories: ObserveSummary[] }
export interface ObserveView extends ObserveHead {
  parcelId: string;
  plotId: number;
  ownerId: string;
  version: number;
  /** The instant the totals below stand for. Older than now when `stale`. */
  observedAtMs: string;
  /** The engine did not answer in time or the commit reports are interrupted: this is the last finished comparison. */
  stale: boolean;
  missingReason: string | null;
  /** When the comparison began. What was stored then is taken from the game and not judged. */
  watchingSinceMs: string;
  /** Up to when the game itself has written down this territory's production. */
  lastSettledAtMs: string;
  /** Why the comparison had to start again, if it did. */
  gap: string | null;
  territory: { biome: string; richness: number; yield: number; capacity: number; ratesPerMinute: Record<TerritoryResource, number>; buildings: Buildings; construction: Construction | null };
  /** The engine's ledger since watching began. Null without an answer. */
  ledger: ObserveInterval["engine"];
  /** The judged rows: stored plus collected since watching began, per resource, and rare-drop progress plus rolls paid. */
  total: ObserveRow[];
  /** Everything that makes up `timingBound` since watching began. */
  uncertainty: ObserveUncertainty[];
  /** For information: how each side splits the total. A whole unit can sit on the other side of a rounding edge. */
  stored: Record<TerritoryResource, { frontier: Quantity; continuum: Quantity | null }>;
  collected: Record<TerritoryResource, { frontier: Quantity; continuum: Quantity | null }>;
  /** Worst verdict over `total`. */
  verdict: ObserveRowVerdict;
  /** Only events after `after`, oldest first. */
  events: ObserveEvent[];
}

/** A base as the database holds it. */
export interface ObservedBase { ownerId: string; buildings: Buildings; construction: Construction | null; stock: Partial<Record<TerritoryResource, number>>; accruedAt: number; rewardProgress: number }
export interface ObservedPlot { id: string; plotId: number; biome: string; richness: number; yieldMultiplier: number; ownerId: string | null }
export interface ObservedCommit {
  version: number;
  transaction: string;
  committedAtUs: string;
  committedAtSource: "commit" | "statement";
  base: { before: ObservedBase | null; after: ObservedBase | null };
  plot: { before: ObservedPlot; after: ObservedPlot };
  /** What the game's own action moved out of the store, and the rare-drop rolls it paid. Null when no action reported the change. */
  action: { kind: "build" | "collect" | "other"; moved: Partial<Record<TerritoryResource, number>>; rolls: number } | null;
}
/** The raw input of the comparison. `complete` is false once older commits had to be left out. */
export interface ObserveHistory { schema: typeof OBSERVE_SCHEMA; parcelId: string; start: { atMs: string; base: ObservedBase; plot: ObservedPlot }; complete: boolean; commits: ObservedCommit[] }

const abs = (r: Rat): Rat => (r.n < 0n ? { n: -r.n, d: r.d } : r);
export function observeRow(name: string, frontier: Rat, continuum: Rat | null, rounding: Rat, timing: Rat): ObserveRow {
  const head = { name, frontier: quantity(frontier), roundingBound: quantity(rounding), timingBound: quantity(timing) };
  if (!continuum) return { ...head, continuum: null, difference: null, verdict: "missing" };
  const d = rsub(frontier, continuum), plain = verdictOf(d, rounding);
  const verdict = plain === "different" && timing.n > 0n && verdictOf(abs(d), radd(rounding, timing)) !== "different" ? "timing" : plain;
  return { ...head, continuum: quantity(continuum), difference: quantity(d), verdict };
}
const ORDER: ObserveRowVerdict[] = ["equal", "rounding", "timing", "missing", "different"];
export const worstObserved = (vs: ObserveRowVerdict[]): ObserveRowVerdict => vs.reduce((a, b) => (ORDER.indexOf(b) > ORDER.indexOf(a) ? b : a), "equal" as ObserveRowVerdict);
