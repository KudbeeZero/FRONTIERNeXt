/**
 * Continuum Lab engine adapter (`continuum-lab/2`). Owner: Claude 1.
 *
 * Numeric representation (continuum-lab/2): the reference side reports each float64 quantity as the EXACT value of
 * its double (`float64ExactDecimal`), so the residual against the engine's exact value is never rounded away.
 * Engine INPUTS are the shortest round-trip decimal of each float input (the decimal that identifies the double,
 * e.g. rate 6.272), refused when that decimal is not exact in micro-units; the input choice is stated, not hidden.
 *
 * Runs one synthetic base two ways and reconciles the results exactly:
 *   reference  Frontier's own pure `settle()` from shared/territory.ts (float64), in this process;
 *   continuum  the external engine, run as a separate process from CONTINUUM_ENGINE_DIR (its source stays outside this
 *              repository), fed explicit timestamped inputs in integer micro-units.
 * The two sides never share a transition: this file derives the engine's inputs (rates, cap, stock) from the base, and
 * the engine does its own production and cap arithmetic.
 *
 * No value is approximated on the way: a float that does not convert exactly to micro-units makes the run UNSUPPORTED,
 * and quantities are compared as decimal strings with exact residuals. Nothing here reads or writes game state.
 */
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import {
  capacityOf,
  ratesPerMinute,
  settle,
  BUILDING_TYPES,
  TERRITORY_RESOURCES,
  type BaseState,
  type Terrain,
} from "@shared/territory";
import { REWARD_PROGRESS_CAP, REWARD_ROLL_MINUTES } from "@shared/baseRewards";
import {
  CONTINUUM_LAB_SCHEMA,
  float64ExactDecimal,
  LAB_BUILDINGS,
  LAB_HORIZON_MS,
  LAB_RESOURCES,
  isLabDecimal,
  labDecimalSub,
  type LabDecimal,
  type LabDiff,
  type LabHorizon,
  type LabRun,
  type LabRunStatus,
  type LabSide,
  type LabState,
} from "@shared/continuumLab";

/** Default entry file inside CONTINUUM_ENGINE_DIR; CONTINUUM_ENGINE_ENTRY overrides it (the engine's layout is its own). */
export const ENGINE_ENTRY = "run-lab.mjs";
export const ENGINE_TIMEOUT_MS = 5000;

export interface LabExperiment {
  id: string;
  title: string;
  horizon: LabHorizon;
  t0Ms: number;
  terrain: Terrain;
  start: BaseState;
}

/** The engine's reply (`continuum-territory-output/1`); only these fields are read. */
export interface EngineOutput {
  schema: "continuum-territory-output/1";
  engineMode?: string;
  engineSha?: string;
  engineTreeClean?: boolean;
  runtimeUnmodified?: boolean;
  computeMs?: string;
  processed: boolean;
  failed?: boolean;
  reason?: string;
  unsupported: string[];
  state?: { stockMicro: Record<string, string>; buildings: Record<string, number>; construction: unknown; accruedAtMs: string; rewardProgress?: string; rewardProgressFraction?: string };
}

// ── Exact conversions ─────────────────────────────────────────────────────────

/** Plain account of a MISMATCH: how many differences are float64 representation only, how many go beyond it. Never waives one. */
export function mismatchReason(diffs: LabDiff[]): string {
  const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);
  const numeric = diffs.filter((d) => d.kind === "numeric");
  const same = numeric.filter((d) => d.sameFloat64 === true).map((d) => d.path);
  const beyond = numeric.filter((d) => d.sameFloat64 !== true).map((d) => d.path);
  const semantic = diffs.filter((d) => d.kind === "semantic").map((d) => d.path);
  const parts: string[] = [];
  if (numeric.length) {
    parts.push(`${numeric.length} numeric ${plural(numeric.length, "difference", "differences")}, exact and unrounded.`);
    if (same.length) parts.push(`${same.length} (${same.join(", ")}) ${plural(same.length, "rounds", "round")} to the very float64 Frontier holds: float64 representation of the same number, still not a match.`);
    if (beyond.length) parts.push(`${beyond.length} (${beyond.join(", ")}) ${plural(beyond.length, "differs", "differ")} beyond float64 representation.`);
  }
  if (semantic.length) parts.push(`${semantic.length} semantic ${plural(semantic.length, "difference", "differences")} (${semantic.join(", ")}).`);
  return parts.join(" ");
}

