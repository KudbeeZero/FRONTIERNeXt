/** GET /api/territory-map: one shared answer must be the same answer, never older than allowed, and never a cached failure. */
import express from "express";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import type { TerritoryStore } from "./store";
import { MAP_READ_TTL_MS, sharedMapEnabled, territoryMapHandler } from "./mapRead";

const T0 = 1_798_761_600_000;
const row = (id: string, level: number, construction: object | null = null) => ({
  plot: { id, plotId: 1, lat: 1, lng: 2, biome: "plains", richness: 50, yieldMultiplier: 1 },
  base: { ownerId: "o", state: { buildings: { headquarters: level }, construction, stock: { iron: 1, fuel: 1, crystal: 1, food: 1, research: 1 }, accruedAt: T0, rewardProgress: 0 } },
});

const closers: (() => void)[] = [];
afterEach(() => { for (const c of closers.splice(0)) c(); });

async function world(shared: boolean) {
  const w = { rows: [row("a", 1)], reads: 0, revision: 0, clock: T0, error: null as unknown, gate: null as Promise<void> | null };
  const store = {
    allBases: async () => {
      w.reads++;
      const { rows, error, gate } = w; // what the database held when the read began
      if (gate) await gate;
      if (error) throw error;
      return rows;
    },
  } as unknown as TerritoryStore;
  const app = express();
  app.get("/map", territoryMapHandler(store, {
    shared, revision: () => w.revision, now: () => w.clock,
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
  return { w, get, statusWith, hq: async () => JSON.parse((await get()).text).bases[0].buildings.headquarters as number };
}
/** Lets requests reach the server and start their read. */
const until = async (ok: () => boolean) => { for (let i = 0; i < 200 && !ok(); i++) await new Promise((r) => setTimeout(r, 5)); };

describe("territory map read", () => {
  it("is off unless TERRITORY_MAP_SHARED is exactly true", () => {
    expect([undefined, "", "1", "TRUE", "false"].map((v) => sharedMapEnabled({ TERRITORY_MAP_SHARED: v }))).toEqual([false, false, false, false, false]);
    expect(sharedMapEnabled({ TERRITORY_MAP_SHARED: "true" })).toBe(true);
  });

  it("reads the database for every request when off", async () => {
    const { w, get } = await world(false);
    await get(); await get();
    expect(w.reads).toBe(2);
  });

  it("answers simultaneous and repeated readers from one database read", async () => {
    const { w, get } = await world(true);
    const all = await Promise.all(Array.from({ length: 20 }, () => get()));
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
    const first = await get();
    expect(await statusWith(first.etag!)).toBe(304);
  });

  it("shows a change in the very next read once the world is marked changed", async () => {
    const { w, hq } = await world(true);
    expect(await hq()).toBe(1);
    w.rows = [row("a", 2)]; w.revision++;
    expect(await hq()).toBe(2);
  });

  it("does not hand a read that began before a change to a reader who came after it", async () => {
    const { w, hq } = await world(true);
    let open!: () => void;
    w.gate = new Promise((r) => { open = r; });
    const early = hq();
    await until(() => w.reads === 1);
    w.rows = [row("a", 2)]; w.revision++; w.gate = null;
    const late = hq();
    await until(() => w.reads === 2);
    open();
    expect(await late).toBe(2);
    await early;
    expect(await hq()).toBe(2);
  });

  it("is never older than the limit, so a finished construction and an unmarked change appear", async () => {
    const { w, get, hq } = await world(true);
    w.rows = [row("a", 1, { type: "headquarters", level: 2, startedAt: T0, completesAt: T0 + 500 })];
    expect(await hq()).toBe(1);
    w.clock = T0 + MAP_READ_TTL_MS - 1; await get();
    expect(w.reads).toBe(1);
    w.clock = T0 + MAP_READ_TTL_MS;
    expect(await hq()).toBe(2);
    expect(MAP_READ_TTL_MS).toBeLessThanOrEqual(1000);
  });

  it("does not keep an answer when the clock steps back", async () => {
    const { w, get } = await world(true);
    await get(); w.clock = T0 - 60_000; await get();
    expect(w.reads).toBe(2);
  });

  it("does not remember a failure, and keeps the missing-table answer", async () => {
    const { w, get } = await world(true);
    w.error = Object.assign(new Error("no table"), { code: "42P01" });
    expect((await get()).status).toBe(503);
    w.error = null;
    expect((await get()).status).toBe(200);
  });
});
