import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CONTINUUM_LAB_SCHEMA, LAB_HORIZONS, type LabRun, type LabStatus } from "@shared/continuumLab";
import { LAB_TEST_FIXTURE_LABEL, LAB_TEST_FIXTURE_RUNS } from "@shared/continuumLabFixtures";
import { parseLabCatalog } from "@/lib/continuumLab/guards";
import { buildRunView } from "@/lib/continuumLab/viewModel";
import { LAB_AXIS_CORRECTNESS, LAB_BANNER, LAB_DENSITY_TEXT, LAB_FOOTNOTE, LAB_GUIDE, LAB_NO_RUN_TEXT, LAB_OFF_TEXT } from "@/lib/continuumLab/strings";
import type { LabPageState, RunPanelState } from "@/lib/continuumLab/pageLoad";
import { fixtureRun, syntheticAtHorizon, syntheticNumericMismatch, syntheticRealEnginePass, syntheticUnsupportedExperiment } from "@/lib/continuumLab/testSupport";
import { TerritoryLabView } from "./TerritoryLabView";

const parsed = parseLabCatalog({
  schema: CONTINUUM_LAB_SCHEMA,
  runs: LAB_TEST_FIXTURE_RUNS.map((x) => ({ runId: x.runId, fixture: x.fixture, horizon: x.horizon, status: x.status, continuumProvenance: x.continuum.provenance })),
});
if (!parsed.ok) throw new Error("catalog");
const catalog = parsed.catalog;
const status: LabStatus = { schema: CONTINUUM_LAB_SCHEMA, enabled: true, scope: "local-only", computeEndpoint: false, engine: { available: false, provenance: "fixture", engineSha: null, reason: "No external engine installed." }, runCount: 7 };

const on = (run: RunPanelState, fixtureId: string | null = "tf-mismatch-iron", unknownRunParam = false): LabPageState => ({
  gate: "on", status, catalog, selection: fixtureId ? { fixtureId, horizon: "24h" } : null, unknownRunParam, run,
});
const ready = (raw: unknown): RunPanelState => ({ kind: "ready", view: buildRunView(raw) });
const html = (state: LabPageState) => renderToStaticMarkup(createElement(TerritoryLabView, { state, onSelect: () => {} }));

describe("the fixed labels", () => {
  it.each<[string, LabPageState]>([
    ["loading", { gate: "loading" }],
    ["off", { gate: "off" }],
    ["error", { gate: "error", message: "boom" }],
    ["on, nothing chosen", on({ kind: "none" }, null)],
    ["on, a run", on(ready(fixtureRun("lab-tf-mismatch-iron-24h")))],
  ])("%s shows the simulation banner and the footnote", (_n, state) => {
    const h = html(state);
    expect(h).toContain(LAB_BANNER);
    expect(h).toContain(LAB_FOOTNOTE);
  });
  it("the banner text is not taken from the payload", () => {
    const run = fixtureRun("lab-tf-mismatch-iron-24h") as unknown as Record<string, unknown>;
    run.banner = "PAYLOAD-BANNER-XYZ";
    expect(html(on(ready(run)))).not.toContain("PAYLOAD-BANNER-XYZ");
  });
});

describe("the gate", () => {
  it("off: says so and offers nothing else", () => {
    const h = html({ gate: "off" });
    expect(h).toContain(LAB_OFF_TEXT);
    expect(h).not.toContain("<select");
    expect(h).not.toContain("data-horizon");
  });
  it("error: shows the message, with no retry control", () => {
    const h = html({ gate: "error", message: "The lab answered 500." });
    expect(h).toContain("The lab answered 500.");
    expect(h).not.toMatch(/retry/i);
  });
});

