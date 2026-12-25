/**
 * Continuum Lab result contract, version `continuum-lab/2` (2026-12-25; supersedes `continuum-lab/1`).
 *
 * One definition for the server (which records and serves runs) and the client (which only renders
 * them). Changing any exported shape, enum or rule here needs a new schema version, not an edit.
 *
 * What this contract is: the sanitized, read-only result of comparing Frontier's own territory
 * settlement (the reference, `shared/territory.ts` `settle`) with an external engine on a synthetic
 * fixture. What it is not: proof that any engine runs. A run is an experimental PASS only when a
 * real engine at a pinned source produced it (see `evaluateLabRun`); fixture and mock data never are.
 *
 * Interface (local-only, read-only, no compute endpoint):
 *   GET LAB_API.status        -> LabStatus       (404 when the lab is off)
 *   GET LAB_API.runs          -> LabRunCatalog
 *   GET LAB_API.run(runId)    -> LabRun          (404 for an id not in the catalog)
 *
 * Numbers: every quantity is a canonical decimal string with an explicit scale, so nothing is
 * rounded through float64 on the way. Instants are integer milliseconds as canonical strings.
 *
 * Numeric representation (new in continuum-lab/2, owner 2026-12-25: "do not round away the residual"):
 *   1. A reference quantity that Frontier holds as a float64 is the EXACT value of that double, written in
 *      decimal by `float64ExactDecimal` (every finite double has a terminating expansion of at most 1074
 *      fraction digits). Never its shortest or any other rendering: 416.32 in float64 is
 *      416.31999999999999317878973670303821563720703125. The contract rejects any other reference value.
 *   2. A continuum quantity is the engine's exact value (integer micro-units, or an exact rational). One with
 *      no terminating decimal is a semantic difference that names the fraction.
 *   3. rawResidual = continuum - reference, exact, never rounded. A field is exact only when it is zero.
 *      No tolerance, no ULP rule and no representation argument makes a non-zero residual exact.
 *   4. `sameFloat64` on a numeric difference is a DIAGNOSTIC: true when the continuum's exact value rounds
 *      (IEEE-754 round-to-nearest-even) to the very double the reference holds, i.e. the difference is the
 *      float64 representation of the same number. It is recomputed by the contract and never changes a verdict.
 *   5. A PASS needs the two states to be identical, quantity by quantity, exactly.
 *
 * Also new in continuum-lab/2: each compared path appears in `diffs` at most once (a duplicate would let parity
 * double-count one field).
 *
 * Validation tightened within continuum-lab/2 (owner-approved exception, 2026-12-25; no new schema version). No shape,
 * field, enum or verdict changed; these checks only enforce what a run already claims, and every recorded and fixture
 * run keeps its verdict. See docs/continuum-lab/CONTRACT_HANDOFF.md, "Compatibility exception".
 *   6. State agreement: when both states are present, `diffs` names every path where they differ and no other, and
 *      each decimal in a diff is the value its state holds. An exact text on a quantity is a fraction with no
 *      terminating decimal, named in `semanticReason`, and that state holds only a zero placeholder.
 *   7. Settlement time: the reference is settled to `targetMs`. The continuum state is too, unless the run reports
 *      the shortfall as an `accruedAtMs` difference (so it can never pass).
 * One file cannot prove its own origin: a consistent forgery is refused by the trusted manifest, not by this contract.
 */

export const CONTINUUM_LAB_SCHEMA = "continuum-lab/2" as const;

// ── Vocabulary ────────────────────────────────────────────────────────────────

export const LAB_RESOURCES = ["iron", "fuel", "crystal", "food", "research"] as const;
export type LabResource = (typeof LAB_RESOURCES)[number];

export const LAB_BUILDINGS = ["headquarters", "mine", "farm", "power_plant", "warehouse", "research_facility"] as const;
export type LabBuilding = (typeof LAB_BUILDINGS)[number];

