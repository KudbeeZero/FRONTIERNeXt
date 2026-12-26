/**
 * Shadow mode against the game's real functions and a real (throwaway) PostgreSQL. The engine is replaced by a small exact
 * reference (testReference.ts), so this runs anywhere; the private engine is compared with the same history outside the repository.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client, Pool } from "pg";
import { fromWire, radd, rat, toWire } from "@shared/continuumShadow";
import type { EngineAnswer, ShadowEngine } from "./shadowEngine";
import { reference } from "./testReference";
import type { ShadowDeps, ShadowSession as Session } from "./shadowSession";

const BASE = process.env.DATABASE_URL;
const HOUR = 3_600_000, MIN = 60_000;
describe.skipIf(!BASE)("shadow session on the real game code", () => {
  const name = `shadow_${randomUUID().slice(0, 8)}`, realNow = Date.now, T0 = 1_798_761_600_000;
  const url = () => { const u = new URL(BASE!); u.pathname = `/${name}`; return u.toString(); };
  const admin = async (q: string) => { const c = new Client({ connectionString: BASE }); await c.connect(); await c.query(q); await c.end(); };
  let pool: Pool, deps: ShadowDeps, ShadowSession: typeof Session, Refusal: new () => Error, now = T0, twist = (a: EngineAnswer) => a, during = async () => {};
  const engine: ShadowEngine = {
    status: () => ({ connected: true, sha: null, reason: null }), restart: async () => {}, stop: () => {},
    ask: async (input) => { await during(); return { ok: true, output: twist(reference(JSON.parse(JSON.stringify(input)))), parseMs: 0, prepareMs: 0, computeMs: 0, roundTripMs: 0 }; },
  };
  beforeAll(async () => {
    await admin(`CREATE DATABASE ${name}`);
    await (await import("../../script/local/database")).migrate(url());
    process.env.DATABASE_URL = url();
    pool = new Pool({ connectionString: url() });
    await pool.query("INSERT INTO game_meta (id, initialized, current_turn, last_update_ts) VALUES (1, true, 1, 0)");
    const { db } = await import("../db");
    const storage = new (await import("../storage/db")).DbStorage();
    await storage.initialize();
    ({ ShadowSession, ShadowRefusal: Refusal } = await import("./shadowSession") as never);
    Date.now = () => now;
    deps = { db: db!, storage, store: new (await import("../territory/dbStore")).DbTerritoryStore(db!), engine, clock: { now: () => now, set: (ms) => { now = ms; } }, sqlCount: () => 0 };
  }, 60_000);
  afterAll(async () => { Date.now = realNow; process.env.DATABASE_URL = BASE; await pool?.end(); await admin(`DROP DATABASE ${name} WITH (FORCE)`); });

  const start = (scenario: "quiet" | "hub" = "quiet") => ShadowSession.start(deps, scenario, T0);
  const wait = (ms: number) => ({ kind: "wait", ms }) as const;
  const named = (rows: { name: string }[], n: string) => rows.find((r) => r.name === n) as any;

  it("agrees through building, collecting and a long absence, and says how it knows", async () => {
    const s = await start();
    // Plains, richness 80, one Mine: 6.4 iron and 0.8 crystal a minute, 300 of each at most.
    await s.act(wait(20 * MIN));
    expect(named(s.view().stored, "iron").continuum).toMatchObject({ num: "128", den: "1" });
    await s.act({ kind: "collect" });
    await s.act({ kind: "build", building: "power_plant" });
    await s.act(wait(HOUR));
    await s.act({ kind: "collect" });
    await s.act(wait(30 * 24 * HOUR));
    const v = s.view();
    expect(["equal", "rounding"]).toContain(v.verdict);
    expect(v.checks.every((c) => c.ok), JSON.stringify(v.checks)).toBe(true);
    expect(v.territory.buildings.power_plant).toBe(1);
    expect(named(v.stored, "iron")).toMatchObject({ verdict: "equal", continuum: { num: "300", den: "1" } });
    expect(named(v.collected, "iron")).toMatchObject({ verdict: "equal" });
    expect(Number(v.ledger[0].overflow.text.replace("…", ""))).toBeGreaterThan(200_000);
  });

  it("finds the known defect: a changed rate is applied to time that has already passed", async () => {
    const s = await start();
    await s.act(wait(20 * MIN));
    await s.act({ kind: "yield-upgrade" }); // 1.0 to 1.2
    const v = s.view(), step = v.steps[1];
    expect(v.verdict).toBe("different");
    expect(named(v.stored, "iron")).toMatchObject({ verdict: "different", difference: { text: expect.stringMatching(/^25\.6|^25\.59/) } }); // 20 min x 1.28
    expect(step).toMatchObject({ verdict: "different", firstDifference: expect.stringContaining("iron") });
    expect(step.interval).toMatchObject({ fromMs: step.interval!.toMs });
    expect(named(step.interval!.gained, "iron")).toMatchObject({ verdict: "different", continuum: { num: "0" } });
    expect(v.checks.every((c) => c.ok)).toBe(true);
  });

  it("shows nothing wrong when the store was just emptied before the change", async () => {
    const s = await start("hub");
    await s.act(wait(5 * MIN));
    await s.act({ kind: "collect" });
    await s.act({ kind: "terraform-desert" });
    await s.act(wait(5 * MIN));
    // Only the fraction left in the store crosses the change, and it was produced before it.
    expect(["equal", "rounding"]).toContain(s.view().verdict);
  });

  it("plays sabotage and its end at the instant the time is over, inside one wait", async () => {
    const s = await start();
    await s.act({ kind: "sabotage" });
    expect(s.view().actions.find((a) => a.action.kind === "sabotage")!.blocked).toContain("15 min");
    await s.act(wait(HOUR));
    const v = s.view();
    expect(v.steps.map((x) => x.action.kind)).toEqual(["sabotage", "sabotage-ends", "wait"]);
    expect(Number(v.steps[1].atMs) - T0).toBe(30 * MIN + 1);
    expect(v.territory.yield).toBe(1);
    expect(v.nowMs).toBe(String(T0 + HOUR));
  });

  it("gives a construction that finishes during a wait its own step, with the rates of each part", async () => {
    const s = await start();
    await s.act({ kind: "build", building: "power_plant" }); // 30 s
    await s.act(wait(HOUR));
    const v = s.view(), [, finished, rest] = v.steps;
    expect(v.steps.map((x) => x.action.kind)).toEqual(["build", "construction-finished", "wait"]);
    expect(finished).toMatchObject({ label: "Power plant level 1 finished", atMs: String(T0 + 30_000), interval: { ratesPerMinute: { fuel: 0 } } });
    expect(rest.interval).toMatchObject({ fromMs: finished.atMs, toMs: String(T0 + HOUR) });
    expect(rest.interval!.ratesPerMinute.fuel).toBeGreaterThan(0);
    expect(["equal", "rounding"]).toContain(v.verdict);
    // Looking at the moment in between is only a look: the game's own row was not settled there.
    const { rows } = await pool.query("SELECT accrued_at::text AS at FROM territory_bases WHERE parcel_id = (SELECT id FROM parcels ORDER BY plot_id DESC LIMIT 1)");
    expect(rows[0].at).toBe(String(T0));
  });

  it("records a refusal, changes nothing and does not tell the engine", async () => {
    const s = await start();
    await expect(s.act({ kind: "build", building: "farm" }).then(() => s.act({ kind: "build", building: "mine" }))).rejects.toThrow(/already being built/);
    const v = s.view();
    expect(v.steps.at(-1)).toMatchObject({ refused: expect.stringMatching(/already being built/), interval: null, cost: { engine: null } });
    expect(v.checks.every((c) => c.ok)).toBe(true);
  });

  it("replays a whole history to the same numbers, also after a refusal, and keeps the played session", async () => {
    const s = await start("hub");
    for (const a of [wait(10 * MIN), { kind: "orbital-strike" }, wait(7 * MIN), { kind: "collect" }, { kind: "build", building: "farm" }] as const) await s.act(a);
    await expect(s.act({ kind: "build", building: "farm" })).rejects.toBeInstanceOf(Refusal);
    await s.act(wait(3 * HOUR));
    const before = JSON.stringify(s.view());
    expect(await s.replay()).toMatchObject({ identical: true, steps: 6 });
    expect(JSON.stringify(s.view())).toBe(before);
  });

  it("notices a tampered answer, a lost unit, a write during the engine run, and a missing engine", async () => {
    const s = await start();
    twist = (a) => { a.totals!.iron.overflow = { num: "1", den: "1000000000000" }; return a; };
    await s.act(wait(MIN));
    expect(s.view().checks[0].ok).toBe(false);
    twist = (a) => { a.state!.stock.iron = toWire(radd(fromWire(a.state!.stock.iron), rat(1n, 10n ** 9n))); return a; };
    await s.act(wait(MIN));
    expect(named(s.view().stored, "iron").verdict).toBe("different");
    twist = () => ({ processed: false, unsupported: ["magnitude"], reason: "too large" });
    await s.act(wait(MIN));
    expect(s.view()).toMatchObject({ verdict: "missing", ledger: [], engine: { reason: "too large" } });
    twist = (a) => a;
    during = async () => { await pool.query("UPDATE players SET iron = iron + 1 WHERE name = 'Synthetic'"); };
    await s.act(wait(MIN));
    during = async () => {};
    expect(s.view().checks[2].ok).toBe(false);
  });
});