describe("choosing a run", () => {
  it("lists every catalog fixture and exactly four horizons, 1h 24h 7d 30d", () => {
    const h = html(on({ kind: "none" }, null));
    expect((h.match(/<option/g) ?? []).length).toBeGreaterThanOrEqual(7);
    for (const hz of LAB_HORIZONS) expect(h).toContain(`data-horizon="${hz}"`);
    expect((h.match(/data-horizon="/g) ?? []).length).toBe(4);
  });
  it("there is no free-text input for an id", () => {
    expect(html(on({ kind: "none" }, null))).not.toMatch(/<input/);
  });
  it("horizons with no recorded run are disabled; the recorded one is not", () => {
    const h = html(on({ kind: "none" }, "tf-timeout"));
    const btn = (hz: string) => h.match(new RegExp(`<button[^>]*data-horizon="${hz}"[^>]*>`))![0];
    const isDisabled = (tag: string) => /\sdisabled(=""|\s|>)/.test(tag); // the attribute, not the disabled: class variants
    expect(isDisabled(btn("24h"))).toBe(false);
    for (const hz of ["1h", "7d", "30d"]) expect(isDisabled(btn(hz))).toBe(true);
  });
  it("nothing chosen: asks for a choice; no run: says no recorded run; unknown ?run=: says so", () => {
    expect(html(on({ kind: "none" }, null))).toMatch(/Choose a fixture/);
    expect(html(on({ kind: "no-run" }, "tf-timeout"))).toContain(LAB_NO_RUN_TEXT);
    expect(html(on({ kind: "none" }, null, true))).toMatch(/Unknown run/);
  });
  it("a loading run and a server that forgot the run are shown as such", () => {
    expect(html(on({ kind: "loading" }))).toMatch(/Loading/);
    expect(html(on({ kind: "unknown" }))).toMatch(/not found|no longer/i);
  });
});

describe("a run", () => {
  it("MISMATCH fixture: labelled TEST FIXTURE, 14 rows, the residual and both values", () => {
    const h = html(on(ready(fixtureRun("lab-tf-mismatch-iron-24h"))));
    // The fixture picker lists every label, so look for the run panel's own label element.
    expect(h).toContain('data-testid="lab-test-fixture"');
    expect((h.match(/data-row="/g) ?? []).length).toBe(14);
    expect(h).toContain("-0.000010");
    expect(h).toContain("119.999990");
    expect(h).toContain("120.000000");
    expect(h).toContain('data-tone="test"');
    expect(h).not.toContain('data-tone="green"');
  });
  it("semantic fixture: shows the reason text", () => {
    expect(html(on(ready(fixtureRun("lab-tf-semantic-construction-24h"))))).toContain("did not apply the completion");
  });
  it("unsupported fixture: lists the unsupported field", () => {
    const h = html(on(ready(fixtureRun("lab-tf-unsupported-reward-24h"))));
    expect(h).toMatch(/Unsupported/);
    expect(h).toContain("rewardProgress");
  });
  it("unavailable, failed and timeout fixtures: the reason is visible and the continuum column is empty", () => {
    for (const [id, re] of [["lab-tf-unavailable-engine-24h", /No external engine/], ["lab-tf-failed-adapter-24h", /adapter rejected/], ["lab-tf-timeout-24h", /5000 ms/]] as const) {
      const h = html(on(ready(fixtureRun(id))));
      expect(h).toMatch(re);
      expect(h).toContain("unavailable");
    }
  });
  it("the PASS-without-engine fixture is a red contract violation, never green, and labelled", () => {
    const h = html(on(ready(fixtureRun("lab-tf-pass-without-engine-24h"))));
    expect(h).toContain("CONTRACT VIOLATION");
    expect(h).toContain('data-tone="red"');
    expect(h).not.toContain('data-tone="green"');
    expect(h).toContain('data-testid="lab-test-fixture"');
  });
  it("a synthetic real-engine payload (built in the test) is the only green, with no test-fixture label", () => {
    const h = html(on(ready(syntheticRealEnginePass())));
    expect(h).toContain('data-tone="green"');
    expect(h).toContain("EXACT MATCH");
    expect(h).not.toContain('data-testid="lab-test-fixture"');
  });
  it("an invalid payload: INVALID in red, no rows", () => {
    const h = html(on(ready({ schema: "continuum-lab/9" })));
    expect(h).toContain("INVALID");
    expect(h).not.toContain("data-row=");
  });
  it("versions: pins and 'not reported'; timing: compute, adapter and total; no ratio", () => {
    const h = html(on(ready(fixtureRun("lab-tf-mismatch-iron-24h"))));
    expect(h).toContain("not reported");
    expect(h).toContain("0.950 ms");
    expect(h).toContain("0.310 ms");
    expect(h).toContain("1.260 ms");
    expect(h).toContain("single territory");
    expect(h).not.toMatch(/faster|slower|speed-?up/i);
    expect(h).toContain("sha256:");
  });
  it("density is shown as not part of this schema version, with no numbers", () => {
    const h = html(on(ready(fixtureRun("lab-tf-mismatch-iron-24h"))));
    expect(h).toContain(LAB_DENSITY_TEXT);
  });
  it("private-looking extra fields and markup in payload text are not rendered raw", () => {
    const run = fixtureRun("lab-tf-failed-adapter-24h") as LabRun & Record<string, unknown>;
    run.sourcePath = "C:/private/research/engine.ts";
    run.reason = "<script>alert(1)</script>";
    const h = html(on(ready(run)));
    expect(h).not.toContain("private/research");
    expect(h).not.toContain("<script>");
    expect(h).toContain("&lt;script&gt;");
  });
});

describe("experiments next to test fixtures", () => {
  const exRun = syntheticUnsupportedExperiment();
  const exCatalog = (() => {
    const p = parseLabCatalog({
      schema: CONTINUUM_LAB_SCHEMA,
      runs: [exRun, ...LAB_TEST_FIXTURE_RUNS].map((x) => ({ runId: x.runId, fixture: x.fixture, horizon: x.horizon, status: x.status, continuumProvenance: x.continuum.provenance })),
    });
    if (!p.ok) throw new Error("catalog");
    return p.catalog;
  })();
  const onEx = (run: RunPanelState, fixtureId: string): LabPageState => ({ gate: "on", status, catalog: exCatalog, selection: { fixtureId, horizon: "24h" }, unknownRunParam: false, run });

  it("the chooser groups recorded experiments apart from test fixtures", () => {
    const h = html(onEx({ kind: "none" }, "synthetic-unsupported"));
    const ex = h.indexOf('data-group="experiments"');
    const tf = h.indexOf('data-group="test-fixtures"');
    expect(ex).toBeGreaterThan(-1);
    expect(tf).toBeGreaterThan(ex);
    const exGroup = h.slice(ex, tf);
    expect(exGroup).toContain("synthetic-unsupported");
    expect(exGroup).not.toContain("tf-mismatch-iron");
    expect(h.slice(tf)).toContain("tf-mismatch-iron");
  });
  it("an experiment run states EXPERIMENT and shows no TEST FIXTURE label", () => {
    const h = html(onEx(ready(exRun), "synthetic-unsupported"));
    expect(h).toMatch(/data-testid="lab-origin"[^>]*data-origin="experiment"/);
    expect(h).not.toContain('data-testid="lab-test-fixture"');
  });
  it("a fixture run states TEST FIXTURE through the same origin element", () => {
    const h = html(onEx(ready(fixtureRun("lab-tf-mismatch-iron-24h")), "tf-mismatch-iron"));
    expect(h).toMatch(/data-testid="lab-origin"[^>]*data-origin="test-fixture"/);
    expect(h).toContain(LAB_TEST_FIXTURE_LABEL);
  });
  it("the unsupported row prints UNSUPPORTED in the Continuum cell and not the placeholder", () => {
    const h = html(onEx(ready(exRun), "synthetic-unsupported"));
    const start = h.indexOf('data-row="rewardProgress"');
    const rowHtml = h.slice(start, h.indexOf("</div></div>", start));
    expect(rowHtml).toContain("UNSUPPORTED");
    expect(rowHtml).toContain(">6<");
    expect(rowHtml).not.toMatch(/>0</);
  });
  it("the row labels never break inside a word", () => {
    const h = html(onEx(ready(exRun), "synthetic-unsupported"));
    const labels = h.match(/<div[^>]*data-testid="lab-row-label"[^>]*>/g) ?? [];
    expect(labels).toHaveLength(14);
    for (const l of labels) {
      expect(l).toContain("break-normal");
      expect(l).not.toContain("break-words");
    }
  });
});

describe("an unsupported row says UNSUPPORTED once", () => {
  it("does not repeat the word as a second marker under the value", () => {
    const h = html(on(ready(syntheticUnsupportedExperiment()), "tf-mismatch-iron"));
    const start = h.indexOf('data-row="rewardProgress"');
    const rowHtml = h.slice(start, h.indexOf("</div></div>", start));
    expect(rowHtml.match(/unsupported/gi)).toHaveLength(2); // data-marker attribute + the value
  });
});

describe("correctness and performance, and evidence still to come", () => {
  const pass = () => html(on(ready(syntheticRealEnginePass()), "tf-mismatch-iron"));
  it("states what each of the two questions is, once, before the result", () => {
    const h = pass();
    expect(h).toContain(LAB_GUIDE);
    expect(h.indexOf(LAB_GUIDE)).toBeLessThan(h.indexOf('data-testid="lab-verdict"'));
  });
  it("marks the comparison as mathematical correctness and the timing as performance, not correctness", () => {
    const h = pass();
    expect(h).toContain(LAB_AXIS_CORRECTNESS);
    expect(h).toMatch(/data-testid="lab-timing"[\s\S]*not correctness/i);
    expect(h.indexOf(LAB_AXIS_CORRECTNESS)).toBeLessThan(h.indexOf('data-testid="lab-compare"'));
  });
  it("lists wake rate, replay depth, density and drift as not measured, with no figure", () => {
    const h = pass();
    const start = h.indexOf('data-testid="lab-density"');
    const section = h.slice(start);
    for (const k of ["Wake rate", "Replay depth", "Density", "Drift"]) expect(section).toContain(k);
    expect(section.match(/not measured/gi)!.length).toBeGreaterThanOrEqual(4);
  });
  it("takes nothing about density or replay from the payload", () => {
    const run = syntheticRealEnginePass() as unknown as Record<string, unknown>;
    run.density = { value: "PAYLOAD-DENSITY-777" };
    run.replay = "PAYLOAD-REPLAY-777";
    const h = html(on(ready(run), "tf-mismatch-iron"));
    expect(h).not.toContain("PAYLOAD-DENSITY-777");
    expect(h).not.toContain("PAYLOAD-REPLAY-777");
  });
  it("a missing timing is styled as missing, not as a number", () => {
    const run = syntheticRealEnginePass();
    run.continuum.timing = null;
    const h = html(on(ready(run), "tf-mismatch-iron"));
    expect(h).toMatch(/data-timing="missing"/);
    expect(h).not.toMatch(/>0 ms</);
  });
  it("the raw PASS status of a catalog entry is never rendered by the chooser (FI 2)", () => {
    const h = html(on({ kind: "none" }, null));
    const labels = new Set<string>(["Choose a fixture…", ...LAB_TEST_FIXTURE_RUNS.map((r) => r.fixture.label)]);
    const texts = [...h.matchAll(/<option[^>]*>([^<]*)<\/option>/g)].map((m) => m[1].replace(/&#x27;/g, "'").replace(/&amp;/g, "&"));
    expect(texts.length).toBeGreaterThan(1);
    for (const t of texts) expect(labels.has(t), t).toBe(true);
  });
});

describe("same float64 is not mathematical equality", () => {
  const rep = () => html(on(ready(syntheticNumericMismatch([{ resource: "iron", frontier: 416.32, continuum: "416.320000" }])), "tf-mismatch-iron"));
  it("a representation-only mismatch is red and carries the row note, the list note and the summary", () => {
    const h = rep();
    expect(h).toMatch(/data-testid="lab-verdict"[^>]*data-tone="red"/);
    expect(h).toContain('data-testid="lab-same-float64-summary"');
    expect(h).toContain("still not a match");
    expect(h).not.toMatch(/EXACT MATCH/);
  });
  it("a run with no representation-only difference has no such summary", () => {
    expect(html(on(ready(syntheticRealEnginePass()), "tf-mismatch-iron"))).not.toContain("lab-same-float64-summary");
  });
  it("long exact decimals and residuals can wrap instead of widening the page", () => {
    const h = rep();
    const row = h.slice(h.indexOf('data-row="stock.iron"'), h.indexOf('data-row="stock.fuel"'));
    expect(row).toMatch(/break-all[^"]*"[^>]*>[^<]*416\.3199999999999/);
    expect(h).toMatch(/break-all[^"]*">residual /);
  });
});

describe("horizons and reasons on the page", () => {
  const count = (h: string, s: string) => h.split(s).length - 1;
  it("the verdict box says how much simulated time the result covers", () => {
    expect(html(on(ready(syntheticAtHorizon("30d")), "tf-mismatch-iron"))).toContain("Simulated time: 30 days");
  });
  it("a failed run's reason appears once, not twice", () => {
    const run = fixtureRun("lab-tf-failed-adapter-24h");
    expect(count(html(on(ready(run), "tf-failed-adapter")), run.reason!)).toBe(1);
  });
  it("the run's own reason is visibly attributed to the run", () => {
    const run = syntheticNumericMismatch([{ resource: "fuel", frontier: 457, continuum: "457.500000" }]);
    run.reason = "REASON-FROM-THE-RUN";
    expect(html(on(ready(run), "tf-mismatch-iron"))).toMatch(/data-testid="lab-reason"[^>]*>(<span[^>]*>)?Recorded reason[\s\S]{0,80}REASON-FROM-THE-RUN/);
  });
  it("a fixture that only has a 30d run can only be opened at 30d", () => {
    const run = syntheticAtHorizon("30d");
    run.fixture = { ...run.fixture, id: "synthetic-long" };
    const p = parseLabCatalog({ schema: CONTINUUM_LAB_SCHEMA, runs: [{ runId: run.runId, fixture: run.fixture, horizon: run.horizon, status: run.status, continuumProvenance: "real-engine" }] });
    if (!p.ok) throw new Error("catalog");
    const h = html({ gate: "on", status, catalog: p.catalog, selection: { fixtureId: "synthetic-long", horizon: "30d" }, unknownRunParam: false, run: ready(run) });
    const enabled = [...h.matchAll(/<button[^>]*data-horizon="(\w+)"[^>]*>/g)].filter((m) => !/\sdisabled(=""|\s|>)/.test(m[0])).map((m) => m[1]);
    expect(enabled).toEqual(["30d"]);
  });
});

describe("instants wrap between words, never inside a number", () => {
  it("keeps the millisecond value whole and does not break-all a value that has spaces", () => {
    const run = syntheticAtHorizon("7d");
    const h = html(on(ready(run)));
    const row = h.slice(h.indexOf('data-row="accruedAtMs"'), h.indexOf('data-row="rewardProgress"'));
    expect(row.match(new RegExp(`<span class="whitespace-nowrap[^"]*">\\(${run.targetMs}\\)</span>`, "g"))).toHaveLength(2);
    expect(row).not.toContain("break-all");
  });
});
