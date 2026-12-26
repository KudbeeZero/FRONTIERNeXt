/**
 * One territory of the real local game, followed from outside. The game's state is kept exactly as the game wrote it and is
 * settled by the game's own rule; the engine gets the same opening state, events and instants. Nothing here can write.
 */
import {
  BUILDING_TYPES, TERRITORY_RESOURCES, capacityOf, emptyStock, ratesPerMinute, settle, terrainOf,
  type BaseState, type Buildings, type Construction, type Stock, type Terrain, type TerritoryResource,
} from "@shared/territory";
import { REWARD_PROGRESS_CAP, REWARD_ROLL_MINUTES } from "@shared/baseRewards";
import { exactly, fromWire, meant, quantity, radd, rat, rdiv, rmul, roundingBound, rsub, type Quantity, type Rat } from "@shared/continuumShadow";
import { OBSERVE_MAX_EVENTS, observeRow, worstObserved, type ObserveEvent, type ObserveInterval, type ObserveKind, type ObserveRow, type ObserveView } from "@shared/continuumObserve";
import type { BaseRow, PlotRow } from "../territory/store";
import type { Observation } from "./observeHook";
import type { EngineAnswer, EngineReply, ShadowEngine } from "./shadowEngine";
import { EventLog, exactRates, termsOf } from "./shadowInput";

const ZERO = rat(0n);
const each = <T>(f: (r: TerritoryResource) => T) => Object.fromEntries(TERRITORY_RESOURCES.map((r) => [r, f(r)])) as Record<TerritoryResource, T>;
const larger = (a: Rat, b: Rat) => (a.n * b.d >= b.n * a.d ? a : b);
const positive = (a: Rat): Rat => (a.n < 0n ? { n: -a.n, d: a.d } : a);
const terrainFor = (p: PlotRow) => terrainOf(p.biome, p.richness, p.yieldMultiplier);
const nameOf = (b: string) => { const s = b.replace(/_/g, " "); return s[0].toUpperCase() + s.slice(1); };
/** The engine is asked from the start every time, so a comparison does not grow without end. */
const MAX_LOG = 1000;

interface Totals { game: Record<TerritoryResource, Rat>; progress: Rat }

export class ObservedTerritory {
  readonly parcelId: string;
  readonly ownerId: string;
  readonly events: ObserveEvent[] = [];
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
  private plot!: PlotRow;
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
  private rewardsComparable = true;
  private differed = false;
  private mark!: { wall: number; game: Totals; engine: EngineAnswer | null; rates: Stock; capacity: number };
  /** A state in the database that is not the one last seen: a write in progress, unless it is still there at the next read. */
  private unexplained = false;

  constructor(plot: PlotRow, base: BaseRow, now: number, private readonly engine: ShadowEngine) {
    this.parcelId = plot.id;
    this.ownerId = base.ownerId;
    this.anchor(plot, base.state, now);
  }

  // ── The game's side ────────────────────────────────────────────────────────

