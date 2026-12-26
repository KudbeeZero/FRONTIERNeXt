/**
 * One territory of the real local game, followed from outside, one committed change at a time. The game's state is kept exactly
 * as the game wrote it and is settled by the game's own rule; the engine gets the same opening state, events and instants.
 * Nothing here can write, wait or read a clock: each change gives questions for the engine, which are answered later.
 */
import {
  BUILDING_TYPES, TERRITORY_RESOURCES, capacityOf, emptyStock, ratesPerMinute, settle, terrainOf,
  type BaseState, type Buildings, type Construction, type Stock, type Terrain, type TerritoryResource,
} from "@shared/territory";
import type { BiomeType } from "@shared/schema";
import { REWARD_PROGRESS_CAP, REWARD_ROLL_MINUTES } from "@shared/baseRewards";
import { exactly, fromWire, meant, quantity, radd, rat, rdiv, rmul, roundingBound, rsub, type Quantity, type Rat } from "@shared/continuumShadow";
import {
  OBSERVE_MAX_EVENTS, OBSERVE_SCHEMA, observeRow, worstObserved,
  type ObservedBase, type ObservedCommit, type ObservedPlot, type ObserveEvent, type ObserveHistory, type ObserveInterval, type ObserveReason, type ObserveRow, type ObserveTerms, type ObserveUncertainty, type ObserveView,
} from "@shared/continuumObserve";
import type { CommittedChange } from "./commitFeed";
import type { Observation } from "./observeHook";
import type { EngineAnswer, EngineReply } from "./shadowEngine";
import { EventLog, exactRates, termsOf } from "./shadowInput";

const ZERO = rat(0n);
const each = <T>(f: (r: TerritoryResource) => T) => Object.fromEntries(TERRITORY_RESOURCES.map((r) => [r, f(r)])) as Record<TerritoryResource, T>;
const larger = (a: Rat, b: Rat) => (a.n * b.d >= b.n * a.d ? a : b);
const positive = (a: Rat): Rat => (a.n < 0n ? { n: -a.n, d: a.d } : a);
const terrainFor = (p: ObservedPlot) => terrainOf(p.biome as BiomeType, p.richness, p.yieldMultiplier);
const sameTerrain = (a: Terrain, b: Terrain) => a.biome === b.biome && a.richness === b.richness && a.yield === b.yield;
export const stateOf = (b: ObservedBase): BaseState => ({ buildings: b.buildings, construction: b.construction ?? null, stock: { ...emptyStock(), ...b.stock }, accruedAt: b.accruedAt, rewardProgress: b.rewardProgress ?? 0 });
const nameOf = (b: string) => { const s = b.replace(/_/g, " "); return s[0].toUpperCase() + s.slice(1); };
const sameBuildings = (a: BaseState, b: BaseState) => BUILDING_TYPES.every((k) => (a.buildings[k] ?? 0) === (b.buildings[k] ?? 0));
const sameStock = (a: BaseState, b: BaseState) => TERRITORY_RESOURCES.every((r) => a.stock[r] === b.stock[r]) && (a.rewardProgress ?? 0) === (b.rewardProgress ?? 0);
const sameSite = (a: Construction | null, b: Construction | null) => a === b || (!!a && !!b && a.type === b.type && a.level === b.level && a.startedAt === b.startedAt && a.completesAt === b.completesAt);
export const sameState = (a: BaseState, b: BaseState) => a.accruedAt === b.accruedAt && sameBuildings(a, b) && sameStock(a, b) && sameSite(a.construction, b.construction);
/** The engine is asked from the start every time, so a comparison does not grow without end. */
const MAX_LOG = 1000, MAX_HISTORY = 1000;

interface Totals { game: Record<TerritoryResource, Rat>; progress: Rat }
interface Mark { wall: number; game: Totals; engine: EngineAnswer | null; rates: Stock; capacity: number }
type Judge = (game: Totals, answer: EngineAnswer | null, since?: { game: Totals; engine: EngineAnswer }) => ObserveRow[];
/** One question for the engine. `done` is called exactly once, in the order the questions were made. */
export interface Question { input: unknown; target: number; done(reply: EngineReply): void }
type Body = Omit<ObserveView, "schema" | "source" | "engine" | "health" | "performance" | "events" | "stale" | "missingReason">;
interface Cause { id: string; atSource: ObserveEvent["atSource"]; committedAtUs: string | null; lagMs: number | null; cost: { gameMs: number | null; hookMs: number | null } }

