/**
 * Deterministic TEST FIXTURE runs for `continuum-lab/2` (2026-12-25). Reference quantities are exact float64
 * values (continuum-lab/2 rule 1), so the fractional ones are dyadic: 9.75 and 0.375, not 9.8 and 0.42.
 *
 * Every run here is `fixture.kind: "deliberate-test"` with `provenance: "fixture"` on both sides. They
 * exist so the panel, the server and QA can show each negative state on demand. None is, or can
 * evaluate to, an experimental PASS: the one that claims PASS is there to prove that the claim is
 * refused (CONTRACT_VIOLATION). No engine ran to produce any of these numbers.
 *
 * Ids are stable: tests, screenshots and QA scripts may hard-code them.
 */
import {
  CONTINUUM_LAB_SCHEMA,
  LAB_COMPARED_PATHS,
  type LabDecimal,
  type LabDiff,
  type LabRun,
  type LabRunStatus,
  type LabSide,
  type LabState,
} from "./continuumLab";

export const LAB_TEST_FIXTURE_LABEL = "TEST FIXTURE — NOT A REAL EXPERIMENTAL RESULT";

/** 2027-01-01T00:00:00Z and one day later: every fixture uses the 24h horizon. */
const T0 = "1798761600000";
const T24 = "1798848000000";

const d = (value: string): LabDecimal => ({ value, scale: value.includes(".") ? value.split(".")[1].length : 0 });

const START: LabState = {
  atMs: T0,
  stock: { iron: d("40.000000"), fuel: d("25.000000"), crystal: d("5.000000"), food: d("30.000000"), research: d("0.000000") },
  buildings: { headquarters: 1, mine: 1, farm: 1, power_plant: 1, warehouse: 0, research_facility: 0 },
  construction: { type: "mine", level: 2, startedAtMs: "1798758000000", completesAtMs: "1798783200000" },
  accruedAtMs: T0,
  rewardProgress: d("0.000000"),
};

const AFTER: LabState = {
  atMs: T24,
  stock: { iron: d("120.000000"), fuel: d("61.000000"), crystal: d("9.750000"), food: d("78.000000"), research: d("0.000000") },
  buildings: { headquarters: 1, mine: 2, farm: 1, power_plant: 1, warehouse: 0, research_facility: 0 },
  construction: null,
  accruedAtMs: T24,
  rewardProgress: d("0.375000"),
};

const timing = (compute: string, adapter: string | null, total: string) => ({
  computeMs: d(compute),
  adapterMs: adapter === null ? null : d(adapter),
  totalMs: d(total),
});

const referenceSide = (): LabSide => ({
  engine: "frontier-settle",
  provenance: "fixture",
  available: true,
  unavailableReason: null,
  appSha: null,
  engineSha: null,
  engineMode: null,
  originalRepresentation: "float64",
  state: AFTER,
  timing: timing("0.180", null, "0.180"),
});

const continuumSide = (state: LabState | null, extra: Partial<LabSide> = {}): LabSide => ({
  engine: "continuum",
  provenance: "fixture",
  available: state !== null,
  unavailableReason: state === null ? "No external engine is installed on this server (test fixture)." : null,
  appSha: null,
  engineSha: null,
  engineMode: state === null ? null : "fixture",
  originalRepresentation: state === null ? null : "integer-micro-units",
  state,
  timing: state === null ? null : timing("0.950", "0.310", "1.260"),
  ...extra,
});

interface FixtureSpec {
  id: string;
  title: string;
  status: LabRunStatus;
  reason?: string;
  continuum: LabSide;
  diffs?: Omit<LabDiff, "sameFloat64">[];
  unsupported?: string[];
  compared: number;
  /** "sha256:" + hex of `fixtureInputJson(id)`; checked by the spec. */
  hash: string;
}

function build(spec: FixtureSpec): LabRun {
  // sameFloat64, by the contract's own rule: numeric diffs against a float64 reference; null otherwise.
  const diffs: LabDiff[] = (spec.diffs ?? []).map((x) => ({
    ...x,
    sameFloat64: x.kind === "numeric" && typeof x.reference === "object" && x.reference && typeof x.continuum === "object" && x.continuum
      ? Number(x.continuum.value) === Number(x.reference.value)
      : null,
  }));
  const differing = diffs.filter((x) => x.kind !== "unsupported").length;
  const unsupported = diffs.filter((x) => x.kind === "unsupported").length;
  return {
    schema: CONTINUUM_LAB_SCHEMA,
    runId: `lab-${spec.id}-24h`,
    status: spec.status,
    reason: spec.reason ?? null,
    fixture: { id: spec.id, label: `${LAB_TEST_FIXTURE_LABEL}: ${spec.title}`, hash: spec.hash, kind: "deliberate-test", synthetic: true },
    horizon: "24h",
    t0Ms: T0,
    targetMs: T24,
    reference: referenceSide(),
    continuum: spec.continuum,
    parity: { compared: spec.compared, exact: spec.compared - differing - unsupported, differing, unsupported },
    diffs,
    unsupported: spec.unsupported ?? [],
    evidenceRef: `fixture-${spec.id}`,
  };
}

