/**
 * GET /api/territory-map. Every client re-reads the whole map every few seconds and the answer is the same for all of
 * them, so with TERRITORY_MAP_SHARED=true one read answers everyone.
 *
 * A shared answer is never stale, on any number of servers. Before each use the store is asked for its version, which
 * changes when any writer on any server commits, and an answer is reused only while BOTH hold:
 *   - the version is the one seen before the answer was read;
 *   - no construction in it has finished since (that changes the map without a write).
 * Readers who arrive together share one check; a reader who arrives during a check waits for the next one, because that
 * check may have run before a write the reader already knows about.
 */
import type { Request, Response } from "express";
import type { TerritoryStore } from "./store";
import { getMapBases } from "./service";

export const sharedMapEnabled = (env: Record<string, string | undefined>) => env.TERRITORY_MAP_SHARED === "true";

export interface MapReadOptions {
  shared: boolean;
  fail: (res: Response, error: unknown) => unknown;
  now?: () => number;
}

type MapVersion = () => Promise<string>;

function sharedMapRead(store: TerritoryStore, mapVersion: MapVersion, now: () => number): () => Promise<string> {
  let last: { version: string; from: number; until: number; body: string } | null = null;
  let running: Promise<string> | null = null;
  let next: Promise<string> | null = null;

  const check = async (): Promise<string> => {
    const version = await mapVersion(); // before the read: the answer is then at least as new as its version
    const at = now();
    if (last && last.version === version && at >= last.from && at < last.until) return last.body;
    const bases = await getMapBases(store, at);
    const until = bases.reduce((t, b) => (b.construction ? Math.min(t, b.construction.completesAt) : t), Infinity);
    last = { version, from: at, until, body: JSON.stringify({ bases }) };
    return last.body;
  };
  const start = (): Promise<string> => {
    running = check().finally(() => { running = null; });
    return running;
  };
  const ignore = () => undefined;
  return () => {
    if (!running) return start();
    next ??= running.then(ignore, ignore).then(() => { next = null; return start(); });
    return next;
  };
}

export function territoryMapHandler(store: TerritoryStore, opts: MapReadOptions) {
  const now = opts.now ?? Date.now;
  const read = opts.shared && store.mapVersion
    ? sharedMapRead(store, () => store.mapVersion!(), now)
    : async () => JSON.stringify({ bases: await getMapBases(store, now()) });

  return async (_req: Request, res: Response) => {
    try {
      res.set("Content-Type", "application/json; charset=utf-8").send(await read());
    } catch (error) {
      opts.fail(res, error);
    }
  };
}
