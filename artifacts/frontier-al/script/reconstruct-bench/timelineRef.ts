/**
 * The exact answer for a timeline script, event by event from the game's rules (shared/territory.ts, baseRewards.ts), in
 * rationals. produced, overflow and the new stock each have their own formula, so conservation is a test and not an identity.
 */
import { TERRITORY_RESOURCES, collectStock, settle, terrainOf, buildSeconds, type BaseState, type BuildingType, type TerritoryResource } from "@shared/territory";
import { rollBaseRewards } from "@shared/baseRewards";
import { attribute, type Outcome } from "./attribute";
import { ZERO, add, cmp, div, floorOf, max, meant, min, mul, rat, sub, toText, type R } from "./exact";
import { PROGRESS_CAP, ROLL_MINUTES, capacity, exactRates } from "./oracle";
import type { Script } from "./timeline";

type PerResource<T> = Record<TerritoryResource, T>;
const each = <T>(f: (r: TerritoryResource) => T) => Object.fromEntries(TERRITORY_RESOURCES.map((r) => [r, f(r)])) as PerResource<T>;
/** The game counts a roll that is a hair short of whole. */
const HAIR = rat(1n, 1_000_000_000n);

export interface Reference {
  buildings: BaseState["buildings"]; construction: BaseState["construction"]; accruedAt: number;
  stock: PerResource<R>; progress: R; rolls: bigint;
  totals: PerResource<{ produced: R; collected: R; overflow: R }>;
  stats: { filling: TerritoryResource[]; reachedCap: TerritoryResource[]; grewAfterCapRaised: TerritoryResource[]; completions: number; shortThenRecovered: boolean; builds: { state: BaseState; type: BuildingType }[] };
}

/** With `splitAt`, the run stops there, is carried over as plain text, and continues. */
export function reference(s: Script, splitAt?: number, exactStock: Partial<PerResource<R>> = {}): Reference {
  let now = s.t0Ms;
  let terrain = s.terrain;
  let buildings = s.start.buildings;
  let construction = s.start.construction;
  let progress = meant(s.start.rewardProgress ?? 0);
  let stock = each((r) => exactStock[r] ?? meant(s.start.stock[r]));
  let rolls = 0n;
  let totals = each(() => ({ produced: ZERO, collected: ZERO, overflow: ZERO }));
  const full = new Set<TerritoryResource>();
  /** The cap a store was last stopped by, and the stores that grew again under a higher one. */
  const boundBy = new Map<TerritoryResource, R>();
  const regrown = new Set<TerritoryResource>();
  const builds: Reference["stats"]["builds"] = [];
  let completions = 0, wasShort = false, recovered = false;

  const power = () => {
    const short = cmp(exactRates({ ...buildings, research_facility: 1 }, terrain).research, exactRates({ research_facility: 1 }, terrain).research) !== 0
      && 8 * (buildings.mine ?? 0) + 5 * (buildings.farm ?? 0) + 12 * (buildings.research_facility ?? 0) + 2 * (buildings.warehouse ?? 0)
      > 10 * (buildings.headquarters ?? 0) + 25 * (buildings.power_plant ?? 0);
    if (short) wasShort = true;
    else if (wasShort) recovered = true;
  };

  const produce = (until: number) => {
    if (until <= now) return;
    power();
    const minutes = rat(BigInt(until - now), 60_000n);
    const cap = capacity(buildings);
    const rates = exactRates(buildings, terrain);
    if ((buildings.mine ?? 0) > 0) {
      const room = (r: "iron" | "crystal") => (rates[r].n > 0n ? max(ZERO, div(sub(cap, stock[r]), rates[r])) : ZERO);
      progress = min(PROGRESS_CAP, add(max(ZERO, progress), div(min(minutes, max(room("iron"), room("crystal"))), ROLL_MINUTES)));
    }
    for (const r of TERRITORY_RESOURCES) {
      const produced = mul(rates[r], minutes);
      const overflow = max(ZERO, sub(add(stock[r], produced), max(cap, stock[r])));
      const before = stock[r];
      stock[r] = max(stock[r], min(cap, add(stock[r], produced)));
      const stopped = boundBy.get(r);
      if (stopped && cmp(cap, stopped) > 0 && cmp(stock[r], before) > 0) regrown.add(r);
      if (overflow.n > 0n) boundBy.set(r, cap);
      totals[r] = { ...totals[r], produced: add(totals[r].produced, produced), overflow: add(totals[r].overflow, overflow) };
      if (rates[r].n > 0n && cmp(stock[r], cap) >= 0) full.add(r);
    }
    now = until;
  };

  const advance = (to: number) => {
    if (construction && construction.completesAt <= to) {
      produce(construction.completesAt);
      buildings = { ...buildings, [construction.type]: construction.level };
      construction = null;
      completions++;
    }
    produce(to);
  };

  const carry = () => {
    const text = JSON.stringify({ stock, progress, totals }, (_, v) => (typeof v === "bigint" ? `${v}n` : v));
    ({ stock, progress, totals } = JSON.parse(text, (_, v) => (typeof v === "string" && /^-?\d+n$/.test(v) ? BigInt(v.slice(0, -1)) : v)));
  };

  let split = splitAt === undefined;
  for (const a of s.actions) {
    if (!split && a.atMs > splitAt!) { advance(splitAt!); carry(); split = true; }
    advance(a.atMs);
    if (a.kind === "collect") {
      const moved = each((r) => rat(floorOf(stock[r])));
      for (const r of TERRITORY_RESOURCES) {
        stock[r] = sub(stock[r], moved[r]);
        totals[r] = { ...totals[r], collected: add(totals[r].collected, moved[r]) };
      }
      if ((buildings.mine ?? 0) > 0 && cmp(add(add(moved.iron, moved.fuel), moved.crystal), ZERO) > 0) {
        const paid = floorOf(add(progress, HAIR));
        rolls += paid;
        progress = max(ZERO, sub(progress, rat(paid)));
      }
    } else if (a.kind === "yield") terrain = { ...terrain, yield: a.value };
    else if (a.kind === "biome") terrain = terrainOf(a.biome, terrain.richness, terrain.yield);
    else {
      builds.push({ type: a.type, state: { buildings, construction, stock: each(() => 0), accruedAt: now, rewardProgress: 0 } });
      const level = (buildings[a.type] ?? 0) + 1;
      construction = { type: a.type, level, startedAt: a.atMs, completesAt: a.atMs + buildSeconds(a.type, level) * 1000 };
    }
  }
  if (!split) { advance(splitAt!); carry(); }
  advance(s.targetMs);
  power();

  const rates = exactRates(buildings, terrain);
  const cap = capacity(buildings);
  return {
    buildings, construction, accruedAt: s.targetMs, stock, progress, rolls, totals,
    stats: { filling: TERRITORY_RESOURCES.filter((r) => rates[r].n > 0n && cmp(stock[r], cap) < 0), reachedCap: [...full], grewAfterCapRaised: [...regrown], completions, shortThenRecovered: recovered, builds },
  };
}

