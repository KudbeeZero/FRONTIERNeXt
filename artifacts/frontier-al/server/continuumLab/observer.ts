/**
 * The Continuum observer: follows every territory of the local game in commit order. What changed comes from the database
 * (commitFeed.ts); what the player's action moved comes from the hook (observeHook.ts). It has no way to write to the game.
 * The engine is a separate process that is given no database address (see shadowEngine.ts).
 */
import express, { type Request, type Router } from "express";
import { OBSERVE_SCHEMA, type ObserveHealth, type ObserveList, type ObserveStat, type ObserveView } from "@shared/continuumObserve";
import { isLocalRequest } from "../config/environment";
import { createCommitFeed, type CommitFeed, type CommittedChange } from "./commitFeed";
import { observerEnabled, type Observation, type Sink } from "./observeHook";
import { ObservedTerritory, sameState, stateOf, type Question } from "./observedTerritory";
import { createShadowEngine, type ShadowEngine } from "./shadowEngine";
import { steadyEngine } from "./steadyEngine";

export interface ObserverDeps {
  databaseUrl?: string;
  engineDir?: string;
  /** Whose request it is, from the session; null without one. */
  playerOf: (req: Request) => string | null;
  /** For tests. */
  engine?: ShadowEngine;
  feed?: CommitFeed;
  now?: () => number;
  /** The wall clock, in whole ms, of a commit time in microseconds. */
  instantOf?: (us: string) => number;
  enabled?: () => boolean;
  limits?: Partial<typeof LIMITS>;
}
const LIMITS = { changes: 2_000, comparisons: 256, engineTimeoutMs: 2_000, reportMs: 500, answerMs: 1_000 };
const KEEP = 500, MANY_IDS = 5_000;
type Work = { change: CommittedChange } | { snapshot: Parameters<Parameters<CommitFeed["start"]>[0]["snapshot"]>[0]; why: string | null } | { run: () => void };

export interface Observer { sink: Sink; router: Router; ready: () => Promise<void>; idle: () => Promise<void>; health: () => ObserveHealth; stop: () => Promise<void> }

