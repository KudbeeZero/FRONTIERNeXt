import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { Delta, Snapshot } from "@shared/stateSync";

const responses: unknown[] = [];
const asked: string[] = [];
/** What the server says to a world asked for before its name is known. */
let guessed: unknown = null;
const guesses: string[] = [];
let tookMs = 0;
vi.mock("./queryClient", () => ({
  apiRequest: async (_method: string, url: string) => {
    if (!asked.length && url.startsWith("/api/game/world")) { guesses.push(url); if (!guessed) throw new Error("no"); const early = guessed; return { json: async () => early }; }
    asked.push(url);
    if (tookMs) vi.setSystemTime(Date.now() + tookMs);
    const body = responses.shift();
    return { json: async () => body };
  },
}));

import { applyPushedDelta, fetchGameState, isBehind, resetStateSync } from "./stateSync";

const sync = { epoch: "e1", version: 3, viewer: "alice" };
const snapshot: Snapshot = {
  kind: "snapshot", sync, world: "h1",
  parcels: { template: { ownerId: null }, rows: [] },
  rest: { players: [], battles: [], events: [], lastUpdateTs: 1 } as never,
};
const fixed = { hash: "h1", rows: [["p1", 1, 0, 0, "plains", 1], ["p2", 2, 0, 0, "plains", 1]] };
const delta = (from: number, version: number, ownerId = "alice"): Delta => ({
  kind: "delta", sync: { ...sync, version }, from,
  parcels: [{ id: "p2", plotId: 2, ownerId } as never], players: [], battles: [],
  sections: { lastUpdateTs: 2 },
});

describe("client state sync", () => {
  beforeEach(() => { resetStateSync(); responses.length = 0; asked.length = 0; guesses.length = 0; guessed = null; });
  afterEach(() => { tookMs = 0; vi.useRealTimers(); vi.unstubAllGlobals(); });

  it("starting over does not start the clock again: the whole load ends within its limit", async () => {
    vi.useFakeTimers();
    tookMs = 5_000;
    // A server whose world never matches its snapshot, as when each answer comes from a different version.
    for (let i = 0; i < 40; i++) responses.push(snapshot, { ...fixed, hash: "other" });
    await expect(fetchGameState()).rejects.toThrow("The game took too long to load.");
    expect(asked.length).toBeLessThanOrEqual(10);
  });

  it("loads the snapshot once, then asks only for changes", async () => {
    responses.push(snapshot, fixed, delta(3, 4));
    const first = await fetchGameState();
    expect(first.parcels.map((p) => p.ownerId)).toEqual([null, null]);
    const next = await fetchGameState();
    expect(next.parcels[1].ownerId).toBe("alice");
    expect(next.parcels[0]).toBe(first.parcels[0]);
    expect(asked[2]).toBe("/api/game/state?format=sync&since=e1%3A3%3Aalice");
  });

  it("asks for the world at once, and not again when it was the right one", async () => {
    guessed = fixed; responses.push(snapshot);
    const kept = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v) });
    expect((await fetchGameState()).parcels).toHaveLength(2);
    expect(guesses).toEqual(["/api/game/world?v=latest"]); expect(asked).toEqual(["/api/game/state?format=sync"]);
    // The next visit knows its name, so the browser can answer from its own cache.
    resetStateSync(); asked.length = 0; responses.push(snapshot);
    await fetchGameState();
    expect(guesses[1]).toBe("/api/game/world?v=h1");
  });

  it("asks by name when the early world is another one, or fails", async () => {
    guessed = { ...fixed, hash: "older", rows: [] }; responses.push(snapshot, fixed);
    expect((await fetchGameState()).parcels).toHaveLength(2);
    expect(asked).toEqual(["/api/game/state?format=sync", "/api/game/world?v=h1"]);
  });

  it("applies pushed changes in order and notices a gap", async () => {
    responses.push(snapshot, fixed);
    await fetchGameState();
    expect(applyPushedDelta(delta(3, 4))).toMatchObject({ parcels: [{}, { ownerId: "alice" }] });
    expect(applyPushedDelta(delta(2, 4))).toBeNull();           // already have it
    expect(applyPushedDelta(delta(7, 8))).toBe("behind");       // missed 5 to 7
    expect(applyPushedDelta({ ...delta(4, 5), sync: { ...sync, version: 5, epoch: "e2" } })).toBe("behind");
    expect(isBehind({ epoch: "e1", version: 4 })).toBe(false);
    expect(isBehind({ epoch: "e1", version: 5 })).toBe(true);
    expect(isBehind({ epoch: "e2", version: 1 })).toBe(true);
  });

  it("still works against a server that sends the whole state", async () => {
    responses.push({ parcels: [], players: [] });
    await expect(fetchGameState()).resolves.toEqual({ parcels: [], players: [] });
  });
});