export const LAB_HORIZONS = ["1h", "24h", "7d", "30d"] as const;
export type LabHorizon = (typeof LAB_HORIZONS)[number];
export const LAB_HORIZON_MS: Record<LabHorizon, number> = {
  "1h": 3_600_000,
  "24h": 86_400_000,
  "7d": 604_800_000,
  "30d": 2_592_000_000,
};

/** What a run claims about itself. */
export const LAB_RUN_STATUSES = ["PASS", "MISMATCH", "UNSUPPORTED", "UNAVAILABLE", "FAILED", "TIMEOUT"] as const;
export type LabRunStatus = (typeof LAB_RUN_STATUSES)[number];

/** What a reader may conclude from a run, after `evaluateLabRun`. Only EXPERIMENTAL_PASS is green. */
export const LAB_VERDICTS = [
  "EXPERIMENTAL_PASS",
  "MISMATCH",
  "UNSUPPORTED",
  "UNAVAILABLE",
  "FAILED",
  "TIMEOUT",
  "TEST_FIXTURE",
  "CONTRACT_VIOLATION",
  "INVALID",
] as const;
export type LabVerdict = (typeof LAB_VERDICTS)[number];

/** Where a side's numbers came from. Only "real-engine" can support an experimental PASS. */
export const LAB_PROVENANCES = ["real-engine", "mock", "fixture"] as const;
export type LabProvenance = (typeof LAB_PROVENANCES)[number];

/** "deliberate-test" runs exist to show negative states; they are labelled TEST FIXTURE and are never green. */
export const LAB_FIXTURE_KINDS = ["experiment", "deliberate-test"] as const;
export type LabFixtureKind = (typeof LAB_FIXTURE_KINDS)[number];

export const LAB_REPRESENTATIONS = ["float64", "integer-micro-units", "decimal-string"] as const;
export type LabRepresentation = (typeof LAB_REPRESENTATIONS)[number];

/** A difference is numeric (exact residual), semantic (meaning differs, no residual), or unsupported. */
export const LAB_DIFF_KINDS = ["numeric", "semantic", "unsupported"] as const;
export type LabDiffKind = (typeof LAB_DIFF_KINDS)[number];

/** Every field a run compares, in display order. A diff path must be one of these. */
export const LAB_COMPARED_PATHS = [
  ...LAB_RESOURCES.map((r) => `stock.${r}`),
  ...LAB_BUILDINGS.map((b) => `buildings.${b}`),
  "construction",
  "accruedAtMs",
  "rewardProgress",
] as readonly string[];

// ── Shapes ────────────────────────────────────────────────────────────────────

/** A canonical decimal: `value` has exactly `scale` fraction digits ("12.500000" with scale 6; "3" with scale 0). */
export interface LabDecimal {
  value: string;
  scale: number;
}

/** Integer milliseconds since the Unix epoch, as a canonical string ("1798761600000"). */
export type LabMs = string;

export interface LabConstruction {
  type: LabBuilding;
  level: number;
  startedAtMs: LabMs;
  completesAtMs: LabMs;
}

export interface LabState {
  atMs: LabMs;
  stock: Record<LabResource, LabDecimal>;
  /** Every building, 0 when absent, otherwise level 1-3. */
  buildings: Record<LabBuilding, number>;
  construction: LabConstruction | null;
  accruedAtMs: LabMs;
  rewardProgress: LabDecimal;
}

export interface LabTiming {
  computeMs: LabDecimal;
  adapterMs: LabDecimal | null;
  totalMs: LabDecimal;
}

export interface LabSide {
  engine: "frontier-settle" | "continuum";
  provenance: LabProvenance;
  available: boolean;
  /** Required (non-empty) when `available` is false. */
  unavailableReason: string | null;
  /** 40-hex commit of the Frontier app that produced or hosted this side. */
  appSha: string | null;
  /** 40-hex commit of the external engine (continuum side only). */
  engineSha: string | null;
  engineMode: string | null;
  originalRepresentation: LabRepresentation | null;
  /** null when unavailable. */
  state: LabState | null;
  timing: LabTiming | null;
}

