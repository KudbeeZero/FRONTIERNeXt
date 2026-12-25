/**
 * Test-only helpers for the Continuum Lab panel. Nothing here is a result: `syntheticRealEnginePass`
 * builds a payload INSIDE a test to prove that the green state is reachable only through the full
 * contract rule, and it is named so in every test that uses it.
 */
import { CONTINUUM_LAB_SCHEMA, LAB_HORIZON_MS, float64ExactDecimal, labDecimalSub, type LabHorizon, type LabDecimal, type LabRun, type LabSide, type LabState } from "@shared/continuumLab";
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

/**
 * SYNTHETIC, built in a test, shaped like a recorded experiment whose engine does not model reward progress:
 * the engine state carries a placeholder `0` there, and the run reports the field as unsupported.
 */
export const syntheticUnsupportedExperiment = (): LabRun => {
  const run = syntheticRealEnginePass();
  run.runId = "lab-synthetic-unsupported-24h";
  run.status = "UNSUPPORTED";
  run.fixture = { ...run.fixture, id: "synthetic-unsupported", label: "EXPERIMENT — synthetic payload built in a unit test" };
  run.reference.state!.rewardProgress = dec("6");
  run.continuum.state!.rewardProgress = dec("0");
  run.parity = { compared: 14, exact: 13, differing: 0, unsupported: 1 };
  run.unsupported = ["rewardProgress"];
  run.diffs = [{ path: "rewardProgress", kind: "unsupported", reference: dec("6"), continuum: null, rawResidual: null, semanticReason: "The engine does not model reward progress yet.", sameFloat64: null }];
  return run;
};

/**
 * SYNTHETIC, built in a test, shaped like a recorded run where the exact value is a fraction the decimal state
 * cannot hold: the engine state carries a placeholder `0`, and only the semantic diff states the exact value.
 * continuum-lab/2: the float64 reference is the exact binary value of Frontier's double, never its shortest decimal.
 */
export const syntheticSemanticFraction = (): LabRun => {
  const run = syntheticRealEnginePass();
  run.runId = "lab-synthetic-fraction-1h";
  run.status = "MISMATCH";
  run.fixture = { ...run.fixture, id: "synthetic-fraction", label: "EXPERIMENT — synthetic payload built in a unit test" };
  const frontierDouble = float64ExactDecimal(3.8265306122448974);
  run.reference.state!.rewardProgress = frontierDouble;
  run.continuum.state!.rewardProgress = dec("0");
  run.parity = { compared: 14, exact: 13, differing: 1, unsupported: 0 };
  run.diffs = [{ path: "rewardProgress", kind: "semantic", reference: frontierDouble, continuum: "375/98", rawResidual: null, semanticReason: "The exact value is the fraction 375/98.", sameFloat64: null }];
  return run;
};

/**
 * SYNTHETIC, built in a test: a real-engine MISMATCH whose numeric differences sit on Frontier stocks that are
 * exact float64 values (continuum-lab/2). Each entry gives Frontier's double and the exact text Continuum holds;
 * `sameFloat64` and the residual are computed the way the contract requires, so the payload is contract-valid.
 */
export const syntheticNumericMismatch = (diffs: { resource: "iron" | "fuel" | "crystal" | "food"; frontier: number; continuum: string }[]): LabRun => {
  const run = syntheticRealEnginePass();
  run.runId = "lab-synthetic-numeric-1h";
  run.status = "MISMATCH";
  run.fixture = { ...run.fixture, id: "synthetic-numeric", label: "EXPERIMENT — synthetic payload built in a unit test" };
  run.diffs = diffs.map((d) => {
    const reference = float64ExactDecimal(d.frontier);
    const continuum: LabDecimal = { value: d.continuum, scale: d.continuum.includes(".") ? d.continuum.split(".")[1].length : 0 };
    run.reference.state!.stock[d.resource] = reference;
    run.continuum.state!.stock[d.resource] = continuum;
    return { path: `stock.${d.resource}` as const, kind: "numeric" as const, reference, continuum, rawResidual: labDecimalSub(continuum, reference).value, semanticReason: null, sameFloat64: Number(continuum.value) === Number(reference.value) };
  });
  run.parity = { compared: 14, exact: 14 - diffs.length, differing: diffs.length, unsupported: 0 };
  return run;
};

/** SYNTHETIC, built in a test: the exact-match run stretched to another recorded horizon. */
export const syntheticAtHorizon = (horizon: LabHorizon): LabRun => {
  const run = syntheticRealEnginePass();
  run.runId = `lab-synthetic-pass-${horizon}`;
  run.horizon = horizon;
  run.targetMs = String(BigInt(run.t0Ms) + BigInt(LAB_HORIZON_MS[horizon]));
  for (const s of [run.reference, run.continuum]) { s.state!.atMs = run.targetMs; s.state!.accruedAtMs = run.targetMs; }
  return run;
};
