/**
 * Pure view model for the map-density dashboard. The recorder computes every statistic; this only validates,
 * arranges and compares what it is given. Correctness is decided first: a cell that did not pass shows no number.
 */
import type { BenchCell, BenchRun, BenchSeries, Stat } from "./model";

export type BenchMetric = "latencyMs" | "throughputRps" | "cpuMsPerRequest" | "dbReadsPerRequest" | "rssMb" | "bodyBytes";

export const BENCH_METRICS: Record<BenchMetric, { label: string; unit: string }> = {
  cpuMsPerRequest: { label: "Server CPU per request", unit: "ms" },
  dbReadsPerRequest: { label: "Database reads per request", unit: "reads" },
  latencyMs: { label: "Latency per request", unit: "ms" },
  throughputRps: { label: "Throughput", unit: "requests/s" },
  rssMb: { label: "Server memory", unit: "MB" },
  bodyBytes: { label: "Response size", unit: "bytes" },
};

export const SERIES: readonly BenchSeries[] = ["map-baseline", "map-shared-read"];
export const SERIES_LABEL: Record<BenchSeries, string> = { "map-baseline": "Baseline (as on main)", "map-shared-read": "Shared read" };

const SOURCE_LABEL = {
  "synthetic-fixture": "SYNTHETIC LAYOUT FIXTURE — INVENTED NUMBERS, NOT A MEASUREMENT",
  "benchmark-synthetic-bases": "MEASURED ON SYNTHETIC BASES — NOT REAL PLAYERS OR A REAL GAME SERVER",
} as const;

const TARGET = { bases: 2000, clients: 50, cpu: 0.5, db: 0.9 };
const P95_LIMIT = 1.1;
const EPS = 1e-9;

export interface BenchBar { series: BenchSeries; text: string; widthPct: number | null; p95Pct: number | null }
export interface BenchRow { bases: number; bars: BenchBar[] }
export interface BenchTableRow { key: string; bases: number; clients: number; series: string; correctness: string; counts: boolean; values: string[] }
export interface BenchVerdict { headline: string; tone: "held" | "missed" | "undecided" | "example"; checks: { text: string }[] }

export type BenchView =
  | { kind: "invalid"; problems: string[] }
  | {
      kind: "ok";
      source: BenchRun["source"]; sourceLabel: string;
      identifiers: { label: string; value: string }[];
      verdict: BenchVerdict;
      panels: { clients: number; rows: BenchRow[] }[];
      table: BenchTableRow[];
    };

