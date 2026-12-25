/** GET /api/territory-map: a shared answer must be the same answer, never stale, and never a remembered failure. */
import express from "express";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import type { TerritoryStore } from "./store";
import { sharedMapEnabled, territoryMapHandler } from "./mapRead";

const T0 = 1_798_761_600_000;
const row = (id: string, level: number, construction: object | null = null) => ({
  plot: { id, plotId: 1, lat: 1, lng: 2, biome: "plains", richness: 50, yieldMultiplier: 1 },
  base: { ownerId: "o", state: { buildings: { headquarters: level }, construction, stock: { iron: 1, fuel: 1, crystal: 1, food: 1, research: 1 }, accruedAt: T0, rewardProgress: 0 } },
});
const door = () => { let open!: () => void; const shut = new Promise<void>((r) => { open = r; }); return { shut, open }; };

const closers: (() => void)[] = [];
afterEach(() => { for (const c of closers.splice(0)) c(); });

/** One database (`w`) behind any number of servers. `write` is a commit made anywhere, which no server is told about. */
async function world(shared: boolean, versioned = true) {
  const w = {
    rows: [row("a", 1)], version: 1, reads: 0, checks: 0, clock: T0, error: null as unknown, checkError: null as unknown,
    holdRead: null as Promise<void> | null, holdCheck: null as Promise<void> | null,
    write(level: number) { w.rows = [row("a", level)]; w.version++; },
  };
  const store = {
    allBases: async () => {
      w.reads++;
      const { rows, error, holdRead } = w; // what was committed when the read began
      if (holdRead) await holdRead;
      if (error) throw error;
      return rows;
    },
    ...(versioned ? { mapVersion: async () => {
      w.checks++;
      const { version, checkError, holdCheck } = w;
      if (holdCheck) await holdCheck;
      if (checkError) throw checkError;
      return String(version);
    } } : {}),
  } as unknown as TerritoryStore;
  const serve = async () => {
    const app = express();
    app.get("/map", territoryMapHandler(store, {
      shared, now: () => w.clock,
      fail: (res, e) => res.status((e as { code?: string }).code === "42P01" ? 503 : 500).json({ error: "x" }),
    }));
    const server = app.listen(0, "127.0.0.1");
    await new Promise((r) => server.once("listening", r));
    closers.push(() => server.close());
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/map`;
    const get = async () => {
      const r = await fetch(url);
      return { status: r.status, etag: r.headers.get("etag"), type: r.headers.get("content-type"), text: await r.text() };
    };
    // Plain http: fetch adds "Cache-Control: no-cache" to a conditional request, which rules out a 304.
    const statusWith = (etag: string) => new Promise<number>((ok, no) => {
      http.get(url, { headers: { "If-None-Match": etag } }, (r) => { r.resume(); ok(r.statusCode!); }).on("error", no);
    });
    return { get, statusWith, hq: async () => JSON.parse((await get()).text).bases[0].buildings.headquarters as number };
  };
  return { w, serve, ...(await serve()) };
}
const until = async (ok: () => boolean) => { for (let i = 0; i < 200 && !ok(); i++) await new Promise((r) => setTimeout(r, 5)); expect(ok()).toBe(true); };
const settle = () => new Promise((r) => setTimeout(r, 40));

describe("territory map read", () => {
  it("is off unless TERRITORY_MAP_SHARED is exactly true", () => {
    expect([undefined, "", "1", "TRUE", "false"].map((v) => sharedMapEnabled({ TERRITORY_MAP_SHARED: v }))).toEqual([false, false, false, false, false]);
    expect(sharedMapEnabled({ TERRITORY_MAP_SHARED: "true" })).toBe(true);
  });

  it("reads the map for every request when off, or when the store has no version", async () => {
    for (const { w, get } of [await world(false), await world(true, false)]) {
      await get(); await get();
      expect([w.reads, w.checks]).toEqual([2, 0]);
    }
  });

  it("answers simultaneous and later readers from one map read while nothing changes", async () => {
    const { w, get } = await world(true);
    const all = await Promise.all(Array.from({ length: 20 }, () => get()));
    w.clock += 3_600_000;
    all.push(await get());
    expect(w.reads).toBe(1);
    expect(new Set(all.map((a) => a.text)).size).toBe(1);
  });

  it("sends the same bytes, type and etag as the unshared read", async () => {
    const [off, on] = [await world(false), await world(true)];
    expect(await on.get()).toEqual(await off.get());
  });

  it("still answers 304 to a reader that already has this map", async () => {
    const { get, statusWith } = await world(true);
    expect(await statusWith((await get()).etag!)).toBe(304);
  });

  it("shows a write in the very next read on every server, though no server was told", async () => {
    const { w, serve, hq } = await world(true);
    const other = await serve();
    expect([await hq(), await other.hq()]).toEqual([1, 1]);
    w.write(2);
    expect([await hq(), await other.hq()]).toEqual([2, 2]);
  });

  it("does not hand a map read that began before a write to a reader who came after it", async () => {
    const { w, hq } = await world(true);
    const d = door();
    w.holdRead = d.shut;
    const early = hq();
    await until(() => w.reads === 1);
    w.write(2); w.holdRead = null;
    const late = hq();
    await settle();
    d.open();
    expect(await late).toBe(2);
    await early;
  });

  it("does not hand a version check that began before a write to a reader who came after it", async () => {
    const { w, hq } = await world(true);
    expect(await hq()).toBe(1);
    const d = door();
    w.holdCheck = d.shut;
    const early = hq();
    await until(() => w.checks === 2);
    w.write(2); w.holdCheck = null;
    const late = hq();
    await settle();
    d.open();
    expect(await late).toBe(2);
    await early;
  });

  it("shows a finished construction at the exact moment, without a write", async () => {
    const { w, hq } = await world(true);
    w.rows = [row("a", 1, { type: "headquarters", level: 2, startedAt: T0, completesAt: T0 + 90_000 })];
    expect(await hq()).toBe(1);
    w.clock = T0 + 89_999;
    expect(await hq()).toBe(1);
    expect(w.reads).toBe(1);
    w.clock = T0 + 90_000;
    expect(await hq()).toBe(2);
  });

  it("does not keep an answer when the clock steps back", async () => {
    const { w, get } = await world(true);
    await get(); w.clock = T0 - 60_000; await get();
    expect(w.reads).toBe(2);
  });

  it("does not remember a failure of either query, also for readers already waiting", async () => {
    const { w, get } = await world(true);
    const d = door();
    w.error = Object.assign(new Error("no table"), { code: "42P01" }); w.holdRead = d.shut;
    const first = get();
    await until(() => w.reads === 1);
    w.error = null; w.holdRead = null;
    const waiting = get();
    await settle();
    d.open();
    expect([(await first).status, (await waiting).status]).toEqual([503, 200]);
    w.checkError = new Error("down");
    expect((await get()).status).toBe(500);
    w.checkError = null;
    expect((await get()).status).toBe(200);
  });
});
