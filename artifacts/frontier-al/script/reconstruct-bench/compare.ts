/**
 * Frontier's settle() against the external engine. This file never starts or locates the engine: it takes
 * continuum-lab/2 runs from a pluggable source and checks each before it counts.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { evaluateLabRun, float64ExactDecimal, LAB_RESOURCES, type LabRun } from "@shared/continuumLab";
import { settle } from "@shared/territory";
import { engineInput, type LabExperiment } from "../../server/continuumLab/engineAdapter";
import type { TerritoryResource } from "@shared/territory";
import { attribute, type Attribution } from "./attribute";
import { R, fromDecimal, rat, toNumber } from "./exact";
import { PROGRESS_CAP, ROLL_MINUTES, capacity, exactRates, oracle } from "./oracle";

export const PINNED_ENGINE_SHA = "948971849f6c0887d0b370737b510e94893f962d";

export type Stat = { median: number; p95: number; n: number };
export function stats(values: number[]): Stat | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length / 2;
  return { median: s.length % 2 ? s[Math.floor(mid)] : (s[mid - 1] + s[mid]) / 2, p95: s[Math.ceil(0.95 * s.length) - 1], n: s.length };
}

export type RowClass = "exact" | "float-representation" | "rule-divergence" | "unexplained" | "unsupported" | "engine-failed" | "not-returned" | "rejected";
export interface Row { caseId: string; horizon: string; class: RowClass; why: string | null; paths: string[]; attributions: { path: string; attribution: Attribution }[]; engineComputeMs: number | null; engineTotalMs: number | null }
export interface Comparison { status: "RUN" | "NOT RUN — no engine results"; compared: number; rows: Row[] }

/** Returns the run for a case, or null when there is none. */
export type EngineRuns = (ex: LabExperiment) => Promise<unknown | null>;

/** Runs read from a folder of `lab-<id>.json` files returned by the engine's holder. */
export const runsFromFolder = (dir: string): EngineRuns => async (ex) => {
  try { return JSON.parse(readFileSync(join(dir, `lab-${ex.id}.json`), "utf8")) as unknown; } catch { return null; }
};

/** Why a returned run cannot be used for this case, or null. */
function rejection(run: LabRun, ex: LabExperiment): string | null {
  const prepared = engineInput(ex);
  const json = JSON.stringify("input" in prepared ? prepared.input : { id: ex.id, unsupported: prepared.unsupported });
  if (run.fixture.hash !== `sha256:${createHash("sha256").update(json).digest("hex")}`) return "it answers different inputs";
  // The reference side must be what settle() gives here: a returned file cannot bring its own baseline.
  const mine = settle(ex.start, ex.terrain, Number(run.targetMs));
  if (!run.reference.state || LAB_RESOURCES.some((r) => run.reference.state!.stock[r].value !== float64ExactDecimal(mine.stock[r]).value)) return "its reference differs from settle() here";
  if (run.continuum.state && run.continuum.engineSha !== PINNED_ENGINE_SHA) return "not the pinned clean engine";
  return null;
}

const exactText = (v: unknown): R | null => {
  if (typeof v !== "string") return null;
  const f = /^([0-9]+)\/([1-9][0-9]*)$/.exec(v);
  if (f) return rat(BigInt(f[1]), BigInt(f[2]));
  try { return fromDecimal(v); } catch { return null; }
};