export interface LabDiff {
  path: string;
  kind: LabDiffKind;
  reference: LabDecimal | string | null;
  continuum: LabDecimal | string | null;
  /** numeric only: continuum - reference, exact, at the larger scale, never rounded. null otherwise. */
  rawResidual: string | null;
  /** semantic and unsupported only: why the meaning differs. null for numeric. */
  semanticReason: string | null;
  /**
   * numeric only, when the reference representation is float64: does the continuum's exact value round to the
   * very double the reference holds? A diagnostic; never a pass. null otherwise.
   */
  sameFloat64: boolean | null;
}

export interface LabFixtureRef {
  id: string;
  label: string;
  /** "sha256:" + 64 hex of the fixture input. */
  hash: string;
  kind: LabFixtureKind;
  synthetic: true;
}

export interface LabParity {
  compared: number;
  exact: number;
  differing: number;
  unsupported: number;
}

export interface LabRun {
  schema: typeof CONTINUUM_LAB_SCHEMA;
  runId: string;
  status: LabRunStatus;
  /** Required for FAILED and TIMEOUT. */
  reason: string | null;
  fixture: LabFixtureRef;
  horizon: LabHorizon;
  t0Ms: LabMs;
  targetMs: LabMs;
  reference: LabSide;
  continuum: LabSide;
  parity: LabParity;
  diffs: LabDiff[];
  /** Fields or events neither side is claimed to support for this run. */
  unsupported: string[];
  /** Opaque id or hash for the evidence bundle; never a path. */
  evidenceRef: string;
}

export interface LabRunSummary {
  runId: string;
  fixture: LabFixtureRef;
  horizon: LabHorizon;
  status: LabRunStatus;
  continuumProvenance: LabProvenance;
}

export interface LabRunCatalog {
  schema: typeof CONTINUUM_LAB_SCHEMA;
  runs: LabRunSummary[];
}

export interface LabStatus {
  schema: typeof CONTINUUM_LAB_SCHEMA;
  enabled: true;
  scope: "local-only";
  /** Always false in continuum-lab/2: the lab only serves recorded runs. */
  computeEndpoint: false;
  engine: {
    available: boolean;
    provenance: LabProvenance;
    engineSha: string | null;
    reason: string | null;
  };
  runCount: number;
}

// ── Interface and gate ────────────────────────────────────────────────────────

export const LAB_API = {
  status: "/api/dev/continuum/status",
  runs: "/api/dev/continuum/runs",
  run: (runId: string) => `/api/dev/continuum/runs/${encodeURIComponent(runId)}`,
} as const;

export const LAB_RUN_ID_PATTERN = /^lab-[a-z0-9][a-z0-9-]{1,78}$/;

/** Server flag, default off. The lab needs no database and no chain. */
export const LAB_GATE_FLAG = "CONTINUUM_LOCAL_LAB";

/**
 * The lab answers only when all hold: the flag is exactly "true", APP_ENV is "local", NODE_ENV is
 * not "production", and the request came from a loopback address. Otherwise every lab path is 404.
 */
export function continuumLabEnabled(
  env: { APP_ENV?: string; NODE_ENV?: string; [LAB_GATE_FLAG]?: string },
  requestIsLoopback: boolean,
): boolean {
  return env[LAB_GATE_FLAG] === "true" && env.APP_ENV === "local" && env.NODE_ENV !== "production" && requestIsLoopback;
}

// ── Decimals ──────────────────────────────────────────────────────────────────

const DECIMAL = /^-?(0|[1-9][0-9]*)(\.[0-9]+)?$/;
const MS = /^(0|[1-9][0-9]*)$/;
const SHA40 = /^[0-9a-f]{40}$/;
const FIXTURE_HASH = /^sha256:[0-9a-f]{64}$/;
const EVIDENCE_REF = /^[A-Za-z0-9._-]{1,128}$/;

/** Enough fraction digits for the exact value of any finite float64 (the smallest subnormal is 2^-1074). */
export const LAB_DECIMAL_MAX_SCALE = 1074;