export class ObservedTerritory {
  readonly parcelId: string;
  readonly ownerId: string;
  readonly events: ObserveEvent[] = [];
  version = 0;
  gap: string | null = null;
  lastEventAt = 0;
  private seq = 0;
  private log!: EventLog;
  /** Engine time minus wall time. It grows when the developer tools move the game's clocks. */
  private offset = 0;
  /** Engine instant of the last event. */
  private last = 0;
  private since = 0;
  private base!: BaseState;
  private plot!: ObservedPlot;
  private terrain!: Terrain;
  /** What the engine has been told is standing and being built, in engine time. */
  private standing!: Buildings;
  private site: Construction | null = null;
  private collected: Stock = emptyStock();
  private rolls = 0;
  private settlements = 0;
  private largest = ZERO;
  private slowest: Rat | null = null;
  private timing = each(() => ZERO);
  private uncertainty: ObserveUncertainty[] = [];
  /** What the event being worked on has added to it. */
  private fresh: ObserveUncertainty[] = [];
  private rewardsComparable = true;
  private differed = false;
  /** Raised when the comparison starts again, so that late answers to the one before are not mixed in. */
  private run = 0;
  private mark!: Mark;
  private start!: ObserveHistory["start"];
  private commits: ObservedCommit[] = [];
  private complete = true;
  private latest: Body | null = null;
  private latestReason: string | null = "The engine has not answered yet.";

  constructor(plot: ObservedPlot, base: ObservedBase, now: number) {
    this.parcelId = plot.id;
    this.ownerId = base.ownerId;
    this.anchor(plot, base, now);
  }

  // ── The game's side ────────────────────────────────────────────────────────

  private anchor(plot: ObservedPlot, base: ObservedBase, wall: number) {
    this.plot = plot; this.terrain = terrainFor(plot); this.base = stateOf(base);
    const now = Math.max(wall, this.base.accruedAt), open = settle(this.base, this.terrain, now);
    this.run++; this.offset = 0; this.last = now; this.since = now;
    this.standing = open.buildings; this.site = open.construction;
    this.collected = emptyStock(); this.rolls = 0; this.settlements = 0; this.largest = ZERO; this.slowest = null;
    this.timing = each(() => ZERO); this.uncertainty = []; this.fresh = []; this.rewardsComparable = true; this.differed = false;
    this.start = { atMs: String(now), base, plot }; this.commits = []; this.complete = true; this.latest = null;
    this.log = new EventLog(now, termsOf(this.standing, this.terrain, this.site), { stock: each((r) => exactly(open.stock[r])), progress: exactly(open.rewardProgress ?? 0) });
    this.note();
    this.mark = this.markAt(now, this.totals(now), null);
  }
  /** Limits for rounding: the largest amount and the slowest mining rate seen. */
  private note() {
    this.settlements += 2;
    this.largest = [rat(BigInt(capacityOf(this.standing))), ...TERRITORY_RESOURCES.map((r) => exactly(this.base.stock[r]))].reduce(larger, this.largest);
    const rates = exactRates(this.standing, this.terrain);
    for (const r of [rates.iron, rates.crystal]) if (r.n > 0n && (!this.slowest || r.n * this.slowest.d < this.slowest.n * r.d)) this.slowest = r;
  }
  private totals(wall: number): Totals {
    const s = settle(this.base, this.terrain, wall);
    return { game: each((r) => radd(exactly(s.stock[r]), exactly(this.collected[r]))), progress: radd(exactly(s.rewardProgress ?? 0), rat(BigInt(this.rolls))) };
  }
  private markAt(wall: number, game: Totals, engine: EngineAnswer | null): Mark {
    const b = settle(this.base, this.terrain, wall).buildings;
    return { wall, game, engine, rates: ratesPerMinute(b, this.terrain), capacity: capacityOf(b) };
  }
  private termsAt(wall: number, terrain = this.terrain): ObserveTerms {
    const b = settle(this.base, terrain, wall).buildings;
    return { biome: terrain.biome, richness: terrain.richness, yield: terrain.yield, ratesPerMinute: ratesPerMinute(b, terrain), capacity: capacityOf(b) };
  }

