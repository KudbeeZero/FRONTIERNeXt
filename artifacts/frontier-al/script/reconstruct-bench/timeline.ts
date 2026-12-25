/**
 * Seeded timelines of one territory for `continuum-territory-input/3`. SYNTHETIC. A script is a list of game actions;
 * `inputOf` turns it into the engine input (construction completions become production events), and timelineRef.ts walks
 * the same script separately to get the exact answer.
 */
import { BUILDING_TYPES, buildBlocker, buildSeconds, emptyStock, terrainOf, type BaseState, type BuildingType, type Terrain } from "@shared/territory";
import { div, meant, rat } from "./exact";
import { PROGRESS_CAP, ROLL_MINUTES, capacity, exactRates } from "./oracle";
import { rng } from "./workload";

export type Action =
  | { atMs: number; kind: "build"; type: BuildingType }
  | { atMs: number; kind: "yield"; value: number }
  | { atMs: number; kind: "biome"; biome: Terrain["biome"] }
  | { atMs: number; kind: "collect" };
export interface Script { id: string; t0Ms: number; targetMs: number; terrain: Terrain; start: BaseState; actions: Action[] }

export const TIMELINE_SEED = 3;
const T0 = 1_798_761_600_000;
const BIOMES = ["plains", "forest", "swamp", "water", "volcanic", "mountain", "tundra", "desert"] as const;
const YIELDS = [0.5, 0.75, 1, 1.25, 1.5, 2];
const RESOURCES = ["iron", "fuel", "crystal", "food", "research"] as const;

const q = (x: { n: bigint; d: bigint }) => ({ num: String(x.n), den: String(x.d) });
const per = <T>(f: (r: (typeof RESOURCES)[number]) => T) => Object.fromEntries(RESOURCES.map((r) => [r, f(r)])) as Record<(typeof RESOURCES)[number], T>;
const wire = (c: BaseState["construction"]) => c && { type: c.type, level: c.level, startedAtMs: String(c.startedAt), completesAtMs: String(c.completesAt) };

export function inputOf(s: Script) {
  let terrain = s.terrain;
  let buildings = s.start.buildings;
  let construction = s.start.construction;
  const terms = () => {
    const rates = exactRates(buildings, terrain);
    return { rates: per((r) => q(div(rates[r], rat(60_000n)))), cap: q(capacity(buildings)), buildings, construction: wire(construction) };
  };
  const first = terms();
  const events: ({ id: string; atMs: string; seq: number; kind: string } & Partial<ReturnType<typeof terms>>)[] = [];
  let lastAt = -1, seq = 0;
  const push = (atMs: number, body: object) => {
    seq = atMs === lastAt ? seq + 1 : 0;
    lastAt = atMs;
    events.push({ id: `${s.id}-${events.length}`, atMs: String(atMs), seq, ...(body as { kind: string }) });
  };
  const completeBy = (at: number) => {
    if (!construction || construction.completesAt > at) return;
    const when = Math.max(s.t0Ms, construction.completesAt);
    buildings = { ...buildings, [construction.type]: construction.level };
    construction = null;
    push(when, { kind: "production", ...terms() });
  };
  for (const a of s.actions) {
    completeBy(a.atMs);
    if (a.kind === "collect") { push(a.atMs, { kind: "collect" }); continue; }
    if (a.kind === "yield") terrain = { ...terrain, yield: a.value };
    else if (a.kind === "biome") terrain = terrainOf(a.biome, terrain.richness, terrain.yield);
    else {
      const level = (buildings[a.type] ?? 0) + 1;
      construction = { type: a.type, level, startedAt: a.atMs, completesAt: a.atMs + buildSeconds(a.type, level) * 1000 };
    }
    push(a.atMs, { kind: "production", ...terms() });
  }
  completeBy(s.targetMs);
  return {
    schema: "continuum-territory-input/3",
    t0Ms: String(s.t0Ms), targetMs: String(s.targetMs),
    ...first,
    stock: per((r) => q(meant(s.start.stock[r]))),
    reward: { progress: q(meant(s.start.rewardProgress ?? 0)), rollMs: q(rat(ROLL_MINUTES.n * 60_000n, ROLL_MINUTES.d)), progressCap: q(PROGRESS_CAP) },
    events,
  };
}
export type TimelineInput = ReturnType<typeof inputOf>;

