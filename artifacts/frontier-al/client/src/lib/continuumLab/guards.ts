/**
 * Guards for what the panel receives that `shared/continuumLab.ts` does not validate (status and
 * catalog), and render-safe text for values taken from a diff. Runs themselves are judged by the
 * shared `evaluateLabRun`; this module never redefines that rule.
 */
import {
  CONTINUUM_LAB_SCHEMA,
  LAB_FIXTURE_KINDS,
  LAB_HORIZONS,
  LAB_PROVENANCES,
  LAB_RUN_ID_PATTERN,
  LAB_RUN_STATUSES,
  isLabDecimal,
  type LabRunCatalog,
  type LabRunSummary,
  type LabStatus,
} from "@shared/continuumLab";

const SHA40 = /^[0-9a-f]{40}$/;
const FIXTURE_HASH = /^sha256:[0-9a-f]{64}$/;
const oneOf = (list: readonly string[], x: unknown) => typeof x === "string" && list.includes(x);
const isObject = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
const nonEmpty = (x: unknown): x is string => typeof x === "string" && x.trim().length > 0;

export function isLabStatus(x: unknown): x is LabStatus {
  if (!isObject(x)) return false;
  if (x.schema !== CONTINUUM_LAB_SCHEMA || x.enabled !== true || x.scope !== "local-only" || x.computeEndpoint !== false) return false;
  if (!Number.isInteger(x.runCount) || (x.runCount as number) < 0) return false;
  const e = x.engine;
  if (!isObject(e) || typeof e.available !== "boolean" || !oneOf(LAB_PROVENANCES, e.provenance)) return false;
  if (e.engineSha !== null && !(typeof e.engineSha === "string" && SHA40.test(e.engineSha))) return false;
  return e.reason === null || typeof e.reason === "string";
}

function isSummary(x: unknown): x is LabRunSummary {
  if (!isObject(x) || typeof x.runId !== "string" || !LAB_RUN_ID_PATTERN.test(x.runId)) return false;
  const f = x.fixture;
  if (!isObject(f) || !nonEmpty(f.id) || !nonEmpty(f.label) || typeof f.hash !== "string" || !FIXTURE_HASH.test(f.hash)
    || !oneOf(LAB_FIXTURE_KINDS, f.kind) || f.synthetic !== true) return false;
  return oneOf(LAB_HORIZONS, x.horizon) && oneOf(LAB_RUN_STATUSES, x.status) && oneOf(LAB_PROVENANCES, x.continuumProvenance);
}

export type ParsedCatalog = { ok: true; catalog: LabRunCatalog } | { ok: false; problems: string[] };

export function parseLabCatalog(x: unknown): ParsedCatalog {
  if (!isObject(x) || x.schema !== CONTINUUM_LAB_SCHEMA) return { ok: false, problems: [`schema: expected ${CONTINUUM_LAB_SCHEMA}`] };
  if (!Array.isArray(x.runs)) return { ok: false, problems: ["runs: not a list"] };
  const problems: string[] = [];
  const ids = new Set<string>();
  const pairs = new Set<string>();
  x.runs.forEach((r, i) => {
    if (!isSummary(r)) { problems.push(`runs[${i}]: not a run summary`); return; }
    if (ids.has(r.runId)) problems.push(`runs[${i}]: duplicate run id`);
    ids.add(r.runId);
    const pair = `${r.fixture.id}|${r.horizon}`;
    if (pairs.has(pair)) problems.push(`runs[${i}]: a second run for the same fixture and horizon`);
    pairs.add(pair);
  });
  return problems.length ? { ok: false, problems } : { ok: true, catalog: x as unknown as LabRunCatalog };
}

const MAX_TEXT = 500;

/** A diff's reference/continuum value as text: a decimal's string, a string, an em dash for null, nothing else. */
export function shownText(value: unknown): string {
  if (value === null) return "—";
  if (typeof value === "string") return value.length > MAX_TEXT ? `${value.slice(0, MAX_TEXT)}…` : value;
  if (isLabDecimal(value)) return value.value;
  return "[invalid value]";
}
