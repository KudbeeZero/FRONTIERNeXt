/** SYNTHETIC LAYOUT FIXTURE. Every number here is invented to exercise the page. None of it was measured. */
import type { BenchCell, BenchRun, BenchSeries } from "./model";

const BASES = [15, 500, 2000, 5000];
const CLIENTS = [1, 10, 50];

function cell(series: BenchSeries, bases: number, clients: number): BenchCell {
  const shared = series === "map-shared-read";
  const baseCpu = bases * 0.008 * (1 + clients / 1000);
  const cpu = shared && clients > 1 ? baseCpu * 0.65 : baseCpu;
  const median = Math.round((2 + cpu * (shared ? 1.2 : 1.5)) * 10) / 10;
  const failed = shared && bases === 5000 && clients === 10;
  return {
    series, bases, clients, repetitions: 5,
    correctness: failed ? "failed" : "passed",
    latencyMs: { median, p95: Math.round(median * 18) / 10, n: 500 },
    throughputRps: Math.round(1000 / median) * Math.min(clients, 4),
    cpuMsPerRequest: Math.round(cpu * 100) / 100,
    dbReadsPerRequest: shared && clients > 1 ? 1 / clients : 1,
    rssMb: bases === 15 ? null : Math.round(120 + bases / 50),
    bodyBytes: 400 + bases * 120,
  };
}

export const SYNTHETIC_BENCH: BenchRun = {
  schema: "frontier-bench/1",
  runId: "synthetic-layout-example",
  recordedAt: "2000-01-01T00:00:00.000Z",
  source: "synthetic-fixture",
  appSha: null,
  machine: { cpu: "invented", cores: 1, ramGb: 1, os: "invented", node: "invented" },
  seed: 1,
  fixtureHashes: Object.fromEntries(BASES.map((b) => [String(b), "invented"])),
  cells: BASES.flatMap((b) => CLIENTS.flatMap((c) => (["map-baseline", "map-shared-read"] as const).map((s) => cell(s, b, c)))),
};
