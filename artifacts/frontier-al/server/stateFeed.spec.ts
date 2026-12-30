import { describe, it, expect, vi } from "vitest";
import express from "express";
import type { AddressInfo } from "node:net";
import type { GameState, LandParcel, Player } from "@shared/schema";
import { applyDelta, formatSince, unpackParcels, type Delta, type Snapshot } from "@shared/stateSync";
import { StateFeed } from "./stateFeed";
import { markStaleOnWrite, registerStateRoutes } from "./stateRoutes";
import { scopeGameStateFor } from "./stateScope";

const parcel = (n: number, extra: Partial<LandParcel> = {}) => ({
  id: `p${n}`, plotId: n, lat: n / 10, lng: -n / 10, biome: "plains", richness: 50,
  ownerId: null, ownerType: null, defenseLevel: 1, ironStored: 0, fuelStored: 0, crystalStored: 0,
  ascendAccumulated: 0, ascendPerDay: 0, improvements: [], ...extra,
} as unknown as LandParcel);

const player = (id: string, extra: Partial<Player> = {}) => ({
  id, name: id, isAI: false, iron: 10, fuel: 10, crystal: 10, ascend: 5, ownedParcels: [], testnetProgress: [], ...extra,
} as unknown as Player);

function world(): GameState {
  return {
    parcels: Array.from({ length: 50 }, (_, i) => parcel(i + 1)),
    players: [player("alice"), player("bravo")],
    battles: [], events: [], leaderboard: [], currentTurn: 1, lastUpdateTs: 1, totalPlots: 50, claimedPlots: 0,
  } as unknown as GameState;
}

function setup() {
  let db = world();
  const load = vi.fn(async () => structuredClone(db));
  const feed = new StateFeed(load, 60_000);
  const write = (change: (s: GameState) => void) => {
    const next = structuredClone(db);
    change(next);
    next.lastUpdateTs++;
    db = next;
    feed.markStale();
  };
  return { feed, load, write, current: () => db };
}

/** What a client holds after a snapshot. */
function decode(feed: StateFeed, snap: Snapshot): GameState {
  return { ...structuredClone(snap.rest), parcels: unpackParcels(feed.worldFile()!, snap.parcels) };
}
const byId = <T extends { id: string }>(list: T[]) => [...list].sort((a, b) => a.id.localeCompare(b.id));
const normalise = (s: GameState) => JSON.parse(JSON.stringify({ ...s, parcels: byId(s.parcels), players: byId(s.players) }));

const buy = (s: GameState) => {
  s.parcels[6] = parcel(7, { ownerId: "alice", ownerType: "player", ironStored: 40, fuelStored: 3, improvements: [{ type: "mine_drill", level: 1 } as never] });
  s.players[0] = player("alice", { ownedParcels: ["p7"], iron: 2 });
  s.claimedPlots = 1;
};