export function isLabDecimal(x: unknown): x is LabDecimal {
  if (!x || typeof x !== "object") return false;
  const { value, scale } = x as LabDecimal;
  if (typeof value !== "string" || !Number.isInteger(scale) || scale < 0 || scale > LAB_DECIMAL_MAX_SCALE) return false;
  if (value.length > LAB_DECIMAL_MAX_SCALE + 400) return false;
  if (!DECIMAL.test(value)) return false;
  const frac = value.includes(".") ? value.split(".")[1].length : 0;
  if (frac !== scale) return false;
  // "-0", "-0.000" are not canonical.
  if (value.startsWith("-") && /^-0(\.0+)?$/.test(value)) return false;
  return true;
}

export function isLabMs(x: unknown): x is LabMs {
  return typeof x === "string" && MS.test(x) && x.length <= 16;
}

function toUnits(d: LabDecimal, scale: number): bigint {
  const neg = d.value.startsWith("-");
  const [int, frac = ""] = (neg ? d.value.slice(1) : d.value).split(".");
  const units = BigInt(int + frac.padEnd(scale, "0"));
  return neg ? -units : units;
}

/** Exact `a - b` at the larger scale, as a canonical decimal. */
export function labDecimalSub(a: LabDecimal, b: LabDecimal): LabDecimal {
  const scale = Math.max(a.scale, b.scale);
  const diff = toUnits(a, scale) - toUnits(b, scale);
  const zero = BigInt(0);
  const neg = diff < zero;
  const digits = (neg ? -diff : diff).toString().padStart(scale + 1, "0");
  const int = digits.slice(0, digits.length - scale);
  const frac = digits.slice(digits.length - scale);
  const body = scale > 0 ? `${int}.${frac}` : int;
  return { value: neg ? `-${body}` : body, scale };
}

/** The exact value of a finite float64, in decimal (canonical: no trailing fraction zeros). */
export function float64ExactDecimal(x: number): LabDecimal {
  if (!Number.isFinite(x)) throw new Error(`not a finite float64: ${x}`);
  if (x === 0) return { value: "0", scale: 0 };
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, x);
  const bits = view.getBigUint64(0);
  const neg = bits >> 63n === 1n;
  const biased = Number((bits >> 52n) & 0x7ffn);
  let mantissa = bits & ((1n << 52n) - 1n);
  let exponent: number;
  if (biased === 0) exponent = -1074;
  else { mantissa |= 1n << 52n; exponent = biased - 1075; }
  let body: string;
  if (exponent >= 0) body = (mantissa << BigInt(exponent)).toString();
  else {
    // mantissa * 2^e = mantissa * 5^k / 10^k with k = -e
    const k = -exponent;
    const digits = (mantissa * 5n ** BigInt(k)).toString().padStart(k + 1, "0");
    const frac = digits.slice(digits.length - k).replace(/0+$/, "");
    const int = digits.slice(0, digits.length - k);
    body = frac.length > 0 ? `${int}.${frac}` : int;
  }
  const value = neg ? `-${body}` : body;
  return { value, scale: body.includes(".") ? body.split(".")[1].length : 0 };
}

const isZeroDecimal = (v: string) => /^-?0(\.0+)?$/.test(v);
const sameQuantity = (a: LabDecimal, b: LabDecimal) => isZeroDecimal(labDecimalSub(a, b).value);

/** True when `d` is exactly the value of some finite float64. */
export function isExactFloat64(d: LabDecimal): boolean {
  const x = Number(d.value);
  return Number.isFinite(x) && sameQuantity(d, float64ExactDecimal(x));
}

// ── Evaluation ────────────────────────────────────────────────────────────────

export interface LabEvaluation {
  verdict: LabVerdict;
  /** The run, when its shape is valid (also for CONTRACT_VIOLATION, so the reader can show it). */
  run: LabRun | null;
  testFixture: boolean;
  /** Shape problems (INVALID) or broken rules (CONTRACT_VIOLATION). Empty otherwise. */
  problems: string[];
}

