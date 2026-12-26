/**
 * The observer on the game's real functions and a real (throwaway) PostgreSQL. A second territory is played the same way
 * without an observer, to show that watching changes nothing.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client, Pool } from "pg";
import type { ObserveView } from "@shared/continuumObserve";
import type { db as gameDb } from "../db";
import * as t from "../db-schema";
import type { DbStorage } from "../storage/db";
import type { DbTerritoryStore } from "../territory/dbStore";
import { build, collect } from "../territory/service";
import { observeStore, type Observation } from "./observeHook";
import { startObserver } from "./observer";
import type { ShadowEngine } from "./shadowEngine";
import { reference } from "./testReference";

const BASE = process.env.DATABASE_URL;
const MIN = 60_000, T0 = 1_798_761_600_000;

describe.skipIf(!BASE)("the observer on the real game code", () => {
  const name = `observe_${randomUUID().slice(0, 8)}`, realNow = Date.now;
  const url = () => { const u = new URL(BASE!); u.pathname = `/${name}`; return u.toString(); };
  const admin = async (q: string) => { const c = new Client({ connectionString: BASE }); await c.connect(); await c.query(q); await c.end(); };
  let db: NonNullable<typeof gameDb>, pool: Pool, plain: DbTerritoryStore, storage: DbStorage, now = T0, plots = 0;
  const engine: ShadowEngine = { status: () => ({ connected: true, sha: null, reason: null }), restart: async () => {}, stop: () => {}, ask: async (i) => ({ ok: true, output: reference(JSON.parse(JSON.stringify(i))), parseMs: 0, prepareMs: 0, computeMs: 0, roundTripMs: 0 }) };

  beforeAll(async () => {
    await admin(`CREATE DATABASE ${name}`);
    await (await import("../../script/local/database")).migrate(url());
    process.env.DATABASE_URL = url();
    pool = new Pool({ connectionString: url() });
    await pool.query("INSERT INTO game_meta (id, initialized, current_turn, last_update_ts) VALUES (1, true, 1, 0)");
    db = (await import("../db")).db!;
    storage = new (await import("../storage/db")).DbStorage();
    await storage.initialize();
    plain = new (await import("../territory/dbStore")).DbTerritoryStore(db);
    Date.now = () => now;
  }, 60_000);
  afterAll(async () => { Date.now = realNow; process.env.DATABASE_URL = BASE; await pool?.end(); await admin(`DROP DATABASE ${name} WITH (FORCE)`); });

  async function territory(buildings: object = { headquarters: 1, mine: 1 }, stock: object = {}) {
    const player = randomUUID(), parcel = randomUUID();
    await db.insert(t.players).values({ id: player, address: player, name: "Synthetic", iron: 1000, fuel: 1000, crystal: 1000, ascendBalanceMicro: 1_000_000_000_000 });
    await db.insert(t.territoryPlayers).values({ playerId: player, food: 1000, research: 1000 });
    await db.insert(t.parcels).values({ id: parcel, plotId: 900_000 + ++plots, lat: 0, lng: 0, biome: "plains", richness: 80, ownerId: player, ownerType: "player", lastAscendClaimTs: now });
    await db.insert(t.territoryBases).values({ parcelId: parcel, ownerId: player, buildings, construction: null, stock, accruedAt: now, rewardProgress: 0 });
    return { player, parcel };
  }

  async function watch() {
    const o = startObserver({ read: () => plain.allBases(), engine, now: () => now, everyMs: 1e9, enabled: () => true });
    const store = observeStore(plain, o.sink);
    await o.refresh();
    const view = async (parcel: string) => {
      await o.idle();
      let body: any, status = 200;
      await new Promise<void>((ok) => {
        const res: any = { setHeader() {}, status(s: number) { status = s; return res; }, json(b: unknown) { body = b; ok(); } };
        (o.router as any)({ method: "GET", url: `/?parcelId=${parcel}`, query: { parcelId: parcel }, headers: { host: "127.0.0.1:5000" }, socket: { remoteAddress: "127.0.0.1" } }, res, ok);
      });
      expect(status).toBe(200);
      return body as ObserveView;
    };
    return { ...o, store, view };
  }
  const row = async (parcel: string) => (await pool.query("SELECT buildings, construction, stock, accrued_at::text, reward_progress FROM territory_bases WHERE parcel_id = $1", [parcel])).rows[0];
  const purse = async (player: string) => (await pool.query("SELECT iron, fuel, crystal FROM players WHERE id = $1", [player])).rows[0];
  const iron = (v: ObserveView) => v.total.find((r) => r.name === "iron")!;

  it("agrees with the game through real builds and collections, and leaves the game's data as it would be unwatched", async () => {
    const a = await territory(), b = await territory(), o = await watch();
    const play = async (store: DbTerritoryStore, p: typeof a) => {
      now = T0 + 20 * MIN;
      await collect(store, p.player, p.parcel, now, () => 1);
      await build(store, p.player, p.parcel, "power_plant", 1, now);
      now += 7 * MIN + 123;
      await collect(store, p.player, p.parcel, now, () => 1);
    };
    await play(o.store, a);
    await o.refresh();
    now += 5 * MIN;
    const v = await o.view(a.parcel);
    expect(v.events.map((e) => e.kind)).toEqual(["watching", "collect", "build", "collect"]);
    expect(["equal", "rounding"], JSON.stringify(v.total)).toContain(v.verdict);
    expect(v.events.every((e) => ["equal", "rounding"].includes(e.verdict))).toBe(true);
    expect(v.collected.iron).toMatchObject({ frontier: { text: "172" }, continuum: { text: "172" } });
    expect(v.events[1].cost.gameMs).toBeGreaterThan(0);
    expect(v.events[1].interval).toMatchObject({ fromMs: String(T0), ratesPerMinute: { iron: 6.4 }, capacity: 300, engine: { iron: { produced: { text: "128" }, collected: { text: "128" }, overflow: { text: "0" } } } });
    await play(plain, b);
    expect(await row(a.parcel)).toEqual(await row(b.parcel));
    expect(await purse(a.player)).toEqual(await purse(b.player));
    now = T0; o.stop();
  });

  it("starts from what is already stored", async () => {
    const p = await territory({ headquarters: 1, mine: 1 }, { iron: 10.123456789 }), o = await watch();
    now = T0 + 3 * MIN;
    const v = await o.view(p.parcel);
    expect(iron(v).frontier.text).toMatch(/^29\.32345/);
    expect(["equal", "rounding"]).toContain(v.verdict);
    now = T0; o.stop();
  });

  it("shows the known defect on a real yield upgrade: stored amounts jump with no time passing", async () => {
    const p = await territory(), o = await watch();
    now = T0 + 20 * MIN;
    await o.refresh();
    await storage.upgradeBase({ playerId: p.player, parcelId: p.parcel, upgradeType: "yield" } as never);
    await o.refresh();
    const v = await o.view(p.parcel), e = v.events.at(-1)!;
    expect(e).toMatchObject({ kind: "terms-changed", verdict: "different", firstDifference: true, label: "Plot changed: yield 1 to 1.2" });
    expect(e.jump!.iron.text).toMatch(/^25\.(6|59)/);
    expect(iron(v)).toMatchObject({ verdict: "different", continuum: { text: "128" } });
    now = T0; o.stop();
  });

  it("calls it timing, not equal and not different, when only the unknown instant can explain the gap", async () => {
    const p = await territory(), o = await watch();
    now = T0 + 1000;
    await storage.upgradeBase({ playerId: p.player, parcelId: p.parcel, upgradeType: "yield" } as never);
    await o.refresh();
    expect(iron(await o.view(p.parcel)).verdict).toBe("timing");
    now = T0; o.stop();
  });

  it("follows the developer tools that move the clock or finish a construction", async () => {
    const p = await territory(), o = await watch();
    await build(o.store, p.player, p.parcel, "power_plant", 1, now);
    await pool.query("UPDATE territory_bases SET construction = jsonb_set(construction::jsonb, '{completesAt}', to_jsonb($2::bigint)) WHERE parcel_id = $1", [p.parcel, now]);
    await o.refresh();
    const ms = 10 * MIN;
    await pool.query("UPDATE territory_bases SET accrued_at = accrued_at - $2::bigint, construction = jsonb_set(jsonb_set(construction::jsonb, '{completesAt}', to_jsonb((construction->>'completesAt')::bigint - $2::bigint)), '{startedAt}', to_jsonb((construction->>'startedAt')::bigint - $2::bigint)) WHERE parcel_id = $1", [p.parcel, ms]);
    await o.refresh();
    now += 2 * MIN;
    await collect(o.store, p.player, p.parcel, now, () => 1);
    const v = await o.view(p.parcel);
    expect(v.events.map((e) => e.kind)).toEqual(["watching", "build", "construction-finished", "clock-moved", "collect"]);
    expect(["equal", "rounding"], JSON.stringify(v.total)).toContain(v.verdict);
    expect(v.gap).toBeNull();
    now = T0; o.stop();
  });

  it("starts again, and says so, after a change it cannot explain", async () => {
    const p = await territory(), o = await watch();
    await pool.query("UPDATE territory_bases SET stock = '{\"iron\": 55}' WHERE parcel_id = $1", [p.parcel]);
    await o.refresh();
    expect((await o.view(p.parcel)).gap).toBeNull(); // it could still be a write in progress
    await o.refresh();
    const v = await o.view(p.parcel);
    expect(v.gap).toMatch(/not seen/);
    expect(v.events.at(-1)!.kind).toBe("restarted");
    expect(iron(v)).toMatchObject({ verdict: "equal", frontier: { text: "55" } });
    now = T0; o.stop();
  });

  it("never loses an observation: every committed change reaches the observer once", async () => {
    const p = await territory({ headquarters: 1, mine: 3 }), seen: Observation[] = [], store = observeStore(plain, (x) => void seen.push(x));
    now = T0 + MIN;
    await Promise.all([1, 2, 3].map((i) => collect(store, p.player, p.parcel, now + i, () => 1)));
    expect(seen).toHaveLength(3);
    expect(await purse(p.player)).toMatchObject({ iron: 1000 + seen.reduce((n, x) => n + (x.moved.iron ?? 0), 0) });
    now = T0;
  });
});
