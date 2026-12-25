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

export const PINNED_ENGINE_SHA = "948971849f6c0887d0b370737b510e94893f962d";

export type Stat = { median: number; p95: number; n: number };
export function stats(values: number[]): Stat | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length / 2;
  return { median: s.length % 2 ? s[Math.floor(mid)] : (s[mid - 1] + s[mid]) / 2, p95: s[Math.ceil(0.95 * s.length) - 1], n: s.length };
}

export type RowClass = "exact" | "representation" | "beyond-representation" | "divergence" | "unsupported" | "engine-failed" | "not-returned" | "rejected";
export interface Row { caseId: string; horizon: string; class: RowClass; why: string | null; paths: string[]; engineComputeMs: number | null; engineTotalMs: number | null }
export interface Comparison { status: "RUN" | "NOT RUN — no engine results"; compared: number; rows: Row[] }

/** Returns the run for a case, or null when there is none. */
export type EngineRuns = (ex: LabExperiment) => Promise<unknown | null>;

/** Runs read from a folder of `lab-<id>.json` files returned by the engine's holder. */
export const runsFromFolder = (dir: string): EngineRuns => async (ex) => {
  try { return JSON.parse(readFileSync(join(dir, `lab-${ex.id}.json`), "utf8")) as unknown; } catch { return null; }
};

/** A residual this small relative to the value is float accumulation, not a different rule. */
const REPRESENTATION = 1e-9;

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

const referenceOf = (d: LabRun["diffs"][number]) => Number((d.reference as { value: string }).value);
const near = (residual: number, reference: number) => Math.abs(residual) <= REPRESENTATION * Math.max(1, Math.abs(reference));
/** "p/q" as a number; anything unreadable is NaN, which is near nothing. */
function fractionValue(v: unknown): number {
  const m = typeof v === "string" ? /^([0-9]+)\/([1-9][0-9]*)$/.exec(v) : null;
  return m ? Number(m[1]) / Number(m[2]) : NaN;
}

export function classify(run: LabRun): RowClass {
  if (run.status === "UNSUPPORTED") return "unsupported";
  if (!run.continuum.state) return "engine-failed";
  if (run.diffs.length === 0) return "exact";
  if (run.diffs.every((d) => d.sameFloat64 === true)) return "representation";
  const small = (d: LabRun["diffs"][number]) =>
    d.sameFloat64 === true
    || (d.kind === "semantic" && d.path === "rewardProgress" && near(fractionValue(d.continuum) - referenceOf(d), referenceOf(d)))
    || (d.kind === "numeric" && d.rawResidual !== null && near(Number(d.rawResidual), referenceOf(d)));
  return run.diffs.every(small) ? "beyond-representation" : "divergence";
}

export async function compareWithEngine(experiments: LabExperiment[], source: EngineRuns | null): Promise<Comparison> {
  const rows: Row[] = [];
  for (const ex of source ? experiments : []) {
    const row: Row = { caseId: ex.id, horizon: ex.horizon, class: "not-returned", why: null, paths: [], engineComputeMs: null, engineTotalMs: null };
    rows.push(row);
    const raw = await source!(ex);
    if (raw === null) continue;
    // The contract's own rule decides whether the file is coherent; nothing from a rejected file is kept.
    const judged = evaluateLabRun(raw);
    const why = !judged.run || judged.verdict === "INVALID" || judged.verdict === "CONTRACT_VIOLATION" ? `contract verdict ${judged.verdict}` : rejection(judged.run, ex);
    if (why) { row.class = "rejected"; row.why = why; continue; }
    const run = judged.run!;
    row.class = classify(run);
    row.paths = run.diffs.length ? run.diffs.map((d) => d.path) : run.unsupported;
    row.engineComputeMs = run.continuum.timing ? Number(run.continuum.timing.computeMs.value) : null;
    row.engineTotalMs = run.continuum.timing ? Number(run.continuum.timing.totalMs.value) : null;
  }
  const compared = rows.filter((r) => ["exact", "representation", "beyond-representation", "divergence"].includes(r.class)).length;
  return { status: rows.some((r) => r.class !== "not-returned") ? "RUN" : "NOT RUN — no engine results", compared, rows };
}
