/** Local copy of the frozen frontier-bench/1 result shape (CONTRACT.md). The lead moves it to shared/ at integration. */
export type Stat = { median: number; p95: number; n: number };
export type BenchSeries = "map-baseline" | "map-shared-read";
export type BenchCorrectness = "passed" | "failed" | "not-checked";

export interface BenchCell {
  series: BenchSeries;
  bases: number; clients: number; repetitions: number;
  correctness: BenchCorrectness;
  latencyMs: Stat | null; throughputRps: number | null; cpuMsPerRequest: number | null;
  dbReadsPerRequest: number | null; rssMb: number | null; bodyBytes: number | null;
}

export interface BenchRun {
  schema: "frontier-bench/1"; runId: string; recordedAt: string;
  source: "benchmark-synthetic-bases" | "synthetic-fixture";
  appSha: string | null;
  machine: { cpu: string; cores: number; ramGb: number; os: string; node: string };
  seed: number; fixtureHashes: Record<string, string>;
  cells: BenchCell[];
}