/** Every quantity of a returned run, attributed against the exact oracle. */
export function attributeRun(run: LabRun, ex: LabExperiment): { path: string; attribution: Attribution }[] {
  const truth = oracle(ex.start, ex.terrain, Number(run.targetMs));
  const settled = settle(ex.start, ex.terrain, Number(run.targetMs));
  const cap = Number(capacity(truth.buildings).n);
  const slowest = Math.min(...[exactRates(ex.start.buildings, ex.terrain), exactRates(truth.buildings, ex.terrain)].flatMap((r) => [r.iron, r.crystal]).filter((r) => r.n > 0n).map(toNumber));
  // Reward progress divides the room left by a rate, so the cap's rounding is scaled by it.
  const rewardMagnitude = Math.max(toNumber(PROGRESS_CAP), Number.isFinite(slowest) ? cap / slowest / toNumber(ROLL_MINUTES) : 0);
  return run.diffs.map((d) => {
    const resource = d.path.startsWith("stock.") ? (d.path.slice(6) as TerritoryResource) : null;
    if (!resource && d.path !== "rewardProgress") return { path: d.path, attribution: attribute({ candidate: null, reference: 0, oracle: null, magnitude: 1, operations: 0 }) };
    return {
      path: d.path,
      attribution: attribute({
        candidate: exactText(d.continuum && typeof d.continuum === "object" ? d.continuum.value : d.continuum),
        reference: resource ? settled.stock[resource] : (settled.rewardProgress ?? 0),
        oracle: resource ? truth.stock[resource] : truth.rewardProgress,
        magnitude: resource ? cap : rewardMagnitude,
        operations: OPERATIONS_PER_SEGMENT * Math.max(1, truth.segments),
      }),
    };
  });
}
/** settle() takes at most this many rounded operations per interval: the rate product, the elapsed minutes, the add. */
const OPERATIONS_PER_SEGMENT = 16;

/** The worst outcome of a run decides its class. A difference in anything that is not a quantity is a rule difference. */
export function classify(run: LabRun, ex: LabExperiment): { class: RowClass; attributions: { path: string; attribution: Attribution }[] } {
  if (run.status === "UNSUPPORTED") return { class: "unsupported", attributions: [] };
  if (!run.continuum.state) return { class: "engine-failed", attributions: [] };
  if (run.diffs.length === 0) return { class: "exact", attributions: [] };
  if (run.diffs.some((d) => d.path !== "rewardProgress" && !d.path.startsWith("stock."))) return { class: "rule-divergence", attributions: [] };
  const attributions = attributeRun(run, ex);
  const has = (o: Attribution["outcome"]) => attributions.some((a) => a.attribution.outcome === o);
  return { class: has("RULE_DIVERGENCE") ? "rule-divergence" : has("UNEXPLAINED") ? "unexplained" : has("FLOAT_REPRESENTATION") ? "float-representation" : "exact", attributions };
}

export async function compareWithEngine(experiments: LabExperiment[], source: EngineRuns | null): Promise<Comparison> {
  const rows: Row[] = [];
  for (const ex of source ? experiments : []) {
    const row: Row = { caseId: ex.id, horizon: ex.horizon, class: "not-returned", why: null, paths: [], attributions: [], engineComputeMs: null, engineTotalMs: null };
    rows.push(row);
    const raw = await source!(ex);
    if (raw === null) continue;
    // The contract's own rule decides whether the file is coherent; nothing from a rejected file is kept.
    const judged = evaluateLabRun(raw);
    const why = !judged.run || judged.verdict === "INVALID" || judged.verdict === "CONTRACT_VIOLATION" ? `contract verdict ${judged.verdict}` : rejection(judged.run, ex);
    if (why) { row.class = "rejected"; row.why = why; continue; }
    const run = judged.run!;
    Object.assign(row, classify(run, ex));
    row.paths = run.diffs.length ? run.diffs.map((d) => d.path) : run.unsupported;
    row.engineComputeMs = run.continuum.timing ? Number(run.continuum.timing.computeMs.value) : null;
    row.engineTotalMs = run.continuum.timing ? Number(run.continuum.timing.totalMs.value) : null;
  }
  const compared = rows.filter((r) => ["exact", "float-representation", "rule-divergence", "unexplained"].includes(r.class)).length;
  return { status: rows.some((r) => r.class !== "not-returned") ? "RUN" : "NOT RUN — no engine results", compared, rows };
}
