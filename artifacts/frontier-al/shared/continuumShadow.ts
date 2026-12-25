/**
 * Continuum shadow mode (`continuum-shadow/1`): a synthetic, playable territory in a throwaway local database. Frontier's own
 * code decides everything; the external engine is given the same events and only watched. It never gets a database handle,
 * and nothing it says is written anywhere. This file is the contract between the local server and the lab page.
 *
 * Numbers: every quantity is an exact fraction. `text` is for reading only and never decides a verdict.
 */
import { type Buildings, type BuildingType, type Construction, type TerritoryResource } from "./territory";
import { float64ExactDecimal } from "./continuumLab";

export const SHADOW_SCHEMA = "continuum-shadow/1" as const;
export const SHADOW_API = {
  /** GET: the current view. */
  view: "/api/dev/continuum/shadow",
  /** POST { action }: one ShadowAction; answers the new view, or 409 { error } when the game refuses. */
  act: "/api/dev/continuum/shadow/act",
  /** POST { scenario? }: a new synthetic territory with an empty history. */
  reset: "/api/dev/continuum/shadow/reset",
  /** POST: plays the whole history again on a new territory and compares the end states. Answers ShadowReplay. */
  replay: "/api/dev/continuum/shadow/replay",
  /** POST: stops the engine process and starts a new one, then answers the view. The session is kept. */
  restartEngine: "/api/dev/continuum/shadow/restart-engine",
} as const;

export type ShadowAction =
  /** The player is away (or waits) for this long. */
  | { kind: "wait"; ms: number }
  | { kind: "build"; building: BuildingType }
  | { kind: "collect" }
  | { kind: "yield-upgrade" }
  | { kind: "sabotage" }
  | { kind: "terraform-boost" }
  | { kind: "terraform-desert" }
  | { kind: "orbital-strike" };
/** quiet: a small base that is left alone. hub: a developed base that is worked all the time. Same rules, same actions. */
export const SHADOW_SCENARIOS = ["quiet", "hub"] as const;
export type ShadowScenario = (typeof SHADOW_SCENARIOS)[number];
export const SHADOW_MAX_WAIT_MS = 30 * 86_400_000;

export interface Fraction { num: string; den: string }
export interface Quantity extends Fraction { text: string }

/**
 * equal: the same number. rounding: not equal, and no further apart than float64 rounding can explain; the bound is worked out
 * from the number of operations and the size of the numbers (roundingBound) and sent with the row. different: anything larger.
 * missing: the engine gave no answer.
 */
export type ShadowVerdict = "equal" | "rounding" | "different" | "missing";
export interface ShadowRow { name: string; frontier: Quantity; continuum: Quantity | null; difference: Quantity | null; roundingBound: Quantity; verdict: ShadowVerdict }

/** What happened since the step before. `rates` and `capacity` are the ones in force up to this step. */
export interface ShadowInterval {
  fromMs: string;
  toMs: string;
  ratesPerMinute: Record<TerritoryResource, number>;
  capacity: number;
  /** The engine's ledger for the interval. Null without an answer. */
  engine: Record<TerritoryResource, { produced: Quantity; overflow: Quantity; collected: Quantity }> | null;
  /**
   * What each side added to the player's side of things: change in stored plus collected. For the engine this is produced minus
   * overflow. Frontier gaining or losing something in an interval of zero length means a change was applied to past time.
   */
  gained: ShadowRow[];
}

export interface ShadowStep {
  seq: number;
  atMs: string;
  /** Two things happen by themselves during a wait; each gets its own step at its own instant. */
  action: ShadowAction | { kind: "sabotage-ends" } | { kind: "construction-finished"; building: BuildingType; level: number };
  label: string;
  /** The game's refusal, when it refused. A refused action is not sent to the engine as an event. */
  refused: string | null;
  /** Worst verdict over all rows after this step. */
  verdict: ShadowVerdict;
  /** Set on the first step after which a row was `different`. */
  firstDifference: string | null;
  /** Null for a refused action. */
  interval: ShadowInterval | null;
  stored: ShadowRow[];
  cost: ShadowCost | null;
}

export interface ShadowCost {
  /** Frontier's own action: wall time and SQL statements, including reading the result back. */
  gameMs: number;
  sqlStatements: number;
  /** Events the engine replayed from the start of the session, and its times. Null without an answer. */
  engine: { events: number; parseMs: number; prepareMs: number; computeMs: number; roundTripMs: number } | null;
}

export interface ShadowView {
  schema: typeof SHADOW_SCHEMA;
  sessionId: string;
  scenario: ShadowScenario;
  startedAtMs: string;
  nowMs: string;
  engine: { connected: boolean; sha: string | null; reason: string | null };
  territory: {
    biome: string; richness: number; yield: number; capacity: number; power: { supply: number; demand: number; efficiency: number };
    buildings: Buildings; construction: Construction | null; ratesPerMinute: Record<TerritoryResource, number>;
    inventory: Record<TerritoryResource, number>;
  };
  /** Stored now, per resource, plus reward progress. */
  stored: ShadowRow[];
  /** Collected since the start, per resource, plus reward rolls paid. */
  collected: ShadowRow[];
  /** The engine's ledger. `holds` is recomputed here from the fractions: start + produced = stored + collected + overflow. */
  ledger: { resource: TerritoryResource; start: Quantity; produced: Quantity; collected: Quantity; overflow: Quantity; stored: Quantity; holds: boolean }[];
  checks: { name: string; ok: boolean; detail: string }[];
  verdict: ShadowVerdict;
  steps: ShadowStep[];
  /** Every action the page may offer now, with the reason when the game would refuse it. */
  actions: { action: ShadowAction; label: string; blocked: string | null }[];
}