export function startObserver(deps: ObserverDeps): Observer {
  const limits = { ...LIMITS, ...deps.limits }, now = deps.now ?? Date.now, enabled = deps.enabled ?? observerEnabled;
  const instantOf = deps.instantOf ?? ((us: string) => Number(BigInt(us) / 1000n));
  const samples = Object.fromEntries((["gameMs", "hookMs", "engineRoundTripMs", "engineComputeMs", "lagMs", "compareMs"] as const).map((k) => [k, [] as number[]])) as Record<keyof ObserveView["performance"], number[]>;
  const add = (k: keyof typeof samples, v: number | null | undefined) => { if (typeof v !== "number") return; samples[k].push(v); if (samples[k].length > KEEP) samples[k].shift(); };
  const engine = steadyEngine(deps.engine ?? createShadowEngine(deps.engineDir), { timeoutMs: limits.engineTimeoutMs, limit: limits.comparisons, answered: (r) => { if (r.ok) { add("engineRoundTripMs", r.roundTripMs); add("engineComputeMs", r.computeMs); } } });
  const feed = deps.feed ?? createCommitFeed(deps.databaseUrl!);

  const watched = new Map<string, ObservedTerritory>(), counts = { received: 0, processed: 0, duplicates: 0, lostChanges: 0, reportsMissing: 0 };
  const seen = new Set<string>(), queue: Work[] = [], idle: (() => void)[] = [];
  let max = 0, working = false, behind = false, started = false, reports: { o: Observation; at: number }[] = [], heard: (() => void) | null = null;

  const ask = (questions: Question[]) => questions.forEach((q) => engine.put(q));
  const timed = (questions: Question[], from: number) => { ask(questions.map((q, i) => (i < questions.length - 1 ? q : { ...q, done: (r) => { q.done(r); add("compareMs", performance.now() - from); } }))); };

  // ── What the game's own action reported ────────────────────────────────────

  const sink: Sink = (o) => {
    reports.push({ o, at: performance.now() });
    if (reports.length > limits.changes) reports.shift();
    heard?.();
  };
  const reportOf = async (c: CommittedChange): Promise<Observation | null> => {
    const until = performance.now() + limits.reportMs, after = stateOf(c.base.after!);
    for (;;) {
      const i = reports.findIndex(({ o }) => o.parcelId === c.parcelId && sameState(o.after, after));
      if (i >= 0) return reports.splice(i, 1)[0].o;
      const left = until - performance.now();
      if (left <= 0) { counts.reportsMissing++; return null; }
      await new Promise<void>((ok) => { const t = setTimeout(ok, left); heard = () => { clearTimeout(t); ok(); }; });
      heard = null;
    }
  };

  // ── One thing at a time, in the order the database gave ─────────────────────

  const put = (w: Work) => { queue.push(w); max = Math.max(max, queue.length); if (!working) void work(); };
  async function handle(w: Work) {
    if ("run" in w) return w.run();
    if ("snapshot" in w) {
      const present = new Set(w.snapshot.map((r) => r.plot.id)), at = now();
      for (const id of [...watched.keys()]) if (!present.has(id)) watched.delete(id);
      for (const { base, plot } of w.snapshot) {
        const t = watched.get(plot.id);
        if (t && t.ownerId === base.ownerId && w.why) ask([t.restart(plot, base, at, w.why)]);
        else if (!t || t.ownerId !== base.ownerId) { const fresh = new ObservedTerritory(plot, base, at); watched.set(plot.id, fresh); ask([fresh.begin(w.why)]); }
      }
      started = true;
      return;
    }
    const c = w.change, { after } = c.base, from = performance.now(), wall = instantOf(c.atUs);
    counts.processed++;
    add("lagMs", c.receivedAt - Number(c.atUs) / 1000);
    if (!after || c.plot.after.ownerId !== after.ownerId) return void watched.delete(c.parcelId); // sold, captured or reset
    const t = watched.get(c.parcelId);
    if (!t || t.ownerId !== after.ownerId) {
      const fresh = new ObservedTerritory(c.plot.after, after, wall);
      watched.set(c.parcelId, fresh);
      return timed([fresh.begin()], from);
    }
    const o = ObservedTerritory.expectsReport(c) ? await reportOf(c) : null;
    if (o) { add("gameMs", o.gameMs); add("hookMs", o.hookMs); }
    timed(t.apply(c, o, wall), from);
  }
  async function work() {
    working = true;
    for (let w = queue.shift(); w; w = queue.shift()) {
      try { await handle(w); } catch (error) {
        console.error("[continuum-observe]", error);
        if ("change" in w) { watched.delete(w.change.parcelId); behind = true; counts.lostChanges++; }
      }
      if (behind && !queue.length) { behind = false; feed.resync("changes were lost inside the observer"); }
      await new Promise((ok) => setImmediate(ok)); // the game goes first
    }
    working = false;
    const old = performance.now() - 5_000;
    reports = reports.filter((r) => r.at > old);
    idle.splice(0).forEach((f) => f());
  }

  feed.start({
    snapshot: (rows, why) => put({ snapshot: rows, why }),
    change(c) {
      const id = `${c.transaction} ${c.parcelId}`;
      counts.received++;
      if (seen.has(id)) { counts.duplicates++; return; }
      seen.add(id);
      if (seen.size > MANY_IDS) seen.delete(seen.values().next().value!);
      if (queue.length >= limits.changes) { counts.lostChanges++; behind = true; return; }
      put({ change: c });
    },
  });

  // ── What it shows ──────────────────────────────────────────────────────────

  const health = (): ObserveHealth => {
    const e = engine.health();
    return { feed: feed.status(), engine: e.engine, queues: { changes: { depth: queue.length + Number(working), max, limit: limits.changes }, comparisons: e.queue }, counts: { ...counts, droppedComparisons: e.dropped } };
  };
  const stat = (xs: number[]): ObserveStat | null => {
    const s = [...xs].sort((a, b) => a - b), pick = (q: number) => s[Math.min(s.length - 1, Math.ceil(q * s.length) - 1)];
    return s.length ? { median: pick(0.5), p95: pick(0.95), max: s.at(-1)!, samples: s.length } : null;
  };
  const head = () => ({
    schema: OBSERVE_SCHEMA, source: "live-local-game" as const, engine: engine.status(), health: health(),
    performance: Object.fromEntries(Object.entries(samples).map(([k, xs]) => [k, stat(xs)])) as ObserveList["performance"],
  });
  /** Asks for the state as it is now, but waits only so long; then the last finished comparison is shown, marked stale. */
  const look = (id: string) => new Promise<void>((ok) => {
    const timer = setTimeout(ok, limits.answerMs), over = () => { clearTimeout(timer); ok(); };
    put({ run: () => {
      const questions = watched.get(id)?.look(now());
      if (!questions) return over();
      ask(questions.map((q, i) => (i < questions.length - 1 ? q : { ...q, done: (r) => { q.done(r); over(); } })));
    } });
  });

  const router = express.Router();
  router.use((req, res, next) => {
    if (!enabled() || !isLocalRequest({ remoteAddress: req.socket.remoteAddress, host: req.headers.host, origin: req.headers.origin })) return void res.status(404).json({ error: "Not found" });
    res.setHeader("Cache-Control", "no-store");
    const player = deps.playerOf(req);
    if (!player) return void res.status(401).json({ error: "Sign in to the local game first" });
    res.locals.player = player;
    next();
  });
  /** The asked-for territory if it is the player's own; otherwise the answer has been sent. */
  const own = (req: Request, res: express.Response): ObservedTerritory | null => {
    const id = req.query.parcelId, t = typeof id === "string" ? watched.get(id) : undefined;
    if (typeof id !== "string") res.status(400).json({ error: "Invalid request" });
    else if (!t) res.status(404).json({ error: started ? "This territory is not watched" : "The observer has not read the game yet" });
    else if (t.ownerId !== res.locals.player) res.status(403).json({ error: "This is not your territory" });
    else return t;
    return null;
  };
  router.get("/", (req, res) => {
    if (req.query.parcelId === undefined) {
      const mine = [...watched.values()].filter((t) => t.ownerId === res.locals.player);
      return void res.json({ ...head(), territories: mine.map((t) => t.summary()).sort((a, b) => Number(b.lastEventMs) - Number(a.lastEventMs)) } satisfies ObserveList);
    }
    const after = Number(req.query.after ?? 0);
    if (!Number.isSafeInteger(after) || after < 0) return void res.status(400).json({ error: "Invalid request" });
    if (!own(req, res)) return;
    const id = req.query.parcelId as string, version = () => watched.get(id)?.version, first = version();
    // A change that arrived meanwhile makes the answer old at once: ask once more.
    void look(id).then(() => (version() === first ? undefined : look(id))).then(() => {
      const t = own(req, res);
      if (!t) return;
      const shown = t.shown(after), top = head();
      if (!shown) return void res.status(503).json({ error: "The first comparison is not finished yet" });
      const cut = top.health.feed.state === "connected" ? null : "The database connection that reports commits is interrupted.";
      res.json({ ...top, ...shown, stale: shown.stale || !!cut, missingReason: shown.missingReason ?? cut } satisfies ObserveView);
    });
  });
  router.get("/history", (req, res) => { const t = own(req, res); if (t) res.json(t.history()); });
  router.post("/restart", (req, res) => {
    if (!req.is("application/json")) return void res.status(415).json({ error: "Send JSON" });
    put({ run: () => { for (const [id, t] of watched) if (t.ownerId === res.locals.player) watched.delete(id); feed.resync(null); res.json({ ok: true }); } });
  });
  router.use((_req, res) => void res.status(404).json({ error: "Not found" }));

  const quiet = async () => {
    if (working || queue.length) await new Promise<void>((ok) => idle.push(ok));
    await engine.idle();
  };
  return {
    sink, router, health, idle: quiet,
    ready: async () => { while (!started) await new Promise((ok) => setTimeout(ok, 10)); await quiet(); },
    stop: async () => { engine.stop(); await feed.stop(); },
  };
}