/** `size` fixes the window and the number of events wanted, for the timing workload; without it the case is `tl-<i>`. */
export function script(i: number, size?: { id: string; seed: number; window: number; wanted: number }): Script {
  const next = rng(size?.seed ?? TIMELINE_SEED * 1_000_003 + i);
  const int = (n: number) => Math.floor(next() * n);
  const pick = <T>(xs: readonly T[]) => xs[int(xs.length)];
  const t0Ms = T0 + int(3_600_000);
  // One in ten runs for days, so stores fill up; the rest 30 s to 2 h, log-uniform.
  const window = size ? size.window : i % 10 === 9 ? 86_400_000 + int(2 * 86_400_000) : Math.round(30_000 * Math.pow(240, next()));
  const targetMs = t0Ms + window;

  const hq = 1 + int(3);
  const buildings: BaseState["buildings"] = { headquarters: hq };
  for (const t of BUILDING_TYPES) if (t !== "headquarters") buildings[t] = next() < (t === "mine" ? 0.9 : 0.45) ? 1 + int(hq) : 0;
  const start: BaseState = {
    buildings, construction: null, stock: emptyStock(), accruedAt: t0Ms,
    // Every fourth case is nearly ready to pay a roll.
    rewardProgress: i % 4 === 0 ? 0.99 : int(5000) / 1000,
  };
  for (const r of RESOURCES) start.stock[r] = int(20_000) / 1000;
  // One in sixteen holds more than it can store (an old balance): it must stay, and nothing is added to it.
  if (i % 16 === 5) start.stock[pick(RESOURCES)] += 100 + 200 * hq + 400 * (buildings.warehouse ?? 0);
  const openFor = (b: BaseState) => BUILDING_TYPES.filter((t) => !buildBlocker(b, t));
  // Now and then one is already under way, sometimes already finished.
  if (next() < 0.2 && openFor(start).length && size?.wanted !== 0) {
    const type = pick(openFor(start));
    const level = (start.buildings[type] ?? 0) + 1;
    const length = buildSeconds(type, level) * 1000;
    const completesAt = t0Ms - 5_000 + int(length);
    start.construction = { type, level, startedAt: completesAt - length, completesAt };
  }
  const terrain = terrainOf(pick(BIOMES), 40 + int(61), pick(YIELDS));

  const wanted = size ? size.wanted : i === 0 ? 2 : i === 1 ? 40 : 2 + int(39);
  const times: number[] = [];
  while (times.length < wanted) {
    times.push(times.length && next() < 0.25 ? times[times.length - 1] : t0Ms + int(window + 1));
  }
  times.sort((a, b) => a - b);

  const actions: Action[] = [];
  let built = { ...start.buildings };
  let pending = start.construction;
  let events = 0;
  const settlePending = (at: number) => {
    if (pending && pending.completesAt <= at) { built = { ...built, [pending.type]: pending.level }; pending = null; events++; }
  };
  for (let k = 0; k < times.length; k++) {
    let at = times[k];
    // Sometimes act at the very millisecond a construction ends, or one either side.
    if (pending && next() < 0.15) {
      const near = pending.completesAt - 1 + int(3);
      if (near >= (actions[actions.length - 1]?.atMs ?? t0Ms) && near <= targetMs) at = near;
    }
    at = Math.max(at, actions[actions.length - 1]?.atMs ?? t0Ms);
    settlePending(at);
    // A pending construction needs one more event for its completion, if it ends inside the window.
    const owed = pending && pending.completesAt <= targetMs ? 1 : 0;
    if (events + owed >= wanted) break;
    const roll = next();
    const open = openFor({ ...start, buildings: built, construction: pending });
    if (roll < 0.3 && open.length) {
      const type = pick(open);
      const level = (built[type] ?? 0) + 1;
      const completesAt = at + buildSeconds(type, level) * 1000;
      if (events + owed + (completesAt <= targetMs ? 2 : 1) <= wanted) {
        actions.push({ atMs: at, kind: "build", type });
        pending = { type, level, startedAt: at, completesAt };
        events++;
        continue;
      }
    }
    actions.push(roll < 0.55 ? { atMs: at, kind: "collect" } : roll < 0.8 ? { atMs: at, kind: "yield", value: pick(YIELDS) } : { atMs: at, kind: "biome", biome: pick(BIOMES) });
    events++;
  }
  settlePending(targetMs);
  // A dropped build can leave a short list; collections make up the minimum of two.
  while (events < Math.min(2, wanted)) { actions.push({ atMs: targetMs, kind: "collect" }); events++; }
  return { id: size?.id ?? `tl-${i}`, t0Ms, targetMs, terrain, start, actions };
}

