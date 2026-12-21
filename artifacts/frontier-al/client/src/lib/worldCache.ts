/**
 * Persistent cache for the static world table (plot geography), keyed by its content hash.
 *
 * The world hash is a SHA-256 of the geography rows only (id, plotId, lat, lng, biome,
 * richness). Ownership, resources and other player state are never in it, so a cached
 * table with the same hash is exactly the geography the server holds. Those dynamic fields
 * still arrive through the normal state sync.
 *
 * Scope: entries are keyed by origin, so one browser never mixes two servers. Only the newest
 * hash is kept per origin. Credentials are never stored here.
 *
 * Every failure path falls back to fetching from the server, so storage problems can only cost
 * time, never correctness.
 */
import type { World } from "@shared/stateSync";

/** Minimal storage surface, so the rules can be tested with an in-memory store. */
export interface WorldStore {
  get(key: string): Promise<unknown>;
  put(key: string, value: unknown): Promise<void>;
  remove(key: string): Promise<void>;
  keys(): Promise<string[]>;
}

const DB_NAME = "frontier-world-cache";
const STORE_NAME = "world";

export function worldCacheKey(origin: string, hash: string): string {
  return `${origin}|${hash}`;
}

/** A cached value is usable only if it is the table the request names and has the expected shape. */
export function isUsableWorld(value: unknown, hash: string): value is World {
  if (!value || typeof value !== "object") return false;
  const world = value as World;
  if (world.hash !== hash || !Array.isArray(world.rows) || world.rows.length === 0) return false;
  return world.rows.every((row) => Array.isArray(row) && row.length >= 2);
}

/** The cached table for this exact hash, or null. A corrupt entry is removed. */
export async function readCachedWorld(store: WorldStore, origin: string, hash: string): Promise<World | null> {
  const key = worldCacheKey(origin, hash);
  try {
    const value = await store.get(key);
    if (value === undefined) return null;
    if (isUsableWorld(value, hash)) return value;
    await store.remove(key); // corrupt or mismatched: drop it so the next read refetches cleanly
    return null;
  } catch {
    return null;
  }
}

/** Store the table and drop every other hash for this origin. Storage failures are ignored. */
export async function writeCachedWorld(store: WorldStore, origin: string, world: World): Promise<void> {
  const keep = worldCacheKey(origin, world.hash);
  try {
    for (const key of await store.keys()) {
      if (key.startsWith(`${origin}|`) && key !== keep) await store.remove(key);
    }
    await store.put(keep, world);
  } catch {
    // Persistent storage unavailable (private mode, quota, blocked). The in-memory copy still works.
  }
}

/** IndexedDB-backed store, or null where IndexedDB does not exist. */
export function indexedDbWorldStore(): WorldStore | null {
  if (typeof indexedDB === "undefined") return null;
  let database: Promise<IDBDatabase> | null = null;

  const open = (): Promise<IDBDatabase> => {
    if (!database) {
      database = new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, 1);
        request.onupgradeneeded = () => request.result.createObjectStore(STORE_NAME);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
        request.onblocked = () => reject(new Error("world cache database is blocked"));
      });
      database.catch(() => {
        database = null; // allow a later attempt
      });
    }
    return database;
  };

  const run = async <T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> => {
    const db = await open();
    return new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, mode);
      const request = work(tx.objectStore(STORE_NAME));
      tx.oncomplete = () => resolve(request.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error("world cache transaction aborted"));
    });
  };

  return {
    get: (key) => run("readonly", (s) => s.get(key)),
    put: async (key, value) => {
      await run("readwrite", (s) => s.put(value, key));
    },
    remove: async (key) => {
      await run("readwrite", (s) => s.delete(key));
    },
    keys: async () => (await run<IDBValidKey[]>("readonly", (s) => s.getAllKeys())).map(String),
  };
}
