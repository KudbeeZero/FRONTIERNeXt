/**
 * Research fixture: when to reconstruct a territory, with events in a fixed order. No server wiring, no persistence, no timers.
 * `apply` must be pure, because a late event replays from a checkpoint. Ids are remembered for the life of the scheduler.
 */
export interface ScheduledEvent { id: string; atMs: number }
export interface SchedulerConfig {
  maxEventsPerWake: number;
  checkpointEvery: number;
  maxCheckpoints: number;
  /** Heat is the number of events timed inside the last `windowMs`. It turns hot at `enterHot`, cold at `exitHot` or less. */
  windowMs: number; enterHot: number; exitHot: number; minDwellMs: number;
  hotIntervalMs: number;
}
export type Offer = "queued" | "duplicate" | "conflict" | "too-late";
export type Mode = "hot" | "cold";
export interface Wake<S> { state: S; applied: number; deferred: number; mode: Mode; nextWakeAt: number | null }

export function createScheduler<S, E extends ScheduledEvent>(o: {
  state: S; atMs: number; apply: (state: S, e: E) => S; rank: (e: E) => number; irreversible?: (e: E) => boolean; config: SchedulerConfig;
}) {
  const c = o.config;
  if (!(c.exitHot < c.enterHot)) throw new Error("exitHot must be below enterHot, or the mode flaps");
  if (!(c.maxEventsPerWake >= 1 && c.checkpointEvery >= 1 && c.maxCheckpoints >= 1)) throw new Error("limits must be at least 1");
  const order = (a: E, b: E) => a.atMs - b.atMs || o.rank(a) - o.rank(b) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const seen = new Map<string, string>();
  let state = o.state;
  let queue: E[] = [];
  let log: E[] = [];
  /** `state` after the first `length` entries of the log. */
  let checkpoints = [{ state: o.state, length: 0 }];
  let mode: Mode = "cold";
  let since = -Infinity;

  function offer(e: E): Offer {
    const content = JSON.stringify(e, Object.keys(e).sort());
    const known = seen.get(e.id);
    if (known !== undefined) return known === content ? "duplicate" : "conflict";
    if (e.atMs < o.atMs) return "too-late";
    // Nothing before the floor can be rewound to.
    if (floor && order(e, floor) < 0) return "too-late";
    const last = log[log.length - 1];
    if (last && order(e, last) < 0) {
      // The newest checkpoint that ran nothing ordered after this event.
      let i = checkpoints.length - 1;
      while (i >= 0 && checkpoints[i].length > 0 && order(log[checkpoints[i].length - 1], e) > 0) i--;
      const cp = checkpoints[i];
      state = cp.state;
      queue.push(...log.slice(cp.length));
      log = log.slice(0, cp.length);
      checkpoints = checkpoints.slice(0, i + 1);
    }
    seen.set(e.id, content);
    queue.push(e);
    queue.sort(order);
    return "queued";
  }

  /** The last event forgotten. */
  let floor: E | undefined;
  /** Forget everything before checkpoint `i`: nothing can rewind past it. */
  function trim(i: number) {
    const drop = checkpoints[i].length;
    if (drop === 0) return;
    floor = log[drop - 1];
    checkpoints = checkpoints.slice(i).map((cp) => ({ ...cp, length: cp.length - drop }));
    log = log.slice(drop);
  }

  function wake(nowMs: number): Wake<S> {
    let applied = 0;
    while (applied < c.maxEventsPerWake && queue.length && queue[0].atMs <= nowMs) {
      const e = queue.shift()!;
      state = o.apply(state, e);
      log.push(e);
      applied++;
      if (o.irreversible?.(e)) { checkpoints.push({ state, length: log.length }); trim(checkpoints.length - 1); }
      else if (log.length - checkpoints[checkpoints.length - 1].length >= c.checkpointEvery) {
        checkpoints.push({ state, length: log.length });
        if (checkpoints.length > c.maxCheckpoints) trim(checkpoints.length - c.maxCheckpoints);
      }
    }
    const heat = [...log, ...queue].filter((e) => e.atMs > nowMs - c.windowMs && e.atMs <= nowMs).length;
    if (nowMs - since >= c.minDwellMs && (mode === "cold" ? heat >= c.enterHot : heat <= c.exitHot)) {
      mode = mode === "cold" ? "hot" : "cold";
      since = nowMs;
    }
    const deferred = queue.filter((e) => e.atMs <= nowMs).length;
    const nextWakeAt = deferred ? nowMs : mode === "hot" ? nowMs + c.hotIntervalMs : queue[0]?.atMs ?? null;
    return { state, applied, deferred, mode, nextWakeAt };
  }

  return { offer, wake };
}