  // ── The engine's side ──────────────────────────────────────────────────────

  /** Wall to engine time. The engine takes events in order; one that the game timed before the last is put right after it. */
  private at(wall: number, id: string) {
    const t = wall + this.offset;
    if (t >= this.last) return t;
    this.uncertain(id, "overlapping-actions", each((r) => exactRates(this.standing, this.terrain)[r]), this.last - t);
    return this.last;
  }
  private uncertain(eventId: string, reason: ObserveReason, perMinute: Record<TerritoryResource, Rat>, ms: number) {
    const bound = each((r) => rmul(positive(perMinute[r]), rdiv(exactly(ms), rat(60_000n))));
    this.timing = each((r) => radd(this.timing[r], bound[r]));
    const entry = { eventId, reason, ms, bound: each((r) => quantity(bound[r])) };
    this.uncertainty.push(entry); this.fresh.push(entry);
  }
  private shifted = (c: Construction | null): Construction | null => c && { ...c, startedAt: c.startedAt + this.offset, completesAt: c.completesAt + this.offset };
  private tell(t: number) {
    this.log.terms(t, termsOf(this.standing, this.terrain, this.site));
    this.last = t;
    this.note();
  }
  /** A construction that is over by `t` is told to the engine at its own instant, as the game's rule counts it. */
  private finishUntil(t: number, quietly = false): Question[] {
    if (!this.site || this.site.completesAt > t) return [];
    const done = this.site, at = Math.max(this.last, done.completesAt), wall = at - this.offset;
    const before = this.termsAt(Math.max(this.mark.wall, wall - 1));
    this.standing = { ...this.standing, [done.type]: done.level }; this.site = null;
    this.tell(at);
    if (quietly) return [];
    return [this.record("construction-completed", `${nameOf(done.type)} level ${done.level} completed`, wall, { ...OBSERVED, id: `done-${done.type}-${done.level}-${this.version}`, atSource: "game" }, { before })];
  }

  /** The limits as they are now; an answer that comes later is judged by them. */
  private judge(): Judge {
    const timing = this.timing, n = rat(BigInt(this.settlements + 2)), stock = roundingBound(this.settlements + 2, this.largest), rewards = this.rewardsComparable;
    const perMinute = this.slowest ? rmul(this.slowest, meant(REWARD_ROLL_MINUTES)) : null, extra = (x: Rat) => (perMinute ? rdiv(x, perMinute) : ZERO);
    const rounding = radd(roundingBound(this.settlements + 2, rat(BigInt(Math.ceil(REWARD_PROGRESS_CAP)) + BigInt(this.rolls))), extra(rmul(stock, n)));
    const total = (a: EngineAnswer, r: TerritoryResource) => radd(fromWire(a.state!.stock[r]), fromWire(a.totals![r].collected));
    const progress = (a: EngineAnswer) => radd(fromWire(a.state!.rewardProgress), rat(BigInt(a.rolls!)));
    const minus = (a: Rat, b: Rat | undefined) => (b ? rsub(a, b) : a);
    return (game, answer, since) => {
      const rows = TERRITORY_RESOURCES.map((r) => observeRow(r, minus(game.game[r], since?.game.game[r]), answer && minus(total(answer, r), since && total(since.engine, r)), stock, timing[r]));
      return rewards ? [...rows, observeRow("rare-drop progress", minus(game.progress, since?.game.progress), answer && minus(progress(answer), since && progress(since.engine)), rounding, extra(larger(timing.iron, timing.crystal)))] : rows;
    };
  }

