import { describe, expect, it } from "vitest";
import type { World } from "@shared/stateSync";
import { isUsableWorld, readCachedWorld, worldCacheKey, writeCachedWorld, type WorldStore } from "./worldCache";

function memoryStore(initial: Record<string, unknown> = {}): WorldStore & { data: Map<string, unknown> } {
  const data = new Map(Object.entries(initial));
  return {
    data,
    async get(key) { return data.get(key); },
    async put(key, value) { data.set(key, value); },
    async remove(key) { data.delete(key); },
    async keys() { return [...data.keys()]; },
  };
}

const world = (hash: string, n = 3): World => ({
  hash,
  rows: Array.from({ length: n }, (_, i) => [`id-${i}`, i, 10 + i, 20 + i, "forest", 50]),
});
const ORIGIN = "https://game.example";

describe("isUsableWorld", () => {
  it("accepts the table the request names", () => {
    expect(isUsableWorld(world("abc"), "abc")).toBe(true);
  });
  it("rejects a different hash, an empty table and malformed rows", () => {
    expect(isUsableWorld(world("abc"), "xyz")).toBe(false);
    expect(isUsableWorld({ hash: "abc", rows: [] }, "abc")).toBe(false);
    expect(isUsableWorld({ hash: "abc", rows: [["only-one"], "not-a-row"] }, "abc")).toBe(false);
    expect(isUsableWorld(null, "abc")).toBe(false);
  });
});

describe("readCachedWorld", () => {
  it("returns the cached table for the same hash (warm reload)", async () => {
    const store = memoryStore({ [worldCacheKey(ORIGIN, "abc")]: world("abc") });
    await expect(readCachedWorld(store, ORIGIN, "abc")).resolves.toEqual(world("abc"));
  });

  it("misses when the world hash has changed, and never returns stale geography", async () => {
    const store = memoryStore({ [worldCacheKey(ORIGIN, "old")]: world("old") });
    await expect(readCachedWorld(store, ORIGIN, "new")).resolves.toBeNull();
  });

  it("removes a corrupt entry so the next read refetches cleanly", async () => {
    const key = worldCacheKey(ORIGIN, "abc");
    const store = memoryStore({ [key]: { hash: "abc", rows: "not an array" } });
    await expect(readCachedWorld(store, ORIGIN, "abc")).resolves.toBeNull();
    expect(store.data.has(key)).toBe(false);
  });

  it("treats a failing store as a miss, never an error", async () => {
    const broken: WorldStore = {
      get: async () => { throw new Error("quota"); },
      put: async () => { throw new Error("quota"); },
      remove: async () => { throw new Error("quota"); },
      keys: async () => { throw new Error("quota"); },
    };
    await expect(readCachedWorld(broken, ORIGIN, "abc")).resolves.toBeNull();
  });
});

describe("writeCachedWorld", () => {
  it("keeps only the newest hash for this origin and leaves other origins alone", async () => {
    const store = memoryStore({
      [worldCacheKey(ORIGIN, "old")]: world("old"),
      [worldCacheKey("https://other.example", "theirs")]: world("theirs"),
    });
    await writeCachedWorld(store, ORIGIN, world("new"));
    expect([...store.data.keys()].sort()).toEqual(
      [worldCacheKey(ORIGIN, "new"), worldCacheKey("https://other.example", "theirs")].sort(),
    );
  });

  it("never throws when storage fails, so loading still works", async () => {
    const broken: WorldStore = {
      get: async () => undefined,
      put: async () => { throw new Error("quota exceeded"); },
      remove: async () => undefined,
      keys: async () => [],
    };
    await expect(writeCachedWorld(broken, ORIGIN, world("abc"))).resolves.toBeUndefined();
  });
});
