import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import express from "express";
import { afterEach, describe, expect, it, vi } from "vitest";
import { rat } from "@shared/continuumShadow";
import { observeRow, worstObserved } from "@shared/continuumObserve";
import type { TerritoryStore } from "../territory/store";
import { observeStore, observerEnabled, withContinuumObserver, type Observation } from "./observeHook";
import type { CommitFeed, CommittedChange, FeedHandlers } from "./commitFeed";
import { ObservedTerritory, type Question } from "./observedTerritory";
import { startObserver, type ObserverDeps } from "./observer";
import { createShadowEngine, type EngineReply, type ShadowEngine } from "./shadowEngine";
import { steadyEngine } from "./steadyEngine";
import { reference } from "./testReference";

const LOCAL = { CONTINUUM_OBSERVE: "true", APP_ENV: "local", ALGORAND_NETWORK: "localnet", ALGOD_URL: "http://127.0.0.1:4101", DATABASE_URL: "postgres://x@127.0.0.1:5544/x" };
const engine: ShadowEngine = { status: () => ({ connected: true, sha: null, reason: null }), restart: async () => {}, stop: () => {}, ask: async (i) => ({ ok: true, output: reference(JSON.parse(JSON.stringify(i))), parseMs: 0, prepareMs: 0, computeMs: 0, roundTripMs: 0 }) };
const cleanup: (() => void)[] = [];
afterEach(() => cleanup.splice(0).forEach((f) => f()));

const baseAt = (accruedAt: number) => ({ ownerId: "me", buildings: { headquarters: 1, mine: 1 }, construction: null, stock: { iron: 0, fuel: 0, crystal: 0, food: 0, research: 0 }, accruedAt, rewardProgress: 0 });
const plotOf = (id: string, richness = 80) => ({ id, plotId: 1, biome: "plains", richness, yieldMultiplier: 1, ownerId: "me" });
function fakeFeed() {
  let given: FeedHandlers;
  const resyncs: (string | null)[] = [];
  const feed: CommitFeed = { start(h) { given = h; }, resync: (why) => void resyncs.push(why), status: () => ({ state: "connected", reason: null, commitTimes: true, reconnects: 0, clockSkewMs: 0, queries: 0 }), stop: async () => {} };
  return { feed, handlers: () => given, resyncs };
}