const oneOf = <T extends readonly string[]>(list: T, x: unknown): x is T[number] =>
  typeof x === "string" && (list as readonly string[]).includes(x);
const nonEmpty = (x: unknown): x is string => typeof x === "string" && x.trim().length > 0;
const count = (x: unknown) => Number.isInteger(x) && (x as number) >= 0;

function stateProblems(s: unknown, where: string): string[] {
  const p: string[] = [];
  if (!s || typeof s !== "object") return [`${where}: not an object`];
  const st = s as LabState;
  if (!isLabMs(st.atMs)) p.push(`${where}.atMs`);
  if (!isLabMs(st.accruedAtMs)) p.push(`${where}.accruedAtMs`);
  if (!isLabDecimal(st.rewardProgress)) p.push(`${where}.rewardProgress`);
  for (const r of LAB_RESOURCES) if (!isLabDecimal(st.stock?.[r])) p.push(`${where}.stock.${r}`);
  for (const b of LAB_BUILDINGS) {
    const lv = st.buildings?.[b];
    if (!Number.isInteger(lv) || lv < 0 || lv > 3) p.push(`${where}.buildings.${b}`);
  }
  if (st.construction !== null) {
    const c = st.construction;
    if (!c || !oneOf(LAB_BUILDINGS, c.type) || !Number.isInteger(c.level) || c.level < 1 || c.level > 3
      || !isLabMs(c.startedAtMs) || !isLabMs(c.completesAtMs)) p.push(`${where}.construction`);
  }
  return p;
}

function sideProblems(s: unknown, engine: LabSide["engine"]): string[] {
  const where = engine === "frontier-settle" ? "reference" : "continuum";
  if (!s || typeof s !== "object") return [`${where}: not an object`];
  const side = s as LabSide;
  const p: string[] = [];
  if (side.engine !== engine) p.push(`${where}.engine`);
  if (!oneOf(LAB_PROVENANCES, side.provenance)) p.push(`${where}.provenance`);
  if (typeof side.available !== "boolean") p.push(`${where}.available`);
  for (const k of ["appSha", "engineSha"] as const) {
    if (side[k] !== null && !(typeof side[k] === "string" && SHA40.test(side[k] as string))) p.push(`${where}.${k}`);
  }
  if (side.originalRepresentation !== null && !oneOf(LAB_REPRESENTATIONS, side.originalRepresentation)) p.push(`${where}.originalRepresentation`);
  if (side.state !== null) p.push(...stateProblems(side.state, `${where}.state`));
  if (side.timing !== null) {
    const t = side.timing;
    if (!t || !isLabDecimal(t.computeMs) || !isLabDecimal(t.totalMs) || (t.adapterMs !== null && !isLabDecimal(t.adapterMs))) {
      p.push(`${where}.timing`);
    }
  }
  return p;
}

function shapeProblems(raw: unknown): string[] {
  if (!raw || typeof raw !== "object") return ["run: not an object"];
  const r = raw as LabRun;
  const p: string[] = [];
  if (r.schema !== CONTINUUM_LAB_SCHEMA) return [`schema: expected ${CONTINUUM_LAB_SCHEMA}`];
  if (typeof r.runId !== "string" || !LAB_RUN_ID_PATTERN.test(r.runId)) p.push("runId");
  if (!oneOf(LAB_RUN_STATUSES, r.status)) p.push("status");
  if (r.reason !== null && typeof r.reason !== "string") p.push("reason");
  const f = r.fixture;
  if (!f || !nonEmpty(f.id) || !nonEmpty(f.label) || typeof f.hash !== "string" || !FIXTURE_HASH.test(f.hash)
    || !oneOf(LAB_FIXTURE_KINDS, f.kind) || f.synthetic !== true) p.push("fixture");
  if (!oneOf(LAB_HORIZONS, r.horizon)) p.push("horizon");
  if (!isLabMs(r.t0Ms)) p.push("t0Ms");
  if (!isLabMs(r.targetMs)) p.push("targetMs");
  p.push(...sideProblems(r.reference, "frontier-settle"), ...sideProblems(r.continuum, "continuum"));
  const pa = r.parity;
  if (!pa || !count(pa.compared) || !count(pa.exact) || !count(pa.differing) || !count(pa.unsupported)) p.push("parity");
  if (!Array.isArray(r.diffs)) p.push("diffs");
  else r.diffs.forEach((d, i) => {
    if (!d || typeof d !== "object" || !LAB_COMPARED_PATHS.includes(d.path) || !oneOf(LAB_DIFF_KINDS, d.kind)) p.push(`diffs[${i}]`);
  });
  if (!Array.isArray(r.unsupported) || !r.unsupported.every((u) => typeof u === "string")) p.push("unsupported");
  if (typeof r.evidenceRef !== "string" || !EVIDENCE_REF.test(r.evidenceRef) || r.evidenceRef.includes("..")) p.push("evidenceRef");
  return p;
}

