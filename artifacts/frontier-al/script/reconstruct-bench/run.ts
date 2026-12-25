/**
 * Bounded local runner (frontier-reconstruct/1). Reads no database and changes nothing.
 *
 *   node node_modules/tsx/dist/cli.mjs script/reconstruct-bench/run.ts <output folder outside the repo> [--sizes 100,1000] [--seed 1] [--repeat 20] [--engine-results <folder>]
 *
 * The engine is not started here. Its results are read from --engine-results (see experiments.ts); without them it is NOT RUN.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { cpus, homedir, totalmem, release, platform } from "node:os";
import { join, relative, resolve, isAbsolute } from "node:path";
import { performance } from "node:perf_hooks";
import { settle } from "@shared/territory";
import { compareWithEngine, runsFromFolder, stats, PINNED_ENGINE_SHA } from "./compare";
import { declaredEngineSupport } from "./engineLimits";
import { RECONSTRUCT_EXPERIMENTS } from "./experiments";
import { compareRuns, reconstruct, replay } from "./frontier";
import { DENSITIES, EVENT_RATE, HORIZONS, MAX_EVENTS_PER_CASE, generateWorkload, profileOf, type Horizon, type Workload } from "./workload";

const args = process.argv.slice(2);
const option = (name: string, fallback: string) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : fallback; };
const out = args[0] && !args[0].startsWith("--") ? resolve(args[0]) : null;
if (!out) throw new Error("Give an output folder outside the repository.");
const git = (...a: string[]) => execFileSync("git", a, { encoding: "utf8" }).trim();
const inside = relative(resolve(git("rev-parse", "--show-toplevel")), out);
if (!inside.startsWith("..") && !isAbsolute(inside)) throw new Error("The output folder must be outside the repository.");
mkdirSync(out, { recursive: true });
if (readdirSync(out).length > 0) throw new Error("The output folder is not empty: recordings are never overwritten.");

const sizes = option("--sizes", "100,1000,5000").split(",").map(Number);
const seed = Number(option("--seed", "1"));
const repeat = Number(option("--repeat", "20"));
const engineResults = option("--engine-results", "");
/** Cells expected to need more events than this are skipped, and say so. */
const MAX_EVENTS_PER_CELL = 1_500_000;
/** Event processing is timed on a leading sample of at most this many events. */
const TIMED_EVENTS = 100_000;
if (![...sizes, seed, repeat].every((n) => Number.isInteger(n) && n > 0) || Math.max(...sizes) > 20_000 || repeat > 100) {
  throw new Error("Out of bounds: sizes up to 20000, repeat up to 100.");
}

/** Per-territory microseconds: each sample is one timed pass over the whole fleet divided by its size. */
function timed(w: Workload, work: (w: Workload) => void) {
  work(w); // warm-up, not recorded
  const samples: number[] = [];
  const cpu = process.cpuUsage();
  for (let i = 0; i < repeat; i++) { const t = performance.now(); work(w); samples.push(((performance.now() - t) * 1000) / w.count); }
  const used = process.cpuUsage(cpu);
  // Windows counts process CPU in ticks of about 16 ms: below ten ticks the figure is noise, so it is not measured.
  const cpuUs = used.user + used.system;
  return { wallUsPerTerritory: stats(samples), cpuUsPerTerritory: cpuUs >= 160_000 ? cpuUs / (repeat * w.count) : null };
}