  private record(kind: ObserveEvent["kind"], label: string, wall: number, cause: Cause, more: { jump?: Record<TerritoryResource, Quantity>; before?: ObserveTerms } = {}): Question {
    const game = this.totals(wall), judge = this.judge(), old = this.mark, mark = this.markAt(wall, game, null), run = this.run, target = Math.max(wall + this.offset, this.last), opening = kind === "watching" || kind === "restarted";
    const after = this.termsAt(wall), size = this.log.size, { cost, ...rest } = cause;
    const event: ObserveEvent = {
      seq: ++this.seq, ...rest, version: this.version, atMs: String(wall), kind, label, verdict: "pending", missingReason: null, firstDifference: false, gained: [], jump: more.jump ?? null,
      terms: { before: more.before ?? after, after }, uncertainty: this.fresh,
      interval: opening ? null : { fromMs: String(old.wall), ratesPerMinute: old.rates, capacity: old.capacity, engine: null }, cost: { ...cost, engine: null },
    };
    this.fresh = [];
    this.events.push(event);
    if (this.events.length > OBSERVE_MAX_EVENTS) this.events.shift();
    this.lastEventAt = wall; this.mark = mark;
    return {
      input: this.log.input(target), target,
      done: (reply) => {
        const answer = answered(reply), verdict = worstObserved(judge(game, answer).map((r) => r.verdict));
        mark.engine = answer;
        // Without the answer before, the engine's part of the step is unknown; the game's part is not.
        event.gained = opening || (answer && old.engine) ? judge(game, answer, opening ? undefined : { game: old.game, engine: old.engine! }) : judge({ game: each((r) => rsub(game.game[r], old.game.game[r])), progress: rsub(game.progress, old.game.progress) }, null);
        event.verdict = verdict;
        event.missingReason = reply.ok ? (answer ? null : "The engine could not process this history.") : reply.reason;
        if (run === this.run && verdict === "different" && !this.differed) event.firstDifference = this.differed = true;
        if (event.interval && old.engine) event.interval.engine = ledgerOf(answer, old.engine);
        if (reply.ok) event.cost.engine = { events: size, computeMs: reply.computeMs, roundTripMs: reply.roundTripMs };
      },
    };
  }

  // ── What the observer is told ──────────────────────────────────────────────

  begin(why: string | null = null): Question {
    this.gap = why;
    return this.record(why ? "restarted" : "watching", why ? `Comparison restarted: ${why}` : "Watching started", this.since, { ...OBSERVED, id: `start-${this.run}` });
  }
  restart(plot: ObservedPlot, base: ObservedBase, wall: number, why: string): Question {
    this.anchor(plot, base, wall);
    return this.begin(why);
  }

  /** Is this the game's own action, whose report must be waited for? Not when a plot changed or a developer tool moved a clock. */
  static expectsReport(c: CommittedChange) {
    const { before: b, after: a } = c.base;
    if (!a || !b || a.accruedAt < b.accruedAt || !sameTerrain(terrainFor(c.plot.before), terrainFor(c.plot.after))) return false;
    const [x, y] = [stateOf(b), stateOf(a)], onlyTheClock = x.accruedAt === y.accruedAt && sameStock(x, y) && !x.construction === !y.construction;
    return !sameState(x, y) && !onlyTheClock;
  }

  /** One committed change. `wall` is its commit instant in whole milliseconds. */
  apply(c: CommittedChange, o: Observation | null, wall: number): Question[] {
    const { before, after } = c.base as { before: ObservedBase | null; after: ObservedBase };
    this.version++;
    if (this.log.size >= MAX_LOG) return [this.restart(c.plot.after, after, wall, `it had reached ${MAX_LOG} events`)];
    if (!before || !sameState(this.base, stateOf(before)) || !sameTerrain(this.terrain, terrainFor(c.plot.before))) return [this.restart(c.plot.after, after, wall, "a change of the game's data was not reported")];
    this.commits.push({
      version: this.version, transaction: c.transaction, committedAtUs: c.atUs, committedAtSource: c.atSource, base: c.base, plot: c.plot,
      action: o && { kind: o.kind, moved: o.moved, rolls: o.rolls },
    });
    if (this.commits.length > MAX_HISTORY) { this.commits.shift(); this.complete = false; }
    const cause: Cause = { id: c.transaction, atSource: c.atSource, committedAtUs: c.atUs, lagMs: Math.max(0, c.receivedAt - Number(c.atUs) / 1000), cost: { gameMs: o?.gameMs ?? null, hookMs: o?.hookMs ?? null } };
    const a = this.base, b = stateOf(after), next = terrainFor(c.plot.after), out: Question[] = [];
    this.plot = c.plot.after;
    if (!sameState(a, b)) out.push(...this.baseChanged(a, b, o, wall, cause, !sameTerrain(this.terrain, next)));
    if (!sameTerrain(this.terrain, next)) out.push(...this.termsChanged(next, c, wall, cause));
    return out;
  }