const q = (x: R) => ({ num: String(x.n), den: String(x.d) });

/** The parts of continuum-territory-output/3 that the contract defines. */
export function expectedOutput(r: Reference) {
  const c = r.construction;
  return {
    state: {
      stock: each((k) => q(r.stock[k])), rewardProgress: q(r.progress), buildings: r.buildings,
      construction: c && { type: c.type, level: c.level, startedAtMs: String(c.startedAt), completesAtMs: String(c.completesAt) },
      accruedAtMs: String(r.accruedAt),
    },
    totals: each((k) => ({ produced: q(r.totals[k].produced), collected: q(r.totals[k].collected), overflow: q(r.totals[k].overflow) })),
    rolls: String(r.rolls),
  };
}

/** The same script on the game's own float64 functions. */
export function frontier(s: Script) {
  let terrain = s.terrain;
  let state = s.start;
  let rolls = 0;
  const collected = each(() => 0);
  for (const a of s.actions) {
    state = settle(state, terrain, a.atMs);
    if (a.kind === "collect") {
      const { state: after, moved } = collectStock(state);
      for (const r of TERRITORY_RESOURCES) collected[r] += moved[r];
      state = after;
      if ((state.buildings.mine ?? 0) > 0) {
        const paid = rollBaseRewards({ progress: state.rewardProgress ?? 0, biome: terrain.biome, moved, rng: () => 1 });
        rolls += paid.grant.rolls;
        state = { ...state, rewardProgress: paid.progressLeft };
      }
    } else if (a.kind === "yield") terrain = { ...terrain, yield: a.value };
    else if (a.kind === "biome") terrain = terrainOf(a.biome, terrain.richness, terrain.yield);
    else {
      const level = (state.buildings[a.type] ?? 0) + 1;
      state = { ...state, construction: { type: a.type, level, startedAt: a.atMs, completesAt: a.atMs + buildSeconds(a.type, level) * 1000 } };
    }
  }
  return { state: settle(state, terrain, s.targetMs), collected, rolls };
}

/** Float64 differences, kept apart from the exact comparison. A whole unit or a roll is what a player would notice. */
export function floatReport(scripts: Script[]) {
  const outcomes: Record<Outcome, number> = { EXACT: 0, FLOAT_REPRESENTATION: 0, RULE_DIVERGENCE: 0, UNEXPLAINED: 0 };
  const collectedDiffers: { id: string; resource: TerritoryResource; float: number; exact: string }[] = [];
  const rollsDiffer: { id: string; float: number; exact: string }[] = [];
  for (const s of scripts) {
    const ref = reference(s), f = frontier(s);
    const operations = 16 * (s.actions.length + 2);
    const cap = capacity(ref.buildings);
    const magnitude = Number(cap.n / cap.d);
    const quantities = [...TERRITORY_RESOURCES.map((r) => [ref.stock[r], f.state.stock[r], magnitude] as const), [ref.progress, f.state.rewardProgress ?? 0, 6] as const];
    for (const [exact, value, size] of quantities) outcomes[attribute({ candidate: exact, oracle: exact, reference: value, magnitude: size, operations }).outcome]++;
    for (const r of TERRITORY_RESOURCES) {
      if (cmp(rat(BigInt(f.collected[r])), ref.totals[r].collected) !== 0) collectedDiffers.push({ id: s.id, resource: r, float: f.collected[r], exact: toText(ref.totals[r].collected) });
    }
    if (BigInt(f.rolls) !== ref.rolls) rollsDiffer.push({ id: s.id, float: f.rolls, exact: String(ref.rolls) });
  }
  return { cases: scripts.length, outcomes, collectedDiffers, rollsDiffer };
}