describe("the observer's gate", () => {
  it("is off by default and wherever real value or a remote database could be involved", () => {
    expect(observerEnabled(LOCAL)).toBe(true);
    for (const off of [{ CONTINUUM_OBSERVE: undefined }, { CONTINUUM_OBSERVE: "1" }, { APP_ENV: "testnet" }, { APP_ENV: undefined }, { NODE_ENV: "production" }, { ALGORAND_NETWORK: "testnet" }, { ALGORAND_NETWORK: "mainnet" }, { ALGOD_URL: "https://node.example" }, { DATABASE_URL: "postgres://x@db.example/x" }])
      expect(observerEnabled({ ...LOCAL, ...off }), JSON.stringify(off)).toBe(false);
  });

  it("off, gives the game its own store back and adds no route", () => {
    const store = {} as TerritoryStore, use = vi.fn();
    expect(withContinuumObserver({ use } as never, store, () => null)).toBe(store);
    expect(use).not.toHaveBeenCalled();
  });

  it("is loaded by the game only through the hook, and only when enabled", () => {
    const hook = readFileSync(join(__dirname, "observeHook.ts"), "utf8");
    expect(hook.match(/^import .*$/gm)!.join()).not.toMatch(/observer"|observedTerritory|shadow/);
    expect(hook.indexOf("if (!observerEnabled()) return store;")).toBeLessThan(hook.indexOf('import("./observer")'));
  });

  async function serve(deps: Partial<ObserverDeps> = {}) {
    const { feed, handlers } = fakeFeed(), o = startObserver({ engine, feed, now: () => 60_000, playerOf: (r) => (r.headers["x-player"] as string) ?? null, enabled: () => true, ...deps }), server = express().use("/observe", o.router).listen(0, "127.0.0.1");
    cleanup.push(() => void o.stop(), () => server.close());
    await new Promise((ok) => server.once("listening", ok));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/observe`;
    return { o, handlers, ask: (path = "", headers: Record<string, string> = { "x-player": "me" }, init: RequestInit = {}) => fetch(url + path, { ...init, headers: { ...headers, ...(init.headers as object) } }) };
  }
  const mine = { base: baseAt(0), plot: plotOf("a") }, theirs = { base: { ...baseAt(0), ownerId: "you" }, plot: { ...plotOf("b"), ownerId: "you" } };

  it("answers 404 when off, and to another site", async () => {
    let on = true;
    const { ask, handlers } = await serve({ enabled: () => on });
    handlers().snapshot([mine], null);
    expect(await (await ask()).json()).toMatchObject({ schema: "continuum-observe/2", source: "live-local-game", territories: [{ parcelId: "a" }] });
    expect((await ask("", { "x-player": "me", Origin: "https://evil.example" })).status).toBe(404);
    expect((await ask("?parcelId=nope")).status).toBe(404);
    expect((await ask("/restart", undefined, { method: "POST", body: "x=1", headers: { "Content-Type": "application/x-www-form-urlencoded" } })).status).toBe(415);
    on = false;
    expect((await ask()).status).toBe(404);
  });

  it("shows a player only that player's own territories", async () => {
    const { ask, handlers, o } = await serve();
    handlers().snapshot([mine, theirs], null);
    await o.ready();
    for (const path of ["", "?parcelId=a", "/history?parcelId=a"]) expect((await ask(path, {})).status, path).toBe(401);
    for (const path of ["?parcelId=b", "/history?parcelId=b"]) expect((await ask(path)).status, path).toBe(403);
    expect((await (await ask()).json()).territories.map((t: { parcelId: string }) => t.parcelId)).toEqual(["a"]);
    expect(await (await ask("?parcelId=a")).json()).toMatchObject({ ownerId: "me", verdict: "equal", stale: false });
    expect(await (await ask("/history?parcelId=a")).json()).toMatchObject({ parcelId: "a", complete: true, commits: [] });
  });
});

describe("the runtime", () => {
  const start = (deps: Partial<ObserverDeps> = {}) => { const { feed, handlers, resyncs } = fakeFeed(), o = startObserver({ engine, feed, playerOf: () => "me", enabled: () => true, now: () => 60_000, ...deps }); cleanup.push(() => void o.stop()); return { o, handlers: handlers(), resyncs }; };
  /** The plot's richness goes up by one with each. */
  const change = (n: number): CommittedChange => ({ transaction: String(n), parcelId: "a", atUs: String(n * 1_000_000), atSource: "commit", base: { before: baseAt(0), after: baseAt(0) }, plot: { before: plotOf("a", 79 + n), after: plotOf("a", 80 + n) }, receivedAt: n * 1000 });

  it("uses each committed change once", async () => {
    const { o, handlers } = start();
    handlers.snapshot([{ base: baseAt(0), plot: plotOf("a") }], null);
    [change(1), change(1), change(2)].forEach(handlers.change);
    await o.idle();
    expect(o.health().counts).toMatchObject({ received: 3, processed: 2, duplicates: 1, lostChanges: 0 });
  });

  it("drops what does not fit, counts it, and reads everything again", async () => {
    const { o, handlers, resyncs } = start({ limits: { changes: 3 } });
    handlers.snapshot([{ base: baseAt(0), plot: plotOf("a") }], null);
    for (let n = 1; n <= 10; n++) handlers.change(change(n));
    await o.idle();
    const { counts, queues } = o.health();
    expect(counts.lostChanges).toBeGreaterThan(0);
    expect(counts.processed + counts.lostChanges).toBe(10);
    expect(queues.changes).toMatchObject({ limit: 3, max: 3 });
    expect(resyncs).toEqual([expect.stringMatching(/lost inside the observer/)]);
  });

  it("notices a change that was never reported to it", async () => {
    const { o, handlers } = start(), t = new ObservedTerritory(plotOf("a"), baseAt(0), 0);
    handlers.snapshot([{ base: baseAt(0), plot: plotOf("a") }], null);
    handlers.change(change(2)); // number 1 is missing
    await o.idle();
    t.begin(); t.apply(change(2), null, 2_000);
    expect(t.gap).toMatch(/was not reported/);
    expect(t.events.at(-1)!.kind).toBe("restarted");
  });

  it("bounds an action that the game timed before a change already committed, and names the reason", () => {
    const t = new ObservedTerritory(plotOf("a"), baseAt(0), 0), after = { ...baseAt(1_990), stock: { ...baseAt(0).stock } };
    t.begin(); t.apply(change(2 - 1), null, 2_000);
    const o = { kind: "collect", moved: {}, rolls: 0, gameMs: 1, hookMs: 0 } as Observation;
    t.apply({ ...change(3), base: { before: baseAt(0), after }, plot: { before: plotOf("a", 81), after: plotOf("a", 81) } }, o, 2_005);
    expect(t.events.at(-1)!.uncertainty).toMatchObject([{ eventId: "3", reason: "overlapping-actions", ms: 10 }]);
  });
});

describe("the engine queue", () => {
  const input = (target: number) => { const t = new ObservedTerritory(plotOf("a"), baseAt(0), 0); return t.look(target)[0]; };
  const run = async (e: ShadowEngine, n: number, options = {}) => {
    const s = steadyEngine(e, { timeoutMs: 40, pauses: [30], ...options }), replies: EngineReply[] = [];
    cleanup.push(s.stop);
    for (let i = 0; i < n; i++) s.put({ ...input(i), done: (r) => replies.push(r) });
    await s.idle();
    return { s, replies };
  };

  it("answers in order, and accepts the reference's ledger", async () => {
    const { replies, s } = await run(engine, 5);
    expect(replies.map((r) => r.ok && r.output.state!.accruedAtMs)).toEqual(["0", "1", "2", "3", "4"]);
    expect(s.health()).toMatchObject({ engine: { state: "ready", malformed: 0, timeouts: 0 }, dropped: 0 });
  });

  it("does not wait for an engine that hangs, restarts it, and works again afterwards", async () => {
    let hangs = true, restarts = 0;
    const e: ShadowEngine = { ...engine, ask: (i) => (hangs ? new Promise(() => undefined) : engine.ask(i)), restart: async () => { restarts++; hangs = false; } };
    const began = performance.now(), { s, replies } = await run(e, 20);
    expect(performance.now() - began).toBeLessThan(500);
    expect(replies.map((r) => r.ok)).toEqual(Array(20).fill(false));
    expect(replies[0]).toMatchObject({ reason: expect.stringMatching(/did not answer within 40 ms/) });
    await vi.waitFor(() => expect(s.health().engine).toMatchObject({ state: "ready", timeouts: 1, restarts: 1 }));
    expect(restarts).toBe(1);
    const again: EngineReply[] = [];
    s.put({ ...input(9), done: (r) => again.push(r) });
    await s.idle();
    expect(again[0].ok).toBe(true);
  });

  it("refuses answers that are not a consistent ledger for the instant asked", async () => {
    const broken = (change: (o: any) => void): ShadowEngine => ({ ...engine, ask: async (i) => { const r = await engine.ask(i) as any; change(r.output); return r; } });
    for (const [change, why] of [
      [(o: any) => { o.state.accruedAtMs = "77"; }, /another instant/],
      [(o: any) => { o.totals.iron.produced = { num: "5", den: "1" }; }, /does not add up for iron/],
      [(o: any) => { o.state.stock.iron = { num: "x", den: "1" }; }, /cannot be read/],
      [(o: any) => { delete o.totals; }, /cannot be read/],
      [(o: any) => { o.rolls = "-1"; }, /no roll count/],
    ] as const) {
      const { replies, s } = await run(broken(change), 1);
      expect(replies[0]).toMatchObject({ ok: false, reason: expect.stringMatching(why) });
      expect(s.health().engine.malformed).toBe(1);
    }
  });

  it("keeps a bounded queue and refuses the oldest question first", async () => {
    const e: ShadowEngine = { ...engine, ask: async (i) => { await new Promise((ok) => setTimeout(ok, 5)); return engine.ask(i); } };
    const { s, replies } = await run(e, 10, { limit: 4 });
    expect(s.health()).toMatchObject({ dropped: 5, queue: { max: 4, limit: 4 } });
    expect(replies).toHaveLength(10);
    expect(replies.filter((r) => !r.ok && /dropped/.test(r.reason))).toHaveLength(5);
  });
});

describe("the hook", () => {
  const mutate: TerritoryStore["mutate"] = async (_p, _q, fn) => fn({ plot: {}, base: null, inventory: {}, rewardRoom: {} } as never).result;
  it("cannot fail or change a game action, and reports only what was committed", async () => {
    const seen: Observation[] = [], base = { accruedAt: 1 } as never;
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const broken = observeStore({ mutate } as TerritoryStore, () => { throw new Error("observer bug"); });
    expect(await broken.mutate("p", "q", () => ({ base, result: 7 }))).toBe(7);
    const rolledBack = observeStore({ mutate: async (_p: string, _q: string, fn: (c: never) => unknown) => { fn({} as never); throw new Error("commit failed"); } } as unknown as TerritoryStore, (o) => seen.push(o));
    await expect(rolledBack.mutate("p", "q", () => ({ base, result: 1 }))).rejects.toThrow("commit failed");
    expect(seen).toEqual([]);
  });

  it("gives the engine process no database address", async () => {
    const dir = mkdtempSync(join(tmpdir(), "observe-env-")), saved = process.env.DATABASE_URL;
    cleanup.push(() => rmSync(dir, { recursive: true, force: true }), () => { if (saved === undefined) delete process.env.DATABASE_URL; else process.env.DATABASE_URL = saved; });
    process.env.DATABASE_URL = "postgres://secret@127.0.0.1/x";
    writeFileSync(join(dir, "serve-lab.mjs"), `console.log(JSON.stringify({ ready: true })); process.stdin.on("data", (d) => console.log(JSON.stringify({ id: JSON.parse(d).id, output: { env: Object.keys(process.env), text: JSON.stringify([process.env, process.argv]) } })));`);
    const e = createShadowEngine(dir), r = (await e.ask({})) as any;
    e.stop();
    expect(r.output.env.join().toUpperCase()).not.toMatch(/DATABASE|NEON|SECRET|MNEMONIC/);
    expect(r.output.text).not.toContain("secret@");
  });
});

describe("verdicts", () => {
  it("compares the totals again after an outage, and leaves the step that cannot be known missing", async () => {
    const t = new ObservedTerritory(plotOf("a"), baseAt(0), 0), change = (n: number): CommittedChange => ({ transaction: String(n), parcelId: "a", atUs: String(n * 1_000_000), atSource: "commit", base: { before: baseAt(0), after: baseAt(0) }, plot: { before: plotOf("a", 79 + n), after: plotOf("a", 80 + n) }, receivedAt: n * 1000 });
    const answer = async (qs: Question[], ok = true) => { for (const q of qs) q.done(ok ? await engine.ask(q.input) : { ok: false, reason: "No engine." }); };
    await answer([t.begin()]); await answer(t.apply(change(1), null, 1), false); await answer(t.apply(change(2), null, 1));
    const [, down, back] = t.events;
    expect(down).toMatchObject({ verdict: "missing", missingReason: "No engine." });
    expect(back.verdict).not.toBe("missing");
    expect(back.missingReason).toBeNull();
    expect(back.gained.map((g) => g.verdict)).toEqual(back.gained.map(() => "missing"));
  });

  it("does not call a gap equal when only the unknown instant can explain it", () => {
    const one = rat(1n), tiny = rat(1n, 10n ** 12n), zero = rat(0n);
    expect(observeRow("iron", one, one, tiny, one).verdict).toBe("equal");
    expect(observeRow("iron", rat(2n), one, tiny, one).verdict).toBe("timing");
    expect(observeRow("iron", rat(21n, 10n), one, tiny, one).verdict).toBe("different");
    expect(observeRow("iron", rat(2n), one, tiny, zero).verdict).toBe("different");
    expect(observeRow("iron", one, null, tiny, one).verdict).toBe("missing");
    expect(worstObserved(["equal", "timing", "rounding"])).toBe("timing");
  });

  it("stops judging rare drops once the game kept progress that the engine would have paid out", async () => {
    const before = baseAt(0), at = 20 * 60_000, t = new ObservedTerritory(plotOf("a"), before, 0);
    const work = async (qs: Question[]) => { for (const q of qs) q.done(await engine.ask(q.input)); };
    const names = async () => { await work(t.look(at)); return t.shown(0)!.total.map((r) => r.name); };
    await work([t.begin()]);
    expect(await names()).toContain("rare-drop progress");
    const u = new ObservedTerritory(plotOf("a"), before, 0);
    await work([u.begin()]);
    const c: CommittedChange = { transaction: "9", parcelId: "a", atUs: String(at * 1000), atSource: "commit", base: { before, after: { ...before, accruedAt: at, rewardProgress: 2 } }, plot: { before: plotOf("a"), after: plotOf("a") }, receivedAt: at };
    await work(u.apply(c, { kind: "collect", moved: { iron: 128, crystal: 16 }, rolls: 0, gameMs: 1, hookMs: 0 } as Observation, at));
    await work(u.look(at));
    expect(u.shown(0)!.total.map((r) => r.name)).not.toContain("rare-drop progress");
    expect(u.shown(0)!.verdict).toBe("equal");
  });
});
