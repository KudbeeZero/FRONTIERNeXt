/**
 * The Continuum observer: follows every territory of the local game, one step at a time and in order. It is given a function
 * that reads the bases and nothing else, so it cannot write to the game. The engine is a separate process that is given no
 * database address (see shadowEngine.ts).
 */
import express, { type Router } from "express";
import { OBSERVE_SCHEMA, type ObserveList, type ObserveView } from "@shared/continuumObserve";
import { isLocalRequest } from "../config/environment";
import type { BaseRow, PlotRow } from "../territory/store";
import { observerEnabled, type Observation, type Sink } from "./observeHook";
import { ObservedTerritory } from "./observedTerritory";
import { createShadowEngine, type ShadowEngine } from "./shadowEngine";

export interface ObserverDeps {
  read: () => Promise<{ plot: PlotRow; base: BaseRow }[]>;
  engineDir?: string;
  /** For tests. */
  engine?: ShadowEngine;
  now?: () => number;
  everyMs?: number;
  enabled?: () => boolean;
}
const KEEP = 500;

export function startObserver(deps: ObserverDeps): { sink: Sink; router: Router; refresh: () => Promise<void>; idle: () => Promise<void>; stop: () => void } {
  const engine = deps.engine ?? createShadowEngine(deps.engineDir), now = deps.now ?? Date.now, enabled = deps.enabled ?? observerEnabled;
  const watched = new Map<string, ObservedTerritory>();
  const samples = { gameMs: [] as number[], hookMs: [] as number[], engineRoundTripMs: [] as number[], engineComputeMs: [] as number[], ownReadMs: [] as number[] };
  let seen = 0, lastRead = now(), queue: Promise<unknown> = Promise.resolve(), complained = false;

  const inOrder = <T>(run: () => Promise<T>): Promise<T> => { const p = queue.then(run); queue = p.catch(() => undefined); return p; };
  const complain = (error: unknown) => { if (!complained) console.error("[continuum-observe]", error); complained = true; };
  const add = (k: keyof typeof samples, v: number | null | undefined) => { if (typeof v !== "number") return; samples[k].push(v); if (samples[k].length > KEEP) samples[k].shift(); };
  const measured = (t: ObservedTerritory, run: () => Promise<unknown>) => {
    const before = t.events.at(-1)?.seq ?? 0;
    return run().then(() => t.events.filter((e) => e.seq > before).forEach((e) => { add("gameMs", e.cost.gameMs); add("hookMs", e.cost.hookMs); add("engineRoundTripMs", e.cost.engine?.roundTripMs); add("engineComputeMs", e.cost.engine?.computeMs); }));
  };
  const follow = async (plot: PlotRow, base: BaseRow, at: number) => {
    const t = new ObservedTerritory(plot, base, at, engine);
    watched.set(plot.id, t);
    await measured(t, () => t.begin(at));
  };

  const sink: Sink = (o: Observation) => {
    seen++;
    void inOrder(async () => {
      const t = watched.get(o.parcelId);
      if (t && t.ownerId === o.ownerId) return measured(t, () => t.observe(o, lastRead));
      return follow(o.plot, { ownerId: o.ownerId, state: o.after }, o.after.accruedAt);
    }).catch(complain);
  };

  const refresh = () => inOrder(async () => {
    const start = now(), n = seen, t0 = performance.now(), rows = await deps.read(), end = now();
    add("ownReadMs", performance.now() - t0);
    if (n !== seen) return; // the game wrote during this read; that change is reported by the game itself
    const present = new Set<string>();
    for (const { plot, base } of rows) {
      present.add(plot.id);
      const t = watched.get(plot.id);
      if (t && t.ownerId === base.ownerId) await measured(t, () => t.read(plot, base, lastRead, end)); else await follow(plot, base, end);
    }
    for (const id of [...watched.keys()]) if (!present.has(id)) watched.delete(id); // sold, captured or reset
    lastRead = start;
  }).catch(complain);

  let waiting = false;
  const timer = setInterval(() => { if (waiting) return; waiting = true; void refresh().finally(() => { waiting = false; }); }, deps.everyMs ?? 1000);
  timer.unref();
  void refresh();

  const head = () => ({
    schema: OBSERVE_SCHEMA, source: "live-local-game" as const, engine: engine.status(),
    performance: Object.fromEntries(Object.entries(samples).map(([k, xs]) => {
      const s = [...xs].sort((a, b) => a - b);
      return [k, s.length ? { median: s[Math.floor((s.length - 1) / 2)], max: s.at(-1)!, samples: s.length } : null];
    })) as ObserveList["performance"],
  });

  const router = express.Router();
  router.use((req, res, next) => {
    if (!enabled() || !isLocalRequest({ remoteAddress: req.socket.remoteAddress, host: req.headers.host, origin: req.headers.origin })) return void res.status(404).json({ error: "Not found" });
    res.setHeader("Cache-Control", "no-store");
    next();
  });
  router.get("/", (req, res) => {
    const id = req.query.parcelId, after = Number(req.query.after ?? 0);
    if (id === undefined) return void res.json({ ...head(), territories: [...watched.values()].map((t) => t.summary()).sort((a, b) => Number(b.lastEventMs) - Number(a.lastEventMs)) } satisfies ObserveList);
    if (typeof id !== "string" || !Number.isSafeInteger(after) || after < 0) return void res.status(400).json({ error: "Invalid request" });
    inOrder(async () => {
      const t = watched.get(id);
      return t ? ({ ...head(), ...(await t.view(now(), after)) } satisfies ObserveView) : null;
    }).then((v) => (v ? res.json(v) : res.status(404).json({ error: "This territory is not watched" })), (e) => { complain(e); res.status(500).json({ error: "The observer failed; see the local console" }); });
  });
  router.post("/restart", (req, res) => {
    if (!req.is("application/json")) return void res.status(415).json({ error: "Send JSON" });
    void inOrder(async () => { watched.clear(); }).then(refresh).then(() => res.json({ ok: true }));
  });
  router.use((_req, res) => void res.status(404).json({ error: "Not found" }));

  return { sink, router, refresh, idle: async () => { await queue; }, stop: () => { clearInterval(timer); engine.stop(); } };
}
