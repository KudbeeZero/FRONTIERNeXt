import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import type { BenchCell, BenchRun, BenchSeries } from "./model";
import { SYNTHETIC_BENCH } from "./fixtures";
import { buildBenchView, parseBenchText } from "./viewModel";

const copy = (): BenchRun => structuredClone(SYNTHETIC_BENCH);
const view = (input: unknown, metric: Parameters<typeof buildBenchView>[1] = "cpuMsPerRequest") => {
  const v = buildBenchView(input, metric);
  if (v.kind !== "ok") throw new Error(v.problems.join("; "));
  return v;
};
const find = (run: BenchRun, series: BenchSeries, bases: number, clients: number) =>
  run.cells.find((c) => c.series === series && c.bases === bases && c.clients === clients)!;

/** A measured-looking run whose target cells reduce CPU by `cpu` and database reads by `db` (fractions). */
function target(cpu: number, db: number, edit: (base: BenchCell, shared: BenchCell, run: BenchRun) => void = () => {}): BenchRun {
  const run = copy();
  run.source = "benchmark-synthetic-bases";
  for (const c of run.cells) { c.correctness = "passed"; c.latencyMs = { median: 10, p95: 20, n: 500 }; }
  const base = find(run, "map-baseline", 2000, 50);
  const shared = find(run, "map-shared-read", 2000, 50);
  base.cpuMsPerRequest = 10; shared.cpuMsPerRequest = 10 * (1 - cpu);
  base.dbReadsPerRequest = 1; shared.dbReadsPerRequest = 1 * (1 - db);
  edit(base, shared, run);
  return run;
}

describe("the synthetic fixture", () => {
  it("has the contract's 24 cells", () => expect(copy().cells).toHaveLength(24));
  it("is called invented and can never read as a result", () => {
    const v = view(copy());
    expect(v.sourceLabel).toBe("SYNTHETIC LAYOUT FIXTURE — INVENTED NUMBERS, NOT A MEASUREMENT");
    expect(v.verdict.headline.startsWith("LAYOUT EXAMPLE, NOT A RESULT")).toBe(true);
    expect(v.verdict.tone).not.toBe("held");
  });
});

describe("did the hypothesis hold", () => {
  it("held only when both targets are met with correctness passed", () => {
    const v = view(target(0.6, 0.95));
    expect(v.sourceLabel).toBe("MEASURED ON SYNTHETIC BASES — NOT REAL PLAYERS OR A REAL GAME SERVER");
    expect([v.verdict.headline, v.verdict.tone]).toEqual(["HYPOTHESIS HELD", "held"]);
    expect(v.verdict.checks.map((c) => c.text)).toEqual([
      "Server CPU per request: 60% lower (target at least 50% lower) — met",
      "Database reads per request: 95% lower (target at least 90% lower) — met",
    ]);
  });
  it("the boundary values count as met", () => expect(view(target(0.5, 0.9)).verdict.tone).toBe("held"));
  it.each([[0.49, 0.95], [0.6, 0.89], [-0.2, 0.95]])("cpu %s, db %s is a miss", (cpu, db) => {
    const v = view(target(cpu, db));
    expect([v.verdict.headline, v.verdict.tone]).toEqual(["HYPOTHESIS MISSED", "missed"]);
  });
  it("a rise is called higher", () => expect(view(target(-0.2, 0.95)).verdict.checks[0].text).toContain("20% higher"));
  it("one missed target is a miss even if the other was not measured", () => {
    expect(view(target(0.1, 0.95, (_b, s) => { s.dbReadsPerRequest = null; })).verdict.tone).toBe("missed");
  });
  it.each(["failed", "not-checked"] as const)("correctness %s is never a win", (state) => {
    const v = view(target(0.9, 0.99, (_b, s) => { s.correctness = state; }));
    expect([v.verdict.headline, v.verdict.tone]).toEqual(["NOT DECIDED — CORRECTNESS DID NOT PASS", "undecided"]);
    expect(v.verdict.checks.every((c) => !c.text.includes("%") || c.text.includes("target"))).toBe(true);
    expect(v.verdict.checks.every((c) => !c.text.endsWith("met"))).toBe(true);
  });
  it("an unmeasured target metric is not decided", () => {
    expect(view(target(0.9, 0.99, (_b, s) => { s.cpuMsPerRequest = null; })).verdict.tone).toBe("undecided");
  });
  it("a missing target cell is not decided", () => {
    expect(view(target(0.9, 0.99, (_b, s, run) => { run.cells.splice(run.cells.indexOf(s), 1); })).verdict.tone).toBe("undecided");
  });
  it("a 1-client p95 more than 10% worse blocks a held verdict", () => {
    const v = view(target(0.9, 0.99, (_b, _s, run) => { find(run, "map-shared-read", 500, 1).latencyMs = { median: 10, p95: 23, n: 500 }; }));
    expect(v.verdict.headline).toBe("NOT DECIDED — 1-CLIENT P95 IS MORE THAN 10% WORSE");
  });
});