  private baseChanged(a: BaseState, b: BaseState, o: Observation | null, wall: number, cause: Cause, withTerms: boolean): Question[] {
    const at = b.accruedAt, byGame: Cause = { ...cause, atSource: "game" };
    if (o && o.kind !== "other") {
      const t = this.at(at, cause.id), out = this.finishUntil(t);
      this.base = b;
      if (o.kind === "build") {
        this.standing = b.buildings; this.site = this.shifted(b.construction);
        this.tell(t);
        return [...out, this.record("build", `Build ${nameOf(b.construction!.type).toLowerCase()} level ${b.construction!.level}`, t - this.offset, byGame)];
      }
      const mined = (o.moved.iron ?? 0) + (o.moved.fuel ?? 0) + (o.moved.crystal ?? 0);
      // The game keeps the progress when the player has no room for a drop. The engine does not know about room.
      if (mined > 0 && o.rolls === 0 && (this.standing.mine ?? 0) > 0 && (b.rewardProgress ?? 0) + 1e-9 >= 1) this.rewardsComparable = false;
      this.rolls += o.rolls;
      for (const r of TERRITORY_RESOURCES) this.collected[r] += o.moved[r] ?? 0;
      this.log.collect(t); this.last = t; this.note();
      return [...out, this.record("collect", "Collect", t - this.offset, byGame)];
    }
    // The game wrote down its production without moving anything, to change the terms from here on. No event for the engine.
    if (withTerms && at >= a.accruedAt && sameState(settle(a, this.terrain, at), b)) {
      const out = this.finishUntil(this.at(at, cause.id));
      this.base = b; this.note();
      return out;
    }
    const moved = a.accruedAt - at, ca = a.construction, cb = b.construction;
    if (sameBuildings(a, b) && sameStock(a, b) && !ca === !cb && (!ca || (ca.type === cb!.type && ca.level === cb!.level))) {
      const sooner = ca ? ca.completesAt - cb!.completesAt : moved;
      if (moved > 0 && sooner === moved) { // every clock of the base was moved back by the same amount: for this base, that much time has passed
        const out = this.finishUntil(this.at(wall, cause.id));
        this.base = b; this.offset += moved;
        return [...out, ...this.finishUntil(wall + this.offset), this.record("clock-moved", `Developer tool: ${Math.round(moved / 60_000)} min passed`, wall, cause)];
      }
      if (moved === 0) { // only the construction's end was moved
        const t = this.at(wall, cause.id);
        this.base = b; this.site = this.shifted(cb);
        // If it is over already, the engine hears of it at its own end, or as soon after the last event as it can.
        if (this.site!.completesAt <= t) this.finishUntil(t, true); else this.tell(t);
        return [this.record("construction-finished", `Developer tool: ${nameOf(cb!.type).toLowerCase()} finished early`, wall, cause)];
      }
    }
    // Neither the game's rule nor a reported action gives this state. It is not explained away: the amounts stay in the difference.
    const t = this.at(Math.max(wall, at), cause.id), out = this.finishUntil(t), now = t - this.offset, was = settle(a, this.terrain, now), is = settle(b, this.terrain, now);
    this.base = b;
    if (!sameBuildings(was, is) || !sameSite(was.construction, is.construction)) { this.standing = is.buildings; this.site = this.shifted(is.construction); this.tell(t); }
    this.note();
    return [...out, this.record("unexplained", "The game's data changed and no action reported it", now, cause, { jump: each((r) => quantity(rsub(exactly(is.stock[r]), exactly(was.stock[r])))) })];
  }

