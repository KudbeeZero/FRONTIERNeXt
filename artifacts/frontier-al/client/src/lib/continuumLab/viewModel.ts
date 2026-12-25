/**
 * Turns one received run into what the panel shows. The verdict is the shared `evaluateLabRun`;
 * this module adds only display: text, row markers and one consistency check (a row whose two values
 * differ where the run reports no difference can never be green). It never applies a tolerance,
 * never parses a decimal through a number and never computes a speed ratio.
 */
import {
  CONTINUUM_LAB_SCHEMA,
  LAB_BUILDINGS,
  LAB_COMPARED_PATHS,
  LAB_RESOURCES,
  evaluateLabRun,
  labDecimalSub,
  type LabConstruction,
  type LabDecimal,
  type LabDiff,
  type LabRun,
  type LabSide,
  type LabState,
  type LabVerdict,
} from "@shared/continuumLab";
import { LAB_TEST_FIXTURE_LABEL } from "@shared/continuumLabFixtures";
import { LAB_TIMING_NOTE } from "./strings";
import { shownText } from "./guards";

export type Tone = "green" | "red" | "amber" | "test";
export type Marker = "none" | "numeric" | "semantic" | "unsupported" | "unreported";

export interface RowView {
  path: string;
  label: string;
  reference: string;
  continuum: string;
  marker: Marker;
  residual: string | null;
  /** continuum-lab/2 diagnostic: set when the difference is float64 representation of the same number. Never a pass. */
  representation: string | null;
}
export interface DiffView {
  path: string;
  label: string;
  kind: LabDiff["kind"];
  reference: string;
  continuum: string;
  residual: string | null;
  reason: string | null;
  representation: string | null;
}
export interface TimingView { side: string; compute: string; adapter: string; total: string }
export interface VersionView { label: string; reference: string; continuum: string }
export interface MetaView { label: string; value: string }

export interface RunView {
  verdict: LabVerdict;
  tone: Tone;
  headline: string;
  /** The run's own status, shown beside the verdict; null for an invalid payload. */
  status: string | null;
  testFixture: boolean;
  testFixtureLabel: string | null;
  problems: string[];
  reason: string | null;
  unavailable: { reference: string | null; continuum: string | null };
  parity: string | null;
  rows: RowView[];
  diffs: DiffView[];
  unreportedDifferences: string[];
  unsupported: string[];
  versions: VersionView[];
  meta: MetaView[];
  fixture: { id: string; label: string; hash: string; kind: string } | null;
  timing: TimingView[];
  timingNote: string;
}

const NOT_REPORTED = "not reported";
const NOT_MEASURED = "not measured";
const UNAVAILABLE = "unavailable";
/** Shown for a numeric difference whose continuum value rounds to the very double the reference holds. */
const SAME_FLOAT64_TEXT = "rounds to the same float64: representation only, still not a match";
const representationOf = (d: LabDiff | undefined) => (d?.kind === "numeric" && d.sameFloat64 === true ? SAME_FLOAT64_TEXT : null);
/** Shown instead of any value a side carries for a field the run lists as unsupported: the contract
 * needs a decimal there, so the carried value is a placeholder and is never displayed as data. */
const UNSUPPORTED_TEXT = "UNSUPPORTED";

const LABELS: Record<string, string> = {
  construction: "Construction",
  accruedAtMs: "Accrued at",
  rewardProgress: "Reward progress",
  ...Object.fromEntries(LAB_RESOURCES.map((r) => [`stock.${r}`, `${r[0].toUpperCase()}${r.slice(1)} stock`])),
  ...Object.fromEntries(LAB_BUILDINGS.map((b) => [`buildings.${b}`, `${b.split("_").map((w) => w[0].toUpperCase() + w.slice(1)).join(" ")} level`])),
};
const labelOf = (path: string) => LABELS[path] ?? path;

const TONES: Record<LabVerdict, Tone> = {
  EXPERIMENTAL_PASS: "green",
  MISMATCH: "red",
  CONTRACT_VIOLATION: "red",
  INVALID: "red",
  FAILED: "red",
  TIMEOUT: "red",
  UNSUPPORTED: "amber",
  UNAVAILABLE: "amber",
  TEST_FIXTURE: "test",
};

