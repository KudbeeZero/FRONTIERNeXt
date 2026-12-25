/**
 * Contract `continuum-lab/2` (supersedes /1): the verdict rule, exact decimals, the gate and the TEST FIXTURE
 * runs. The "real-engine" run below is built inside this test only, to prove what green requires; it
 * is not served and no engine produced it.
 */
import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { BUILDING_TYPES, TERRITORY_RESOURCES } from "./territory";
import {
  CONTINUUM_LAB_SCHEMA,
  LAB_API,
  LAB_BUILDINGS,
  LAB_COMPARED_PATHS,
  LAB_RESOURCES,
  LAB_RUN_ID_PATTERN,
  continuumLabEnabled,
  evaluateLabRun,
  isLabDecimal,
  labDecimalSub,
  float64ExactDecimal,
  LAB_DECIMAL_MAX_SCALE,
  type LabRun,
} from "./continuumLab";
import { LAB_TEST_FIXTURE_LABEL, LAB_TEST_FIXTURE_RUNS, LAB_TEST_FIXTURE_VERDICTS, fixtureInputJson } from "./continuumLabFixtures";

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));
const SHA_A = "a".repeat(40);
const SHA_E = "e".repeat(40);

/** A PASS as a real engine would report it. Built here only; not a fixture and not served. */
function hypotheticalRealPass(): LabRun {
  const base = clone(LAB_TEST_FIXTURE_RUNS.find((r) => r.runId === "lab-tf-pass-without-engine-24h")!);
  base.runId = "lab-hypothetical-real-pass-24h";
  base.fixture = { ...base.fixture, kind: "experiment", label: "hypothetical experiment" };
  base.reference = { ...base.reference, provenance: "real-engine", appSha: SHA_A };
  base.continuum = { ...base.continuum, provenance: "real-engine", appSha: SHA_A, engineSha: SHA_E, engineMode: "continuous" };
  return base;
}

describe("vocabulary matches the reference engine", () => {
  it("resources and buildings are exactly those of shared/territory.ts", () => {
    expect([...LAB_RESOURCES]).toEqual([...TERRITORY_RESOURCES]);
    expect([...LAB_BUILDINGS]).toEqual([...BUILDING_TYPES]);
    expect(LAB_COMPARED_PATHS).toHaveLength(14);
  });
});

describe("decimals are exact strings with an explicit scale", () => {
  it("accepts only canonical decimals whose fraction length equals the scale", () => {
    expect(isLabDecimal({ value: "12.500000", scale: 6 })).toBe(true);
    expect(isLabDecimal({ value: "3", scale: 0 })).toBe(true);
    expect(isLabDecimal({ value: "-0.000010", scale: 6 })).toBe(true);
    for (const bad of [
      { value: "12.5", scale: 6 },
      { value: "012.5", scale: 1 },
      { value: "-0.000", scale: 3 },
      { value: "1e3", scale: 0 },
      { value: 12.5, scale: 1 },
      { value: "1.0", scale: 19 },
    ]) expect(isLabDecimal(bad)).toBe(false);
  });

  it("subtracts exactly, with no float64 on the way", () => {
    expect(labDecimalSub({ value: "0.3", scale: 1 }, { value: "0.1", scale: 1 }).value).toBe("0.2");
    expect(labDecimalSub({ value: "119.999990", scale: 6 }, { value: "120.000000", scale: 6 }).value).toBe("-0.000010");
    expect(labDecimalSub({ value: "1", scale: 0 }, { value: "0.25", scale: 2 })).toEqual({ value: "0.75", scale: 2 });
    expect(labDecimalSub({ value: "9007199254740993", scale: 0 }, { value: "1", scale: 0 }).value).toBe("9007199254740992");
    expect(labDecimalSub({ value: "1", scale: 0 }, { value: "2", scale: 0 }).value).toBe("-1");
  });
});

