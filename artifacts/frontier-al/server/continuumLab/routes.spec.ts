/**
 * Continuum Lab read-only API (`continuum-lab/1`). EXECUTED: the real router on a bare express app,
 * driven over HTTP with real loopback sockets, under the real gate. STATIC: the registration line in
 * server/routes.ts and the proxy entry in vite.config.ts (source reads, not executed).
 */
import { afterEach, describe, expect, it } from "vitest";
import express from "express";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { AddressInfo } from "node:net";
import { request as httpRequest, type Server } from "node:http";
import { CONTINUUM_LAB_SCHEMA, LAB_API, evaluateLabRun } from "@shared/continuumLab";
import { LAB_TEST_FIXTURE_RUNS, LAB_TEST_FIXTURE_VERDICTS } from "@shared/continuumLabFixtures";
import { createContinuumLabRouter, fixtureRunSource, previewPort } from "./routes";

const ON = { CONTINUUM_LOCAL_LAB: "true", APP_ENV: "local", NODE_ENV: "development" };
let server: Server | undefined;

afterEach(() => {
  server?.close();
  server = undefined;
});

async function lab(env: Record<string, string | undefined>) {
  const app = express();
  app.use(express.json());
  app.use("/api/dev/continuum", createContinuumLabRouter({ env: () => env, source: fixtureRunSource() }));
  server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server!.once("listening", r));
  const { port } = server.address() as AddressInfo;
  return (path: string, init: RequestInit = {}) => fetch(`http://127.0.0.1:${port}${path}`, init);
}

/** fetch replaces a custom Host header, so the foreign-Host probe uses node:http, which sends it as given. */
async function rawStatus(headers: Record<string, string>): Promise<number> {
  const { port } = server!.address() as AddressInfo;
  return new Promise((resolve, reject) => {
    const req = httpRequest({ host: "127.0.0.1", port, path: LAB_API.status, headers }, (res) => {
      res.resume();
      resolve(res.statusCode ?? 0);
    });
    req.on("error", reject);
    req.end();
  });
}

describe("gate: every lab path is 404 unless the lab is on and the request is local", () => {
  it.each([
    ["flag unset", { ...ON, CONTINUUM_LOCAL_LAB: undefined }],
    ["flag not exactly true", { ...ON, CONTINUUM_LOCAL_LAB: "1" }],
    ["APP_ENV testnet", { ...ON, APP_ENV: "testnet" }],
    ["production build", { ...ON, NODE_ENV: "production" }],
  ])("%s", async (_label, env) => {
    const get = await lab(env);
    for (const path of [LAB_API.status, LAB_API.runs, LAB_API.run("lab-tf-timeout-24h")]) {
      expect((await get(path)).status).toBe(404);
    }
  });

  it("a foreign Host or Origin is refused even from this machine", async () => {
    await lab(ON);
    expect(await rawStatus({ host: "127.0.0.1" })).toBe(200); // control: the probe itself works
    expect(await rawStatus({ host: "attacker.example" })).toBe(404);
    expect(await rawStatus({ host: "127.0.0.1", origin: "https://attacker.example" })).toBe(404);
  });
});

describe("read-only interface with the lab on", () => {
  it("status: local-only, no compute endpoint, no engine, seven runs", async () => {
    const get = await lab(ON);
    const res = await get(LAB_API.status);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toMatch(/no-store/);
    expect(await res.json()).toEqual({
      schema: CONTINUUM_LAB_SCHEMA,
      enabled: true,
      scope: "local-only",
      computeEndpoint: false,
      engine: { available: false, provenance: "fixture", engineSha: null, reason: expect.stringMatching(/no external engine/i) },
      runCount: 7,
    });
  });

  it("catalog lists the seven TEST FIXTURE runs, each marked by provenance", async () => {
    const get = await lab(ON);
    const body = await (await get(LAB_API.runs)).json();
    expect(body.schema).toBe(CONTINUUM_LAB_SCHEMA);
    expect(body.runs.map((r: { runId: string }) => r.runId)).toEqual(Object.keys(LAB_TEST_FIXTURE_VERDICTS));
    for (const r of body.runs) {
      expect(r.fixture.kind).toBe("deliberate-test");
      expect(r.continuumProvenance).toBe("fixture");
    }
  });

  it("each run is served whole and evaluates to its frozen verdict", async () => {
    const get = await lab(ON);
    for (const run of LAB_TEST_FIXTURE_RUNS) {
      const res = await get(LAB_API.run(run.runId));
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body).toEqual(run);
      expect(evaluateLabRun(body).verdict).toBe(LAB_TEST_FIXTURE_VERDICTS[run.runId]);
    }
  });

  it("an unknown or malformed run id is 404", async () => {
    const get = await lab(ON);
    expect((await get(LAB_API.run("lab-not-recorded-24h"))).status).toBe(404);
    expect((await get(LAB_API.run("../../etc/passwd"))).status).toBe(404);
  });

  it("there is no compute endpoint and no write method on any lab path", async () => {
    const get = await lab(ON);
    for (const [method, path] of [
      ["POST", "/api/dev/continuum/compare"],
      ["POST", LAB_API.runs],
      ["PUT", LAB_API.run("lab-tf-timeout-24h")],
      ["DELETE", LAB_API.run("lab-tf-timeout-24h")],
      ["GET", "/api/dev/continuum/compare"],
    ] as const) {
      const res = await get(path, { method, headers: { "content-type": "application/json" }, body: method === "GET" ? undefined : "{}" });
      expect(res.status, `${method} ${path}`).toBe(404);
    }
  });
});

describe("preview port", () => {
  it("defaults to 5110 and refuses the shared game port", () => {
    expect(previewPort({})).toBe(5110);
    expect(previewPort({ CONTINUUM_LAB_PORT: "5111" })).toBe(5111);
    expect(() => previewPort({ CONTINUUM_LAB_PORT: "5000" })).toThrow(/5000/);
    expect(() => previewPort({ CONTINUUM_LAB_PORT: "abc" })).toThrow();
  });
});

describe("static wiring (source read, not executed)", () => {
  const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");

  it("the game server registers the lab router", () => {
    expect(read("../routes.ts")).toMatch(/registerContinuumLabRoutes\(app\)/);
  });

  it("Vite proxies only the lab paths to CONTINUUM_LAB_API, ahead of the general /api entry", () => {
    const vite = read("../../vite.config.ts");
    const lab = vite.indexOf('"/api/dev/continuum"');
    expect(lab).toBeGreaterThan(-1);
    expect(lab).toBeLessThan(vite.indexOf('"/api":'));
    expect(vite).toMatch(/"\/api\/dev\/continuum":\s*{\s*target:\s*process\.env\.CONTINUUM_LAB_API \?\? "http:\/\/0\.0\.0\.0:5000"/);
  });

  it("the lab router never imports the database, storage or chain", () => {
    const src = read("./routes.ts");
    expect(src).not.toMatch(/from\s+["'](\.\.\/)+(db|storage|services\/chain)/);
  });
});