const ALL = LAB_COMPARED_PATHS.length;

/** The canonical input a fixture hash covers: its id, the start state and the horizon. */
export function fixtureInputJson(id: string): string {
  return JSON.stringify({ id, start: START, horizon: "24h" });
}

export const LAB_TEST_FIXTURE_RUNS: readonly LabRun[] = [
  build({
    id: "tf-mismatch-iron",
    title: "numeric mismatch on iron",
    status: "MISMATCH",
    continuum: continuumSide({ ...AFTER, stock: { ...AFTER.stock, iron: d("119.999990") } }),
    diffs: [{ path: "stock.iron", kind: "numeric", reference: d("120.000000"), continuum: d("119.999990"), rawResidual: "-0.000010", semanticReason: null }],
    compared: ALL,
    hash: "sha256:6f6e193da5161eac8f5da22cab014441d4390b41c86f24f4cc0e0df5daa77934",
  }),
  build({
    id: "tf-semantic-construction",
    title: "construction finished on one side only",
    status: "MISMATCH",
    continuum: continuumSide({
      ...AFTER,
      buildings: { ...AFTER.buildings, mine: 1 },
      construction: { type: "mine", level: 2, startedAtMs: "1798758000000", completesAtMs: "1798783200000" },
    }),
    diffs: [
      { path: "buildings.mine", kind: "numeric", reference: d("2"), continuum: d("1"), rawResidual: "-1", semanticReason: null },
      {
        path: "construction",
        kind: "semantic",
        reference: "none (mine level 2 completed at 1798783200000)",
        continuum: "mine level 2 still under construction",
        rawResidual: null,
        semanticReason: "The reference completed the upgrade inside the horizon; the continuum side did not apply the completion.",
      },
    ],
    compared: ALL,
    hash: "sha256:b3186cd0a6d23fd8d466e594f1517d51aeaf380228b5944d841858b02aae2b9e",
  }),
  build({
    id: "tf-unsupported-reward",
    title: "reward progress not supported",
    status: "UNSUPPORTED",
    continuum: continuumSide({ ...AFTER, rewardProgress: d("0.000000") }),
    diffs: [{
      path: "rewardProgress",
      kind: "unsupported",
      reference: d("0.375000"),
      continuum: null,
      rawResidual: null,
      semanticReason: "The continuum side does not model rare-drop progress.",
    }],
    unsupported: ["rewardProgress"],
    compared: ALL,
    hash: "sha256:5421049199b1db3c9c89ebe360c243e072d7be67cb78e3beeb44ea136d32e90c",
  }),
  build({
    id: "tf-unavailable-engine",
    title: "external engine not installed",
    status: "UNAVAILABLE",
    continuum: continuumSide(null),
    compared: 0,
    hash: "sha256:bb4139136eec84ed7225832287419083dd04cce085cc99423f0e6ba9da8a1ec4",
  }),
  build({
    id: "tf-failed-adapter",
    title: "adapter rejected the input",
    status: "FAILED",
    reason: "The adapter rejected the fixture input (test fixture).",
    continuum: continuumSide(null, { unavailableReason: "The adapter rejected the fixture input (test fixture)." }),
    compared: 0,
    hash: "sha256:5599af0e6ea5f25c10262ce016182d8766779805b2b965bc95ae6b6e7ee0f21d",
  }),
  build({
    id: "tf-timeout",
    title: "engine exceeded its time budget",
    status: "TIMEOUT",
    reason: "The engine exceeded the 5000 ms budget (test fixture).",
    continuum: continuumSide(null, { unavailableReason: "Timed out after 5000 ms (test fixture)." }),
    compared: 0,
    hash: "sha256:fa7107d68c5dd4c79f5eb6dd0541fd4ec6d7ce2aa2f4a1635c161dfdbfe4d108",
  }),
  build({
    id: "tf-pass-without-engine",
    title: "claims PASS without a real engine (must be refused)",
    status: "PASS",
    continuum: continuumSide(AFTER),
    compared: ALL,
    hash: "sha256:cfc4497d10c764468db199aa6e3e1b4dfaa77f37cd9330e5d1034559628b6f23",
  }),
];

/** Expected verdict of each fixture under `evaluateLabRun`; the spec checks every one. */
export const LAB_TEST_FIXTURE_VERDICTS: Readonly<Record<string, "TEST_FIXTURE" | "CONTRACT_VIOLATION">> = {
  "lab-tf-mismatch-iron-24h": "TEST_FIXTURE",
  "lab-tf-semantic-construction-24h": "TEST_FIXTURE",
  "lab-tf-unsupported-reward-24h": "TEST_FIXTURE",
  "lab-tf-unavailable-engine-24h": "TEST_FIXTURE",
  "lab-tf-failed-adapter-24h": "TEST_FIXTURE",
  "lab-tf-timeout-24h": "TEST_FIXTURE",
  "lab-tf-pass-without-engine-24h": "CONTRACT_VIOLATION",
};