const whole = (x: number | string): LabDecimal => ({ value: String(x), scale: 0 });
const isQuantityPath = (path: string) => path.startsWith("stock.") || path === "rewardProgress";
const FRACTION = /^-?(0|[1-9][0-9]*)\/([1-9][0-9]*)$/;

/** The value a state holds at a compared path: a decimal, or the construction as canonical text. */
function stateValueAt(s: LabState, path: string): LabDecimal | string {
  if (path.startsWith("stock.")) return s.stock[path.slice("stock.".length) as LabResource];
  if (path.startsWith("buildings.")) return whole(s.buildings[path.slice("buildings.".length) as LabBuilding]);
  if (path === "rewardProgress") return s.rewardProgress;
  if (path === "accruedAtMs") return whole(s.accruedAtMs);
  const c = s.construction;
  return c ? [c.type, c.level, c.startedAtMs, c.completesAtMs].join(" ") : "none";
}

const sameValue = (a: LabDecimal | string, b: LabDecimal | string) =>
  typeof a === "string" || typeof b === "string" ? a === b : sameQuantity(a, b);

/** True when n/d has a finite decimal expansion: d, in lowest terms, has no prime factor but 2 and 5. */
function terminatesInDecimal(fraction: string): boolean {
  const [n, d] = fraction.replace("-", "").split("/").map((x) => BigInt(x));
  let a = n, b = d;
  while (b !== BigInt(0)) [a, b] = [b, a % b];
  let rest = d / a;
  for (const f of [BigInt(2), BigInt(5)]) while (rest % f === BigInt(0)) rest /= f;
  return rest === BigInt(1);
}

/** Rule 6: `diffs` describes exactly how the two states differ. */
function stateAgreementProblems(r: LabRun, a: LabState, b: LabState): string[] {
  const p: string[] = [];
  const reported = new Set(r.diffs.map((d) => d.path));
  for (const path of LAB_COMPARED_PATHS) {
    if (!reported.has(path) && !sameValue(stateValueAt(a, path), stateValueAt(b, path))) p.push(`the states differ at ${path} but no difference is reported`);
  }
  r.diffs.forEach((d, i) => {
    for (const [name, stated, state] of [["reference", d.reference, a], ["continuum", d.continuum, b]] as const) {
      const held = stateValueAt(state, d.path);
      if (isLabDecimal(stated)) {
        if (!sameValue(stated, held)) p.push(`diffs[${i}]: ${name} is not the value in its state`);
      } else if (isQuantityPath(d.path)) {
        if (d.kind === "semantic") {
          if (typeof stated !== "string" || !FRACTION.test(stated)) p.push(`diffs[${i}]: ${name} must be a fraction or the state's decimal`);
          else {
            if (terminatesInDecimal(stated)) p.push(`diffs[${i}]: ${stated} terminates in decimal, so it is a numeric difference`);
            const named: string[] = (d.semanticReason ?? "").match(/-?[0-9]+\/[0-9]+/g) ?? [];
            if (!named.includes(stated)) p.push(`diffs[${i}]: semanticReason does not name the fraction ${stated}`);
          }
        }
        // The value is not in the state, so the state may hold only the placeholder, never a number to misread.
        if (typeof held !== "string" && !isZeroDecimal(held.value)) p.push(`diffs[${i}]: the ${name} state must hold only a zero placeholder at ${d.path}`);
      }
    }
    if (d.kind === "semantic" && !isQuantityPath(d.path) && sameValue(stateValueAt(a, d.path), stateValueAt(b, d.path))) {
      p.push(`diffs[${i}]: the states do not differ at ${d.path}`);
    }
  });
  return p;
}

