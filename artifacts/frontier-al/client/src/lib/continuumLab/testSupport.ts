/**
 * Test-only helpers for the Continuum Lab panel. Nothing here is a result: `syntheticRealEnginePass`
 * builds a payload INSIDE a test to prove that the green state is reachable only through the full
 * contract rule, and it is named so in every test that uses it.
 */
import { CONTINUUM_LAB_SCHEMA, type LabDecimal, type LabRun, type LabSide, type LabState } from "@shared/continuumLab";
import { LAB_TEST_FIXTURE_RUNS } from "@shared/continuumLabFixtures";

export const fixtureRun = (id: string): LabRun => {
  const run = LAB_TEST_FIXTURE_RUNS.find((r) => r.runId === id);
  if (!run) throw new Error(`no fixture ${id}`);
  return JSON.parse(JSON.stringify(run)) as LabRun;
};

export const dec = (value: string): LabDecimal => ({ value, scale: value.includes(".") ? value.split(".")[1].length : 0 });

const STATE: LabState = {
  atMs: "1798848000000",
  stock: { iron: dec("120.000000"), fuel: dec("61.000000"), crystal: dec("9.750000"), food: dec("78.000000"), research: dec("0.000000") },
  buildings: { headquarters: 1, mine: 2, farm: 1, power_plant: 1, warehouse: 0, research_facility: 0 },
  construction: null,
  accruedAtMs: "1798848000000",
  rewardProgress: dec("0.375000"), // continuum-lab/2: a float64 reference is an exact double (9.75, 0.375)
};

const side = (engine: LabSide["engine"]): LabSide => ({
  engine,
  provenance: "real-engine",
  available: true,
  unavailableReason: null,
  appSha: "a".repeat(40),
  engineSha: engine === "continuum" ? "b".repeat(40) : null,
  engineMode: "lazy",
  originalRepresentation: engine === "continuum" ? "integer-micro-units" : "float64",
  state: JSON.parse(JSON.stringify(STATE)) as LabState,
  timing: { computeMs: dec("0.120"), adapterMs: dec("0.300"), totalMs: dec("0.500") },
});

/** SYNTHETIC, built in a test. Not an engine result. */
export const syntheticRealEnginePass = (): LabRun => ({
  schema: CONTINUUM_LAB_SCHEMA,
  runId: "lab-synthetic-pass-24h",
  status: "PASS",
  reason: null,
  fixture: { id: "synthetic-pass", label: "Synthetic payload built in a unit test", hash: `sha256:${"0".repeat(64)}`, kind: "experiment", synthetic: true },
  horizon: "24h",
  t0Ms: "1798761600000",
  targetMs: "1798848000000",
  reference: side("frontier-settle"),
  continuum: side("continuum"),
  parity: { compared: 14, exact: 14, differing: 0, unsupported: 0 },
  diffs: [],
  unsupported: [],
  evidenceRef: "synthetic-in-test",
});
