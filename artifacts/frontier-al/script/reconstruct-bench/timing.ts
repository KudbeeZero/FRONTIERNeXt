/**
 * Frontier's side of the timing comparison: the game's functions and the two event queues over TIMING_CASES, plus the
 * scheduler fixture against a plain loop. One process is one run; start it several times. No database, no engine.
 *
 *   tsx script/reconstruct-bench/timing.ts <folder outside the repo> <run number>
 */
import { execSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { cpus, homedir } from "node:os";
import { join } from "node:path";
import { emptyStock, settle, terrainOf, type BaseState } from "@shared/territory";
import { compileExact, compileFloat, runExact, runFloat } from "./queue";
import type { TimedCase, TimingFile } from "./report";
import { createScheduler } from "./scheduler";
import { TIMING_CASES } from "./timingCases";
import { frontier } from "./timelineRef";

const SAMPLES = 11;
const BATCH_NS = 2_000_000;
let sink = 0;

/** Nanoseconds per call: batches long enough for the clock, after a warm-up of the same size. */
function measure(f: () => unknown): number[] {
  const batch = (n: number) => { const t = process.hrtime.bigint(); for (let i = 0; i < n; i++) if (f() === sink) sink++; return Number(process.hrtime.bigint() - t); };
  let n = 1;
  while (batch(n) < BATCH_NS && n < 1 << 22) n *= 2;
  return Array.from({ length: SAMPLES }, () => Math.round((batch(n) / n) * 10) / 10);
}

const [dir, runText] = process.argv.slice(2);
const run = Number(runText);
if (!dir || !Number.isInteger(run)) throw new Error("usage: timing.ts <folder outside the repo> <run number>");
mkdirSync(dir, { recursive: true });
const sha = execSync("git rev-parse HEAD").toString().trim();
const dirty = execSync("git status --porcelain").toString().trim().length > 0;
const locked = () => existsSync(join(homedir(), ".frontier", "verify.lock"));
const lockedAtStart = locked();
const startupMs = [Math.round(process.uptime() * 1000)];

const systems = {
  "frontier-production": { wire: (c: (typeof TIMING_CASES)[number]) => JSON.stringify(c.script), prepare: (x: any) => x, compute: (x: any) => frontier(x) },
  "queue-float": { wire: (c: (typeof TIMING_CASES)[number]) => JSON.stringify(c.input), prepare: compileFloat, compute: runFloat },
  "queue-exact": { wire: (c: (typeof TIMING_CASES)[number]) => JSON.stringify(c.input), prepare: compileExact, compute: runExact },
} as Record<string, { wire: (c: (typeof TIMING_CASES)[number]) => string; prepare: (x: any) => any; compute: (x: any) => any }>;
const names = Object.keys(systems);
const timed: Record<string, TimedCase[]> = Object.fromEntries(names.map((n) => [n, []]));

TIMING_CASES.forEach((c, i) => {
  // Rotate who goes first, so drift in the machine does not always fall on the same system.
  for (let k = 0; k < names.length; k++) {
    const name = names[(k + i + run) % names.length];
    const s = systems[name];
    const text = s.wire(c);
    const parsed = JSON.parse(text);
    const prepared = s.prepare(parsed);
    const output = s.compute(prepared);
    timed[name].push({
      id: c.id, events: c.wanted, horizon: c.horizon,
      parseNs: measure(() => JSON.parse(text)), prepareNs: measure(() => s.prepare(parsed)),
      computeNs: measure(() => s.compute(prepared)), serializeNs: measure(() => JSON.stringify(output)),
      ...(name === "queue-exact" ? { output } : {}),
    });
  }
});

for (const name of names) {
  const file: TimingFile = { schema: "frontier-timing/1", system: name, run, sha, dirty, lockedAtStart, lockedAtEnd: locked(), startupMs, cases: timed[name] };
  writeFileSync(join(dir, `${name}-run${run}.json`), JSON.stringify(file), { flag: "wx" });
}

/** Sparse, then dense, then sparse: events arrive one by one and the scheduler is woken after each batch. */
function schedulerRun() {
  const terrain = terrainOf("plains", 80);
  const start: BaseState = { buildings: { headquarters: 3, mine: 1 }, construction: null, stock: emptyStock(), accruedAt: 0, rewardProgress: 0 };
  type E = { id: string; atMs: number };
  const apply = (s: BaseState, e: E) => settle(s, terrain, e.atMs);
  let at = 0;
  const phase = (name: string, count: number, gap: number, perWake: number) => ({ name, perWake, events: Array.from({ length: count }, (_, i) => ({ id: `${name}-${i}`, atMs: (at += gap) })) });
  const phases = [phase("sparse-before", 300, 600_000, 1), phase("dense", 2000, 50, 20), phase("sparse-after", 300, 600_000, 1)];
  const config = { maxEventsPerWake: 1000, checkpointEvery: 20, maxCheckpoints: 20, windowMs: 60_000, enterHot: 20, exitHot: 2, minDwellMs: 1_000, hotIntervalMs: 1_000 };
  return Array.from({ length: SAMPLES + 1 }, () => {
    const scheduler = createScheduler<BaseState, E>({ state: start, atMs: 0, apply, rank: () => 0, config });
    let plain = start;
    return phases.map((p) => {
      let t = process.hrtime.bigint();
      let applied = 0;
      p.events.forEach((e, i) => { scheduler.offer(e); if ((i + 1) % p.perWake === 0) applied += scheduler.wake(e.atMs).applied; });
      const schedulerNs = Number(process.hrtime.bigint() - t) / p.events.length;
      t = process.hrtime.bigint();
      for (const e of p.events) plain = apply(plain, e);
      const plainNs = Number(process.hrtime.bigint() - t) / p.events.length;
      if (applied !== p.events.length) throw new Error(`${p.name}: ${applied} applied of ${p.events.length}`);
      return { phase: p.name, events: p.events.length, applied, schedulerNs: Math.round(schedulerNs), plainNs: Math.round(plainNs) };
    });
  }).slice(1);
}

writeFileSync(join(dir, `scheduler-run${run}.json`), JSON.stringify({
  schema: "frontier-scheduler-timing/1", run, sha, dirty, lockedAtStart, lockedAtEnd: locked(), cpu: cpus()[0].model, node: process.version, samples: schedulerRun(),
}), { flag: "wx" });
console.log(`run ${run}: ${TIMING_CASES.length} cases, ${names.length} systems, dirty=${dirty}, sink=${sink > 0}`);