  private anchor(plot: PlotRow, state: BaseState, now: number) {
    this.plot = plot; this.terrain = terrainFor(plot); this.base = state;
    const open = settle(state, this.terrain, now);
    this.offset = 0; this.last = now; this.since = now;
    this.standing = open.buildings; this.site = open.construction;
    this.collected = emptyStock(); this.rolls = 0; this.settlements = 0; this.largest = ZERO; this.slowest = null;
    this.timing = each(() => ZERO); this.rewardsComparable = true; this.differed = false; this.unexplained = false;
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

  private markAt(wall: number, game: Totals, engine: EngineAnswer | null) {
    const b = settle(this.base, this.terrain, wall).buildings;
    return { wall, game, engine, rates: ratesPerMinute(b, this.terrain), capacity: capacityOf(b) };
  }

  // ── The engine's side ──────────────────────────────────────────────────────

  private at(wall: number) {
    const t = Math.max(wall + this.offset, this.last);
    const late = t - (wall + this.offset);
    // Two things were seen in the other order than they were timed: that much time is uncertain.
    if (late > 0) { const rates = exactRates(this.standing, this.terrain); this.uncertain(each((r) => rates[r]), late); }
    return t;
  }
  private uncertain(perMinute: Record<TerritoryResource, Rat>, ms: number) {
    this.timing = each((r) => radd(this.timing[r], rmul(positive(perMinute[r]), rat(BigInt(Math.ceil(ms)), 60_000n))));
  }
  private shifted = (c: Construction | null): Construction | null => c && { ...c, startedAt: c.startedAt + this.offset, completesAt: c.completesAt + this.offset };
  private tell(t: number) {
    this.log.terms(t, termsOf(this.standing, this.terrain, this.site));
    this.last = t;
    this.note();
  }
  /** A construction that is done by `t` is told to the engine at its own instant, as the game's rule counts it. */
  private finishUntil(t: number) {
    if (!this.site || this.site.completesAt > t) return;
    const done = this.site;
    this.standing = { ...this.standing, [done.type]: done.level }; this.site = null;
    this.tell(Math.max(this.last, done.completesAt));
  }

  private rowsOf(game: Totals, answer: EngineAnswer | null, since?: { game: Totals; engine: EngineAnswer }): ObserveRow[] {
    const total = (a: EngineAnswer, r: TerritoryResource) => radd(fromWire(a.state!.stock[r]), fromWire(a.totals![r].collected));
    const progress = (a: EngineAnswer) => radd(fromWire(a.state!.rewardProgress), rat(BigInt(a.rolls!)));
    const stock = roundingBound(this.settlements + 2, this.largest), minus = (a: Rat, b: Rat | undefined) => (b ? rsub(a, b) : a);
    const rows = TERRITORY_RESOURCES.map((r) => observeRow(r, minus(game.game[r], since?.game.game[r]), answer && minus(total(answer, r), since && total(since.engine, r)), stock, this.timing[r]));
    if (!this.rewardsComparable) return rows;
    const n = rat(BigInt(this.settlements + 2)), perMinute = this.slowest ? rmul(this.slowest, meant(REWARD_ROLL_MINUTES)) : null;
    const extra = (x: Rat) => (perMinute ? rdiv(x, perMinute) : ZERO);
    const rounding = radd(roundingBound(this.settlements + 2, rat(BigInt(Math.ceil(REWARD_PROGRESS_CAP)) + BigInt(this.rolls))), extra(rmul(stock, n)));
    return [...rows, observeRow("rare-drop progress", minus(game.progress, since?.game.progress), answer && minus(progress(answer), since && progress(since.engine)), rounding, extra(larger(this.timing.iron, this.timing.crystal)))];
  }

  private async record(kind: ObserveKind, label: string, wall: number, cost: { gameMs: number | null; hookMs: number | null }, jump: Record<TerritoryResource, Quantity> | null = null) {
    const reply = await this.ask(wall), answer = answered(reply), game = this.totals(wall);
    const verdict = worstObserved(this.rowsOf(game, answer).map((r) => r.verdict));
    const first = verdict === "different" && !this.differed;
    this.differed ||= first;
    const old = this.mark;
    this.events.push({
      seq: ++this.seq, atMs: String(wall), kind, label, verdict, firstDifference: first, jump,
      interval: kind === "watching" || kind === "restarted" ? null : { fromMs: String(old.wall), ratesPerMinute: old.rates, capacity: old.capacity, engine: ledgerOf(answer, old.engine) },
      gained: old.engine ? this.rowsOf(game, answer, { game: old.game, engine: old.engine }) : this.rowsOf(game, answer),
      cost: { ...cost, engine: reply.ok ? { events: this.log.size, computeMs: reply.computeMs, roundTripMs: reply.roundTripMs } : null },
    });
    if (this.events.length > OBSERVE_MAX_EVENTS) this.events.shift();
    this.lastEventAt = wall;
    this.mark = this.markAt(wall, game, answer);
  }
  private ask(wall: number): Promise<EngineReply> {
    const t = Math.max(wall + this.offset, this.last);
    this.finishUntil(t);
    return this.engine.ask(this.log.input(Math.max(t, this.last)));
  }

  // ── What the observer is told ──────────────────────────────────────────────

  begin(now: number) { return this.record("watching", "Watching started", now, NOTICED); }
  async restart(plot: PlotRow, state: BaseState, now: number, why: string, kind: ObserveKind = "restarted") {
    this.gap = why;
    this.anchor(plot, state, now);
    await this.record(kind, `Comparison restarted: ${why}`, now, NOTICED);
  }

  /** The game committed a build, a collection or a first write of this base. */
  async observe(o: Observation, lastReadAt: number) {
    const at = o.after.accruedAt, cost = { gameMs: o.gameMs, hookMs: o.hookMs };
    if (this.log.size >= MAX_LOG) return this.restart(o.plot, o.after, at, `after ${MAX_LOG} events`);
    if (!(await this.follow(o.plot, o.before, lastReadAt, at))) return this.restart(o.plot, o.after, at, "the game's data was changed in a way that was not seen");
    if (o.kind === "other") return this.restart(o.plot, o.after, at, "the base was written anew");
    const t = this.at(at);
    this.finishUntil(t);
    this.plot = o.plot; this.unexplained = false;
    if (o.kind === "build") {
      this.standing = o.after.buildings; this.site = this.shifted(o.after.construction);
      this.base = o.after;
      this.tell(t);
      const c = o.after.construction!;
      return this.record("build", `Build ${nameOf(c.type).toLowerCase()} level ${c.level}`, at, cost);
    }
    const mined = (o.moved.iron ?? 0) + (o.moved.fuel ?? 0) + (o.moved.crystal ?? 0);
    // The game keeps the progress when the player has no room for a drop. The engine does not know about room.
    if (mined > 0 && o.rolls === 0 && (this.standing.mine ?? 0) > 0 && (o.after.rewardProgress ?? 0) + 1e-9 >= 1) this.rewardsComparable = false;
    this.base = o.after; this.rolls += o.rolls;
    for (const r of TERRITORY_RESOURCES) this.collected[r] += o.moved[r] ?? 0;
    this.log.collect(t); this.last = t; this.note();
    return this.record("collect", "Collect", at, cost);
  }

  /** One of the observer's own reads. Between the read before (`from`) and this one (`now`) anything may have changed. */
  async read(plot: PlotRow, base: BaseRow, from: number, now: number) {
    if (await this.follow(plot, base, from, now)) { this.unexplained = false; return; }
    if (!this.unexplained) { this.unexplained = true; return; } // perhaps a write whose report is still on its way
    await this.restart(plot, base.state, now, "the game's data was changed in a way that was not seen");
  }

  /** Explains the step from the state last seen to this one. False: it cannot be explained. */
  private async follow(plot: PlotRow, row: BaseRow | null, from: number, now: number): Promise<boolean> {
    const a = this.base, b = row?.state;
    if (!b || row.ownerId !== this.ownerId) return false;
    const same = BUILDING_TYPES.every((k) => (a.buildings[k] ?? 0) === (b.buildings[k] ?? 0)) && TERRITORY_RESOURCES.every((r) => a.stock[r] === b.stock[r]) && (a.rewardProgress ?? 0) === (b.rewardProgress ?? 0);
    const ca = a.construction, cb = b.construction, moved = a.accruedAt - b.accruedAt;
    if (!same || moved < 0 || !ca !== !cb || (ca && cb && (ca.type !== cb.type || ca.level !== cb.level))) return false;
    const sooner = ca && cb ? ca.completesAt - cb.completesAt : moved;
    if (moved > 0) { // every clock of the base was moved back by the same amount: for this base, that much time has passed
      if (sooner !== moved) return false;
      this.base = b; this.offset += moved;
      await this.record("clock-moved", `Developer tool: ${Math.round(moved / 60_000)} min passed`, now, NOTICED);
    } else if (sooner !== 0) { // only the construction's end was moved
      this.base = b;
      const t = this.at(now), end = cb!.completesAt + this.offset;
      this.site = this.shifted(cb);
      // If it is over already, the engine hears of it at its own end, or as soon after the last event as it can.
      if (end <= t) this.finishUntil(t); else this.tell(t);
      await this.record("construction-finished", `Developer tool: ${nameOf(cb!.type).toLowerCase()} finished early`, now, NOTICED);
    }
    const next = terrainFor(plot), old = this.terrain;
    if (next.biome !== old.biome || next.richness !== old.richness || next.yield !== old.yield) {
      const t = this.at(now);
      this.finishUntil(t);
      const before = settle(this.base, old, now), after = settle(this.base, next, now);
      const [was, is] = [exactRates(this.standing, old), exactRates(this.standing, next)];
      this.uncertain(each((r) => rsub(is[r], was[r])), now - from);
      const what = [next.biome !== old.biome && `${old.biome} to ${next.biome}`, next.richness !== old.richness && `richness ${old.richness} to ${next.richness}`, next.yield !== old.yield && `yield ${old.yield} to ${next.yield}`].filter(Boolean).join(", ");
      this.plot = plot; this.terrain = next;
      this.tell(t);
      await this.record("terms-changed", `Plot changed: ${what}`, now, NOTICED, each((r) => quantity(rsub(exactly(after.stock[r]), exactly(before.stock[r])))));
    }
    return true;
  }

  async view(now: number, after: number): Promise<Omit<ObserveView, "schema" | "source" | "engine" | "performance">> {
    const answer = answered(await this.ask(now)), s = settle(this.base, this.terrain, now), total = this.rowsOf(this.totals(now), answer);
    const { biome, richness } = this.terrain;
    return {
      parcelId: this.parcelId, plotId: this.plot.plotId, ownerId: this.ownerId, observedAtMs: String(now), watchingSinceMs: String(this.since), lastSettledAtMs: String(this.base.accruedAt), gap: this.gap,
      territory: { biome, richness, yield: this.terrain.yield ?? 1, capacity: capacityOf(s.buildings), ratesPerMinute: ratesPerMinute(s.buildings, this.terrain), buildings: s.buildings, construction: s.construction },
      ledger: ledgerOf(answer, null),
      total, verdict: worstObserved(total.map((r) => r.verdict)),
      stored: each((r) => ({ frontier: quantity(exactly(s.stock[r])), continuum: answer && quantity(fromWire(answer.state!.stock[r])) })),
      collected: each((r) => ({ frontier: quantity(exactly(this.collected[r])), continuum: answer && quantity(fromWire(answer.totals![r].collected)) })),
      events: this.events.filter((e) => e.seq > after),
    };
  }
  summary() {
    return { parcelId: this.parcelId, plotId: this.plot.plotId, ownerId: this.ownerId, verdict: this.events.at(-1)?.verdict ?? "missing" as const, events: this.seq, lastEventMs: String(this.lastEventAt) };
  }
}
const NOTICED = { gameMs: null, hookMs: null };
/** Produced, lost and collected on the engine's side, since `old` or since the start. */
function ledgerOf(answer: EngineAnswer | null, old: EngineAnswer | null): ObserveInterval["engine"] {
  if (!answer) return null;
  const part = (r: TerritoryResource, k: "produced" | "overflow" | "collected") => quantity(rsub(fromWire(answer.totals![r][k]), old ? fromWire(old.totals![r][k]) : ZERO));
  return each((r) => ({ produced: part(r, "produced"), overflow: part(r, "overflow"), collected: part(r, "collected") }));
}
const answered = (r: EngineReply): EngineAnswer | null => (r.ok && r.output.processed ? r.output : null);
