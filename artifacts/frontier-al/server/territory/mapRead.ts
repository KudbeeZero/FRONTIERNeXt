/**
 * GET /api/territory-map. Every client re-reads the whole map every few seconds and the answer is the same for all of
 * them, so with TERRITORY_MAP_SHARED=true one read answers everyone.
 *
 * A shared answer is used only while BOTH hold:
 *   - it is younger than MAP_READ_TTL_MS, counted from the start of its database read (a construction can finish, and a
 *     writer could forget to mark the world changed);
 *   - the world has not been marked changed since that read began, so a player always sees their own action.
 * A failed read is dropped at once.
 */
import type { Request, Response } from "express";
import type { TerritoryStore } from "./store";
import { getMapBases } from "./service";

export const MAP_READ_TTL_MS = 1_000;
export const sharedMapEnabled = (env: Record<string, string | undefined>) => env.TERRITORY_MAP_SHARED === "true";

export interface MapReadOptions {
  shared: boolean;
  /** Changes whenever the world changes (wsServer worldRevision). */
  revision: () => number;
  fail: (res: Response, error: unknown) => unknown;
  now?: () => number;
}

export function territoryMapHandler(store: TerritoryStore, opts: MapReadOptions) {
  const now = opts.now ?? Date.now;
  const read = async (at: number) => JSON.stringify({ bases: await getMapBases(store, at) });
  let last: { at: number; revision: number; body: Promise<string> } | null = null;

  const sharedRead = (): Promise<string> => {
    const at = now(), revision = opts.revision();
    const age = last ? at - last.at : -1;
    if (last && last.revision === revision && age >= 0 && age < MAP_READ_TTL_MS) return last.body;
    const mine = { at, revision, body: read(at) };
    last = mine;
    mine.body.catch(() => { if (last === mine) last = null; });
    return mine.body;
  };

  return async (_req: Request, res: Response) => {
    try {
      const body = await (opts.shared ? sharedRead() : read(now()));
      res.set("Content-Type", "application/json; charset=utf-8").send(body);
    } catch (error) {
      opts.fail(res, error);
    }
  };
}