/**
 * Diagnostic only, never a verdict: the float64 nearest to an exact fraction against the float64 Frontier holds.
 * IEEE division of two integers below 2^53 is correctly rounded, so the note is exact; larger terms get no note.
 */
function nearestFloat64Note(fraction: string, reference: string): string {
  const [n, d] = fraction.split("/").map((x) => BigInt(x));
  const limit = 2n ** 53n;
  if (n >= limit || d >= limit) return "";
  const nearest = Number(n) / Number(d);
  return nearest === Number(reference)
    ? ` Its nearest float64 is ${nearest}, the very float64 Frontier holds: representation only, still not a match.`
    : ` Its nearest float64 is ${nearest}; Frontier holds a different float64.`;
}

/** A float64 as its shortest round-trip decimal (the value JavaScript itself prints). Refuses exponents. */
export function floatToDecimal(x: number): LabDecimal {
  if (!Number.isFinite(x)) throw new Error(`not finite: ${x}`);
  const s = (Object.is(x, -0) ? 0 : x).toString();
  if (/e/i.test(s)) throw new Error(`out of plain decimal range: ${s}`);
  return { value: s, scale: s.includes(".") ? s.split(".")[1].length : 0 };
}

/** Integer micro-units as a decimal with scale 6. */
export function microToDecimal(micro: string): LabDecimal {
  const neg = micro.startsWith("-");
  const digits = (neg ? micro.slice(1) : micro).padStart(7, "0");
  const value = `${digits.slice(0, -6)}.${digits.slice(-6)}`;
  return { value: neg && /[1-9]/.test(digits) ? `-${value}` : value, scale: 6 };
}

/** `x * factor` in integer micro-units, exactly, or null when x has more precision than that. */
export function exactMicro(x: number, factor: bigint): string | null {
  const d = floatToDecimal(x);
  if (d.value.startsWith("-")) return null;
  const [int, frac = ""] = d.value.split(".");
  const scaled = BigInt(int + frac) * factor * 1_000_000n;
  const div = 10n ** BigInt(frac.length);
  return scaled % div === 0n ? (scaled / div).toString() : null;
}

const isZero = (v: string) => /^-?0(\.0+)?$/.test(v);

/** A decimal string reported by the engine, kept exactly; refuses anything that is not a canonical decimal. */
export function decimalString(v: string): LabDecimal {
  const d = { value: v, scale: v.includes(".") ? v.split(".")[1].length : 0 };
  if (!isLabDecimal(d)) throw new Error(`not a canonical decimal: ${v}`);
  return d;
}

// ── Inputs and the two sides ──────────────────────────────────────────────────