  private termsChanged(next: Terrain, c: CommittedChange, wall: number, cause: Cause): Question[] {
    const old = this.terrain, settledByGame = c.base.before!.accruedAt !== c.base.after!.accruedAt;
    // A game that settles before it changes the terms has written down the instant itself. Otherwise the commit is the instant.
    const now = settledByGame ? this.base.accruedAt : wall, t = this.at(now, cause.id), out = this.finishUntil(t), before = this.termsAt(now, old);
    const was = settle(this.base, old, now), is = settle(this.base, next, now), [r0, r1] = [exactRates(this.standing, old), exactRates(this.standing, next)], step = each((r) => rsub(r1[r], r0[r]));
    if (!settledByGame) {
      if (c.atSource === "commit") this.uncertain(cause.id, "engine-milliseconds", step, Number(BigInt(c.atUs) % 1000n) / 1000);
      else this.uncertain(cause.id, "commit-time-unavailable", step, Math.max(0, c.receivedAt - Number(c.atUs) / 1000));
    }
    this.terrain = next;
    this.tell(t);
    const what = [next.biome !== old.biome && `${old.biome} to ${next.biome}`, next.richness !== old.richness && `richness ${old.richness} to ${next.richness}`, next.yield !== old.yield && `yield ${old.yield} to ${next.yield}`].filter(Boolean).join(", ");
    return [...out, this.record("terms-changed", `Plot changed: ${what}`, now, settledByGame ? { ...cause, atSource: "game" } : cause, { before, jump: each((r) => quantity(rsub(exactly(is.stock[r]), exactly(was.stock[r])))) })];
  }

  // ── What it shows ──────────────────────────────────────────────────────────

  /** Questions for the state at `now`. When the last is answered, `shown` has it. */
  look(now: number): Question[] {
    const wall = Math.max(now, this.mark.wall, this.last - this.offset), out = this.finishUntil(wall + this.offset), game = this.totals(wall), judge = this.judge(), run = this.run, target = wall + this.offset;
    const s = settle(this.base, this.terrain, wall), { biome, richness } = this.terrain, collected = { ...this.collected };
    const fixed = {
      parcelId: this.parcelId, plotId: this.plot.plotId, ownerId: this.ownerId, version: this.version, observedAtMs: String(wall), watchingSinceMs: String(this.since), lastSettledAtMs: String(this.base.accruedAt), gap: this.gap, uncertainty: [...this.uncertainty],
      territory: { biome, richness, yield: this.terrain.yield, capacity: capacityOf(s.buildings), ratesPerMinute: ratesPerMinute(s.buildings, this.terrain), buildings: s.buildings, construction: s.construction },
    };
    return [...out, {
      input: this.log.input(target), target,
      done: (reply) => {
        if (run !== this.run) return;
        const answer = answered(reply), total = judge(game, answer);
        this.latestReason = reply.ok ? (answer ? null : "The engine could not process this history.") : reply.reason;
        if (!answer && this.latest?.ledger) return; // keep the last finished comparison; it is shown as stale
        this.latest = {
          ...fixed, ledger: ledgerOf(answer, null), total, verdict: worstObserved(total.map((r) => r.verdict)),
          stored: each((r) => ({ frontier: quantity(exactly(s.stock[r])), continuum: answer && quantity(fromWire(answer.state!.stock[r])) })),
          collected: each((r) => ({ frontier: quantity(exactly(collected[r])), continuum: answer && quantity(fromWire(answer.totals![r].collected)) })),
        };
      },
    }];
  }
  /** The last finished comparison, or null before the first. */
  shown(after: number) {
    return this.latest && { ...this.latest, missingReason: this.latestReason, stale: this.latestReason !== null || this.latest.version !== this.version, events: this.events.filter((e) => e.seq > after) };
  }
  history(): ObserveHistory { return { schema: OBSERVE_SCHEMA, parcelId: this.parcelId, start: this.start, complete: this.complete, commits: this.commits }; }
  summary() {
    return { parcelId: this.parcelId, plotId: this.plot.plotId, ownerId: this.ownerId, verdict: this.events.at(-1)?.verdict ?? "pending" as const, events: this.seq, lastEventMs: String(this.lastEventAt) };
  }
}
const OBSERVED: Omit<Cause, "id"> = { atSource: "observer", committedAtUs: null, lagMs: null, cost: { gameMs: null, hookMs: null } };
/** Produced, lost and collected on the engine's side, since `old` or since the start. */
function ledgerOf(answer: EngineAnswer | null, old: EngineAnswer | null): ObserveInterval["engine"] {
  if (!answer) return null;
  const part = (r: TerritoryResource, k: "produced" | "overflow" | "collected") => quantity(rsub(fromWire(answer.totals![r][k]), old ? fromWire(old.totals![r][k]) : ZERO));
  return each((r) => ({ produced: part(r, "produced"), overflow: part(r, "overflow"), collected: part(r, "collected") }));
}
const answered = (r: EngineReply): EngineAnswer | null => (r.ok && r.output.processed ? r.output : null);
