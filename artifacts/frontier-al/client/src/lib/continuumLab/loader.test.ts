import { describe, expect, it, vi } from "vitest";
import { CONTINUUM_LAB_SCHEMA, LAB_API } from "@shared/continuumLab";
import { LAB_TEST_FIXTURE_RUNS } from "@shared/continuumLabFixtures";
import { createLabLoader, type LabGet } from "./loader";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const status = { schema: CONTINUUM_LAB_SCHEMA, enabled: true, scope: "local-only", computeEndpoint: false, engine: { available: false, provenance: "fixture", engineSha: null, reason: "none installed" }, runCount: 7 };
const catalog = { schema: CONTINUUM_LAB_SCHEMA, runs: LAB_TEST_FIXTURE_RUNS.map((x) => ({ runId: x.runId, fixture: x.fixture, horizon: x.horizon, status: x.status, continuumProvenance: x.continuum.provenance })) };

function stub(routes: Record<string, () => Response | Promise<Response>>) {
  const get = vi.fn<LabGet>(async (path) => {
    const h = routes[path];
    if (!h) return json({ error: "nope" }, 404);
    return h();
  });
  return { get, loader: createLabLoader(get) };
}

describe("the lab loader only reads, and only the three lab paths", () => {
  it("status: on", async () => {
    const { loader } = stub({ [LAB_API.status]: () => json(status) });
    expect(await loader.status()).toMatchObject({ kind: "on" });
  });
  it("status: a 404 means the lab is off, not an error", async () => {
    const { loader } = stub({});
    expect(await loader.status()).toEqual({ kind: "off" });
  });
  it("status: an unrecognised body is an error, never 'on'", async () => {
    const { loader } = stub({ [LAB_API.status]: () => json({ enabled: true }) });
    expect(await loader.status()).toMatchObject({ kind: "error" });
  });
  it("status: a network failure is an error and does not throw", async () => {
    const loader = createLabLoader(async () => { throw new Error("connection refused"); });
    expect(await loader.status()).toMatchObject({ kind: "error", message: expect.stringMatching(/connection refused/) });
  });
  it("catalog: parsed, or an error for an invalid one", async () => {
    expect(await stub({ [LAB_API.runs]: () => json(catalog) }).loader.catalog()).toMatchObject({ kind: "ok" });
    expect(await stub({ [LAB_API.runs]: () => json({ schema: "x", runs: [] }) }).loader.catalog()).toMatchObject({ kind: "error" });
  });
  it("run: returns the raw body for the view model to judge (a contract violation is still shown)", async () => {
    const id = "lab-tf-pass-without-engine-24h";
    const body = LAB_TEST_FIXTURE_RUNS.find((r) => r.runId === id);
    const { loader } = stub({ [LAB_API.run(id)]: () => json(body) });
    const r = await loader.run(id);
    expect(r.kind).toBe("ok");
  });
  it("run: refuses an id that is not a lab id, without any request", async () => {
    const { loader, get } = stub({});
    for (const bad of ["../x", "lab-x/../y", "lab-", "LAB-UPPER", "lab-a b", ""]) {
      expect(await loader.run(bad)).toMatchObject({ kind: "error" });
    }
    expect(get).not.toHaveBeenCalled();
  });
  it("run: a 404 for an id is 'unknown run'", async () => {
    const { loader } = stub({});
    expect(await loader.run("lab-unknown-24h")).toEqual({ kind: "unknown" });
  });
  it("makes no request other than GETs to the three lab paths", async () => {
    const { loader, get } = stub({ [LAB_API.status]: () => json(status), [LAB_API.runs]: () => json(catalog), [LAB_API.run("lab-tf-timeout-24h")]: () => json(LAB_TEST_FIXTURE_RUNS[5]) });
    await loader.status(); await loader.catalog(); await loader.run("lab-tf-timeout-24h");
    expect(get.mock.calls.map((c) => c[0])).toEqual([LAB_API.status, LAB_API.runs, LAB_API.run("lab-tf-timeout-24h")]);
    // LabGet has no body or method parameter: a write is not expressible.
    expect(get.mock.calls.every((c) => c.length === 1)).toBe(true);
  });
});