/** Display only; instants longer than 15 digits are shown as the raw string. */
function instant(ms: string): string {
  if (ms.length > 15) return ms;
  const iso = new Date(Number(ms)).toISOString();
  return `${iso.slice(0, 10)} ${iso.slice(11, 19)} UTC`;
}
const instantWithMs = (ms: string) => `${instant(ms)} (${ms})`;

const constructionText = (c: LabConstruction | null) =>
  c === null ? "none" : `${c.type} → level ${c.level}, completes ${instantWithMs(c.completesAtMs)}`;

interface Cell { text: string; key: string }

function cell(state: LabState | null, path: string): Cell | null {
  if (!state) return null;
  if (path.startsWith("stock.")) { const d = state.stock[path.slice(6) as keyof LabState["stock"]]; return { text: d.value, key: d.value }; }
  if (path.startsWith("buildings.")) { const n = state.buildings[path.slice(10) as keyof LabState["buildings"]]; return { text: String(n), key: String(n) }; }
  if (path === "construction") return { text: constructionText(state.construction), key: JSON.stringify(state.construction) };
  if (path === "accruedAtMs") return { text: instantWithMs(state.accruedAtMs), key: state.accruedAtMs };
  return { text: state.rewardProgress.value, key: state.rewardProgress.value };
}

const isDecimalPath = (path: string) => path.startsWith("stock.") || path === "rewardProgress";
const decimalAt = (state: LabState, path: string): LabDecimal => (path === "rewardProgress" ? state.rewardProgress : state.stock[path.slice(6) as keyof LabState["stock"]]);

/** True when the two sides hold different values at this path (exact for decimals). */
function sidesDiffer(ref: LabState, cont: LabState, path: string): boolean {
  if (isDecimalPath(path)) return !/^-?0(\.0+)?$/.test(labDecimalSub(decimalAt(cont, path), decimalAt(ref, path)).value);
  return cell(ref, path)!.key !== cell(cont, path)!.key;
}

const ms = (d: LabDecimal | null | undefined) => (d ? `${d.value} ms` : NOT_MEASURED);

function pin(side: LabSide, key: "appSha" | "engineSha" | "engineMode" | "originalRepresentation"): string {
  return side[key] ?? NOT_REPORTED;
}

function emptyView(verdict: LabVerdict, problems: string[]): RunView {
  return {
    verdict, tone: TONES[verdict], headline: HEADLINES[verdict](null), status: null, testFixture: false, testFixtureLabel: null,
    problems, reason: null, unavailable: { reference: null, continuum: null }, parity: null, rows: [], diffs: [],
    unreportedDifferences: [], unsupported: [], versions: [], meta: [], fixture: null, timing: [], timingNote: LAB_TIMING_NOTE,
  };
}

const HEADLINES: Record<LabVerdict, (run: LabRun | null) => string> = {
  EXPERIMENTAL_PASS: () => "EXACT MATCH — every compared field is identical",
  MISMATCH: (r) => `MISMATCH — ${r ? r.parity.differing : 0} field${r?.parity.differing === 1 ? "" : "s"} differ`,
  UNSUPPORTED: () => "UNSUPPORTED — fields neither side is claimed to support",
  UNAVAILABLE: () => "UNAVAILABLE — the engine did not run",
  FAILED: () => "FAILED — the run did not complete",
  TIMEOUT: () => "TIMEOUT — the run exceeded its time budget",
  TEST_FIXTURE: (r) => `TEST FIXTURE — ${r?.status ?? ""} (not a real result)`,
  CONTRACT_VIOLATION: () => "CONTRACT VIOLATION — this run breaks the result rules",
  INVALID: () => `INVALID — not a ${CONTINUUM_LAB_SCHEMA} result`,
};

