/**
 * Puts timing files side by side. The rule is fixed here, before any engine timing exists:
 * a case counts only if the engine's state, totals and rolls equal the exact queue's; the ratio of a case is engine median
 * compute over baseline median compute; a run's figure is the geometric mean over cases of one event count, with a 95%
 * bootstrap interval over those cases. WIN: every run's interval lies below 0.9. LOSS: every run's lies above 1/0.9.
 * TIE: every run's lies between. Anything else, or fewer than three runs, is INCONCLUSIVE.
 *
 *   tsx script/reconstruct-bench/report.ts <folder of frontier-timing/1 files>
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { differences } from "./exactCheck";
import { rng } from "./workload";

export interface TimedCase { id: string; events: number; horizon: string; parseNs: number[]; prepareNs: number[]; computeNs: number[]; serializeNs: number[]; output?: unknown }
export interface TimingFile { schema: "frontier-timing/1"; system: string; run: number; sha: string; dirty?: boolean; lockedAtStart?: boolean; lockedAtEnd?: boolean; startupMs: number[]; cases: TimedCase[] }

const WIN = 0.9;
export const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const geomean = (xs: number[]) => Math.exp(xs.reduce((a, x) => a + Math.log(x), 0) / xs.length);

function interval(ratios: number[]): [number, number] {
  const next = rng(2026);
  const means = Array.from({ length: 2000 }, () => geomean(ratios.map(() => ratios[Math.floor(next() * ratios.length)]))).sort((a, b) => a - b);
  return [means[49], means[1949]];
}

const answer = (o: unknown) => { const x = o as { state: unknown; totals: unknown; rolls: unknown }; return { state: x.state, totals: x.totals, rolls: x.rolls }; };

export function report(files: TimingFile[]) {
  const of = (system: string, run: number) => files.find((f) => f.system === system && f.run === run);
  const runs = [...new Set(files.filter((f) => f.system === "continuum").map((f) => f.run))].sort((a, b) => a - b);
  const unequal = new Set<string>();
  for (const run of runs) {
    const exact = new Map(of("queue-exact", run)?.cases.map((c) => [c.id, c.output]));
    for (const c of of("continuum", run)!.cases) {
      if (!c.output || !exact.get(c.id) || differences(answer(exact.get(c.id)), answer(c.output)).length) unequal.add(c.id);
    }
  }

  const pairs = [];
  const baselines = [...new Set(files.map((f) => f.system))].filter((s) => s !== "continuum");
  const counts = [...new Set(files.flatMap((f) => f.cases.map((c) => c.events)))].sort((a, b) => a - b);
  for (const baseline of runs.length ? baselines : []) {
    for (const events of counts) {
      let cases = 0;
      const perRun = runs.flatMap((run) => {
        const base = new Map(of(baseline, run)?.cases.map((c) => [c.id, c]));
        const ratios = of("continuum", run)!.cases.filter((c) => c.events === events && !unequal.has(c.id) && base.has(c.id)).map((c) => median(c.computeNs) / median(base.get(c.id)!.computeNs));
        cases = ratios.length;
        return ratios.length ? [{ run, ratio: geomean(ratios), interval: interval(ratios) }] : [];
      });
      const all = (f: (x: (typeof perRun)[number]) => boolean) => perRun.length >= 3 && perRun.every(f);
      const verdict = all((r) => r.interval[1] < WIN) ? "WIN" : all((r) => r.interval[0] > 1 / WIN) ? "LOSS" : all((r) => r.interval[0] >= WIN && r.interval[1] <= 1 / WIN) ? "TIE" : "INCONCLUSIVE";
      if (perRun.length) pairs.push({ baseline, events, cases, verdict, perRun });
    }
  }

  // Least squares of median compute on event count: what a run costs, and what each event adds.
  const fits = files.map((f) => {
    const xs = f.cases.map((c) => c.events), ys = f.cases.map((c) => median(c.computeNs));
    const mx = xs.reduce((a, b) => a + b, 0) / xs.length, my = ys.reduce((a, b) => a + b, 0) / ys.length;
    const sxx = xs.reduce((a, x) => a + (x - mx) ** 2, 0);
    const slope = sxx ? xs.reduce((a, x, i) => a + (x - mx) * (ys[i] - my), 0) / sxx : 0;
    return { system: f.system, run: f.run, fixedNs: Math.round(my - slope * mx), perEventNs: Math.round(slope) };
  });
  return { runs: runs.length, unequal: [...unequal], pairs, fits };
}

if (process.argv[1]?.endsWith("report.ts")) {
  const dir = process.argv[2];
  const files = readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => JSON.parse(readFileSync(join(dir, f), "utf8")) as TimingFile).filter((f) => f.schema === "frontier-timing/1");
  console.log(JSON.stringify(report(files), null, 1));
}