describe("state feed", () => {
  it("rebuilds exactly what each viewer would be sent in full", async () => {
    for (const viewer of ["alice", "bravo", null]) {
      const { feed, write } = setup();
      write(buy);
      await feed.refresh();
      feed.snapshot("alice"); feed.snapshot(null); // answers to others must not show in this one
      const snap = feed.snapshot(viewer);
      expect(normalise(decode(feed, snap))).toEqual(normalise(scopeGameStateFor(await feed.refresh(), viewer)));
    }
  });

  it("sends only what changed, and applying it matches a fresh snapshot", async () => {
    const { feed, write } = setup();
    await feed.refresh();
    const views = ["alice", "bravo"].map((viewer) => ({ viewer, snap: feed.snapshot(viewer) }));
    const held = views.map((v) => ({ ...v, state: decode(feed, v.snap) }));
    write(buy);
    await feed.refresh();
    for (const { viewer, snap, state } of held) {
      const delta = feed.delta(snap.sync, viewer)!;
      expect(delta.parcels.map((p) => p.id)).toEqual(["p7"]);
      expect(delta.players.map((p) => p.id)).toEqual(["alice"]);
      const next = applyDelta(state, delta);
      expect(normalise(next)).toEqual(normalise(decode(feed, feed.snapshot(viewer))));
      // Unchanged plots are the very same objects, so the globe need not redraw them.
      expect(next.parcels[0]).toBe(state.parcels[0]);
    }
  });

  it("gives every viewer the true world after hundreds of mixed changes, packing only what changed", async () => {
    const { feed, write } = setup(); let seed = 7;
    const chance = (n: number) => (seed = (seed * 16807) % 2147483647) % n;
    await feed.refresh(); feed.snapshot(null);
    for (let round = 0; round < 150; round++) {
      write((s) => {
        for (let k = chance(4); k >= 0; k--) {
          const p = s.parcels[chance(50)] as unknown as Record<string, unknown>;
          [() => { p.ownerId = ["alice", "bravo", null][chance(3)]; }, () => { p.ironStored = chance(5); }, () => { p.ascendAccumulated = chance(300) / 1000; },
            () => { p.improvements = chance(2) ? [] : [{ type: "turret", level: 1 + chance(3) }]; }, () => { if (chance(2)) p.isSubdivided = true; else delete p.isSubdivided; },
            () => { if (chance(6)) p.defenseLevel = chance(3); else delete p.defenseLevel; }][chance(6)]();
        }
      });
      const truth = await feed.refresh();
      if (chance(3)) for (const viewer of [null, "alice", "bravo"]) {
        const got = normalise(decode(feed, JSON.parse(JSON.stringify(feed.snapshot(viewer)))));
        expect(got).toEqual(normalise(JSON.parse(JSON.stringify(scopeGameStateFor(truth, viewer)))));
      }
    }
  });

  it("never sends one player's stored resources to another", async () => {
    const { feed, write } = setup();
    await feed.refresh();
    const since = feed.snapshot("bravo").sync;
    write(buy);
    await feed.refresh();
    const seen = feed.delta(since, "bravo")!;
    expect(seen.parcels[0].ironStored).toBe(0);
    expect(seen.players[0].iron).toBe(0);

    // A change bravo cannot see sends bravo no plot at all.
    const later = feed.snapshot("bravo").sync;
    write((s) => { s.parcels[6].ironStored = 99; });
    await feed.refresh();
    expect(feed.delta(later, "bravo")!.parcels).toEqual([]);
    expect(feed.delta({ ...later, viewer: "alice" }, "alice")!.parcels[0].ironStored).toBe(99);
  });

  it("sends a player's collection to that player alone, also as a change", async () => {
    const { feed, write } = setup();
    await feed.refresh();
    const since = { alice: { ...feed.head, viewer: "alice" }, bravo: { ...feed.head, viewer: "bravo" } };
    write((s) => { s.events = [{ id: "e1", type: "mine", playerId: "alice", description: "alice collected 500 iron", timestamp: 1 }] as GameState["events"]; });
    await feed.refresh();
    expect(JSON.stringify(feed.delta(since.alice, "alice"))).toContain("500 iron");
    expect(JSON.stringify(feed.delta(since.bravo, "bravo"))).not.toContain("500 iron");
  });

  it("has nothing to say when nothing changed, and keeps the client's object", async () => {
    const { feed, write } = setup();
    await feed.refresh();
    const snap = feed.snapshot(null);
    const state = decode(feed, snap);
    write(() => {});
    await feed.refresh();
    const delta = feed.delta(snap.sync, null)!;
    expect(delta.sync.version).toBe(snap.sync.version);
    expect(applyDelta(state, delta)).toBe(state);
  });

  it("notices a list that was edited in place, and a field that went away", async () => {
    const state = world(), feed = new StateFeed(async () => ({ ...state, parcels: [...state.parcels] }), 60_000);
    buy(state); (state.parcels[2] as { isSubdivided?: boolean }).isSubdivided = true;
    await feed.refresh();
    const changed = async (viewer: string) => { const since = { ...feed.head, viewer }; return async () => { feed.markStale(); await feed.refresh(); return feed.delta(since, viewer)!.parcels.map((p) => p.id); }; };
    let after = await changed("bravo");
    (state.parcels[6].improvements as { level: number }[])[0].level = 2;
    expect(await after()).toEqual(["p7"]);
    after = await changed("bravo");
    delete (state.parcels[2] as { isSubdivided?: boolean }).isSubdivided;
    expect(await after()).toEqual(["p3"]);
    after = await changed("bravo");
    expect(await after()).toEqual([]);
  });

  it("ignores ASCEND accrual smaller than a hundredth", async () => {
    const { feed, write } = setup();
    write((s) => { buy(s); s.parcels[6].ascendAccumulated = 1.001; });
    await feed.refresh();
    const since = feed.snapshot("alice").sync;
    write((s) => { s.parcels[6].ascendAccumulated = 1.004; });
    await feed.refresh();
    expect(feed.delta(since, "alice")!.parcels).toEqual([]);
    write((s) => { s.parcels[6].ascendAccumulated = 1.02; });
    await feed.refresh();
    expect(feed.delta(since, "alice")!.parcels).toHaveLength(1);
    // From 1.02 to 102 is a change, although 102 is also 1.02 in hundredths.
    const later = feed.snapshot("alice").sync;
    write((s) => { s.parcels[6].ascendAccumulated = 102; });
    await feed.refresh();
    expect(feed.delta(later, "alice")!.parcels).toHaveLength(1);
  });

  it("reads the database once for many readers, and again after a write", async () => {
    const { feed, load, write } = setup();
    await Promise.all([feed.refresh(), feed.refresh(), feed.refresh()]);
    await feed.refresh();
    expect(load).toHaveBeenCalledTimes(1);
    write(buy);
    const [seen] = await Promise.all([feed.refresh(), feed.refresh()]);
    expect(load).toHaveBeenCalledTimes(2);
    expect(seen.claimedPlots).toBe(1);
  });

  it("asks for a new snapshot after rows disappear, another viewer, or another server run", async () => {
    const { feed, write } = setup();
    await feed.refresh();
    const since = feed.snapshot("alice").sync;
    expect(feed.delta(since, "bravo")).toBeNull();
    expect(feed.delta({ ...since, epoch: "earlier-run" }, "alice")).toBeNull();
    write((s) => { s.players.pop(); });
    await feed.refresh();
    expect(feed.delta(since, "alice")).toBeNull();
  });
});

