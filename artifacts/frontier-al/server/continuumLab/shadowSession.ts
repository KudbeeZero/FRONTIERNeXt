/**
 * One synthetic territory played by hand, on a throwaway database. Every change goes through Frontier's own functions; after
 * each one the external engine is asked what the whole history adds up to, and the two answers are compared exactly. The
 * engine's answer is returned to the page and never written anywhere.
 */
import { createHash, randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import {
  BUILDING_TYPES, TERRITORY_RESOURCES, capacityOf, emptyStock, powerOf, ratesPerMinute, settle, startBuild, terrainOf,
  type BaseState, type Buildings, type Stock, type Terrain, type TerritoryResource,
} from "@shared/territory";
import { REWARD_PROGRESS_CAP, REWARD_ROLL_MINUTES } from "@shared/baseRewards";
import { SPECIAL_ATTACK_INFO } from "@shared/schema";
import {
  SHADOW_SCHEMA, exactly, fromWire, meant, quantity, radd, rat, rdiv, rmul, roundingBound, row, rsub, worst,
  type Rat, type ShadowAction, type ShadowCost, type ShadowInterval, type ShadowReplay, type ShadowRow, type ShadowScenario, type ShadowStep, type ShadowView,
} from "@shared/continuumShadow";
import type { db as gameDb } from "../db";
import * as s from "../db-schema";
import type { DbStorage } from "../storage/db";
import type { DbTerritoryStore } from "../territory/dbStore";
import { build, collect } from "../territory/service";
import { runDebuffCleanup } from "../util/debuffCleanup";
import type { EngineAnswer, EngineReply, ShadowEngine } from "./shadowEngine";
import { EventLog, exactRates, termsOf } from "./shadowInput";

export interface ShadowDeps {
  db: NonNullable<typeof gameDb>;
  store: DbTerritoryStore;
  storage: DbStorage;
  engine: ShadowEngine;
  /** The clock the game's own Date.now() reads in this process. */
  clock: { now(): number; set(ms: number): void };
  sqlCount: () => number;
}

export class ShadowRefusal extends Error {}
export const MAX_STEPS = 500;

const ZERO = rat(0n);
const SCENARIOS: Record<ShadowScenario, { buildings: Buildings; richness: number }> = {
  quiet: { buildings: { headquarters: 1, mine: 1 }, richness: 80 },
  hub: { buildings: { headquarters: 3, mine: 2, farm: 1, power_plant: 1, warehouse: 1 }, richness: 90 },
};
const OFFICER = [{ id: "shadow-officer", tier: "phantom" as const, name: "Synthetic", attackBonus: 1, defenseBonus: 1, specialAbility: "none", mintedAt: 0, totalKills: 0 }];
const max = (a: Rat, b: Rat) => (a.n * b.d >= b.n * a.d ? a : b);
const duration = (ms: number) => {
  const parts = [[86_400_000, "d"], [3_600_000, "h"], [60_000, "min"], [1000, "s"], [1, "ms"]] as const;
  let left = ms;
  return parts.flatMap(([size, unit]) => { const n = Math.floor(left / size); left -= n * size; return n ? [`${n} ${unit}`] : []; }).join(" ");
};
const pretty = (x: string) => x.replace(/_/g, " ");

function labelOf(a: ShadowStep["action"]): string {
  switch (a.kind) {
    case "wait": return `Away for ${duration(a.ms)}`;
    case "build": return `Build ${pretty(a.building)}`;
    case "collect": return "Collect";
    case "yield-upgrade": return "Upgrade yield";
    case "sabotage": return "Enemy sabotage";
    case "sabotage-ends": return "Sabotage ends";
    case "construction-finished": { const n = pretty(a.building); return `${n[0].toUpperCase()}${n.slice(1)} level ${a.level} finished`; }
    case "terraform-boost": return "Terraform: boost resources";
    case "terraform-desert": return "Terraform: turn into desert";
    case "orbital-strike": return "Orbital strike";
  }
}

/** Frontier's side at one moment, read back from the database and settled by the game's own rule. */
interface GameState { base: BaseState; terrain: Terrain; inventory: Stock; sabotagedUntil: number | null; raw: string }

export class ShadowSession {
  readonly id = randomUUID();
  readonly steps: ShadowStep[] = [];
  private readonly done: ShadowAction[] = [];
  private readonly collected: Stock = emptyStock();
  private rolls = 0;
  private largest = rat(1n);
  private slowest: Rat | null = null;
  private lastSabotage: number | null = null;
  private last!: { at: number; stored: Rat[]; collected: Rat[]; engine: EngineAnswer | null; terrain: Terrain; buildings: Buildings };
  private log!: EventLog;
  private authorityOk = true;
  private inventoryOk = true;
  private answer: EngineReply = { ok: false, reason: "not asked yet" };
  private game!: GameState;
  private owner = "";
  private enemy = "";
  private parcel = "";
  private plot = 0;

  private constructor(private readonly deps: ShadowDeps, readonly scenario: ShadowScenario, readonly startedAt: number) {}

  static async start(deps: ShadowDeps, scenario: ShadowScenario, startedAt: number): Promise<ShadowSession> {
    const me = new ShadowSession(deps, scenario, startedAt);
    deps.clock.set(startedAt);
    const { buildings, richness } = SCENARIOS[scenario];
    [me.owner, me.enemy, me.parcel] = [randomUUID(), randomUUID(), randomUUID()];
    const [{ top }] = await deps.db.select({ top: s.parcels.plotId }).from(s.parcels).orderBy(s.parcels.plotId).then((r) => [{ top: r.at(-1)?.top ?? 0 }]);
    me.plot = top + 1;
    const player = (id: string) => ({ id, address: id, name: "Synthetic", iron: 100_000, fuel: 100_000, crystal: 100_000, ascendBalanceMicro: 1_000_000_000_000 });
    await deps.db.insert(s.players).values([player(me.owner), { ...player(me.enemy), commanders: OFFICER as never, activeCommanderIndex: 0 }]);
    await deps.db.insert(s.territoryPlayers).values({ playerId: me.owner, food: 100_000, research: 100_000 });
    await deps.db.insert(s.parcels).values({ id: me.parcel, plotId: me.plot, lat: 0, lng: 0, biome: "plains", richness, ownerId: me.owner, ownerType: "player", lastAscendClaimTs: startedAt });
    await deps.db.insert(s.territoryBases).values({ parcelId: me.parcel, ownerId: me.owner, buildings, construction: null, stock: emptyStock(), accruedAt: startedAt, rewardProgress: 0 });
    me.game = await me.read();
    me.log = new EventLog(startedAt, termsOf(buildings, me.game.terrain, null));
    me.last = { at: startedAt, stored: me.frontierStored(), collected: me.frontierCollected(), engine: null, terrain: me.game.terrain, buildings };
    me.note(me.game);
    await me.compare();
    me.last.engine = me.answer.ok ? me.answer.output : null;
    return me;
  }

  private async read(): Promise<GameState> {
    const { db, store, clock } = this.deps;
    const snap = await store.snapshot(this.owner);
    const { plot, base } = snap.plots[0];
    const [extra] = await db.select({ until: s.parcels.sabotageDebuffUntil }).from(s.parcels).where(eq(s.parcels.id, this.parcel));
    const terrain = terrainOf(plot.biome, plot.richness, plot.yieldMultiplier);
    return {
      base: settle(base!.state, terrain, clock.now()), terrain, inventory: snap.inventory, sabotagedUntil: extra.until === null ? null : Number(extra.until),
      raw: JSON.stringify([snap.inventory, snap.player, plot, base]),
    };
  }

  /** The largest amount and slowest mining rate seen so far: they set how far apart rounding can push the two sides. */
  private note(g: GameState) {
    this.largest = max(this.largest, rat(BigInt(capacityOf(g.base.buildings))));
    const rates = exactRates(g.base.buildings, g.terrain);
    for (const r of [rates.iron, rates.crystal]) if (r.n > 0n && (!this.slowest || r.n * this.slowest.d < this.slowest.n * r.d)) this.slowest = r;
  }
  private bounds() {
    // One settlement per step, one for the view, and one more per construction that split a settlement.
    const settlements = 2 * (this.steps.filter((x) => !x.refused).length + 2);
    const stock = roundingBound(settlements, this.largest);
    const progress = radd(roundingBound(settlements, rat(BigInt(Math.ceil(REWARD_PROGRESS_CAP)))), this.slowest ? rdiv(rmul(stock, rat(BigInt(settlements))), rmul(this.slowest, meant(REWARD_ROLL_MINUTES))) : ZERO);
    return { stock, progress };
  }
  private frontierStored = () => TERRITORY_RESOURCES.map((r) => exactly(this.game.base.stock[r]));
  private frontierCollected = () => TERRITORY_RESOURCES.map((r) => exactly(this.collected[r]));

  private async compare() {
    const before = (await this.read()).raw;
    this.answer = await this.deps.engine.ask(this.log.input(this.deps.clock.now()));
    if ((await this.read()).raw !== before) this.authorityOk = false;
  }
  private output(): EngineAnswer | null {
    return this.answer.ok && this.answer.output.processed ? this.answer.output : null;
  }
  private storedRows(): ShadowRow[] {
    const e = this.output(), { stock, progress } = this.bounds();
    return [
      ...TERRITORY_RESOURCES.map((r) => row(r, exactly(this.game.base.stock[r]), e && fromWire(e.state!.stock[r]), stock)),
      row("rare-drop progress", exactly(this.game.base.rewardProgress ?? 0), e && fromWire(e.state!.rewardProgress), progress),
    ];
  }
  private collectedRows(): ShadowRow[] {
    const e = this.output();
    return [
      ...TERRITORY_RESOURCES.map((r) => row(r, exactly(this.collected[r]), e && fromWire(e.totals![r].collected), ZERO)),
      row("rare-drop rolls", rat(BigInt(this.rolls)), e && rat(BigInt(e.rolls!)), ZERO),
    ];
  }

  private intervalNow(at: number): ShadowInterval {
    const e = this.output(), old = this.last.engine, bound = rmul(this.bounds().stock, rat(2n));
    const delta = (r: TerritoryResource, k: "produced" | "collected" | "overflow") => rsub(fromWire(e!.totals![r][k]), old?.totals ? fromWire(old.totals[r][k]) : ZERO);
    const stored = this.frontierStored(), collected = this.frontierCollected();
    return {
      fromMs: String(this.last.at), toMs: String(at),
      ratesPerMinute: ratesPerMinute(this.last.buildings, this.last.terrain), capacity: capacityOf(this.last.buildings),
      engine: e && (Object.fromEntries(TERRITORY_RESOURCES.map((r) => [r, { produced: quantity(delta(r, "produced")), overflow: quantity(delta(r, "overflow")), collected: quantity(delta(r, "collected")) }])) as NonNullable<ShadowInterval["engine"]>),
      gained: TERRITORY_RESOURCES.map((r, i) => row(r, radd(rsub(stored[i], this.last.stored[i]), rsub(collected[i], this.last.collected[i])), e && rsub(delta(r, "produced"), delta(r, "overflow")), bound)),
    };
  }

  private async record(action: ShadowStep["action"], label: string, cost: Omit<ShadowCost, "engine">, refused: string | null = null) {
    const at = this.deps.clock.now();
    if (!refused) await this.compare();
    const a = this.answer;
    const stored = this.storedRows(), rows = [...stored, ...this.collectedRows()], verdict = worst(rows.map((r) => r.verdict));
    const first = verdict === "different" && !this.steps.some((x) => x.verdict === "different");
    this.steps.push({
      seq: this.steps.length + 1, atMs: String(at), action, label, refused, verdict, stored,
      firstDifference: first ? rows.filter((r) => r.verdict === "different").map((r) => `${r.name} ${r.difference!.text}`).join(", ") : null,
      interval: refused ? null : this.intervalNow(at),
      cost: { ...cost, engine: !refused && a.ok ? { events: this.log.size, parseMs: a.parseMs, prepareMs: a.prepareMs, computeMs: a.computeMs, roundTripMs: a.roundTripMs } : null },
    });
    if (!refused) this.last = { at, stored: this.frontierStored(), collected: this.frontierCollected(), engine: this.output(), terrain: this.game.terrain, buildings: this.game.base.buildings };
  }

  /** Runs one of Frontier's own functions and reads the result back, timed and with its SQL counted. */
  private async play(run: () => Promise<unknown>): Promise<Omit<ShadowCost, "engine">> {
    const sql = this.deps.sqlCount(), t = performance.now();
    await run();
    this.game = await this.read();
    this.note(this.game);
    return { gameMs: performance.now() - t, sqlStatements: this.deps.sqlCount() - sql };
  }
  private changedTerms() {
    this.log.terms(this.deps.clock.now(), termsOf(this.game.base.buildings, this.game.terrain, this.game.base.construction));
  }

  async act(action: ShadowAction): Promise<void> {
    if (this.steps.length >= MAX_STEPS) throw new ShadowRefusal(`This territory has ${MAX_STEPS} steps; start a new one`);
    if (action.kind === "wait") { await this.wait(action.ms); this.done.push(action); return; }
    const { deps, owner, parcel } = this, now = deps.clock.now(), before = this.game;
    const refuse = (error?: string) => { if (error) throw new Error(error); };
    let moved: Stock | null = null;
    const run: Record<Exclude<ShadowAction["kind"], "wait">, () => Promise<unknown>> = {
      build: () => { const { building } = action as { building: (typeof BUILDING_TYPES)[number] }; return build(deps.store, owner, parcel, building, (before.base.buildings[building] ?? 0) + 1, now); },
      // A fixed draw that never drops an item, so the vault never fills and every roll is counted.
      collect: async () => { const r = await collect(deps.store, owner, parcel, now, () => 1); moved = r.moved; this.rolls += r.rewards.rolls; for (const k of TERRITORY_RESOURCES) this.collected[k] += r.moved[k]; },
      "yield-upgrade": () => deps.storage.upgradeBase({ playerId: owner, parcelId: parcel, upgradeType: "yield" } as never),
      sabotage: () => deps.storage.executeSpecialAttack({ playerId: this.enemy, targetParcelId: parcel, attackType: "sabotage" } as never),
      "terraform-boost": async () => refuse((await deps.storage.terraformParcel(this.plot, owner, { type: "boost_resources", amount: 0.5 } as never)).error),
      "terraform-desert": async () => refuse((await deps.storage.terraformParcel(this.plot, owner, { type: "convert_biome", targetBiome: "desert" } as never)).error),
      "orbital-strike": async () => {
        const id = randomUUID();
        await deps.db.insert(s.orbitalEvents).values({ id, type: "IMPACT_STRIKE", startAt: now, endAt: now, trajectory: {}, targetParcelId: parcel, effects: [{ type: "yield", magnitude: -0.25, description: "synthetic" }] } as never);
        await deps.storage.resolveOrbitalEvent(id);
      },
    };
    const chosen = Object.hasOwn(run, action.kind) ? run[action.kind] : undefined;
    if (typeof chosen !== "function") throw new ShadowRefusal("Unknown action");
    let cost: Omit<ShadowCost, "engine">;
    try { cost = await this.play(chosen); } catch (error) {
      const why = error instanceof Error ? error.message : String(error);
      this.game = await this.read();
      if (this.game.raw !== before.raw) this.inventoryOk = false;
      await this.record(action, labelOf(action), { gameMs: 0, sqlStatements: 0 }, why);
      throw new ShadowRefusal(why);
    }
    if (action.kind === "collect") {
      this.log.collect(now);
      for (const r of TERRITORY_RESOURCES) if (this.game.inventory[r] - before.inventory[r] !== moved![r]) this.inventoryOk = false;
    } else this.changedTerms();
    if (action.kind === "sabotage") this.lastSabotage = now;
    this.done.push(action);
    await this.record(action, labelOf(action), cost);
  }

  /** Time passes. A construction finishing and a sabotage ending are told to the engine, and shown, at their own instant. */
  private async wait(ms: number) {
    const { clock, db } = this.deps, target = clock.now() + ms;
    while (clock.now() < target) {
      const from = clock.now(), until = this.game.sabotagedUntil, c = this.game.base.construction;
      // The game's cleanup restores a sabotaged plot once the time is over; here it runs at the first moment it can.
      const ends = until === null ? Infinity : until + 1, finishes = c ? c.completesAt : Infinity;
      const stop = Math.min(target, ends, finishes);
      clock.set(stop);
      // Only the cleanup writes. The game settles a finished construction the next time it touches the base, as always.
      const cost = await this.play(async () => { if (stop === ends) await runDebuffCleanup(db as never); });
      if (c && stop === finishes) {
        this.log.terms(stop, termsOf({ ...this.last.buildings, [c.type]: c.level }, this.last.terrain, null));
        if (stop === ends) this.changedTerms();
        const done = { kind: "construction-finished", building: c.type, level: c.level } as const;
        await this.record(done, labelOf(done), cost);
      } else if (stop === ends) {
        this.changedTerms();
        await this.record({ kind: "sabotage-ends" }, labelOf({ kind: "sabotage-ends" }), cost);
      } else await this.record({ kind: "wait", ms: stop - from }, labelOf({ kind: "wait", ms: stop - from }), cost);
    }
  }

  private offered(): ShadowView["actions"] {
    const now = this.deps.clock.now(), g = this.game;
    const offer = (action: ShadowAction, blocked: string | null = null) => ({ action, label: labelOf(action), blocked });
    const ready = this.lastSabotage === null ? 0 : this.lastSabotage + SPECIAL_ATTACK_INFO.sabotage.cooldownMs;
    return [
      ...[60_000, 3_600_000, 86_400_000, 7 * 86_400_000, 30 * 86_400_000].map((ms) => offer({ kind: "wait", ms })),
      offer({ kind: "collect" }),
      ...BUILDING_TYPES.map((building) => {
        const r = startBuild(g.base, building, (g.base.buildings[building] ?? 0) + 1, g.inventory, now);
        return offer({ kind: "build", building }, r.ok ? null : r.error);
      }),
      offer({ kind: "yield-upgrade" }),
      offer({ kind: "sabotage" }, now < ready ? `The enemy can do this again in ${Math.ceil((ready - now) / 60_000)} min` : null),
      offer({ kind: "terraform-boost" }),
      offer({ kind: "terraform-desert" }, g.terrain.biome === "desert" ? "Plot already has that biome" : null),
      offer({ kind: "orbital-strike" }),
    ];
  }

  view(): ShadowView {
    const g = this.game, e = this.output(), stored = this.storedRows(), collected = this.collectedRows(), engine = this.deps.engine.status();
    const ledger = !e ? [] : TERRITORY_RESOURCES.map((resource) => {
      const [produced, taken, overflow, left] = [fromWire(e.totals![resource].produced), fromWire(e.totals![resource].collected), fromWire(e.totals![resource].overflow), fromWire(e.state!.stock[resource])];
      const gap = rsub(radd(ZERO, produced), radd(radd(left, taken), overflow));
      return { resource, start: quantity(ZERO), produced: quantity(produced), collected: quantity(taken), overflow: quantity(overflow), stored: quantity(left), holds: gap.n === 0n };
    });
    const names = (b: Record<string, number | undefined>) => BUILDING_TYPES.map((k) => b[k] ?? 0).join();
    const c = g.base.construction, wire = c && { type: c.type, level: c.level, startedAtMs: String(c.startedAt), completesAtMs: String(c.completesAt) };
    const sameBuildings = !!e && names(e.state!.buildings) === names(g.base.buildings) && JSON.stringify(e.state!.construction) === JSON.stringify(wire);
    const why = this.answer.ok ? this.answer.output.reason ?? null : this.answer.reason;
    return {
      schema: SHADOW_SCHEMA, sessionId: this.id, scenario: this.scenario, startedAtMs: String(this.startedAt), nowMs: String(this.deps.clock.now()),
      engine: { ...engine, reason: engine.reason ?? (e ? null : why) },
      territory: {
        biome: g.terrain.biome, richness: g.terrain.richness, yield: g.terrain.yield, capacity: capacityOf(g.base.buildings), power: powerOf(g.base.buildings),
        buildings: g.base.buildings, construction: c, ratesPerMinute: ratesPerMinute(g.base.buildings, g.terrain), inventory: g.inventory,
      },
      stored, collected, ledger,
      checks: [
        { name: "Nothing appears or vanishes", ok: !!e && ledger.every((l) => l.holds), detail: "Engine ledger, exactly: start + produced = stored + collected + overflow" },
        { name: "Every collected unit reached the inventory", ok: this.inventoryOk, detail: "Frontier's inventory rose by exactly what each collection moved, and a refused action changed nothing" },
        { name: "The engine changed no game data", ok: this.authorityOk, detail: "Plot, base and inventory read before and after every engine run are identical" },
        { name: "Same buildings on both sides", ok: sameBuildings, detail: "Levels and construction in progress" },
      ],
      verdict: worst([...stored, ...collected].map((r) => r.verdict)),
      steps: this.steps,
      actions: this.offered(),
    };
  }

  /** What two plays of the same history must agree on: every number of every accepted step, without costs or ids. */
  fingerprint(): string {
    const v = this.view();
    const steps = v.steps.filter((x) => !x.refused).map(({ cost: _cost, seq: _seq, ...rest }) => rest);
    return createHash("sha256").update(JSON.stringify([v.nowMs, v.territory, v.stored, v.collected, v.ledger, steps])).digest("hex");
  }

  /** The same actions at the same instants on a new territory. The played session stays as it is. */
  async replay(): Promise<ShadowReplay> {
    const now = this.deps.clock.now();
    try {
      const again = await ShadowSession.start(this.deps, this.scenario, this.startedAt);
      for (const a of this.done) await again.act(a);
      const mine = this.fingerprint(), theirs = again.fingerprint();
      return { schema: SHADOW_SCHEMA, steps: this.done.length, identical: mine === theirs, original: mine, replayed: theirs };
    } finally { this.deps.clock.set(now); }
  }
  async askAgain() { await this.compare(); }
}