describe("growth with bases", () => {
  it("has one panel per client count, with rows for each base count in order", () => {
    const v = view(copy());
    expect(v.panels.map((p) => p.clients)).toEqual([1, 10, 50]);
    expect(v.panels[0].rows.map((r) => r.bases)).toEqual([15, 500, 2000, 5000]);
    expect(v.panels[0].rows[0].bars.map((b) => b.series)).toEqual(["map-baseline", "map-shared-read"]);
  });
  it("draws one shared scale across the panels", () => {
    const widths = view(copy()).panels.flatMap((p) => p.rows.flatMap((r) => r.bars.map((b) => b.widthPct ?? 0)));
    expect(widths.filter((w) => w === 100)).toHaveLength(1);
  });
  it("a cell that does not count shows no value and no bar", () => {
    const run = target(0.6, 0.95, (b) => { b.correctness = "failed"; });
    const bar = view(run).panels[2].rows[2].bars[0];
    expect([bar.widthPct, bar.text]).toEqual([null, "does not count: correctness failed"]);
  });
  it("not measured is never zero", () => {
    const run = target(0.6, 0.95, (b) => { b.cpuMsPerRequest = null; });
    const bar = view(run).panels[2].rows[2].bars[0];
    expect([bar.widthPct, bar.text]).toEqual([null, "not measured"]);
  });
  it("latency shows median, p95 and the sample count", () => {
    const bar = view(target(0.6, 0.95), "latencyMs").panels[0].rows[0].bars[0];
    expect(bar.text).toBe("median 10 ms · p95 20 ms · n=500");
  });
});

describe("identifiers", () => {
  it("shows what is needed to reproduce the run, including each fixture hash", () => {
    const labels = view(copy()).identifiers.map((i) => i.label);
    expect(labels).toEqual(["Run", "Schema", "Recorded", "App commit", "Seed", "Machine", "Repetitions per cell", "Fixture 15", "Fixture 500", "Fixture 2000", "Fixture 5000"]);
    expect(view(copy()).identifiers[3].value).toBe("not recorded (tree not clean)");
  });
});

describe("a file that cannot be trusted shows nothing", () => {
  const bad: [string, (r: any) => void][] = [
    ["another schema", (r) => { r.schema = "frontier-bench/2"; }],
    ["a source the contract does not have", (r) => { r.source = "real-game"; }],
    ["negative value", (r) => { r.cells[0].cpuMsPerRequest = -1; }],
    ["text for a number", (r) => { r.cells[0].rssMb = "12"; }],
    ["p95 under the median", (r) => { r.cells[0].latencyMs = { median: 5, p95: 1, n: 10 }; }],
    ["no samples", (r) => { r.cells[0].latencyMs = { median: 5, p95: 6, n: 0 }; }],
    ["a metric left out", (r) => { delete r.cells[0].bodyBytes; }],
    ["duplicate cell", (r) => { r.cells.push(structuredClone(r.cells[0])); }],
    ["no cells", (r) => { r.cells = []; }],
    ["no machine", (r) => { r.machine = null; }],
  ];
  it.each(bad)("%s", (_n, edit) => {
    const run = copy();
    edit(run);
    expect(buildBenchView(run, "cpuMsPerRequest").kind).toBe("invalid");
  });
  it("text that is not JSON is refused", () => {
    expect(buildBenchView(parseBenchText("{oops"), "cpuMsPerRequest").kind).toBe("invalid");
  });
});

describe("the bench code stays inside the lab", () => {
  it("imports nothing from the game HUD, the wallet, the chain or a database", () => {
    const src = path.resolve(__dirname, "..", "..", "..");
    for (const dir of [__dirname, path.join(src, "components", "lab", "continuum", "bench")]) {
      for (const f of readdirSync(dir).filter((n) => /\.(ts|tsx)$/.test(n) && !/\.test\./.test(n))) {
        expect(readFileSync(path.join(dir, f), "utf8"), f).not.toMatch(/components\/game|WalletContext|use-wallet|services\/chain|queryClient|authToken|@shared\/schema|fetch\(/);
      }
    }
  });
});

describe("wording", () => {
  it("says 1 read, not 1 reads", () => {
    const bars = view(target(0.6, 0.95), "dbReadsPerRequest").panels[2].rows[2].bars;
    expect(bars[0].text).toBe("1 read");
    expect(bars[1].text).toBe("0.05 reads");
  });
});