export const TIMELINE_SCRIPTS: Script[] = Array.from({ length: 320 }, (_, i) => script(i));
export const TIMELINE_CASES: { id: string; input: TimelineInput }[] = TIMELINE_SCRIPTS.map((s) => ({ id: s.id, input: inputOf(s) }));

/** Unusual but valid: a stock of 401 digits is exact, so it has to be processed. */
export const LONG_STOCK = 10n ** 400n;

/** The first rule of the contract an input breaks, apart from `magnitude`, whose limit is the engine's own. */
export function refusalOf(input: TimelineInput): string | null {
  const t0 = Number(input.t0Ms), target = Number(input.targetMs);
  if (target < t0) return "target-before-t0";
  const ids = new Set<string>();
  let lastAt = -1, lastSeq = -1;
  let pending = input.construction;
  for (const e of input.events) {
    const at = Number(e.atMs);
    if (ids.has(e.id)) return "duplicate-event";
    ids.add(e.id);
    if (at < t0 || at > target) return "event-outside-window";
    if (at < lastAt || (at === lastAt && e.seq <= lastSeq)) return "event-order";
    lastAt = at; lastSeq = e.seq;
    if (e.kind !== "production" && e.kind !== "collect") return "unknown-event";
    if (pending && Math.max(t0, Number(pending.completesAtMs)) <= at) {
      const ends = e.kind === "production" && e.construction?.completesAtMs !== pending.completesAtMs
        && e.buildings?.[pending.type] === pending.level && at === Math.max(t0, Number(pending.completesAtMs));
      if (!ends) return "construction-boundary";
    }
    if (e.kind === "production") pending = e.construction ?? null;
  }
  return pending && Number(pending.completesAtMs) <= target ? "construction-boundary" : null;
}

/** Valid inputs that look like they might be refused. */
export const TIMELINE_MUST_PROCESS: { id: string; input: TimelineInput }[] = [];

export const TIMELINE_REFUSALS: { id: string; expect: string; input: TimelineInput }[] = (() => {
  // The event that ends a construction begun inside the window.
  const ending = (i: TimelineInput) => {
    let pending = i.construction;
    return i.events.findIndex((e) => {
      if (e.kind !== "production") return false;
      const ends = !!pending && e.construction === null && e.atMs === pending.completesAtMs;
      pending = e.construction ?? null;
      return ends;
    });
  };
  const base = TIMELINE_CASES.find((c) => {
    const e = c.input.events;
    return !c.input.construction && e.length >= 4 && e[0].atMs !== e[e.length - 1].atMs && ending(c.input) >= 0 && e[ending(c.input) - 1]?.kind !== "collect" && e.some((x, n) => n > 0 && x.atMs === e[n - 1].atMs);
  })!;
  const bad = (expect: string, edit: (i: any) => void, id = expect) => {
    const input = structuredClone(base.input);
    edit(input);
    return { id: `refuse-${id}`, expect, input };
  };
  const long = structuredClone(base.input);
  long.stock.iron = { num: String(LONG_STOCK), den: "1" };
  TIMELINE_MUST_PROCESS.push({ id: "long-stock", input: long });
  return [
    bad("event-order", (i) => i.events.reverse()),
    bad("event-order", (i) => {
      const k = i.events.findIndex((e: any, n: number) => n > 0 && e.atMs === i.events[n - 1].atMs);
      i.events[k].seq = i.events[k - 1].seq;
    }, "same-seq"),
    bad("duplicate-event", (i) => { i.events[1].id = i.events[0].id; }),
    bad("event-outside-window", (i) => { i.events.push({ id: "late", atMs: String(Number(i.targetMs) + 1), seq: 0, kind: "collect" }); }, "after-target"),
    bad("event-outside-window", (i) => { i.events.unshift({ id: "early", atMs: String(Number(i.t0Ms) - 1), seq: 0, kind: "collect" }); }, "before-t0"),
    bad("unknown-event", (i) => { i.events[i.events.length - 1].kind = "teleport"; }),
    bad("construction-boundary", (i) => { i.events.splice(ending(i), 1); }),
    // The ending event must carry the new level.
    bad("construction-boundary", (i) => { const k = ending(i); i.events[k].buildings = i.events[k - 1]?.buildings ?? i.buildings; }, "old-level"),
    bad("target-before-t0", (i) => { i.targetMs = String(Number(i.t0Ms) - 1); i.events = []; }),
    bad("magnitude", (i) => { i.rates.iron = { num: "9007199254740993", den: "9007199254740881" }; }),
  ];
})();
