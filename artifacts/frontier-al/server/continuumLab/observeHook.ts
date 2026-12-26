/**
 * Where the Continuum observer is attached to the real game: around the one store that every territory change goes through.
 * Off (the default) the game gets its own store back and nothing else is loaded. On, what each finished action moved is copied
 * to the observer after it was committed; the change itself is reported by the database (commitFeed.ts). A failing observer
 * cannot fail a game action.
 */
import type { Express, Request, RequestHandler } from "express";
import type { BaseState, Stock } from "@shared/territory";
import { OBSERVE_API } from "@shared/continuumObserve";
import { devToolsEnabled } from "../config/environment";
import type { BaseRow, PlotRow, TerritoryStore } from "../territory/store";

type Env = Record<string, string | undefined>;
/** Only with the flag, and only where the developer tools may run: APP_ENV=local, LocalNet, database and chain on this machine. */
export const observerEnabled = (env: Env = process.env) => env.CONTINUUM_OBSERVE === "true" && devToolsEnabled(env);

export interface Observation {
  parcelId: string;
  ownerId: string;
  kind: "build" | "collect" | "other";
  plot: PlotRow;
  before: BaseRow | null;
  after: BaseState;
  moved: Partial<Stock>;
  rolls: number;
  gameMs: number;
  hookMs: number;
}
export type Sink = (o: Observation) => void;

export function observeStore<S extends TerritoryStore>(store: S, sink: Sink): S {
  const watched = Object.create(store) as S;
  watched.mutate = async (playerId, parcelId, fn) => {
    const started = performance.now();
    let seen: Omit<Observation, "gameMs" | "hookMs"> | null = null;
    const result = await store.mutate(playerId, parcelId, (ctx) => {
      const out = fn(ctx);
      if (out.base) seen = {
        parcelId, ownerId: playerId, plot: ctx.plot, before: ctx.base, after: out.base, moved: out.collected === undefined ? {} : out.delta ?? {}, rolls: out.rewards?.rolls ?? 0,
        kind: out.collected !== undefined ? "collect" : out.delta ? "build" : "other",
      };
      return out;
    });
    const done = performance.now(); // committed
    if (seen) try {
      const o: Observation = { ...(seen as Omit<Observation, "gameMs" | "hookMs">), gameMs: done - started, hookMs: 0 };
      sink(o);
      o.hookMs = performance.now() - done;
    } catch (error) { console.error("[continuum-observe] an observation was dropped:", error); }
    return result;
  };
  return watched;
}

/** Wraps the store and serves the read-only view. The observer and the engine adapter are loaded only here, only when enabled. */
export function withContinuumObserver<S extends TerritoryStore>(app: Pick<Express, "use">, store: S, playerOf: (req: Request) => string | null): S {
  if (!observerEnabled()) return store;
  const early: Observation[] = [];
  let sink: Sink = (o) => void early.push(o);
  const ready = import("./observer").then(({ startObserver }) => {
    const observer = startObserver({ databaseUrl: process.env.DATABASE_URL, engineDir: process.env.CONTINUUM_ENGINE_DIR, playerOf });
    sink = observer.sink;
    early.splice(0).forEach(sink);
    console.log("[continuum-observe] watching the local game, read-only");
    return observer.router;
  });
  ready.catch((error) => { sink = () => undefined; console.error("[continuum-observe] not started:", error); });
  const route: RequestHandler = (req, res, next) => void ready.then((router) => router(req, res, next), () => res.status(503).json({ error: "The observer could not start" }));
  app.use(OBSERVE_API, route);
  return observeStore(store, (o) => sink(o));
}