let sink = 0;
/** The repository verify run is the usual competing load; a recording made beside one is marked. */
const LOCK = join(homedir(), ".frontier", "verify.lock");
let lockSeen = existsSync(LOCK);
const cells = [];
for (const density of DENSITIES) {
  for (const horizon of Object.keys(HORIZONS) as Horizon[]) {
    for (const count of sizes) {
      lockSeen ||= existsSync(LOCK);
      const hours = HORIZONS[horizon] / 3_600_000;
      const expected = count * EVENT_RATE[density].reduce((n, c) => n + c.share * Math.min(MAX_EVENTS_PER_CASE, c.perHour * hours), 0);
      if (expected > MAX_EVENTS_PER_CELL) {
        cells.push({ density, horizon, territories: count, skipped: `about ${Math.round(expected)} events exceed the bound of ${MAX_EVENTS_PER_CELL}` });
        console.log(`${density.padEnd(6)} ${horizon.padEnd(3)} n=${count}  SKIPPED (event bound)`);
        continue;
      }
      const t = performance.now();
      const w = generateWorkload({ seed, density, horizon, count });
      const initMs = performance.now() - t;
      // Reconstruction is what a read costs: one settle() from the stored row. The stored row is the one after the last event.
      const stored: Workload = { ...w, cases: w.cases.map((c) => (c.events.length === 0 ? c : { ...c, start: replay({ ...c, targetMs: c.events[c.events.length - 1].atMs }).state })) };
      const reconstruction = timed(stored, (x) => { for (const c of x.cases) sink += reconstruct(c).accruedAt; });
      let budget = TIMED_EVENTS;
      const sample = w.cases.filter((c) => (budget -= c.events.length) >= 0);
      const eventProcessing = timed({ ...w, cases: sample, count: sample.length }, (x) => { for (const c of x.cases) sink += replay(c).settleCalls; });
      // Frontier against itself: a restart from the serialised row mid-way, and hourly settlements against one.
      // Redelivery exercises this harness applying an event id once, not a protection in the game.
      const check = { restartExact: 0, harnessRedeliveryExact: 0, checked: Math.min(count, 100), drift: { exact: 0, representation: 0, divergence: 0 } };
      let replayDepthTotal = 0, replayDepthMax = 0, rejected = 0;
      for (const c of w.cases) { replayDepthTotal += c.events.length; replayDepthMax = Math.max(replayDepthMax, c.events.length); }
      for (const c of w.cases.slice(0, check.checked)) {
        const a = replay(c);
        rejected += a.rejected;
        if (compareRuns(a, replay(c, { restartAfter: Math.floor(c.events.length / 2) })).class === "exact") check.restartExact++;
        if (compareRuns(a, replay({ ...c, events: c.events.flatMap((e) => [e, e]) })).class === "exact") check.harnessRedeliveryExact++;
        // Drift: the same quiet window settled hourly against settled once.
        const quiet = { ...c, events: [] };
        let step = c.start;
        for (let at = c.t0Ms; at < c.targetMs; at += 3_600_000) step = settle(step, c.terrain, at);
        step = settle(step, c.terrain, c.targetMs);
        const once = replay(quiet);
        check.drift[compareRuns(once, { ...once, state: step }).class]++;
      }
      const eligible = w.cases.filter((c) => declaredEngineSupport(c).supported).length;
      cells.push({
        density, horizon, territories: count, profile: profileOf(w), initMs,
        reconstruction, eventProcessing, eventProcessingSample: sample.length, persistenceMs: null, dbOps: null,
        replayDepth: { mean: replayDepthTotal / count, max: replayDepthMax },
        wakesPerTerritoryHour: hours > 0 ? replayDepthTotal / count / hours : null,
        heapUsedMb: Math.round(process.memoryUsage().heapUsed / 1e6),
        correctness: { ...check, rejectedEvents: rejected },
        engineEligible: eligible,
      });
      console.log(`${density.padEnd(6)} ${horizon.padEnd(3)} n=${count}  read ${reconstruction.wallUsPerTerritory!.median.toFixed(2)} us  events ${eventProcessing.wallUsPerTerritory!.median.toFixed(2)} us  engine-eligible ${eligible}`);
    }
  }
}

// Correctness comparison on supported cases, from results the holder of the engine returns.
const engine = await compareWithEngine(RECONSTRUCT_EXPERIMENTS, engineResults ? runsFromFolder(resolve(engineResults)) : null);
console.log(`engine: ${engine.status}, compared ${engine.compared} of ${RECONSTRUCT_EXPERIMENTS.length}`);

const clean = git("status", "--porcelain").length === 0;
writeFileSync(join(out, "recording.json"), JSON.stringify({
  schema: "frontier-reconstruct/1", source: "synthetic-territories", recordedAt: new Date().toISOString(),
  appSha: clean ? git("rev-parse", "HEAD") : null, pinnedEngineSha: PINNED_ENGINE_SHA, seed, repeat,
  machine: { cpu: cpus()[0].model, cores: cpus().length, ramGb: Math.round(totalmem() / 1e9), os: `${platform()} ${release()}`, node: process.version },
  competingVerifyRun: lockSeen || existsSync(LOCK),
  cells, engine,
}, null, 1));
console.log(`recorded ${cells.length} cells${sink === -1 ? " " : ""}`);