describe("state endpoints", () => {
  it("serve the old full state, a snapshot, then changes, and notice writes", async () => {
    const { feed, load, current } = setup();
    const app = express();
    app.use("/api", markStaleOnWrite(feed));
    registerStateRoutes(app, feed, () => "alice");
    let dbWrite = () => {};
    app.post("/api/actions/test", (_req, res) => { dbWrite(); res.json({ ok: true }); });
    const server = app.listen(0);
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
      const get = async (path: string) => (await fetch(base + path)).json();
      expect((await get("/api/game/state")).parcels).toHaveLength(50);

      const snap: Snapshot = await get("/api/game/state?format=sync");
      expect(snap.kind).toBe("snapshot");
      const fixed = await fetch(`${base}/api/game/world?v=${snap.world}`);
      expect(fixed.headers.get("cache-control")).toContain("immutable");
      expect(await fixed.json()).toEqual(feed.worldFile());
      // A known name needs no database read; a first visit is led to the name; an old name gets the current world, not kept.
      const reads = load.mock.calls.length; for (let i = 0; i < 3; i++) feed.markStale();
      expect((await fetch(`${base}/api/game/world?v=${snap.world}`, { headers: { "Accept-Encoding": "gzip" } })).status).toBe(200);
      expect(load.mock.calls.length).toBe(reads);
      const first = await fetch(`${base}/api/game/world?v=latest`);
      expect(first.url).toBe(`${base}/api/game/world?v=${snap.world}`); expect((await first.json()).hash).toBe(snap.world);
      const old = await fetch(`${base}/api/game/world?v=older`);
      expect(old.headers.get("cache-control")).toBe("no-cache"); expect((await old.json()).hash).toBe(snap.world);

      // The write does not tell the feed itself: the middleware does.
      dbWrite = () => buy(current());
      await fetch(`${base}/api/actions/test`, { method: "POST" });
      const delta: Delta = await get(`/api/game/state?format=sync&since=${encodeURIComponent(formatSince(snap.sync))}`);
      expect(delta.kind).toBe("delta");
      expect(delta.parcels.map((p) => p.id)).toEqual(["p7"]);
      expect(JSON.stringify(delta).length).toBeLessThan(JSON.stringify(scopeGameStateFor(current(), "alice")).length / 5);
    } finally {
      server.close();
    }
  });
});
