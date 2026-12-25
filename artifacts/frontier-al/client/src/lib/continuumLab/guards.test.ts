import { describe, expect, it } from "vitest";
import { CONTINUUM_LAB_SCHEMA } from "@shared/continuumLab";
import { LAB_TEST_FIXTURE_RUNS } from "@shared/continuumLabFixtures";
import { isLabStatus, parseLabCatalog, shownText } from "./guards";

const status = (over: Record<string, unknown> = {}) => ({
  schema: CONTINUUM_LAB_SCHEMA, enabled: true, scope: "local-only", computeEndpoint: false,
  engine: { available: false, provenance: "fixture", engineSha: null, reason: "No external engine is installed." },
  runCount: 7, ...over,
});

describe("isLabStatus", () => {
  it("accepts the frozen shape", () => expect(isLabStatus(status())).toBe(true));
  it.each([
    ["a wrong schema", status({ schema: "continuum-lab/2" })],
    ["enabled false", status({ enabled: false })],
    ["a compute endpoint", status({ computeEndpoint: true })],
    ["another scope", status({ scope: "remote" })],
    ["an unknown engine provenance", status({ engine: { available: true, provenance: "magic", engineSha: null, reason: null } })],
    ["a negative run count", status({ runCount: -1 })],
    ["a non-object", "ok"],
    ["null", null],
  ])("refuses %s", (_n, value) => expect(isLabStatus(value)).toBe(false));
});

const summaries = LAB_TEST_FIXTURE_RUNS.map((r) => ({
  runId: r.runId, fixture: r.fixture, horizon: r.horizon, status: r.status, continuumProvenance: r.continuum.provenance,
}));

describe("parseLabCatalog", () => {
  it("accepts the seven shared fixtures", () => {
    const r = parseLabCatalog({ schema: CONTINUUM_LAB_SCHEMA, runs: summaries });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.catalog.runs).toHaveLength(7);
  });
  it("refuses a wrong schema, a non-array and an unknown status", () => {
    expect(parseLabCatalog({ schema: "x", runs: summaries }).ok).toBe(false);
    expect(parseLabCatalog({ schema: CONTINUUM_LAB_SCHEMA, runs: {} }).ok).toBe(false);
    expect(parseLabCatalog({ schema: CONTINUUM_LAB_SCHEMA, runs: [{ ...summaries[0], status: "GREEN" }] }).ok).toBe(false);
  });
  it("refuses a run id that is not a lab id (it would reach the URL)", () => {
    expect(parseLabCatalog({ schema: CONTINUUM_LAB_SCHEMA, runs: [{ ...summaries[0], runId: "../etc/passwd" }] }).ok).toBe(false);
    expect(parseLabCatalog({ schema: CONTINUUM_LAB_SCHEMA, runs: [{ ...summaries[0], runId: "lab-x?y=1" }] }).ok).toBe(false);
  });
  it("refuses duplicate run ids", () => {
    expect(parseLabCatalog({ schema: CONTINUUM_LAB_SCHEMA, runs: [summaries[0], summaries[0]] }).ok).toBe(false);
    // the same id on two different fixtures: only the run-id rule catches this
    expect(parseLabCatalog({ schema: CONTINUUM_LAB_SCHEMA, runs: [summaries[0], { ...summaries[1], runId: summaries[0].runId }] }).ok).toBe(false);
  });
  it("refuses two runs for the same fixture and horizon", () => {
    expect(parseLabCatalog({ schema: CONTINUUM_LAB_SCHEMA, runs: [summaries[0], { ...summaries[0], runId: "lab-other-24h" }] }).ok).toBe(false);
  });
});

describe("shownText: a value from a diff is shown as text or not at all", () => {
  it("shows a decimal's string verbatim and a string as is", () => {
    expect(shownText({ value: "119.999990", scale: 6 })).toBe("119.999990");
    expect(shownText("mine level 2 still under construction")).toBe("mine level 2 still under construction");
  });
  it("shows an em dash for null", () => expect(shownText(null)).toBe("—"));
  it("never renders an object, array or number it was not promised", () => {
    expect(shownText({ evil: "<img onerror=1>" })).toBe("[invalid value]");
    expect(shownText([1, 2])).toBe("[invalid value]");
    expect(shownText(0.1 + 0.2)).toBe("[invalid value]");
    expect(shownText({ value: "1.5", scale: 3 })).toBe("[invalid value]"); // fraction length does not match the scale
  });
});
