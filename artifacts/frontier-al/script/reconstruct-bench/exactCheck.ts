/**
 * The engine's exact /2 results against this folder's oracle, as fractions: equal or not, no tolerance. The /2 input the
 * engine was given is rebuilt here from the case alone, so a wrong rate cannot make both sides agree on the wrong question.
 *
 *   tsx script/reconstruct-bench/exactCheck.ts <evidence folder holding runs/<case id>.json>
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { TERRITORY_RESOURCES } from "@shared/territory";
import type { LabExperiment } from "../../server/continuumLab/engineAdapter";
import { cmp, div, eq, meant, rat, toText, type R } from "./exact";
import { PROGRESS_CAP, ROLL_MINUTES, capacity, exactRates, oracle } from "./oracle";

type Json = unknown;
const q = (x: R) => ({ num: String(x.n), den: String(x.d) });
const perResource = <T>(f: (r: (typeof TERRITORY_RESOURCES)[number]) => T) => Object.fromEntries(TERRITORY_RESOURCES.map((r) => [r, f(r)]));

/** The continuum-territory-input/2 that settle()'s rule implies. Built from the case; the engine side is not consulted. */
export function expectedInput(ex: Pick<LabExperiment, "start" | "terrain">, targetMs: number): Record<string, Json> {
  const at = (buildings: LabExperiment["start"]["buildings"]) => {
    const rates = exactRates(buildings, ex.terrain);
    return { rates: perResource((r) => q(div(rates[r], rat(60_000n)))), cap: q(capacity(buildings)) };
  };
  const c = ex.start.construction;
  return {
    schema: "continuum-territory-input/2",
    t0Ms: String(ex.start.accruedAt),
    targetMs: String(targetMs),
    ...at(ex.start.buildings),
    stock: perResource((r) => q(meant(ex.start.stock[r]))),
    buildings: ex.start.buildings,
    construction: c && { type: c.type, level: c.level, startedAtMs: String(c.startedAt), completesAtMs: String(c.completesAt) },
    ...(c && c.completesAt <= targetMs ? { afterConstruction: at({ ...ex.start.buildings, [c.type]: c.level }) } : {}),
    reward: {
      progress: q(meant(ex.start.rewardProgress ?? 0)),
      rollMs: q(rat(ROLL_MINUTES.n * 60_000n, ROLL_MINUTES.d)),
      progressCap: q(PROGRESS_CAP),
    },
  };
}

/** Where two JSON values differ. A {num, den} is one number, and a building left out is level 0. */
export function differences(expected: Json, got: Json, path = ""): string[] {
  const obj = (v: Json): v is Record<string, Json> => typeof v === "object" && v !== null;
  const fraction = (v: Json): v is { num: string; den: string } => obj(v) && "num" in v && "den" in v;
  if (fraction(expected) && fraction(got)) {
    return cmp(rat(BigInt(expected.num), BigInt(expected.den)), rat(BigInt(got.num), BigInt(got.den))) === 0 ? [] : [path];
  }
  if (obj(expected) && obj(got)) {
    const keys = [...new Set([...Object.keys(expected), ...Object.keys(got)])];
    const zero = /(^|\.)buildings$/.test(path) ? 0 : undefined;
    return keys.flatMap((k) => differences(expected[k] ?? zero, got[k] ?? zero, path ? `${path}.${k}` : k));
  }
  return expected === got ? [] : [path];
}

export interface EngineRun {
  id: string; processed: boolean; input: { targetMs: string } & Record<string, Json>;
  fields: { path: string; frontierFloat64: number; engineExact: { num: string; den: string } }[];
}
export interface ExactResult { id: string; inputDiffers: string[]; compared: number; unequal: { path: string; oracle: string; engine: string }[] }

export function checkExact(ex: Pick<LabExperiment, "id" | "start" | "terrain">, run: EngineRun): ExactResult {
  const targetMs = Number(run.input.targetMs);
  const truth = oracle(ex.start, ex.terrain, targetMs);
  const expected: [string, R][] = [...TERRITORY_RESOURCES.map((r) => [`stock.${r}`, truth.stock[r]] as [string, R]), ["rewardProgress", truth.rewardProgress]];
  const unequal = expected.flatMap(([path, value]) => {
    const f = run.fields.find((x) => x.path === path);
    const engine = f && rat(BigInt(f.engineExact.num), BigInt(f.engineExact.den));
    return engine && eq(engine, value) ? [] : [{ path, oracle: toText(value), engine: engine ? toText(engine) : "missing" }];
  });
  return { id: ex.id, inputDiffers: differences(expectedInput(ex, targetMs), run.input), compared: expected.length, unequal };
}

export function checkFolder(cases: Pick<LabExperiment, "id" | "start" | "terrain">[], dir: string) {
  const missing: string[] = [];
  const results: ExactResult[] = [];
  for (const ex of cases) {
    let run: EngineRun;
    try { run = JSON.parse(readFileSync(join(dir, "runs", `${ex.id}.json`), "utf8")) as EngineRun; } catch { missing.push(ex.id); continue; }
    if (run.id !== ex.id || !run.processed) { missing.push(ex.id); continue; }
    results.push(checkExact(ex, run));
  }
  return {
    cases: cases.length, checked: results.length, missing,
    quantities: results.reduce((n, r) => n + r.compared, 0),
    unequal: results.filter((r) => r.unequal.length > 0),
    inputDiffers: results.filter((r) => r.inputDiffers.length > 0),
  };
}

if (process.argv[1]?.endsWith("exactCheck.ts")) {
  const { RECONSTRUCT_EXPERIMENTS, NEAR_EMPTY_CASES } = await import("./experiments");
  console.log(JSON.stringify(checkFolder(process.argv[3] === "near-empty" ? NEAR_EMPTY_CASES : RECONSTRUCT_EXPERIMENTS, process.argv[2]), null, 1).slice(0, 4000));
}
