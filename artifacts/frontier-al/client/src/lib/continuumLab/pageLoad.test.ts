import { describe, expect, it, vi } from "vitest";
import { CONTINUUM_LAB_SCHEMA, LAB_API } from "@shared/continuumLab";
import { LAB_TEST_FIXTURE_RUNS } from "@shared/continuumLabFixtures";
import { createLabLoader, type LabGet } from "./loader";
import { loadLabPage, loadRunState } from "./pageLoad";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const status = { schema: CONTINUUM_LAB_SCHEMA, enabled: true, scope: "local-only", computeEndpoint: false, engine: { available: false, provenance: "fixture", engineSha: null, reason: "none" }, runCount: 7 };
const catalog = { schema: CONTINUUM_LAB_SCHEMA, runs: LAB_TEST_FIXTURE_RUNS.map((x) => ({ runId: x.runId, fixture: x.fixture, horizon: x.horizon, status: x.status, continuumProvenance: x.continuum.provenance })) };

function lab(over: Record<string, () => Response> = {}) {
  const routes: Record<string, () => Response> = {
    [LAB_API.status]: () => json(status),
    [LAB_API.runs]: () => json(catalog),
    ...Object.fromEntries(LAB_TEST_FIXTURE_RUNS.map((r) => [LAB_API.run(r.runId), () => json(r)])),
    ...over,
  };
  const get = vi.fn<LabGet>(async (p) => (routes[p] ? routes[p]() : json({}, 404)));
  return { get, loader: createLabLoader(get) };
}
const paths = (get: ReturnType<typeof lab>["get"]) => get.mock.calls.map((c) => c[0]);

describe("loadLabPage", () => {
  it("lab off: one request, then 'off'. No catalog request, no retry", async () => {
    const { get, loader } = lab({ [LAB_API.status]: () => json({}, 404) });
    expect(await loadLabPage(loader, null)).toEqual({ gate: "off" });
    expect(paths(get)).toEqual([LAB_API.status]);
  });
  it("status error: an error state, no catalog request", async () => {
    const { get, loader } = lab({ [LAB_API.status]: () => json({ nope: 1 }) });
    expect(await loadLabPage(loader, null)).toMatchObject({ gate: "error" });
    expect(paths(get)).toEqual([LAB_API.status]);
  });
  it("invalid catalog: an error state", async () => {
    const { loader } = lab({ [LAB_API.runs]: () => json({ schema: "x", runs: [] }) });
    expect(await loadLabPage(loader, null)).toMatchObject({ gate: "error" });
  });
  it("on, no run chosen: the catalog and nothing else", async () => {
    const { get, loader } = lab();
    const s = await loadLabPage(loader, null);
    expect(s).toMatchObject({ gate: "on", selection: null, unknownRunParam: false, run: { kind: "none" } });
    expect(paths(get)).toEqual([LAB_API.status, LAB_API.runs]);
  });
  it("?run=<id> in the catalog: that run is loaded once and shown", async () => {
    const { get, loader } = lab();
    const s = await loadLabPage(loader, "lab-tf-mismatch-iron-24h");
    expect(s).toMatchObject({ gate: "on", selection: { fixtureId: "tf-mismatch-iron", horizon: "24h" }, run: { kind: "ready" } });
    expect(paths(get).filter((p) => p === LAB_API.run("lab-tf-mismatch-iron-24h"))).toHaveLength(1);
  });
  it("?run=<id> not in the catalog: 'unknown run', and no run request", async () => {
    const { get, loader } = lab();
    const s = await loadLabPage(loader, "lab-nope-24h");
    expect(s).toMatchObject({ gate: "on", selection: null, unknownRunParam: true, run: { kind: "none" } });
    expect(paths(get).some((p) => p.startsWith(LAB_API.runs + "/"))).toBe(false);
  });
});

describe("loadRunState", () => {
  it("a fixture and horizon with no recorded run: 'no-run', and no request", async () => {
    const { get, loader } = lab();
    const cat = (await loadLabPage(loader, null)) as { gate: "on"; catalog: never };
    get.mockClear();
    expect(await loadRunState(loader, cat.catalog, { fixtureId: "tf-timeout", horizon: "7d" })).toEqual({ kind: "no-run" });
    expect(get).not.toHaveBeenCalled();
  });
  it("a recorded run: ready, with the contract violation still shown as a violation", async () => {
    const { loader } = lab();
    const cat = (await loadLabPage(loader, null)) as { gate: "on"; catalog: never };
    const r = await loadRunState(loader, cat.catalog, { fixtureId: "tf-pass-without-engine", horizon: "24h" });
    expect(r).toMatchObject({ kind: "ready", view: { verdict: "CONTRACT_VIOLATION", tone: "red" } });
  });
  it("the server forgot the run (404): 'unknown'", async () => {
    const { loader } = lab({ [LAB_API.run("lab-tf-timeout-24h")]: () => json({}, 404) });
    const cat = (await loadLabPage(loader, null)) as { gate: "on"; catalog: never };
    expect(await loadRunState(loader, cat.catalog, { fixtureId: "tf-timeout", horizon: "24h" })).toEqual({ kind: "unknown" });
  });
  it("a run that is not a continuum-lab/2 result: ready but INVALID, never green", async () => {
    const { loader } = lab({ [LAB_API.run("lab-tf-timeout-24h")]: () => json({ schema: "continuum-lab/9" }) });
    const cat = (await loadLabPage(loader, null)) as { gate: "on"; catalog: never };
    expect(await loadRunState(loader, cat.catalog, { fixtureId: "tf-timeout", horizon: "24h" })).toMatchObject({ kind: "ready", view: { verdict: "INVALID" } });
  });
});