export function engineInput(ex: LabExperiment): { input: Record<string, unknown> } | { unsupported: string } {
  const rates = ratesPerMinute(ex.start.buildings, ex.terrain);
  const ratesMicroPerDay: Record<string, string> = {};
  const stockMicro: Record<string, string> = {};
  for (const r of TERRITORY_RESOURCES) {
    const perDay = exactMicro(rates[r], 1440n);
    if (perDay === null) return { unsupported: `rate of ${r} (${rates[r]}/min) is not exact in micro-units per day` };
    ratesMicroPerDay[r] = perDay;
    const s = exactMicro(ex.start.stock[r], 1n);
    if (s === null) return { unsupported: `stock of ${r} (${ex.start.stock[r]}) is not exact in micro-units` };
    stockMicro[r] = s;
  }
  const capMicro = exactMicro(capacityOf(ex.start.buildings), 1n);
  if (capMicro === null) return { unsupported: "capacity is not exact in micro-units" };
  const c = ex.start.construction;
  const targetMs = ex.t0Ms + LAB_HORIZON_MS[ex.horizon];
  // A construction completing inside the window changes the rates (and possibly power and cap) at its boundary.
  // The engine applies the level itself; it receives the post-construction rates and cap as data, derived here from
  // the same buildings Frontier will hold after the boundary.
  let afterConstruction: { ratesMicroPerDay: Record<string, string>; capMicro: string } | undefined;
  if (c && c.completesAt <= targetMs) {
    const after = { ...ex.start.buildings, [c.type]: c.level };
    const afterRates = ratesPerMinute(after, ex.terrain);
    const afterMicro: Record<string, string> = {};
    for (const r of TERRITORY_RESOURCES) {
      const perDay = exactMicro(afterRates[r], 1440n);
      if (perDay === null) return { unsupported: `post-construction rate of ${r} (${afterRates[r]}/min) is not exact in micro-units per day` };
      afterMicro[r] = perDay;
    }
    const afterCap = exactMicro(capacityOf(after), 1n);
    if (afterCap === null) return { unsupported: "post-construction capacity is not exact in micro-units" };
    afterConstruction = { ratesMicroPerDay: afterMicro, capMicro: afterCap };
  }
  return {
    input: {
      schema: "continuum-territory-input/1",
      t0Ms: String(ex.t0Ms),
      targetMs: String(targetMs),
      ratesMicroPerDay,
      capMicro,
      stockMicro,
      buildings: Object.fromEntries(BUILDING_TYPES.map((b) => [b, ex.start.buildings[b] ?? 0])),
      construction: c ? { type: c.type, level: c.level, startedAtMs: String(c.startedAt), completesAtMs: String(c.completesAt) } : null,
      ...(afterConstruction ? { afterConstruction } : {}),
      // Reward progress: the stored progress and Frontier's two reward constants, passed as data (the engine
      // implements the rule itself; nothing of Frontier's transition is shared).
      reward: {
        progress: floatToDecimal(ex.start.rewardProgress ?? 0).value,
        rollMinutes: floatToDecimal(REWARD_ROLL_MINUTES).value,
        progressCap: floatToDecimal(REWARD_PROGRESS_CAP).value,
      },
    },
  };
}

function referenceState(s: BaseState): LabState {
  const c = s.construction;
  return {
    atMs: String(s.accruedAt),
    stock: Object.fromEntries(LAB_RESOURCES.map((r) => [r, float64ExactDecimal(s.stock[r])])) as LabState["stock"],
    buildings: Object.fromEntries(LAB_BUILDINGS.map((b) => [b, s.buildings[b] ?? 0])) as LabState["buildings"],
    construction: c ? { type: c.type, level: c.level, startedAtMs: String(c.startedAt), completesAtMs: String(c.completesAt) } : null,
    accruedAtMs: String(s.accruedAt),
    rewardProgress: float64ExactDecimal(s.rewardProgress ?? 0),
  };
}

/** Runs the engine as a separate process. Never throws: unavailable, failure and timeout come back as values. */
export async function runEngine(
  engineDir: string | undefined,
  engineEntry: string,
  input: Record<string, unknown>,
  timeoutMs = ENGINE_TIMEOUT_MS,
): Promise<{ kind: "ok"; output: EngineOutput; totalMs: number } | { kind: "unavailable" | "failed" | "timeout"; reason: string }> {
  if (!engineDir) return { kind: "unavailable", reason: "No external engine is configured (CONTINUUM_ENGINE_DIR is unset)." };
  const started = performance.now();
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [join(engineDir, engineEntry)], { cwd: engineDir, stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    let settled = false;
    const done = (v: Parameters<typeof resolve>[0]) => { if (!settled) { settled = true; clearTimeout(timer); resolve(v); } };
    const timer = setTimeout(() => { child.kill(); done({ kind: "timeout", reason: `The engine exceeded the ${timeoutMs} ms budget.` }); }, timeoutMs);
    child.stdout.on("data", (b) => { out += b; });
    child.on("error", (e) => done({ kind: "unavailable", reason: `The engine could not be started: ${e.message}` }));
    child.on("close", (code) => {
      if (code !== 0) return done({ kind: "failed", reason: `The engine exited with code ${code}.` });
      try {
        const output = JSON.parse(out) as EngineOutput;
        if (output.schema !== "continuum-territory-output/1") return done({ kind: "failed", reason: "The engine answered with an unknown schema." });
        done({ kind: "ok", output, totalMs: performance.now() - started });
      } catch {
        done({ kind: "failed", reason: "The engine's answer was not JSON." });
      }
    });
    child.stdin.end(JSON.stringify(input));
  });
}

// ── Reconciliation ────────────────────────────────────────────────────────────