/** Rule 7: the result is taken at the target instant. */
function settlementTimeProblems(r: LabRun, a: LabState | null, b: LabState | null): string[] {
  const p: string[] = [];
  if (a && a.atMs !== r.targetMs) p.push("reference state is not at targetMs");
  if (a && a.accruedAtMs !== r.targetMs) p.push("reference settlement did not reach targetMs");
  const reportedShort = b !== null && b.atMs === b.accruedAtMs && r.diffs.some((d) => d.path === "accruedAtMs");
  if (b && b.atMs !== r.targetMs && !reportedShort) p.push("continuum state is not at targetMs");
  return p;
}

function ruleProblems(r: LabRun): string[] {
  const p: string[] = [];
  if (BigInt(r.targetMs) - BigInt(r.t0Ms) !== BigInt(LAB_HORIZON_MS[r.horizon])) p.push("targetMs - t0Ms must equal the horizon");

  for (const side of [r.reference, r.continuum]) {
    const name = side.engine === "frontier-settle" ? "reference" : "continuum";
    if (side.available && side.state === null) p.push(`${name}: available without a state`);
    if (!side.available && (side.state !== null || !nonEmpty(side.unavailableReason))) p.push(`${name}: unavailable needs a reason and no state`);
  }

  // Representation rule 1: a float64 reference is the exact value of its double, never a rendering.
  if (r.reference.originalRepresentation === "float64" && r.reference.state) {
    const st = r.reference.state;
    for (const res of LAB_RESOURCES) if (!isExactFloat64(st.stock[res])) p.push(`reference stock.${res} is not the exact value of a float64`);
    if (!isExactFloat64(st.rewardProgress)) p.push("reference rewardProgress is not the exact value of a float64");
  }

  let differing = 0;
  let unsupported = 0;
  const reported = new Set<string>();
  r.diffs.forEach((d, i) => {
    if (reported.has(d.path)) p.push(`diffs[${i}]: ${d.path} is already reported`);
    reported.add(d.path);
    if (d.kind === "numeric") {
      differing++;
      if (!isLabDecimal(d.reference) || !isLabDecimal(d.continuum)) p.push(`diffs[${i}]: numeric needs two decimals`);
      else if (d.rawResidual !== labDecimalSub(d.continuum, d.reference).value) p.push(`diffs[${i}]: rawResidual is not continuum - reference`);
      else if (/^0(\.0+)?$/.test(d.rawResidual)) p.push(`diffs[${i}]: a zero residual is not a difference`);
      if (d.semanticReason !== null) p.push(`diffs[${i}]: numeric has no semanticReason`);
      if (isLabDecimal(d.reference) && isLabDecimal(d.continuum)) {
        const expected = r.reference.originalRepresentation === "float64" ? Number(d.continuum.value) === Number(d.reference.value) : null;
        if (d.sameFloat64 !== expected) p.push(`diffs[${i}]: sameFloat64 must be ${expected}`);
      }
    } else {
      if (d.kind === "semantic") differing++;
      else unsupported++;
      if (d.rawResidual !== null) p.push(`diffs[${i}]: ${d.kind} has no rawResidual`);
      if (d.sameFloat64 !== null) p.push(`diffs[${i}]: ${d.kind} has no sameFloat64`);
      if (!nonEmpty(d.semanticReason)) p.push(`diffs[${i}]: ${d.kind} needs a semanticReason`);
    }
  });
  p.push(...settlementTimeProblems(r, r.reference.state, r.continuum.state));
  if (r.reference.state && r.continuum.state) p.push(...stateAgreementProblems(r, r.reference.state, r.continuum.state));
  const pa = r.parity;
  if (pa.differing !== differing) p.push("parity.differing does not match diffs");
  if (pa.unsupported !== unsupported) p.push("parity.unsupported does not match diffs");
  if (pa.exact + pa.differing + pa.unsupported !== pa.compared) p.push("parity does not add up");
  if (pa.compared > LAB_COMPARED_PATHS.length) p.push("parity.compared exceeds the compared fields");

  switch (r.status) {
    case "PASS":
      if (r.fixture.kind !== "experiment") p.push("PASS: a deliberate test fixture cannot pass");
      if (r.reference.provenance !== "real-engine") p.push("PASS: reference was not run by the real engine");
      if (r.continuum.provenance !== "real-engine") p.push("PASS: continuum was not run by the real engine");
      if (!r.reference.available || !r.continuum.available) p.push("PASS: both sides must be available");
      if (!r.reference.appSha || !r.continuum.appSha) p.push("PASS: appSha missing");
      else if (r.reference.appSha !== r.continuum.appSha) p.push("PASS: sides ran on different app commits");
      if (!r.continuum.engineSha) p.push("PASS: continuum engineSha missing");
      if (r.diffs.length > 0 || r.unsupported.length > 0) p.push("PASS: differences or unsupported fields present");
      if (pa.compared !== LAB_COMPARED_PATHS.length || pa.exact !== pa.compared) p.push("PASS: every field must be compared and exact");
      // Representation rule 5: identical states, exactly.
      if (r.reference.state && r.continuum.state) {
        const a = r.reference.state, b = r.continuum.state;
        for (const res of LAB_RESOURCES) if (!sameQuantity(a.stock[res], b.stock[res])) p.push(`PASS: the sides differ at stock.${res}`);
        if (!sameQuantity(a.rewardProgress, b.rewardProgress)) p.push("PASS: the sides differ at rewardProgress");
        for (const bl of LAB_BUILDINGS) if (a.buildings[bl] !== b.buildings[bl]) p.push(`PASS: the sides differ at buildings.${bl}`);
        if (JSON.stringify(a.construction) !== JSON.stringify(b.construction)) p.push("PASS: the sides differ at construction");
        if (a.accruedAtMs !== b.accruedAtMs) p.push("PASS: the sides differ at accruedAtMs");
      }
      break;
    case "MISMATCH":
      if (differing === 0) p.push("MISMATCH: no numeric or semantic difference");
      break;
    case "UNSUPPORTED":
      if (unsupported === 0 && r.unsupported.length === 0) p.push("UNSUPPORTED: nothing listed as unsupported");
      break;
    case "UNAVAILABLE":
      if (r.continuum.available) p.push("UNAVAILABLE: continuum side is available");
      break;
    case "FAILED":
    case "TIMEOUT":
      if (!nonEmpty(r.reason)) p.push(`${r.status}: reason required`);
      break;
  }
  return p;
}

/**
 * The single verdict rule. Shape errors give INVALID; a run that breaks a rule gives
 * CONTRACT_VIOLATION (never green); a deliberate test fixture gives TEST_FIXTURE; a PASS that meets
 * every rule gives EXPERIMENTAL_PASS; anything else gives its own status.
 */
export function evaluateLabRun(raw: unknown): LabEvaluation {
  const shape = shapeProblems(raw);
  if (shape.length > 0) return { verdict: "INVALID", run: null, testFixture: false, problems: shape };
  const run = raw as LabRun;
  const testFixture = run.fixture.kind === "deliberate-test";
  const rules = ruleProblems(run);
  if (rules.length > 0) return { verdict: "CONTRACT_VIOLATION", run, testFixture, problems: rules };
  if (testFixture) return { verdict: "TEST_FIXTURE", run, testFixture, problems: [] };
  return { verdict: run.status === "PASS" ? "EXPERIMENTAL_PASS" : run.status, run, testFixture, problems: [] };
}
