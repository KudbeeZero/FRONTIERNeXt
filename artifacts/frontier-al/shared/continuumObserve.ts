/**
 * Continuum observer (`continuum-observe/1`): the real local game, watched. Frontier decides and writes everything; after each
 * change the external engine works out the same history and the two are compared. Local developer servers only, off by default.
 * This file is the contract between the game server and the developer panel.
 *
 * GET  /api/dev/continuum/observe            -> ObserveList: every territory being watched, most recently active first
 * GET  /api/dev/continuum/observe?parcelId=X[&after=seq] -> ObserveView, or 404 { error } when that territory is not watched
 * POST /api/dev/continuum/observe/restart {} -> forgets the comparison and starts again from what the game shows now
 * 404 on the first path means the observer is off.
 */
import type { Buildings, Construction, TerritoryResource } from "./territory";
import { quantity, radd, rsub, verdictOf, type Quantity, type Rat, type ShadowRow, type ShadowVerdict } from "./continuumShadow";

export const OBSERVE_SCHEMA = "continuum-observe/1" as const;
export const OBSERVE_API = "/api/dev/continuum/observe";
/** The last events kept per territory. */
export const OBSERVE_MAX_EVENTS = 200;

/**
 * `timing`: further apart than rounding, but no further than not knowing the exact instant can explain. The game does not record
 * when it changes a plot's yield, richness or biome, so the observer only knows that it happened between two of its reads.
 */
export type ObserveVerdict = ShadowVerdict | "timing";
export interface ObserveRow extends Omit<ShadowRow, "verdict"> { timingBound: Quantity; verdict: ObserveVerdict }

export type ObserveKind = "watching" | "build" | "collect" | "terms-changed" | "construction-finished" | "clock-moved" | "restarted";
export interface ObserveEvent {
  seq: number;
  /** Wall-clock instant the game used, or for a change the game does not time, the instant the observer saw it. */
  atMs: string;
  kind: ObserveKind;
  label: string;
  verdict: ObserveVerdict;
  /** Set when this is the first event after which the two sides differ. */
  firstDifference: boolean;
  /** What each side gave the player since the event before (stored plus collected). */
  gained: ObserveRow[];
  /** What the game's stored amounts did at this instant, with no time passing. Not zero: a change was applied to past time. */
  jump: Record<TerritoryResource, Quantity> | null;
  /** The time since the event before. Null for the first event of a comparison. */
  interval: ObserveInterval | null;
  cost: ObserveCost;
}
export interface ObserveInterval {
  fromMs: string;
  /** The game's own rates and capacity at the start of the interval. A construction that finished inside it changed them on the way. */
  ratesPerMinute: Record<TerritoryResource, number>;
  capacity: number;
  /** The engine's ledger for the interval; `overflow` was lost because the store was full. The game does not record losses. Null without an answer. */
  engine: Record<TerritoryResource, { produced: Quantity; overflow: Quantity; collected: Quantity }> | null;
}
export interface ObserveCost {
  /** The game's whole action, database included. Null for a change the observer only noticed. */
  gameMs: number | null;
  /** What the observer added to that action. */
  hookMs: number | null;
  /** Events replayed from the start of the comparison, and the engine's own times. Null without an answer. */
  engine: { events: number; computeMs: number; roundTripMs: number } | null;
}

export interface ObserveSummary { parcelId: string; plotId: number; ownerId: string; verdict: ObserveVerdict; events: number; lastEventMs: string }
interface ObserveHead {
  schema: typeof OBSERVE_SCHEMA;
  source: "live-local-game" | "synthetic-fixture";
  engine: { connected: boolean; sha: string | null; reason: string | null };
  /** Median and largest, in ms, since the server started. `ownReadMs` is the observer's read of the game's bases, once a second. */
  performance: Record<"gameMs" | "hookMs" | "engineRoundTripMs" | "engineComputeMs" | "ownReadMs", { median: number; max: number; samples: number } | null>;
}
export interface ObserveList extends ObserveHead { territories: ObserveSummary[] }
export interface ObserveView extends ObserveHead {
  parcelId: string;
  plotId: number;
  ownerId: string;
  observedAtMs: string;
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
  /** For information: how each side splits the total. A whole unit can sit on the other side of a rounding edge. */
  stored: Record<TerritoryResource, { frontier: Quantity; continuum: Quantity | null }>;
  collected: Record<TerritoryResource, { frontier: Quantity; continuum: Quantity | null }>;
  /** Worst verdict over `total`. */
  verdict: ObserveVerdict;
  /** Only events after `after`, oldest first. */
  events: ObserveEvent[];
}

const abs = (r: Rat): Rat => (r.n < 0n ? { n: -r.n, d: r.d } : r);
export function observeRow(name: string, frontier: Rat, continuum: Rat | null, rounding: Rat, timing: Rat): ObserveRow {
  const head = { name, frontier: quantity(frontier), roundingBound: quantity(rounding), timingBound: quantity(timing) };
  if (!continuum) return { ...head, continuum: null, difference: null, verdict: "missing" };
  const d = rsub(frontier, continuum), plain = verdictOf(d, rounding);
  const verdict = plain === "different" && timing.n > 0n && verdictOf(abs(d), radd(rounding, timing)) !== "different" ? "timing" : plain;
  return { ...head, continuum: quantity(continuum), difference: quantity(d), verdict };
}
const ORDER: ObserveVerdict[] = ["equal", "rounding", "timing", "missing", "different"];
export const worstObserved = (vs: ObserveVerdict[]): ObserveVerdict => vs.reduce((a, b) => (ORDER.indexOf(b) > ORDER.indexOf(a) ? b : a), "equal" as ObserveVerdict);