const ms = (x: number) => floatToDecimal(x);

export async function runExperiment(
  ex: LabExperiment,
  opts: { engineDir?: string; engineEntry?: string; appSha: string | null; timeoutMs?: number },
): Promise<LabRun> {
  const targetMs = ex.t0Ms + LAB_HORIZON_MS[ex.horizon];
  const t = performance.now();
  const refState = referenceState(settle(ex.start, ex.terrain, targetMs));
  const refMs = performance.now() - t;
  const reference: LabSide = {
    engine: "frontier-settle", provenance: "real-engine", available: true, unavailableReason: null,
    appSha: opts.appSha, engineSha: null, engineMode: "settle", originalRepresentation: "float64",
    state: refState, timing: { computeMs: ms(Number(refMs.toFixed(3))), adapterMs: null, totalMs: ms(Number(refMs.toFixed(3))) },
  };

  const prepared = engineInput(ex);
  const inputJson = JSON.stringify("input" in prepared ? prepared.input : { id: ex.id, unsupported: prepared.unsupported });
  const hash = `sha256:${createHash("sha256").update(inputJson).digest("hex")}`;
  const off = (reason: string): LabSide => ({
    engine: "continuum", provenance: "real-engine", available: false, unavailableReason: reason, appSha: opts.appSha,
    engineSha: null, engineMode: null, originalRepresentation: null, state: null, timing: null,
  });
  const run = (status: LabRunStatus, continuum: LabSide, diffs: LabDiff[], unsupported: string[], reason: string | null, engineSha: string | null): LabRun => {
    const differing = diffs.filter((d) => d.kind !== "unsupported").length;
    const unsup = diffs.filter((d) => d.kind === "unsupported").length;
    const compared = continuum.state ? LAB_RESOURCES.length + LAB_BUILDINGS.length + 3 : 0;
    return {
      schema: CONTINUUM_LAB_SCHEMA,
      runId: `lab-${ex.id}`,
      status, reason,
      fixture: { id: ex.id, label: `EXPERIMENT — ${ex.title}`, hash, kind: "experiment", synthetic: true },
      horizon: ex.horizon, t0Ms: String(ex.t0Ms), targetMs: String(targetMs),
      reference, continuum,
      parity: { compared, exact: compared - differing - unsup, differing, unsupported: unsup },
      diffs, unsupported,
      evidenceRef: `run-${hash.slice(7, 23)}-${(engineSha ?? "noengine").slice(0, 12)}`,
    };
  };

  if (!("input" in prepared)) return run("UNSUPPORTED", off(prepared.unsupported), [], ["input-mapping"], null, null);
  const engine = await runEngine(opts.engineDir, opts.engineEntry ?? ENGINE_ENTRY, prepared.input, opts.timeoutMs);
  if (engine.kind === "unavailable") return run("UNAVAILABLE", off(engine.reason), [], [], null, null);
  if (engine.kind === "timeout") return run("TIMEOUT", off(engine.reason), [], [], engine.reason, null);
  if (engine.kind !== "ok") return run("FAILED", off(engine.reason), [], [], engine.reason, null);

  const o = engine.output;
  // The engine commit counts only when its tree is clean and its runtime is the pinned, unmodified one.
  const engineSha = o.engineSha && /^[0-9a-f]{40}$/.test(o.engineSha) && o.engineTreeClean && o.runtimeUnmodified ? o.engineSha : null;
  if (o.failed) return run("FAILED", off(o.reason ?? "The engine reported a failure."), [], [], o.reason ?? "The engine reported a failure.", engineSha);
  if (!o.processed || !o.state) {
    return run("UNSUPPORTED", off(o.reason ?? "The engine does not support this input."), [], o.unsupported.length ? o.unsupported : ["unknown"], null, engineSha);
  }

  try {
  const cState: LabState = {
    atMs: o.state.accruedAtMs,
    stock: Object.fromEntries(LAB_RESOURCES.map((r) => [r, microToDecimal(o.state!.stockMicro[r])])) as LabState["stock"],
    buildings: Object.fromEntries(LAB_BUILDINGS.map((b) => [b, Number(o.state!.buildings[b] ?? 0)])) as LabState["buildings"],
    construction: (o.state.construction as LabState["construction"]) ?? null,
    accruedAtMs: o.state.accruedAtMs,
    // When the engine reports no decimal for reward progress, this placeholder is never compared or shown as a result:
    // the field is either listed in `unsupported` (unsupported diff) or carries a semantic diff with the exact fraction.
    rewardProgress: o.state.rewardProgress !== undefined ? decimalString(o.state.rewardProgress) : { value: "0", scale: 0 },
  };
  const engineMs = Number(o.computeMs ?? "0");
  const continuum: LabSide = {
    engine: "continuum", provenance: "real-engine", available: true, unavailableReason: null, appSha: opts.appSha,
    engineSha, engineMode: o.engineMode ?? null, originalRepresentation: "integer-micro-units", state: cState,
    timing: { computeMs: ms(engineMs), adapterMs: ms(Number(Math.max(0, engine.totalMs - engineMs).toFixed(3))), totalMs: ms(Number(engine.totalMs.toFixed(3))) },
  };

  const diffs: LabDiff[] = [];
  const numeric = (path: string, a: LabDecimal, b: LabDecimal) => {
    const residual = labDecimalSub(b, a).value;
    if (!isZero(residual)) diffs.push({ path, kind: "numeric", reference: a, continuum: b, rawResidual: residual, semanticReason: null, sameFloat64: Number(b.value) === Number(a.value) });
  };
  for (const r of LAB_RESOURCES) numeric(`stock.${r}`, refState.stock[r], cState.stock[r]);
  for (const b of LAB_BUILDINGS) numeric(`buildings.${b}`, { value: String(refState.buildings[b]), scale: 0 }, { value: String(cState.buildings[b]), scale: 0 });
  if (JSON.stringify(refState.construction) !== JSON.stringify(cState.construction)) {
    diffs.push({ path: "construction", kind: "semantic", reference: JSON.stringify(refState.construction), continuum: JSON.stringify(cState.construction), rawResidual: null, semanticReason: "The two sides disagree on the construction state.", sameFloat64: null });
  }
  numeric("accruedAtMs", { value: refState.accruedAtMs, scale: 0 }, { value: cState.accruedAtMs, scale: 0 });
  const unsupported = [...o.unsupported];
  const fraction = o.state.rewardProgressFraction;
  const exactFractionOnly = o.state.rewardProgress === undefined && typeof fraction === "string" && /^[0-9]+\/[1-9][0-9]*$/.test(fraction) && !unsupported.includes("rewardProgress");
  // Never assume a field the engine did not report: reward progress without a value is unsupported.
  if (o.state.rewardProgress === undefined && !exactFractionOnly && !unsupported.includes("rewardProgress")) unsupported.push("rewardProgress");
  if (exactFractionOnly) {
    // The exact value has no terminating decimal, so no float64 can equal it: a real difference, shown exactly.
    diffs.push({ path: "rewardProgress", kind: "semantic", reference: refState.rewardProgress, continuum: fraction!, rawResidual: null,
      semanticReason: `The exact reward progress is the fraction ${fraction}, which has no terminating decimal; Frontier's float64 settle() reports ${refState.rewardProgress.value}.${nearestFloat64Note(fraction!, refState.rewardProgress.value)}`, sameFloat64: null });
  } else if (!unsupported.includes("rewardProgress")) numeric("rewardProgress", refState.rewardProgress, cState.rewardProgress);
  else {
    diffs.push({ path: "rewardProgress", kind: "unsupported", reference: refState.rewardProgress, continuum: null, rawResidual: null, semanticReason: "The engine's territory module does not model reward progress yet.", sameFloat64: null });
  }
  const differing = diffs.some((d) => d.kind !== "unsupported");
  const status: LabRunStatus = differing ? "MISMATCH" : unsupported.length ? "UNSUPPORTED" : "PASS";
  // Say plainly how much of a mismatch is float64 representation: reported, never waived (continuum-lab/2 rule 4).
  const reason = status === "MISMATCH" ? mismatchReason(diffs) : null;
  return run(status, continuum, diffs, unsupported, reason, engineSha);
  } catch (error) {
    const reason = `The engine's answer could not be reconciled: ${(error as Error).message}`;
    return run("FAILED", off(reason), [], [], reason, engineSha);
  }
}
