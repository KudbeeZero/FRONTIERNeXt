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
import { ObservedTerritory } from "./observedTerritory";
import { startObserver } from "./observer";
import { createShadowEngine, type ShadowEngine } from "./shadowEngine";
import { reference } from "./testReference";

const LOCAL = { CONTINUUM_OBSERVE: "true", APP_ENV: "local", ALGORAND_NETWORK: "localnet", ALGOD_URL: "http://127.0.0.1:4101", DATABASE_URL: "postgres://x@127.0.0.1:5544/x" };
const engine: ShadowEngine = { status: () => ({ connected: true, sha: null, reason: null }), restart: async () => {}, stop: () => {}, ask: async (i) => ({ ok: true, output: reference(JSON.parse(JSON.stringify(i))), parseMs: 0, prepareMs: 0, computeMs: 0, roundTripMs: 0 }) };
const cleanup: (() => void)[] = [];
afterEach(() => cleanup.splice(0).forEach((f) => f()));

describe("the observer's gate", () => {
  it("is off by default and wherever real value or a remote database could be involved", () => {
    expect(observerEnabled(LOCAL)).toBe(true);
    for (const off of [{ CONTINUUM_OBSERVE: undefined }, { CONTINUUM_OBSERVE: "1" }, { APP_ENV: "testnet" }, { APP_ENV: undefined }, { NODE_ENV: "production" }, { ALGORAND_NETWORK: "testnet" }, { ALGORAND_NETWORK: "mainnet" }, { ALGOD_URL: "https://node.example" }, { DATABASE_URL: "postgres://x@db.example/x" }])
      expect(observerEnabled({ ...LOCAL, ...off }), JSON.stringify(off)).toBe(false);
  });

  it("off, gives the game its own store back and adds no route", () => {
    const store = {} as TerritoryStore, use = vi.fn();
    expect(withContinuumObserver({ use } as never, store)).toBe(store);
    expect(use).not.toHaveBeenCalled();
  });

  it("is loaded by the game only through the hook, and only when enabled", () => {
    const hook = readFileSync(join(__dirname, "observeHook.ts"), "utf8");
    expect(hook.match(/^import .*$/gm)!.join()).not.toMatch(/observer"|observedTerritory|shadow/);
    expect(hook.indexOf("if (!observerEnabled()) return store;")).toBeLessThan(hook.indexOf('import("./observer")'));
  });

  it("answers 404 when off, and to another site", async () => {
    let on = true;
    const o = startObserver({ read: async () => [], engine, everyMs: 1e6, enabled: () => on }), app = express().use("/observe", o.router), server = app.listen(0, "127.0.0.1");
    cleanup.push(o.stop, () => server.close());
    await new Promise((ok) => server.once("listening", ok));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/observe`;
    expect(await (await fetch(url)).json()).toMatchObject({ schema: "continuum-observe/1", source: "live-local-game", territories: [] });
    expect((await fetch(url, { headers: { Origin: "https://evil.example" } })).status).toBe(404);
    expect((await fetch(`${url}?parcelId=nope`)).status).toBe(404);
    expect((await fetch(`${url}/restart`, { method: "POST", body: "x=1", headers: { "Content-Type": "application/x-www-form-urlencoded" } })).status).toBe(415);
    on = false;
    expect((await fetch(url)).status).toBe(404);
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
    const plot = { id: "a", plotId: 1, biome: "plains", richness: 80, yieldMultiplier: 1 } as never, stock = { iron: 0, fuel: 0, crystal: 0, food: 0, research: 0 };
    const before = { buildings: { headquarters: 1, mine: 1 }, construction: null, stock, accruedAt: 0, rewardProgress: 0 };
    const t = new ObservedTerritory(plot, { ownerId: "o", state: before }, 0, engine);
    await t.begin(0);
    const at = 20 * 60_000, view = async () => (await t.view(at, 0)).total.map((r) => r.name);
    expect(await view()).toContain("rare-drop progress");
    await t.observe({ parcelId: "a", ownerId: "o", kind: "collect", plot, before: { ownerId: "o", state: before }, after: { ...before, accruedAt: at, rewardProgress: 2 }, moved: { ...stock, iron: 128, crystal: 16 }, rolls: 0, gameMs: 1, hookMs: 0 }, 0);
    expect(await view()).not.toContain("rare-drop progress");
    expect((await t.view(at, 0)).verdict).toBe("equal");
  });
});