describe("TEST FIXTURE runs: deterministic, labelled, never experimental PASS", () => {
  it("has the seven frozen ids, unique and well-formed", () => {
    const ids = LAB_TEST_FIXTURE_RUNS.map((r) => r.runId);
    expect(ids).toEqual(Object.keys(LAB_TEST_FIXTURE_VERDICTS));
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(LAB_RUN_ID_PATTERN);
  });

  it.each(LAB_TEST_FIXTURE_RUNS.map((r) => [r.runId, r] as const))("%s evaluates to its expected verdict", (runId, run) => {
    const e = evaluateLabRun(clone(run)); // over the wire: JSON only
    expect(e.verdict).toBe(LAB_TEST_FIXTURE_VERDICTS[runId]);
    expect(e.verdict).not.toBe("EXPERIMENTAL_PASS");
    expect(e.testFixture).toBe(true);
    expect(run.fixture.label.startsWith(LAB_TEST_FIXTURE_LABEL)).toBe(true);
    expect(run.reference.provenance).toBe("fixture");
    expect(run.continuum.provenance).toBe("fixture");
    if (e.verdict === "TEST_FIXTURE") expect(e.problems).toEqual([]);
  });

  it("each fixture hash is the sha256 of its declared input", () => {
    for (const run of LAB_TEST_FIXTURE_RUNS) {
      const h = createHash("sha256").update(fixtureInputJson(run.fixture.id)).digest("hex");
      expect(run.fixture.hash).toBe(`sha256:${h}`);
    }
  });

  it("covers every negative state the panel must show", () => {
    expect(new Set(LAB_TEST_FIXTURE_RUNS.map((r) => r.status))).toEqual(
      new Set(["MISMATCH", "UNSUPPORTED", "UNAVAILABLE", "FAILED", "TIMEOUT", "PASS"]),
    );
    const kinds = new Set(LAB_TEST_FIXTURE_RUNS.flatMap((r) => r.diffs.map((x) => x.kind)));
    expect(kinds).toEqual(new Set(["numeric", "semantic", "unsupported"]));
  });

  it("the PASS claim without a real engine is refused, with the reasons", () => {
    const e = evaluateLabRun(LAB_TEST_FIXTURE_RUNS.find((r) => r.runId === "lab-tf-pass-without-engine-24h"));
    expect(e.verdict).toBe("CONTRACT_VIOLATION");
    expect(e.problems.join("\n")).toMatch(/deliberate test fixture cannot pass/);
    expect(e.problems.join("\n")).toMatch(/not run by the real engine/);
    expect(e.problems.join("\n")).toMatch(/engineSha missing/);
  });

  it("serialised fixtures carry no file path", () => {
    const text = JSON.stringify(LAB_TEST_FIXTURE_RUNS);
    expect(text).not.toMatch(/[A-Za-z]:[\\/]|\\\\|\/Users\/|\/home\//);
  });
});

describe("the green rule: only a real engine at a pinned source", () => {
  it("a complete real-engine PASS (built in this test) is EXPERIMENTAL_PASS", () => {
    expect(evaluateLabRun(hypotheticalRealPass())).toMatchObject({ verdict: "EXPERIMENTAL_PASS", testFixture: false, problems: [] });
  });

  it.each([
    ["continuum provenance mock", (r: LabRun) => { r.continuum.provenance = "mock"; }],
    ["continuum provenance fixture", (r: LabRun) => { r.continuum.provenance = "fixture"; }],
    ["reference not run by the real engine", (r: LabRun) => { r.reference.provenance = "fixture"; }],
    ["engineSha missing", (r: LabRun) => { r.continuum.engineSha = null; }],
    ["appSha missing", (r: LabRun) => { r.reference.appSha = null; }],
    ["sides on different app commits", (r: LabRun) => { r.continuum.appSha = "b".repeat(40); }],
    ["continuum unavailable", (r: LabRun) => { r.continuum.available = false; r.continuum.state = null; r.continuum.unavailableReason = "x"; }],
    ["one numeric difference", (r: LabRun) => {
      r.diffs = [{ path: "stock.iron", kind: "numeric", reference: { value: "1", scale: 0 }, continuum: { value: "2", scale: 0 }, rawResidual: "1", semanticReason: null, sameFloat64: false }];
      r.parity.exact -= 1; r.parity.differing = 1;
    }],
    ["an unsupported field listed", (r: LabRun) => { r.unsupported = ["rewardProgress"]; }],
    ["not every field compared", (r: LabRun) => { r.parity.compared -= 1; r.parity.exact -= 1; }],
    ["a deliberate test fixture", (r: LabRun) => { r.fixture.kind = "deliberate-test"; }],
  ])("%s: CONTRACT_VIOLATION, never green", (_label, mutate) => {
    const r = hypotheticalRealPass();
    mutate(r);
    const e = evaluateLabRun(r);
    expect(e.verdict).toBe("CONTRACT_VIOLATION");
    expect(e.problems.length).toBeGreaterThan(0);
  });
});

describe("consistency rules for the other statuses", () => {
  const mismatch = () => clone(LAB_TEST_FIXTURE_RUNS[0]);

  it("a numeric diff whose rawResidual is not continuum - reference is a violation", () => {
    const r = mismatch();
    r.diffs[0].rawResidual = "-0.00001"; // right number, wrong scale: not the exact canonical residual
    expect(evaluateLabRun(r).verdict).toBe("CONTRACT_VIOLATION");
  });

  it("parity that disagrees with the diffs is a violation", () => {
    const r = mismatch();
    r.parity.differing = 0;
    r.parity.exact += 1;
    expect(evaluateLabRun(r).verdict).toBe("CONTRACT_VIOLATION");
  });

  it("a MISMATCH with no difference is a violation", () => {
    const r = mismatch();
    r.diffs = [];
    r.parity = { compared: 14, exact: 14, differing: 0, unsupported: 0 };
    expect(evaluateLabRun(r).verdict).toBe("CONTRACT_VIOLATION");
  });

  it("FAILED and TIMEOUT need a reason; UNAVAILABLE needs the continuum side off", () => {
    const failed = clone(LAB_TEST_FIXTURE_RUNS.find((r) => r.status === "FAILED")!);
    failed.reason = null;
    expect(evaluateLabRun(failed).verdict).toBe("CONTRACT_VIOLATION");
    const un = clone(LAB_TEST_FIXTURE_RUNS.find((r) => r.status === "UNAVAILABLE")!);
    un.continuum.unavailableReason = null;
    expect(evaluateLabRun(un).verdict).toBe("CONTRACT_VIOLATION");
  });

  it("the horizon must match targetMs - t0Ms", () => {
    const r = mismatch();
    r.horizon = "7d";
    expect(evaluateLabRun(r).verdict).toBe("CONTRACT_VIOLATION");
  });
});

describe("INVALID: the shape is not continuum-lab/2", () => {
  it.each([
    ["wrong schema", (r: any) => { r.schema = "continuum-lab/1"; }],
    ["unknown status", (r: any) => { r.status = "OK"; }],
    ["a quantity as a float", (r: any) => { r.reference.state.stock.iron = 120; }],
    ["a decimal whose scale lies", (r: any) => { r.reference.state.stock.iron = { value: "120.0", scale: 6 }; }],
    ["a diff path outside the compared fields", (r: any) => { r.diffs[0].path = "player.wallet"; }],
    ["an evidence path instead of an id", (r: any) => { r.evidenceRef = "C:\\private\\run.json"; }],
    ["an evidence ref that climbs", (r: any) => { r.evidenceRef = "..secret"; }],
    ["a run id outside the pattern", (r: any) => { r.runId = "../etc"; }],
    ["a fixture hash that is not sha256", (r: any) => { r.fixture.hash = "md5:abc"; }],
  ])("%s", (_label, mutate) => {
    const r = clone(LAB_TEST_FIXTURE_RUNS[0]) as any;
    mutate(r);
    const e = evaluateLabRun(r);
    expect(e.verdict).toBe("INVALID");
    expect(e.run).toBeNull();
  });

  it("null, a string and an empty object are INVALID", () => {
    for (const raw of [null, "PASS", {}]) expect(evaluateLabRun(raw).verdict).toBe("INVALID");
  });
});

describe("gate and interface", () => {
  const on = { CONTINUUM_LOCAL_LAB: "true", APP_ENV: "local", NODE_ENV: "development" };

  it("is on only with the flag, a local env, not production, and a loopback request", () => {
    expect(continuumLabEnabled(on, true)).toBe(true);
    expect(continuumLabEnabled(on, false)).toBe(false);
    expect(continuumLabEnabled({ ...on, CONTINUUM_LOCAL_LAB: "1" }, true)).toBe(false);
    expect(continuumLabEnabled({ ...on, CONTINUUM_LOCAL_LAB: undefined }, true)).toBe(false);
    expect(continuumLabEnabled({ ...on, APP_ENV: "testnet" }, true)).toBe(false);
    expect(continuumLabEnabled({ ...on, NODE_ENV: "production" }, true)).toBe(false);
  });

  it("exposes three read-only paths and encodes the run id", () => {
    expect(LAB_API.status).toBe("/api/dev/continuum/status");
    expect(LAB_API.runs).toBe("/api/dev/continuum/runs");
    expect(LAB_API.run("lab-tf-timeout-24h")).toBe("/api/dev/continuum/runs/lab-tf-timeout-24h");
    expect(LAB_API.run("a/b")).toBe("/api/dev/continuum/runs/a%2Fb");
    expect(CONTINUUM_LAB_SCHEMA).toBe("continuum-lab/2");
  });
});

describe("continuum-lab/2: each compared field is reported at most once (Kilo FI 1)", () => {
  it("a duplicate difference path is a CONTRACT_VIOLATION, even on a test fixture", () => {
    const run = clone(LAB_TEST_FIXTURE_RUNS.find((r) => r.runId === "lab-tf-mismatch-iron-24h")!);
    expect(evaluateLabRun(run).verdict).toBe("TEST_FIXTURE");
    run.diffs = [run.diffs[0], clone(run.diffs[0])];
    run.parity = { ...run.parity, exact: run.parity.exact - 1, differing: run.parity.differing + 1 };
    const e = evaluateLabRun(run);
    expect(e.verdict).toBe("CONTRACT_VIOLATION");
    expect(e.problems).toContain("diffs[1]: stock.iron is already reported");
  });
});

describe("continuum-lab/2 numeric representation: the reference is the exact value of its float64, never a rendering", () => {
  it("float64ExactDecimal writes the double's exact binary value in decimal", () => {
    expect(float64ExactDecimal(0.1)).toEqual({ value: "0.1000000000000000055511151231257827021181583404541015625", scale: 55 });
    const iron = float64ExactDecimal(416.32);
    expect(iron.value.startsWith("416.31999999999999")).toBe(true);
    expect(Number(iron.value)).toBe(416.32);
    expect(isLabDecimal(iron)).toBe(true);
    expect(float64ExactDecimal(457)).toEqual({ value: "457", scale: 0 });
    expect(float64ExactDecimal(-0)).toEqual({ value: "0", scale: 0 });
    expect(float64ExactDecimal(-0.5)).toEqual({ value: "-0.5", scale: 1 });
    expect(float64ExactDecimal(Number.MIN_VALUE).scale).toBe(1074);
    expect(float64ExactDecimal(Number.MAX_VALUE).value).toMatch(/^1797693134862315708\d{290}$/);
    expect(() => float64ExactDecimal(Number.NaN)).toThrow();
    expect(() => float64ExactDecimal(Number.POSITIVE_INFINITY)).toThrow();
  });

  it("decimals may carry up to 1074 fraction digits (any finite double), not more", () => {
    expect(LAB_DECIMAL_MAX_SCALE).toBe(1074);
    expect(isLabDecimal({ value: `0.${"0".repeat(1073)}1`, scale: 1074 })).toBe(true);
    expect(isLabDecimal({ value: `0.${"0".repeat(1074)}1`, scale: 1075 })).toBe(false);
  });

  it("a float64 reference rendered short (416.32) is a contract violation: it rounds away the residual", () => {
    const run = hypotheticalRealPass();
    run.reference.state!.stock.iron = { value: "416.32", scale: 2 };
    run.continuum.state!.stock.iron = { value: "416.320000", scale: 6 };
    const e = evaluateLabRun(run);
    expect(e.verdict).toBe("CONTRACT_VIOLATION");
    expect(e.problems.join(" ")).toMatch(/exact value of a float64/);
  });

  it("PASS requires the two states to be identical, quantity by quantity, exactly", () => {
    const run = hypotheticalRealPass();
    run.reference.state!.stock.iron = float64ExactDecimal(416.32);
    run.continuum.state!.stock.iron = { value: "416.320000", scale: 6 };
    const e = evaluateLabRun(run);
    expect(e.verdict).toBe("CONTRACT_VIOLATION");
    expect(e.problems.join(" ")).toMatch(/stock\.iron/);
  });

  it("a numeric diff states sameFloat64, recomputed by the contract; true is a diagnostic, never a pass", () => {
    const run = hypotheticalRealPass();
    const ref = float64ExactDecimal(416.32);
    const cont = { value: "416.320000", scale: 6 };
    run.status = "MISMATCH";
    run.reference.state!.stock.iron = ref;
    run.continuum.state!.stock.iron = cont;
    run.parity = { compared: 14, exact: 13, differing: 1, unsupported: 0 };
    const diff = { path: "stock.iron", kind: "numeric" as const, reference: ref, continuum: cont, rawResidual: labDecimalSub(cont, ref).value, semanticReason: null, sameFloat64: true };
    run.diffs = [diff];
    expect(diff.rawResidual).toMatch(/^0\.00000000000000682121026329696178436279296875$/);
    expect(evaluateLabRun(run).verdict).toBe("MISMATCH");
    run.diffs = [{ ...diff, sameFloat64: false }];
    expect(evaluateLabRun(run).problems.join(" ")).toMatch(/sameFloat64/);
    const { sameFloat64: _omit, ...missing } = diff;
    run.diffs = [missing as never];
    expect(evaluateLabRun(run).verdict).not.toBe("EXPERIMENTAL_PASS");
    expect(evaluateLabRun(run).problems.join(" ")).toMatch(/sameFloat64/);
  });
});

describe("continuum-lab/2 state agreement: the diffs describe the two states, completely and truthfully (2026-12-25)", () => {
  /** A valid MISMATCH: iron differs by 0.000010, and diffs and states agree. */
  const mismatch = () => {
    const run = hypotheticalRealPass();
    run.status = "MISMATCH";
    run.continuum.state!.stock.iron = { value: "119.999990", scale: 6 };
    run.parity = { compared: 14, exact: 13, differing: 1, unsupported: 0 };
    run.diffs = [{ path: "stock.iron", kind: "numeric", reference: { value: "120.000000", scale: 6 }, continuum: { value: "119.999990", scale: 6 }, rawResidual: "-0.000010", semanticReason: null, sameFloat64: false }];
    return run;
  };
  /** A valid semantic MISMATCH: the exact reward progress is a fraction no decimal can hold. */
  const fraction = () => {
    const run = hypotheticalRealPass();
    const reference = float64ExactDecimal(3.8265306122448974);
    run.status = "MISMATCH";
    run.reference.state!.rewardProgress = reference;
    run.continuum.state!.rewardProgress = { value: "0", scale: 0 };
    run.parity = { compared: 14, exact: 13, differing: 1, unsupported: 0 };
    run.diffs = [{ path: "rewardProgress", kind: "semantic", reference, continuum: "375/98", rawResidual: null, semanticReason: "The exact reward progress is the fraction 375/98.", sameFloat64: null }];
    return run;
  };
  const refused = (run: LabRun, problem: RegExp) => {
    const e = evaluateLabRun(run);
    expect(e.verdict).toBe("CONTRACT_VIOLATION");
    expect(e.problems.join("\n")).toMatch(problem);
  };

  it("controls: the unaltered runs keep their verdicts", () => {
    expect(evaluateLabRun(mismatch())).toMatchObject({ verdict: "MISMATCH", problems: [] });
    expect(evaluateLabRun(fraction())).toMatchObject({ verdict: "MISMATCH", problems: [] });
    expect(evaluateLabRun(hypotheticalRealPass())).toMatchObject({ verdict: "EXPERIMENTAL_PASS", problems: [] });
  });

  it.each([
    ["stock.fuel", (r: LabRun) => { r.continuum.state!.stock.fuel = { value: "7", scale: 0 }; }],
    ["buildings.mine", (r: LabRun) => { r.continuum.state!.buildings.mine = 3; }],
    ["construction", (r: LabRun) => { r.continuum.state!.construction = { type: "mine", level: 3, startedAtMs: r.t0Ms, completesAtMs: r.targetMs }; }],
    ["rewardProgress", (r: LabRun) => { r.continuum.state!.rewardProgress = { value: "1", scale: 0 }; }],
  ] as const)("a state difference at %s that no diff reports is refused", (path, alter) => {
    const run = mismatch();
    alter(run);
    refused(run, new RegExp(`the states differ at ${path.replace(".", "\\.")} but no difference is reported`));
  });

  it("listing a field as unsupported does not excuse an unreported difference", () => {
    const run = mismatch();
    run.continuum.state!.stock.fuel = { value: "7", scale: 0 };
    run.unsupported = ["stock.fuel"];
    refused(run, /the states differ at stock\.fuel/);
  });

  it("a displayed state value that is not the one in its diff is refused, on either side", () => {
    const c = mismatch();
    c.continuum.state!.stock.iron = { value: "7", scale: 0 };
    refused(c, /diffs\[0\]: continuum is not the value in its state/);
    const r = mismatch();
    r.reference.state!.stock.iron = { value: "121", scale: 0 };
    refused(r, /diffs\[0\]: reference is not the value in its state/);
  });

  it("an invented but self-consistent pair of values is refused", () => {
    const run = mismatch();
    run.diffs = [{ ...run.diffs[0], reference: { value: "1", scale: 0 }, continuum: { value: "3", scale: 0 }, rawResidual: "2" }];
    refused(run, /is not the value in its state/);
  });

  it("a building level in a diff must be the level in the state", () => {
    const run = mismatch();
    run.continuum.state!.buildings.mine = 1;
    run.parity = { compared: 14, exact: 12, differing: 2, unsupported: 0 };
    const level = { path: "buildings.mine", kind: "numeric" as const, reference: { value: "2", scale: 0 }, continuum: { value: "1", scale: 0 }, rawResidual: "-1", semanticReason: null, sameFloat64: false };
    run.diffs = [run.diffs[0], level];
    expect(evaluateLabRun(run).verdict).toBe("MISMATCH");
    run.diffs = [run.diffs[0], { ...level, continuum: { value: "0", scale: 0 }, rawResidual: "-2" }];
    refused(run, /diffs\[1\]: continuum is not the value in its state/);
  });

  it("a semantic difference is refused when the two states are the same there", () => {
    const run = mismatch();
    run.parity = { compared: 14, exact: 12, differing: 2, unsupported: 0 };
    run.diffs = [run.diffs[0], { path: "construction", kind: "semantic", reference: "a", continuum: "b", rawResidual: null, semanticReason: "They disagree.", sameFloat64: null }];
    refused(run, /diffs\[1\]: the states do not differ at construction/);
  });

  it("a fraction edited on its own (375/98 -> 1/3) no longer agrees with its reason", () => {
    const run = fraction();
    run.diffs[0].continuum = "1/3";
    refused(run, /semanticReason does not name the fraction 1\/3/);
    const longer = fraction();
    longer.diffs[0].continuum = "75/98"; // "375/98" contains it: the whole fraction must be named
    refused(longer, /semanticReason does not name the fraction 75\/98/);
  });

  it("an exact text on a quantity must be a fraction with no terminating decimal, and the state then holds only the zero placeholder", () => {
    const quarter = fraction();
    quarter.diffs[0] = { ...quarter.diffs[0], continuum: "1/4", semanticReason: "The fraction 1/4." };
    refused(quarter, /1\/4 terminates in decimal/);
    const words = fraction();
    words.diffs[0].continuum = "about four";
    refused(words, /must be a fraction/);
    const shown = fraction();
    shown.continuum.state!.rewardProgress = { value: "7", scale: 0 };
    refused(shown, /placeholder/);
  });

  // The contract sees one file. Forging the fraction AND its reason is consistent, so only the trusted manifest
  // (server/continuumLab/recordedRuns.ts) can refuse it. This test records that limit; it is not a wish.
  it("LIMIT: a consistent forgery of the fraction and its reason still satisfies the contract", () => {
    const run = fraction();
    run.diffs[0] = { ...run.diffs[0], continuum: "1/3", semanticReason: "The exact reward progress is the fraction 1/3." };
    expect(evaluateLabRun(run).verdict).toBe("MISMATCH");
  });
});

describe("continuum-lab/2 settlement time: a result is taken at the target (2026-12-25)", () => {
  const refused = (run: LabRun, problem: RegExp) => {
    const e = evaluateLabRun(run);
    expect(e.verdict).toBe("CONTRACT_VIOLATION");
    expect(e.problems.join("\n")).toMatch(problem);
  };
  it.each(["reference", "continuum"] as const)("PASS: the %s state must be at targetMs", (side) => {
    const run = hypotheticalRealPass();
    run[side].state!.atMs = run.t0Ms;
    refused(run, new RegExp(`${side} state is not at targetMs`));
  });
  it("PASS: two sides that stopped at the same earlier instant agree with each other but did not finish", () => {
    const run = hypotheticalRealPass();
    for (const s of [run.reference, run.continuum]) s.state!.accruedAtMs = "1";
    refused(run, /reference settlement did not reach targetMs/);
  });
  it("a MISMATCH cannot rest on a reference that did not settle to the target", () => {
    const run = hypotheticalRealPass();
    run.status = "MISMATCH";
    run.reference.state!.accruedAtMs = run.t0Ms;
    run.parity = { compared: 14, exact: 13, differing: 1, unsupported: 0 };
    run.diffs = [{ path: "accruedAtMs", kind: "numeric", reference: { value: run.t0Ms, scale: 0 }, continuum: { value: run.targetMs, scale: 0 }, rawResidual: "86400000", semanticReason: null, sameFloat64: false }];
    refused(run, /reference settlement did not reach targetMs/);
  });
  it("an engine that honestly reports stopping early is a MISMATCH that shows it, not a violation", () => {
    const run = hypotheticalRealPass();
    const early = String(BigInt(run.targetMs) - 3_600_000n);
    run.status = "MISMATCH";
    run.continuum.state!.atMs = early;
    run.continuum.state!.accruedAtMs = early;
    run.parity = { compared: 14, exact: 13, differing: 1, unsupported: 0 };
    run.diffs = [{ path: "accruedAtMs", kind: "numeric", reference: { value: run.targetMs, scale: 0 }, continuum: { value: early, scale: 0 }, rawResidual: "-3600000", semanticReason: null, sameFloat64: false }];
    expect(evaluateLabRun(run)).toMatchObject({ verdict: "MISMATCH", problems: [] });
  });
});
