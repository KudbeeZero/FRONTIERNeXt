import { describe, expect, it } from "vitest";
import { collectStock, emptyStock, settle, startBuild, terrainOf, TERRITORY_RESOURCES, type BaseState } from "@shared/territory";
import { createScheduler, type ScheduledEvent, type SchedulerConfig } from "./scheduler";
import { rng } from "./workload";

const terrain = terrainOf("forest", 73);
const T0 = 1_700_000_000_123;
const start: BaseState = { buildings: { headquarters: 2, mine: 1 }, construction: null, stock: emptyStock(), accruedAt: T0, rewardProgress: 0 };
const PLENTY = { iron: 1e9, fuel: 1e9, crystal: 1e9, food: 1e9, research: 1e9 };

type Ev = ScheduledEvent & { kind: "build" | "collect" };
interface State { base: BaseState; history: string[] }
const apply = (s: State, e: Ev): State => {
  const base = settle(s.base, terrain, e.atMs);
  if (e.kind === "collect") return { base: collectStock(base).state, history: [...s.history, e.id] };
  const built = startBuild(base, "mine", (base.buildings.mine ?? 0) + 1, PLENTY, e.atMs);
  return { base: built.ok ? built.state : base, history: [...s.history, built.ok ? e.id : `${e.id} refused`] };
};
const ev = (id: string, afterMs: number, kind: Ev["kind"] = "collect"): Ev => ({ id, atMs: T0 + afterMs, kind });
const config: SchedulerConfig = { maxEventsPerWake: 1000, checkpointEvery: 4, maxCheckpoints: 100, windowMs: 60_000, enterHot: 5, exitHot: 1, minDwellMs: 30_000, hotIntervalMs: 1_000 };
const make = (over: Partial<SchedulerConfig> = {}, irreversible?: (e: Ev) => boolean) =>
  createScheduler<State, Ev>({ state: { base: start, history: [] }, atMs: T0, apply, rank: (e) => (e.kind === "build" ? 0 : 1), irreversible, config: { ...config, ...over } });
const events = Array.from({ length: 40 }, (_, i) => ev(`e${String(i).padStart(2, "0")}`, 7_001 * (i + 1), i % 5 === 0 ? "build" : "collect"));
const inOrder = () => events.reduce(apply, { base: start, history: [] } as State);
const shuffled = (seed: number) => {
  const next = rng(seed);
  return events.map((e) => [next(), e] as const).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
};
const end = T0 + 1_000_000;
const drain = (s: ReturnType<typeof make>, now = end) => { let w = s.wake(now); while (w.deferred) w = s.wake(now); return w; };

describe("ordering and ties", () => {
  it.each([1, 2, 3])("arrival order %i does not change the result", (seed) => {
    const s = make();
    for (const e of shuffled(seed)) s.offer(e);
    expect(drain(s).state).toEqual(inOrder());
  });
  it("at one instant the kind rank decides, then the id, whatever arrived first", () => {
    for (const offered of [["b", "c", "a"], ["a", "b", "c"]]) {
      const s = make();
      for (const id of offered) s.offer(ev(id, 5_000, id === "c" ? "build" : "collect"));
      expect(drain(s).state.history).toEqual(["c", "a", "b"]);
    }
  });
  it("a future event waits", () => {
    const s = make();
    s.offer(ev("later", 10_000));
    expect(s.wake(T0 + 9_999).applied).toBe(0);
    expect(s.wake(T0 + 10_000).applied).toBe(1);
  });
});

describe("duplicates and late events", () => {
  it("a redelivered event is applied once, before or after it ran", () => {
    const s = make();
    expect(s.offer(events[0])).toBe("queued");
    expect(s.offer({ ...events[0] })).toBe("duplicate");
    drain(s);
    expect(s.offer({ ...events[0] })).toBe("duplicate");
    expect(drain(s).state.history).toHaveLength(1);
  });
  it("one id with different content is a conflict, not a duplicate", () => {
    const s = make();
    s.offer(events[0]);
    expect(s.offer({ ...events[0], atMs: events[0].atMs + 1 })).toBe("conflict");
  });
  it.each([1, 2, 3])("events arriving late (order %i) end as if they had arrived in time", (seed) => {
    const s = make();
    for (const e of shuffled(seed)) { expect(s.offer(e)).toBe("queued"); drain(s); }
    expect(drain(s).state).toEqual(inOrder());
  });
  it("older than the oldest checkpoint is refused by name and changes nothing", () => {
    const s = make({ checkpointEvery: 2, maxCheckpoints: 2 });
    for (const e of events.slice(10)) s.offer(e);
    const before = drain(s).state;
    expect(s.offer(events[0])).toBe("too-late");
    expect(s.offer(ev("before-t0", -1))).toBe("too-late");
    expect(drain(s).state).toEqual(before);
  });
  it("nothing is rewound past an event whose effect has left the system", () => {
    const s = make({}, (e) => e.id === "paid");
    s.offer(ev("paid", 20_000));
    drain(s);
    expect(s.offer(ev("x", 10_000))).toBe("too-late");
    expect(s.offer(ev("y", 30_000))).toBe("queued");
  });
});