/** Text of a local file. Unreadable text becomes a value the validator refuses. */
export function parseBenchText(text: string): unknown {
  try { return JSON.parse(text); } catch { return { notJson: true }; }
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isText = (v: unknown): v is string => typeof v === "string" && v.length > 0;
const isAmount = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;
const isCount = (v: unknown) => Number.isInteger(v) && (v as number) > 0;
const isStat = (v: unknown) => isObj(v) && isAmount(v.median) && isAmount(v.p95) && v.p95 >= v.median && isCount(v.n);

function problemsOf(input: unknown): string[] {
  if (!isObj(input)) return ["not an object"];
  const out: string[] = [];
  if (input.schema !== "frontier-bench/1") out.push("schema is not frontier-bench/1");
  if (input.source !== "synthetic-fixture" && input.source !== "benchmark-synthetic-bases") out.push("unknown source");
  if (!isText(input.runId) || !isText(input.recordedAt) || Number.isNaN(Date.parse(input.recordedAt))) out.push("run id or recorded time is missing");
  if (input.appSha !== null && !isText(input.appSha)) out.push("app commit is malformed");
  const m = input.machine;
  if (!isObj(m) || !isText(m.cpu) || !isCount(m.cores) || !isAmount(m.ramGb) || !isText(m.os) || !isText(m.node)) out.push("machine description is missing");
  if (!Number.isFinite(input.seed)) out.push("seed is missing");
  if (!isObj(input.fixtureHashes) || !Object.values(input.fixtureHashes).every(isText)) out.push("fixture hashes are missing");
  if (!Array.isArray(input.cells) || input.cells.length === 0) return [...out, "no cells"];
  const seen = new Set<string>();
  input.cells.forEach((c: unknown, i) => {
    if (!isObj(c)) return void out.push(`cell ${i} is not an object`);
    const nullable = ["throughputRps", "cpuMsPerRequest", "dbReadsPerRequest", "rssMb", "bodyBytes"] as const;
    const ok = SERIES.includes(c.series as BenchSeries) && isCount(c.bases) && isCount(c.clients) && isCount(c.repetitions)
      && ["passed", "failed", "not-checked"].includes(c.correctness as string)
      && (c.latencyMs === null || isStat(c.latencyMs))
      && nullable.every((k) => c[k] === null || isAmount(c[k]));
    if (!ok) out.push(`cell ${i} is malformed`);
    const key = `${c.series}/${c.bases}/${c.clients}`;
    if (seen.has(key)) out.push(`cell ${key} appears twice`);
    seen.add(key);
  });
  return out;
}

const num = (v: number) => (Number.isInteger(v) ? String(v) : String(Number(v.toPrecision(4))));
const uniqueSorted = (v: number[]) => [...new Set(v)].sort((a, b) => a - b);

function valueText(cell: BenchCell, metric: BenchMetric): string {
  if (metric === "latencyMs") {
    const s: Stat | null = cell.latencyMs;
    return s ? `median ${num(s.median)} ms · p95 ${num(s.p95)} ms · n=${s.n}` : "not measured";
  }
  const v = cell[metric];
  return v === null ? "not measured" : `${num(v)} ${metric === "dbReadsPerRequest" && v === 1 ? "read" : BENCH_METRICS[metric].unit}`;
}
const amountOf = (cell: BenchCell, metric: BenchMetric) => (metric === "latencyMs" ? (cell.latencyMs?.median ?? null) : cell[metric]);

/** Percent with one decimal, truncated so a near miss never prints as the target. */
const percent = (fraction: number) => `${Math.floor(Math.abs(fraction) * 1000 + 1e-6) / 10}%`;

function verdictOf(run: BenchRun): BenchVerdict {
  const at = (series: BenchSeries, bases: number, clients: number) => run.cells.find((c) => c.series === series && c.bases === bases && c.clients === clients);
  const base = at("map-baseline", TARGET.bases, TARGET.clients);
  const shared = at("map-shared-read", TARGET.bases, TARGET.clients);
  const comparable = !!base && !!shared && base.correctness === "passed" && shared.correctness === "passed";

  const results: (boolean | null)[] = [];
  const checks = ([["cpuMsPerRequest", TARGET.cpu], ["dbReadsPerRequest", TARGET.db]] as const).map(([metric, goal]) => {
    const head = `${BENCH_METRICS[metric].label}:`;
    const tail = `(target at least ${goal * 100}% lower)`;
    const b = comparable ? base[metric] : null;
    const s = comparable ? shared[metric] : null;
    if (b === null || s === null || b === 0) {
      results.push(null);
      return { text: `${head} not compared ${tail}` };
    }
    const reduction = 1 - s / b;
    const met = reduction >= goal - EPS;
    results.push(met);
    return { text: `${head} ${percent(reduction)} ${reduction >= 0 ? "lower" : "higher"} ${tail} — ${met ? "met" : "not met"}` };
  });

  const slower = run.cells.some((c) => {
    if (c.series !== "map-shared-read" || c.clients !== 1 || !c.latencyMs) return false;
    const b = at("map-baseline", c.bases, 1)?.latencyMs;
    return !!b && c.latencyMs.p95 > b.p95 * P95_LIMIT + EPS;
  });

  let verdict: Omit<BenchVerdict, "checks">;
  if (!base || !shared) verdict = { headline: "NOT DECIDED — THE TARGET CELLS ARE MISSING", tone: "undecided" };
  else if (!comparable) verdict = { headline: "NOT DECIDED — CORRECTNESS DID NOT PASS", tone: "undecided" };
  else if (results.includes(false)) verdict = { headline: "HYPOTHESIS MISSED", tone: "missed" };
  else if (slower) verdict = { headline: "NOT DECIDED — 1-CLIENT P95 IS MORE THAN 10% WORSE", tone: "undecided" };
  else if (results.includes(null)) verdict = { headline: "NOT DECIDED — A TARGET METRIC WAS NOT MEASURED", tone: "undecided" };
  else verdict = { headline: "HYPOTHESIS HELD", tone: "held" };

  if (run.source === "synthetic-fixture") verdict = { headline: `LAYOUT EXAMPLE, NOT A RESULT — ${verdict.headline}`, tone: "example" };
  return { ...verdict, checks };
}

export function buildBenchView(input: unknown, metric: BenchMetric): BenchView {
  const problems = problemsOf(input);
  if (problems.length > 0) return { kind: "invalid", problems };
  const run = input as BenchRun;

  const counts = (c: BenchCell) => c.correctness === "passed";
  const max = Math.max(0, ...run.cells.filter(counts).map((c) => (metric === "latencyMs" ? (c.latencyMs?.p95 ?? 0) : (c[metric] ?? 0))));
  const pct = (v: number | null) => (v === null || max === 0 ? null : (v / max) * 100);
  const why = (c: BenchCell) => (c.correctness === "failed" ? "does not count: correctness failed" : "does not count: correctness not checked");

  const bar = (series: BenchSeries, c: BenchCell | undefined): BenchBar => {
    if (!c) return { series, text: "not run", widthPct: null, p95Pct: null };
    if (!counts(c)) return { series, text: why(c), widthPct: null, p95Pct: null };
    return { series, text: valueText(c, metric), widthPct: pct(amountOf(c, metric)), p95Pct: metric === "latencyMs" ? pct(c.latencyMs?.p95 ?? null) : null };
  };
  const bases = uniqueSorted(run.cells.map((c) => c.bases));
  const panels = uniqueSorted(run.cells.map((c) => c.clients)).map((clients) => ({
    clients,
    rows: bases.map((b) => ({ bases: b, bars: SERIES.map((s) => bar(s, run.cells.find((c) => c.series === s && c.bases === b && c.clients === clients))) })),
  }));

  const metrics = Object.keys(BENCH_METRICS) as BenchMetric[];
  const table = [...run.cells]
    .sort((a, b) => a.bases - b.bases || a.clients - b.clients || SERIES.indexOf(a.series) - SERIES.indexOf(b.series))
    .map((c) => ({
      key: `${c.series}/${c.bases}/${c.clients}`,
      bases: c.bases, clients: c.clients, series: SERIES_LABEL[c.series],
      correctness: c.correctness === "not-checked" ? "not checked" : c.correctness,
      counts: counts(c),
      values: metrics.map((m) => (counts(c) ? valueText(c, m) : "does not count")),
    }));

  const m = run.machine;
  const identifiers = [
    { label: "Run", value: run.runId },
    { label: "Schema", value: run.schema },
    { label: "Recorded", value: run.recordedAt },
    { label: "App commit", value: run.appSha ?? "not recorded (tree not clean)" },
    { label: "Seed", value: String(run.seed) },
    { label: "Machine", value: `${m.cpu}, ${m.cores} ${m.cores === 1 ? "core" : "cores"}, ${m.ramGb} GB, ${m.os}, Node ${m.node}` },
    { label: "Repetitions per cell", value: uniqueSorted(run.cells.map((c) => c.repetitions)).join(", ") },
    ...Object.entries(run.fixtureHashes).sort((a, b) => Number(a[0]) - Number(b[0])).map(([k, v]) => ({ label: `Fixture ${k}`, value: v })),
  ];

  return { kind: "ok", source: run.source, sourceLabel: SOURCE_LABEL[run.source], identifiers, verdict: verdictOf(run), panels, table };
}