export function buildRunView(raw: unknown): RunView {
  const ev = evaluateLabRun(raw);
  if (!ev.run) return emptyView(ev.verdict, ev.problems);
  const run = ev.run;

  const diffByPath = new Map<string, LabDiff>();
  for (const d of run.diffs) if (!diffByPath.has(d.path)) diffByPath.set(d.path, d);

  const unsupportedPaths = new Set<string>(run.unsupported);
  for (const d of run.diffs) if (d.kind === "unsupported") unsupportedPaths.add(d.path);

  const unreported: string[] = [];
  const rows: RowView[] = LAB_COMPARED_PATHS.map((path) => {
    const ref = cell(run.reference.state, path);
    const cont = cell(run.continuum.state, path);
    const diff = diffByPath.get(path);
    const unsupported = unsupportedPaths.has(path);
    let marker: Marker = unsupported ? "unsupported" : diff ? diff.kind : "none";
    if (!diff && !unsupported && run.reference.state && run.continuum.state && sidesDiffer(run.reference.state, run.continuum.state, path)) {
      marker = "unreported";
      unreported.push(path);
    }
    return {
      path, label: labelOf(path),
      reference: ref?.text ?? UNAVAILABLE, continuum: unsupported ? UNSUPPORTED_TEXT
        // A semantic difference on a quantity carries the engine's exact text (e.g. a fraction with no terminating
        // decimal); the state holds only a contract placeholder there, so the diff's value is what is shown.
        : diff?.kind === "semantic" && isDecimalPath(path) ? shownText(diff.continuum)
        : cont?.text ?? UNAVAILABLE,
      marker, residual: diff?.kind === "numeric" ? diff.rawResidual : null,
      representation: representationOf(diff),
    };
  });

  const problems = [...ev.problems];
  let verdict = ev.verdict;
  if (unreported.length > 0) {
    problems.push(`The two sides hold different values at ${unreported.join(", ")}, but the run reports no difference there.`);
    if (verdict === "EXPERIMENTAL_PASS") verdict = "CONTRACT_VIOLATION";
  }

  const diffs: DiffView[] = run.diffs.map((d) => ({
    path: d.path, label: labelOf(d.path), kind: d.kind,
    reference: shownText(d.reference), continuum: shownText(d.continuum),
    residual: d.kind === "numeric" ? d.rawResidual : null,
    reason: d.kind === "numeric" ? null : d.semanticReason,
    representation: representationOf(d),
  }));

  const { reference: r, continuum: c, parity: p } = run;
  return {
    verdict, tone: TONES[verdict], headline: HEADLINES[verdict](run), status: run.status,
    testFixture: ev.testFixture, testFixtureLabel: ev.testFixture ? LAB_TEST_FIXTURE_LABEL : null,
    problems, reason: run.reason,
    unavailable: { reference: r.available ? null : r.unavailableReason, continuum: c.available ? null : c.unavailableReason },
    parity: `${p.compared} compared · ${p.exact} exact · ${p.differing} differing · ${p.unsupported} unsupported`,
    rows, diffs, unreportedDifferences: unreported, unsupported: [...run.unsupported],
    versions: [
      { label: "Provenance", reference: r.provenance, continuum: c.provenance },
      { label: "App commit", reference: pin(r, "appSha"), continuum: pin(c, "appSha") },
      { label: "Engine commit", reference: pin(r, "engineSha"), continuum: pin(c, "engineSha") },
      { label: "Engine mode", reference: pin(r, "engineMode"), continuum: pin(c, "engineMode") },
      { label: "Original representation", reference: pin(r, "originalRepresentation"), continuum: pin(c, "originalRepresentation") },
    ],
    meta: [
      { label: "Schema", value: run.schema },
      { label: "Run", value: run.runId },
      { label: "Fixture", value: run.fixture.id },
      { label: "Fixture hash", value: run.fixture.hash },
      { label: "Fixture kind", value: run.fixture.kind },
      { label: "Horizon", value: run.horizon },
      { label: "Start (UTC)", value: instantWithMs(run.t0Ms) },
      { label: "Target (UTC)", value: instantWithMs(run.targetMs) },
      { label: "Evidence", value: run.evidenceRef },
    ],
    fixture: { id: run.fixture.id, label: run.fixture.label, hash: run.fixture.hash, kind: run.fixture.kind },
    timing: [
      { side: "Frontier reference", compute: ms(r.timing?.computeMs), adapter: ms(r.timing?.adapterMs), total: ms(r.timing?.totalMs) },
      { side: "Continuum", compute: ms(c.timing?.computeMs), adapter: ms(c.timing?.adapterMs), total: ms(c.timing?.totalMs) },
    ],
    timingNote: LAB_TIMING_NOTE,
  };
}