describe("bounded replay", () => {
  it("one wake applies at most the limit and defers the rest, dropping none", () => {
    const s = make({ maxEventsPerWake: 7 });
    for (const e of events) s.offer(e);
    const first = s.wake(end);
    expect([first.applied, first.deferred, first.nextWakeAt]).toEqual([7, 33, end]);
    expect(drain(s).state).toEqual(inOrder());
  });
  it("the replay a late event causes is bounded too", () => {
    const s = make({ maxEventsPerWake: 7 });
    for (const e of events.slice(1)) s.offer(e);
    drain(s);
    s.offer(events[0]);
    const first = s.wake(end);
    expect(first.applied).toBe(7);
    expect(first.deferred).toBe(33);
    expect(drain(s).state).toEqual(inOrder());
  });
});

describe("hot and cold", () => {
  const burst = (s: ReturnType<typeof make>, from: number, n: number, gap: number) => { for (let i = 0; i < n; i++) s.offer(ev(`b${from}-${i}`, from + i * gap)); };
  it("a cold territory wakes only when something is due, a hot one on an interval", () => {
    const s = make();
    expect(s.wake(T0).nextWakeAt).toBeNull();
    s.offer(ev("far", 500_000));
    expect(s.wake(T0).nextWakeAt).toBe(T0 + 500_000);
    burst(s, 40_000, 5, 1_000);
    const w = s.wake(T0 + 45_000);
    expect([w.mode, w.nextWakeAt]).toEqual(["hot", T0 + 46_000]);
  });
  it("activity between the two thresholds keeps the mode it has", () => {
    const s = make({ minDwellMs: 0 });
    const modes: string[] = [];
    const at = (ms: number) => modes.push(s.wake(T0 + ms).mode);
    burst(s, 10_000, 3, 10); at(11_000);      // 3: not enough to heat
    burst(s, 12_000, 2, 10); at(13_000);      // 5: hot
    burst(s, 70_000, 3, 10); at(74_000);      // 3: stays hot
    at(200_000);                              // 0: cold
    burst(s, 210_000, 3, 10); at(211_000);    // 3: stays cold
    expect(modes).toEqual(["cold", "hot", "hot", "cold", "cold"]);
  });
  it("a mode is held for the minimum dwell", () => {
    const s = make({ windowMs: 1_000, minDwellMs: 30_000 });
    burst(s, 40_000, 5, 10);
    expect(s.wake(T0 + 40_100).mode).toBe("hot");
    expect(s.wake(T0 + 45_000).mode).toBe("hot");
    expect(s.wake(T0 + 70_100).mode).toBe("cold");
  });
  it("the mode never changes the result", () => {
    const [a, b] = [make({ enterHot: 1, exitHot: 0 }), make({ enterHot: 1000 })];
    for (const e of events) { a.offer(e); b.offer(e); a.wake(e.atMs); }
    expect(drain(a).state).toEqual(drain(b).state);
  });
  it("thresholds without a gap are refused", () => expect(() => make({ enterHot: 2, exitHot: 2 })).toThrow(/exitHot/));
});

describe("sparse to dense and back", () => {
  it.each([1, 2, 3])("loses and repeats nothing, with duplicates and late arrivals (order %i)", (seed) => {
    const next = rng(seed);
    const phase = (from: number, count: number, gap: number) => Array.from({ length: count }, (_, i) => ev(`p${from}-${i}`, from + i * gap));
    const all = [...phase(100_000, 20, 120_000), ...phase(3_000_000, 200, 100), ...phase(4_000_000, 20, 120_000)];
    // One in ten arrives a few places late; one in ten is delivered twice.
    const arrivals = all.map((e, i) => ({ e, key: i + (next() < 0.1 ? 5.5 : 0) })).sort((a, b) => a.key - b.key).flatMap(({ e }) => (next() < 0.1 ? [e, { ...e }] : [e]));
    const s = make({ maxCheckpoints: 100, enterHot: 20, exitHot: 2, minDwellMs: 0, maxEventsPerWake: 50 });
    const modes: string[] = [];
    let queued = 0, duplicates = 0;
    for (const e of arrivals) {
      const offer = s.offer(e);
      if (offer === "queued") queued++; else if (offer === "duplicate") duplicates++; else throw new Error(`${e.id} ${offer}`);
      const w = s.wake(e.atMs);
      if (w.mode !== modes[modes.length - 1]) modes.push(w.mode);
    }
    const end = drain(s, T0 + 10_000_000);
    expect([queued, duplicates]).toEqual([all.length, arrivals.length - all.length]);
    expect(end.state).toEqual(all.reduce(apply, { base: start, history: [] } as State));
    expect(modes.slice(0, 3)).toEqual(["cold", "hot", "cold"]);
  });
});
