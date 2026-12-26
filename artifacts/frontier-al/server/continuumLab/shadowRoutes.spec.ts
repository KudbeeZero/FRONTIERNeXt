import { readFileSync, readdirSync, statSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import express from "express";
import { afterEach, describe, expect, it } from "vitest";
import { ratesPerMinute, terrainOf } from "@shared/territory";
import { exactly, rat, rsub } from "@shared/continuumShadow";
import { createShadowEngine } from "./shadowEngine";
import { exactRates } from "./shadowInput";
import { createShadowRouter, shadowEnabled } from "./shadowRoutes";
import type { ShadowDeps } from "./shadowSession";

const ON = { CONTINUUM_SHADOW: "true", CONTINUUM_LOCAL_LAB: "true", APP_ENV: "local" };
let close = () => {};
afterEach(() => close());
async function serve(env: Record<string, string | undefined>) {
  const app = express();
  app.use("/shadow", createShadowRouter({} as ShadowDeps, 0, () => env));
  const server = app.listen(0, "127.0.0.1");
  await new Promise((ok) => server.once("listening", ok));
  close = () => void server.close();
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}/shadow`;
}
const post = (url: string, body: string, headers: Record<string, string> = { "Content-Type": "application/json" }) => fetch(url, { method: "POST", body, headers });

describe("shadow mode gate", () => {
  it("is off unless every switch is on, and never on in production", () => {
    expect(shadowEnabled(ON, true)).toBe(true);
    for (const off of [{ CONTINUUM_SHADOW: undefined }, { CONTINUUM_SHADOW: "1" }, { CONTINUUM_LOCAL_LAB: undefined }, { APP_ENV: "testnet" }, { NODE_ENV: "production" }]) expect(shadowEnabled({ ...ON, ...off }, true)).toBe(false);
    expect(shadowEnabled(ON, false)).toBe(false);
  });

  it("answers 404 when off, and to another site", async () => {
    expect((await fetch(await serve({ ...ON, CONTINUUM_SHADOW: undefined }))).status).toBe(404);
    close();
    expect((await fetch(await serve(ON), { headers: { Origin: "https://evil.example" } })).status).toBe(404);
  });

  it("refuses anything but known JSON actions before a session exists", async () => {
    const url = await serve(ON);
    expect((await post(`${url}/act`, "action=collect", { "Content-Type": "application/x-www-form-urlencoded" })).status).toBe(415);
    expect((await post(`${url}/act`, "{")).status).toBe(400);
    expect((await post(`${url}/act`, '{"action":{"kind":"mint"}}')).status).toBe(409);
    expect((await post(`${url}/reset`, '{"scenario":"real"}')).status).toBe(409);
  });

  it("is not reachable from the game server: only the local script, the observer (engine only) and tests import it", () => {
    const users: string[] = [];
    const walk = (dir: string) => readdirSync(dir).forEach((f) => {
      const p = join(dir, f);
      if (f === "node_modules" || f === "dist") return;
      if (statSync(p).isDirectory()) return walk(p);
      if (/\.tsx?$/.test(f) && /from "[^"]*shadow(Routes|Session|Engine)"|import\("[^"]*shadow(Routes|Session|Engine)"\)/.test(readFileSync(p, "utf8"))) users.push(f);
    });
    walk(join(__dirname, "..")); walk(join(__dirname, "../../script"));
    expect(users.filter((f) => !/^shadow|\.spec\.ts$/.test(f)).sort()).toEqual(["continuum-shadow.ts", "observedTerritory.ts", "observer.ts", "steadyEngine.ts", "testReference.ts"]);
    // The observer uses the engine process, never the synthetic session or its routes.
    for (const f of ["observer.ts", "observedTerritory.ts", "observeHook.ts", "steadyEngine.ts", "commitFeed.ts"]) expect(readFileSync(join(__dirname, f), "utf8")).not.toMatch(/shadow(Routes|Session)"/);
  });
});

describe("shadow engine and terms", () => {
  it("says so when no engine is configured, and does not invent an answer", async () => {
    const e = createShadowEngine(undefined);
    expect(await e.ask({})).toMatchObject({ ok: false });
    expect(e.status()).toMatchObject({ connected: false, sha: null });
  });

  it("works out the same rates as the game, up to rounding, for every biome and power level", () => {
    for (const biome of ["plains", "forest", "swamp", "water", "volcanic", "mountain", "tundra", "desert"] as const) for (const power of [0, 1, 3]) {
      const b = { headquarters: 1, mine: 3, farm: 2, power_plant: power, research_facility: 1, warehouse: 1 }, t = terrainOf(biome, 83, 1.2);
      const game = ratesPerMinute(b, t), exact = exactRates(b, t);
      for (const r of ["iron", "fuel", "crystal", "food", "research"] as const) {
        const d = rsub(exactly(game[r]), exact[r]);
        expect((d.n < 0n ? -d.n : d.n) * 10n ** 13n < d.d, `${biome} ${r}`).toBe(true);
      }
    }
    expect(exactRates({ headquarters: 1, mine: 1 }, terrainOf("plains", 80)).iron).toEqual(rat(32n, 5n));
  });
});