export interface ShadowReplay { schema: typeof SHADOW_SCHEMA; steps: number; identical: boolean; original: string; replayed: string }

// ── Exact fractions ───────────────────────────────────────────────────────────

export interface Rat { n: bigint; d: bigint }
const gcd = (a: bigint, b: bigint): bigint => { a = a < 0n ? -a : a; while (b) [a, b] = [b, a % b]; return a; };
export const rat = (n: bigint, d = 1n): Rat => { if (d < 0n) { n = -n; d = -d; } const g = gcd(n, d) || 1n; return { n: n / g, d: d / g }; };
export const radd = (a: Rat, b: Rat) => rat(a.n * b.d + b.n * a.d, a.d * b.d);
export const rsub = (a: Rat, b: Rat) => rat(a.n * b.d - b.n * a.d, a.d * b.d);
export const rmul = (a: Rat, b: Rat) => rat(a.n * b.n, a.d * b.d);
export const rdiv = (a: Rat, b: Rat) => rat(a.n * b.d, a.d * b.n);

const ofDecimal = (value: string): Rat => { const [i, f = ""] = value.split("."); return rat(BigInt(i + f), 10n ** BigInt(f.length)); };
/** The exact value of the double. */
export const exactly = (x: number): Rat => ofDecimal(float64ExactDecimal(x).value);
/** The number a rule or a player means: 0.8, not the double nearest to it. */
export const meant = (x: number): Rat => {
  const [m, e = "0"] = String(x).split("e");
  const k = Number(e), v = ofDecimal(m);
  return k >= 0 ? rat(v.n * 10n ** BigInt(k), v.d) : rat(v.n, v.d * 10n ** BigInt(-k));
};
export const fromWire = (f: Fraction): Rat => {
  if (!/^-?\d+$/.test(f?.num ?? "") || !/^[1-9]\d*$/.test(f?.den ?? "")) throw new Error("the engine sent a value that is not a fraction");
  return rat(BigInt(f.num), BigInt(f.den));
};
export const toWire = (r: Rat): Fraction => ({ num: String(r.n), den: String(r.d) });

/** For reading: up to `places` decimals, cut and marked with an ellipsis when more follow; tiny values in scientific form. */
export function textOf(r: Rat, places = 6): string {
  if (r.n === 0n) return "0";
  const sign = r.n < 0n ? "-" : "", n = r.n < 0n ? -r.n : r.n;
  const scaled = (n * 10n ** BigInt(places)) / r.d;
  if (scaled === 0n) {
    let e = 0, v = n;
    while (v < r.d) { v *= 10n; e++; }
    const digits = String((v * 100n) / r.d);
    return `${sign}${digits[0]}.${digits.slice(1)}e-${e}`;
  }
  const s = String(scaled).padStart(places + 1, "0");
  const cut = (n * 10n ** BigInt(places)) % r.d !== 0n;
  const frac = s.slice(-places).replace(/0+$/, "");
  return `${sign}${s.slice(0, -places)}${cut ? `.${s.slice(-places)}…` : frac ? `.${frac}` : ""}`;
}
export const quantity = (r: Rat): Quantity => ({ ...toWire(r), text: textOf(r) });

const abs = (r: Rat): Rat => ({ n: r.n < 0n ? -r.n : r.n, d: r.d });
const above = (a: Rat, b: Rat) => a.n * b.d > b.n * a.d;

/**
 * The most that float64 rounding can move a stored amount. One settlement computes a rate, a time and a sum in at most 24
 * rounded operations (counting inputs such as 0.8 that no double holds), each off by at most 2^-53 of numbers no larger than
 * `largest`; errors of `settlements` settlements add up.
 */
export const roundingBound = (settlements: number, largest: Rat): Rat => rmul(rat(24n * BigInt(settlements), 2n ** 53n), largest);

export function verdictOf(difference: Rat, bound: Rat): ShadowVerdict {
  if (difference.n === 0n) return "equal";
  return above(abs(difference), bound) ? "different" : "rounding";
}
const ORDER: ShadowVerdict[] = ["equal", "rounding", "missing", "different"];
export const worst = (vs: ShadowVerdict[]): ShadowVerdict => vs.reduce((a, b) => (ORDER.indexOf(b) > ORDER.indexOf(a) ? b : a), "equal" as ShadowVerdict);

export function row(name: string, frontier: Rat, continuum: Rat | null, bound: Rat): ShadowRow {
  const roundingBound = quantity(bound);
  if (!continuum) return { name, frontier: quantity(frontier), continuum: null, difference: null, roundingBound, verdict: "missing" };
  const d = rsub(frontier, continuum);
  return { name, frontier: quantity(frontier), continuum: quantity(continuum), difference: quantity(d), roundingBound, verdict: verdictOf(d, bound) };
}

export const isShadowAction = (x: unknown): x is ShadowAction => {
  const a = x as ShadowAction;
  if (!a || typeof a !== "object") return false;
  if (a.kind === "wait") return Number.isInteger(a.ms) && a.ms > 0 && a.ms <= SHADOW_MAX_WAIT_MS;
  if (a.kind === "build") return ["headquarters", "mine", "farm", "power_plant", "warehouse", "research_facility"].includes(a.building);
  return ["collect", "yield-upgrade", "sabotage", "terraform-boost", "terraform-desert", "orbital-strike"].includes((a as { kind: string }).kind);
};
