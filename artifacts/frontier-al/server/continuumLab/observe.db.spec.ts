/**
 * The observer on the game's real functions and a real (throwaway) PostgreSQL. A second territory is played the same way
 * without an observer, to show that watching changes nothing.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { Client, Pool } from "pg";
import type { ObserveHistory, ObserveView } from "@shared/continuumObserve";
import type { db as gameDb } from "../db";
import * as t from "../db-schema";
import type { DbStorage } from "../storage/db";
import type { DbTerritoryStore } from "../territory/dbStore";
import { build, collect } from "../territory/service";
import { createCommitFeed } from "./commitFeed";
import { observeStore } from "./observeHook";
import { startObserver, type ObserverDeps } from "./observer";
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

  /** `clock`: the test's own time stands for commit times. Without it they are the database's. */
  async function watch(options: Partial<ObserverDeps> = {}, clock = true) {
    let player = "";
    const o = startObserver({ databaseUrl: url(), engine, playerOf: () => player, enabled: () => true, ...(clock ? { now: () => now, instantOf: () => now } : {}), ...options });
    await o.ready();
    const get = async (p: { player: string; parcel: string }, path = "/") => {
      player = p.player;
      let body: any, status = 200;
      await new Promise<void>((ok) => {
        const res: any = { locals: {}, setHeader() {}, status(s: number) { status = s; return res; }, json(b: unknown) { body = b; ok(); } };
        (o.router as any)({ method: "GET", url: `${path}?parcelId=${p.parcel}`, query: { parcelId: p.parcel }, headers: { host: "127.0.0.1:5000" }, socket: { remoteAddress: "127.0.0.1" } }, res, ok);
      });
      expect(status, JSON.stringify(body)).toBe(200);
      return body;
    };
    /** Until the observer has worked through `n` committed changes. */
    const seen = async (n: number) => { await vi.waitFor(() => expect(o.health().counts.processed).toBeGreaterThanOrEqual(n), { timeout: 5_000, interval: 5 }); await o.idle(); };
    const view = async (p: { player: string; parcel: string }) => (await get(p)) as ObserveView;
    return { ...o, store: observeStore(plain, o.sink), view, seen, history: async (p: { player: string; parcel: string }) => (await get(p, "/history")) as ObserveHistory };
  }
  const triggers = async () => (await pool.query("SELECT count(*)::int n FROM pg_trigger WHERE tgname LIKE 'continuum_observe_%'")).rows[0].n as number;
  const row = async (parcel: string) => (await pool.query("SELECT buildings, construction, stock, accrued_at::text, reward_progress FROM territory_bases WHERE parcel_id = $1", [parcel])).rows[0];
  const purse = async (player: string) => (await pool.query("SELECT iron, fuel, crystal FROM players WHERE id = $1", [player])).rows[0];
  const iron = (v: ObserveView) => v.total.find((r) => r.name === "iron")!;

  const fine = ["equal", "rounding"];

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
    await o.seen(3);
    now += 5 * MIN;
    const v = await o.view(a);
    expect(v.events.map((e) => e.kind)).toEqual(["watching", "collect", "build", "construction-completed", "collect"]);
    expect(v.events.map((e) => e.version)).toEqual([0, 1, 2, 3, 3]);
    expect(v.events[3].atMs).toBe(String(T0 + 20 * MIN + 30_000));
    expect(fine, JSON.stringify(v.total)).toContain(v.verdict);
    expect(v.events.every((e) => fine.includes(e.verdict))).toBe(true);
    expect(v.collected.iron).toMatchObject({ frontier: { text: "172" }, continuum: { text: "172" } });
    expect(v.events[1]).toMatchObject({ atSource: "game", atMs: String(T0 + 20 * MIN), uncertainty: [], committedAtUs: expect.stringMatching(/^\d{16}$/) });
    expect(v.events[1].cost.gameMs).toBeGreaterThan(0);
    expect(v.events[1].interval).toMatchObject({ fromMs: String(T0), ratesPerMinute: { iron: 6.4 }, capacity: 300, engine: { iron: { produced: { text: "128" }, collected: { text: "128" }, overflow: { text: "0" } } } });
    expect(v).toMatchObject({ stale: false, missingReason: null, version: 3, gap: null });
    await play(plain, b);
    expect(await row(a.parcel)).toEqual(await row(b.parcel));
    expect(await purse(a.player)).toEqual(await purse(b.player));
    now = T0; await o.stop();
  });

  const broken: [string, ShadowEngine["ask"]][] = [
    ["answers", (i) => engine.ask(i)],
    ["is missing", async () => ({ ok: false, reason: "No engine." })],
    ["never answers", () => new Promise(() => undefined)],
    ["answers late", async (i) => { await new Promise((ok) => setTimeout(ok, 60)); return engine.ask(i); }],
    ["throws", async () => { throw new Error("engine bug"); }],
    ["answers nonsense", async () => ({ ok: true, output: { processed: true } }) as never],
  ];
  it.each(broken)("leaves a watched territory exactly like its unwatched twin when the engine %s", async (_what, ask) => {
    const [a, b] = [await territory(), await territory()], o = await watch({ engine: { ...engine, ask }, limits: { engineTimeoutMs: 30, answerMs: 50 } });
    const play = async (store: DbTerritoryStore, p: typeof a) => {
      now = T0 + 11 * MIN; await collect(store, p.player, p.parcel, now, () => 1);
      await build(store, p.player, p.parcel, "power_plant", 1, now);
      now += 3 * MIN; await storage.upgradeBase({ playerId: p.player, parcelId: p.parcel, upgradeType: "yield" } as never);
      now += 45_001; await build(store, p.player, p.parcel, "warehouse", 1, now);
      now += 90 * MIN; await collect(store, p.player, p.parcel, now, () => 1);
    };
    await play(o.store, a); await play(plain, b);
    expect(await row(a.parcel)).toEqual(await row(b.parcel));
    expect(await purse(a.player)).toEqual(await purse(b.player));
    expect((await pool.query("SELECT yield_multiplier FROM parcels WHERE id = ANY($1)", [[a.parcel, b.parcel]])).rows.map((r) => r.yield_multiplier)).toEqual([1.2, 1.2]);
    await o.seen(10); // both are followed by the database's reports; only the unwatched one has no action report
    const h = await o.history(a);
    expect(h.commits.map((c) => c.action?.kind ?? "terms")).toEqual(["collect", "build", "terms", "build", "collect"]);
    now = T0; await o.stop();
  });

  it("starts from what is already stored", async () => {
    const p = await territory({ headquarters: 1, mine: 1 }, { iron: 10.123456789 }), o = await watch();
    now = T0 + 3 * MIN;
    const v = await o.view(p);
    expect(iron(v).frontier.text).toMatch(/^29\.32345/);
    expect(fine).toContain(v.verdict);
    now = T0; await o.stop();
  });

  it("shows the known defect at the commit of a real yield upgrade, without calling it timing", async () => {
    Date.now = realNow;
    const p = await territory(), start = realNow() - 20 * MIN;
    await pool.query("UPDATE territory_bases SET accrued_at = $2 WHERE parcel_id = $1", [p.parcel, start]);
    const commitTimes = (await pool.query("SHOW track_commit_timestamp")).rows[0].track_commit_timestamp === "on", o = await watch({}, false);
    const before = BigInt(realNow()) * 1000n;
    await storage.upgradeBase({ playerId: p.player, parcelId: p.parcel, upgradeType: "yield" } as never);
    const after = BigInt(realNow() + 1) * 1000n;
    await o.seen(1);
    const v = await o.view(p), e = v.events.at(-1)!;
    expect(e).toMatchObject({ kind: "terms-changed", verdict: "different", firstDifference: true, label: "Plot changed: yield 1 to 1.2", atSource: commitTimes ? "commit" : "statement" });
    expect(e.terms).toMatchObject({ before: { yield: 1, ratesPerMinute: { iron: 6.4 } }, after: { yield: 1.2 } });
    expect(BigInt(e.committedAtUs!)).toBeGreaterThan(before - 50_000n);
    expect(BigInt(e.committedAtUs!)).toBeLessThan(after + 50_000n);
    expect(e.jump!.iron.text).toMatch(/^25\.6/);
    expect(e.uncertainty).toHaveLength(1);
    if (commitTimes) expect(e.uncertainty[0]).toMatchObject({ reason: "engine-milliseconds" });
    expect(e.uncertainty[0].ms).toBeLessThan(commitTimes ? 1 : 1_000);
    expect(iron(v)).toMatchObject({ verdict: "different" });
    now = T0; Date.now = () => now; await o.stop();
  });

  it("reports nothing for a transaction that is rolled back, and keeps the order of the commits", async () => {
    const p = await territory(), q = await territory(), order: string[] = [], inner = createCommitFeed(url());
    const o = await watch({ feed: { ...inner, start: (h) => inner.start({ ...h, change: (c) => { order.push(c.parcelId); h.change(c); } }) } });
    const [a, b] = [await pool.connect(), await pool.connect()], richer = "UPDATE parcels SET richness = richness + $2 WHERE id = $1";
    await a.query("BEGIN"); await a.query(richer, [p.parcel, 1]); await a.query("ROLLBACK");
    await a.query("BEGIN"); await a.query(richer, [p.parcel, 2]); // starts first ...
    await b.query(richer, [q.parcel, 3]);
    await a.query("COMMIT"); // ... and commits last
    a.release(); b.release();
    await o.seen(2);
    expect(order).toEqual([q.parcel, p.parcel]);
    expect((await o.view(p)).events.map((e) => e.label)).toEqual(["Watching started", "Plot changed: richness 80 to 82"]);
    now = T0; await o.stop();
  });

  it("takes a transaction that settles the base and changes the terms as one event, at the game's own instant", async () => {
    const p = await territory(), o = await watch(), c = await pool.connect();
    now = T0 + 10 * MIN;
    const settled = (await import("@shared/territory")).settle((await plain.allBases()).find((x) => x.plot.id === p.parcel)!.base.state, (await import("@shared/territory")).terrainOf("plains", 80, 1), now);
    await c.query("BEGIN");
    await c.query("UPDATE parcels SET yield_multiplier = 1.2 WHERE id = $1", [p.parcel]);
    await c.query("UPDATE territory_bases SET stock = $2, accrued_at = $3, reward_progress = $4 WHERE parcel_id = $1", [p.parcel, JSON.stringify(settled.stock), now, settled.rewardProgress]);
    await c.query("COMMIT"); c.release();
    await o.seen(1);
    now += 5 * MIN;
    const v = await o.view(p);
    expect(v.events.at(-1)).toMatchObject({ kind: "terms-changed", atSource: "game", atMs: String(T0 + 10 * MIN), uncertainty: [], jump: { iron: { num: "0" } } });
    expect(fine, JSON.stringify(v.total)).toContain(v.verdict);
    now = T0; await o.stop();
  });

  it("follows the developer tools that move the clock or finish a construction", async () => {
    const p = await territory(), o = await watch();
    await build(o.store, p.player, p.parcel, "power_plant", 1, now);
    await pool.query("UPDATE territory_bases SET construction = jsonb_set(construction::jsonb, '{completesAt}', to_jsonb($2::bigint)) WHERE parcel_id = $1", [p.parcel, now]);
    const ms = 10 * MIN;
    await pool.query("UPDATE territory_bases SET accrued_at = accrued_at - $2::bigint, construction = jsonb_set(jsonb_set(construction::jsonb, '{completesAt}', to_jsonb((construction->>'completesAt')::bigint - $2::bigint)), '{startedAt}', to_jsonb((construction->>'startedAt')::bigint - $2::bigint)) WHERE parcel_id = $1", [p.parcel, ms]);
    await o.seen(3);
    now += 2 * MIN;
    await collect(o.store, p.player, p.parcel, now, () => 1);
    await o.seen(4);
    const v = await o.view(p);
    expect(v.events.map((e) => e.kind)).toEqual(["watching", "build", "construction-finished", "clock-moved", "collect"]);
    expect(fine, JSON.stringify(v.total)).toContain(v.verdict);
    expect(v.gap).toBeNull();
    now = T0; await o.stop();
  });

  it("does not explain away a change that no action reported", async () => {
    const p = await territory(), o = await watch();
    await pool.query("UPDATE territory_bases SET stock = '{\"iron\": 55}' WHERE parcel_id = $1", [p.parcel]);
    await o.seen(1);
    const v = await o.view(p);
    expect(v.events.at(-1)).toMatchObject({ kind: "unexplained", verdict: "different", firstDifference: true, jump: { iron: { text: "55" } } });
    expect(iron(v)).toMatchObject({ verdict: "different", difference: { text: "55" }, timingBound: { num: "0" } });
    now = T0; await o.stop();
  });

  it("follows actions sent at the same moment, and an upgrade among them, without losing one", async () => {
    Date.now = realNow;
    const p = await territory({ headquarters: 1, mine: 3 });
    await pool.query("UPDATE territory_bases SET accrued_at = $2 WHERE parcel_id = $1", [p.parcel, realNow() - 1000]);
    const o = await watch({}, false);
    const act = (i: number) => (i === 3 ? storage.upgradeBase({ playerId: p.player, parcelId: p.parcel, upgradeType: "yield" } as never) : collect(o.store, p.player, p.parcel, realNow(), () => 1));
    await Promise.all([0, 1, 2, 3, 4, 5].map(act));
    await o.seen(6);
    const v = await o.view(p), h = await o.history(p);
    expect(o.health().counts).toMatchObject({ received: 6, processed: 6, duplicates: 0, lostChanges: 0, reportsMissing: 0 });
    expect(v.gap).toBeNull();
    expect(h.commits.map((c) => c.version)).toEqual([1, 2, 3, 4, 5, 6]);
    for (let i = 1; i < h.commits.length; i++) expect(h.commits[i].base.before).toEqual(h.commits[i - 1].base.after);
    expect((await purse(p.player)).iron).toBeLessThanOrEqual(1000 + h.commits.reduce((n, c) => n + (c.action?.moved.iron ?? 0), 0));
    now = T0; Date.now = () => now; await o.stop();
  });

  it("starts again and says so after its connection was lost; the game goes on, and nothing is left behind", async () => {
    expect(await triggers()).toBe(0);
    const p = await territory(), o = await watch();
    expect(await triggers()).toBe(3);
    await pool.query("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE application_name = 'continuum-observer'");
    await vi.waitFor(() => expect(o.health().feed.reconnects).toBe(1), { timeout: 5_000 });
    expect(await triggers()).toBe(3);
    now = T0 + 5 * MIN;
    await collect(o.store, p.player, p.parcel, now, () => 1);
    await o.seen(1);
    const v = await o.view(p);
    expect(v.gap).toMatch(/connection that reports commits was lost/);
    expect(v.events.map((e) => e.kind)).toEqual(["watching", "restarted", "collect"]);
    expect(fine).toContain(v.verdict);
    now = T0; await o.stop();
    expect(await triggers()).toBe(0);
  });

  it("forgets every territory when the developer tools empty the world", async () => {
    const p = await territory(), o = await watch();
    await pool.query("TRUNCATE territory_bases");
    await vi.waitFor(async () => { await o.idle(); await expect(o.view(p)).rejects.toThrow(/not watched/); }, { timeout: 2_000 });
    await o.stop();
  });

  it("cannot write: the database refuses it on the observer's own connection", async () => {
    const p = await territory(), used = new Set<Client>(), query = Client.prototype.query;
    const spy = vi.spyOn(Client.prototype, "query").mockImplementation(function (this: Client, ...a: unknown[]) { used.add(this); return (query as (...x: unknown[]) => unknown).apply(this, a) as never; } as never);
    const o = await watch();
    spy.mockRestore();
    const own: Client[] = [];
    for (const c of used) if ((await c.query("SHOW application_name")).rows[0].application_name === "continuum-observer") own.push(c);
    expect(own).toHaveLength(1);
    for (const write of ["UPDATE territory_bases SET stock = '{}'", "UPDATE players SET iron = 0", "DELETE FROM parcels", "INSERT INTO schema_migrations (name) VALUES ('x')"]) await expect(own[0].query(write), write).rejects.toThrow(/read-only transaction/);
    expect(await purse(p.player)).toMatchObject({ iron: 1000 });
    await o.stop();
  });
});
