import { describe, expect, it } from "vitest";
import { LAB_TEST_FIXTURE_LABEL } from "@shared/continuumLabFixtures";
import { buildRunView } from "./viewModel";
import { float64ExactDecimal, labDecimalSub } from "@shared/continuumLab";
import { dec, fixtureRun, syntheticAtHorizon, syntheticNumericMismatch, syntheticRealEnginePass, syntheticSemanticFraction, syntheticUnsupportedExperiment } from "./testSupport";

const row = (v: ReturnType<typeof buildRunView>, path: string) => v.rows.find((r) => r.path === path)!;

describe("the green state: only the full contract rule", () => {
  it("a synthetic real-engine PASS built in this test is green, with every field exact", () => {
    const v = buildRunView(syntheticRealEnginePass());
    expect(v.verdict).toBe("EXPERIMENTAL_PASS");
    expect(v.tone).toBe("green");
    expect(v.testFixture).toBe(false);
    expect(v.rows).toHaveLength(14);
    expect(v.rows.every((r) => r.marker === "none")).toBe(true);
    expect(v.parity).toBe("14 compared · 14 exact · 0 differing · 0 unsupported");
  });
  it("is never green for a mock or fixture engine claiming PASS", () => {
    const run = syntheticRealEnginePass();
    run.continuum.provenance = "mock";
    const v = buildRunView(run);
    expect(v.verdict).toBe("CONTRACT_VIOLATION");
    expect(v.tone).toBe("red");
    expect(v.problems.join(" ")).toMatch(/real engine/i);
  });
  it("the shared fixture that claims PASS is a contract violation, still labelled a test fixture", () => {
    const v = buildRunView(fixtureRun("lab-tf-pass-without-engine-24h"));
    expect(v.verdict).toBe("CONTRACT_VIOLATION");
    expect(v.tone).toBe("red");
    expect(v.testFixture).toBe(true);
    expect(v.testFixtureLabel).toBe(LAB_TEST_FIXTURE_LABEL);
  });
  it("is red, not green, when the values differ where the run reports no difference", () => {
    const run = syntheticRealEnginePass();
    run.continuum.state!.stock.iron = dec("120.000001");
    const v = buildRunView(run);
    expect(v.verdict).toBe("CONTRACT_VIOLATION");
    expect(v.tone).toBe("red");
    expect(v.unreportedDifferences).toEqual(["stock.iron"]);
    expect(row(v, "stock.iron").marker).toBe("unreported");
  });
  it("treats 1.0 and 1.00 as the same quantity (exact, not string equality)", () => {
    const run = syntheticRealEnginePass();
    run.reference.state!.stock.fuel = dec("61.0");
    run.continuum.state!.stock.fuel = dec("61.000");
    expect(buildRunView(run).verdict).toBe("EXPERIMENTAL_PASS");
  });
});

describe("every deliberate test fixture is a labelled test, never green", () => {
  it.each([
    "lab-tf-mismatch-iron-24h", "lab-tf-semantic-construction-24h", "lab-tf-unsupported-reward-24h",
    "lab-tf-unavailable-engine-24h", "lab-tf-failed-adapter-24h", "lab-tf-timeout-24h",
  ])("%s", (id) => {
    const v = buildRunView(fixtureRun(id));
    expect(v.verdict).toBe("TEST_FIXTURE");
    expect(v.testFixture).toBe(true);
    expect(v.testFixtureLabel).toBe(LAB_TEST_FIXTURE_LABEL);
    expect(v.tone).not.toBe("green");
  });
});

describe("differences are shown in full, exactly as reported", () => {
  it("numeric: both values as strings, the raw residual, the row marked", () => {
    const v = buildRunView(fixtureRun("lab-tf-mismatch-iron-24h"));
    expect(row(v, "stock.iron")).toMatchObject({ reference: "120.000000", continuum: "119.999990", marker: "numeric", residual: "-0.000010" });
    expect(v.diffs).toEqual([expect.objectContaining({ path: "stock.iron", kind: "numeric", residual: "-0.000010", reason: null })]);
    expect(v.rows.filter((r) => r.marker !== "none")).toHaveLength(1);
  });
  it("semantic: the reason is shown and there is no residual", () => {
    const v = buildRunView(fixtureRun("lab-tf-semantic-construction-24h"));
    const d = v.diffs.find((x) => x.path === "construction")!;
    expect(d.kind).toBe("semantic");
    expect(d.residual).toBeNull();
    expect(d.reason).toMatch(/completion/);
    expect(row(v, "construction").marker).toBe("semantic");
    expect(row(v, "buildings.mine")).toMatchObject({ reference: "2", continuum: "1", marker: "numeric", residual: "-1" });
  });
  it("unsupported: the field is listed and amber, never a pass", () => {
    const v = buildRunView(fixtureRun("lab-tf-unsupported-reward-24h"));
    expect(v.unsupported).toEqual(["rewardProgress"]);
    expect(row(v, "rewardProgress").marker).toBe("unsupported");
    expect(v.tone).toBe("test");
  });
  it("a decimal is never rewritten through a number", () => {
    const run = fixtureRun("lab-tf-mismatch-iron-24h");
    run.reference.state!.stock.crystal = dec("0.1");
    run.continuum.state!.stock.crystal = dec("0.1");
    run.reference.state!.stock.food = dec("0.30000000000000004");
    run.continuum.state!.stock.food = dec("0.30000000000000004");
    const v = buildRunView(run);
    expect(row(v, "stock.crystal").reference).toBe("0.1");
    expect(row(v, "stock.food").reference).toBe("0.30000000000000004");
  });
  it("an object smuggled into a diff value is not rendered", () => {
    const run = fixtureRun("lab-tf-semantic-construction-24h");
    (run.diffs[1] as unknown as { reference: unknown }).reference = { sourcePath: "C:/private/engine.ts" };
    const v = buildRunView(run);
    expect(JSON.stringify(v)).not.toContain("private");
    expect(v.diffs.find((d) => d.path === "construction")!.reference).toBe("[invalid value]");
  });
});

describe("unavailable, failed and timed-out runs", () => {
  it("UNAVAILABLE keeps the reference column and says why the continuum side is empty", () => {
    const v = buildRunView(fixtureRun("lab-tf-unavailable-engine-24h"));
    expect(row(v, "stock.iron").reference).toBe("120.000000");
    expect(row(v, "stock.iron").continuum).toBe("unavailable");
    expect(v.unavailable.continuum).toMatch(/No external engine/);
    expect(v.unavailable.reference).toBeNull();
  });
  it.each([["lab-tf-failed-adapter-24h", /rejected/], ["lab-tf-timeout-24h", /5000 ms/]])("%s shows its reason", (id, re) => {
    const v = buildRunView(fixtureRun(id));
    // visible either as the recorded reason or, when identical, only as the unavailable reason
    expect(`${v.reason ?? ""} ${v.unavailable.continuum ?? ""}`).toMatch(re);
    expect(row(v, "stock.iron").continuum).toBe("unavailable");
  });
});

describe("invalid input", () => {
  it("an unknown status or schema is INVALID and shows no rows", () => {
    const a = fixtureRun("lab-tf-timeout-24h"); (a as unknown as { status: string }).status = "GREEN";
    const b = fixtureRun("lab-tf-timeout-24h"); (b as unknown as { schema: string }).schema = "continuum-lab/1";
    for (const raw of [a, b, null, "x", {}]) {
      const v = buildRunView(raw);
      expect(v.verdict).toBe("INVALID");
      expect(v.tone).toBe("red");
      expect(v.rows).toEqual([]);
    }
  });
});

describe("versions and timing", () => {
  it("shows both sides' pins and reports a missing one as not reported", () => {
    const v = buildRunView(fixtureRun("lab-tf-mismatch-iron-24h"));
    const app = v.versions.find((x) => x.label === "App commit")!;
    expect(app).toMatchObject({ reference: "not reported", continuum: "not reported" });
    expect(v.versions.find((x) => x.label === "Engine commit")!.continuum).toBe("not reported");
    expect(v.versions.find((x) => x.label === "Provenance")).toMatchObject({ reference: "fixture", continuum: "fixture" });
    expect(v.fixture).toMatchObject({ id: "tf-mismatch-iron", kind: "deliberate-test" });
    expect(v.meta.map((m) => m.label)).toEqual(expect.arrayContaining(["Schema", "Run", "Horizon", "Start (UTC)", "Target (UTC)", "Evidence"]));
  });
  it("shows the real pins of a synthetic PASS", () => {
    const v = buildRunView(syntheticRealEnginePass());
    expect(v.versions.find((x) => x.label === "Engine commit")!.continuum).toBe("b".repeat(40));
    expect(v.versions.find((x) => x.label === "App commit")!.reference).toBe("a".repeat(40));
  });
  it("shows compute, adapter and total separately, as given, and never a ratio", () => {
    const v = buildRunView(fixtureRun("lab-tf-mismatch-iron-24h"));
    const c = v.timing.find((t) => t.side === "Continuum")!;
    expect(c).toEqual({ side: "Continuum", compute: "0.950 ms", adapter: "0.310 ms", total: "1.260 ms" });
    expect(v.timing.find((t) => t.side === "Frontier reference")!.adapter).toBe("not measured");
    expect(JSON.stringify(v)).not.toMatch(/faster|slower|speed-?up|×|\bx faster/i);
    expect(v.timingNote).toMatch(/single territory/i);
  });
  it("an unavailable side has no timing", () => {
    const v = buildRunView(fixtureRun("lab-tf-unavailable-engine-24h"));
    expect(v.timing.find((t) => t.side === "Continuum")).toMatchObject({ compute: "not measured", adapter: "not measured", total: "not measured" });
  });
});

describe("nothing in the view carries a path", () => {
  it("serialised views of all shared fixtures contain no file path", () => {
    for (const id of ["lab-tf-mismatch-iron-24h", "lab-tf-semantic-construction-24h", "lab-tf-unsupported-reward-24h", "lab-tf-unavailable-engine-24h", "lab-tf-failed-adapter-24h", "lab-tf-timeout-24h", "lab-tf-pass-without-engine-24h"]) {
      expect(JSON.stringify(buildRunView(fixtureRun(id)))).not.toMatch(/[A-Za-z]:[\\/]|\/Users\/|\\\\/);
    }
  });
});

describe("unsupported fields (a recorded run whose engine does not model reward progress)", () => {
  const view = () => buildRunView(syntheticUnsupportedExperiment());
  it("shows UNSUPPORTED in the Continuum column, never the engine's placeholder value", () => {
    const r = row(view(), "rewardProgress");
    expect(r.continuum).toBe("UNSUPPORTED");
    expect(r.marker).toBe("unsupported");
    expect(r.reference).toBe("6");
  });
  it("shows UNSUPPORTED in the differences list too, not a dash or a number", () => {
    const d = view().diffs.find((x) => x.path === "rewardProgress")!;
    expect(d.continuum).toBe("UNSUPPORTED");
    expect(d.reference).toBe("6");
  });
  it("the verdict is UNSUPPORTED (amber), and the other 13 rows keep their exact values", () => {
    const v = view();
    expect(v.verdict).toBe("UNSUPPORTED");
    expect(v.tone).toBe("amber");
    expect(v.rows.filter((r) => r.marker === "none")).toHaveLength(13);
    expect(v.unreportedDifferences).toEqual([]);
  });
  it("the headline does not say the reference lacks support", () => {
    expect(view().headline).not.toMatch(/neither side/i);
    expect(view().headline).toMatch(/UNSUPPORTED/);
  });
  it("a path listed as unsupported without a diff entry also shows UNSUPPORTED on the Continuum side", () => {
    const run = syntheticUnsupportedExperiment();
    run.diffs = [];
    const v = buildRunView(run);
    expect(row(v, "rewardProgress").continuum).toBe("UNSUPPORTED");
    expect(row(v, "rewardProgress").marker).toBe("unsupported");
  });
});

describe("experiment or test fixture: always stated", () => {
  it("a recorded experiment with both engines real says so and is not labelled a test fixture", () => {
    const v = buildRunView(syntheticUnsupportedExperiment());
    expect(v.origin).toBe("experiment");
    expect(v.originLabel).toMatch(/^EXPERIMENT/);
    expect(v.originLabel).toMatch(/recorded/i);
    expect(v.testFixture).toBe(false);
  });
  it("an experiment whose Continuum side did not run says the engine did not run", () => {
    const run = syntheticUnsupportedExperiment();
    run.continuum = { ...run.continuum, available: false, unavailableReason: "a construction completes inside the window", engineSha: null, engineMode: null, originalRepresentation: null, state: null, timing: null };
    run.diffs = [];
    run.parity = { compared: 0, exact: 0, differing: 0, unsupported: 0 };
    run.unsupported = ["construction-boundary"];
    const v = buildRunView(run);
    expect(v.origin).toBe("experiment");
    expect(v.originLabel).toMatch(/did not run/i);
  });
  it("every shared fixture is a test fixture and never an experiment", () => {
    for (const id of ["lab-tf-mismatch-iron-24h", "lab-tf-unsupported-reward-24h", "lab-tf-pass-without-engine-24h"]) {
      const v = buildRunView(fixtureRun(id));
      expect(v.origin).toBe("test-fixture");
      expect(v.originLabel).toBe(LAB_TEST_FIXTURE_LABEL);
      expect(v.originLabel).not.toMatch(/^EXPERIMENT /);
    }
  });
  it("an invalid payload has no origin", () => {
    expect(buildRunView({ nope: 1 }).origin).toBe("none");
  });
  it("timing notes: an experiment's total includes process start-up; a fixture's timings are not measurements", () => {
    expect(buildRunView(syntheticUnsupportedExperiment()).timingNote).toMatch(/start-up/i);
    expect(buildRunView(fixtureRun("lab-tf-mismatch-iron-24h")).timingNote).toMatch(/not measurements/i);
    expect(buildRunView(syntheticUnsupportedExperiment()).timingNote).toMatch(/single territory/i);
  });
});

describe("provenance of a side that did not run", () => {
  it("says so next to the provenance, so a side that never ran is not shown as plain real-engine", () => {
    const run = syntheticUnsupportedExperiment();
    run.continuum = { ...run.continuum, available: false, unavailableReason: "a construction completes inside the window", engineSha: null, engineMode: null, originalRepresentation: null, state: null, timing: null };
    run.diffs = [];
    run.parity = { compared: 0, exact: 0, differing: 0, unsupported: 0 };
    run.unsupported = ["construction-boundary"];
    const prov = buildRunView(run).versions.find((x) => x.label === "Provenance")!;
    expect(prov.reference).toBe("real-engine");
    expect(prov.continuum).toBe("real-engine (did not run)");
  });
});

describe("a semantic difference on a decimal field: the diff holds the truth, not the state placeholder", () => {
  it("the row shows the exact value the difference reports, never the engine's placeholder 0", () => {
    const v = buildRunView(syntheticSemanticFraction());
    const r = row(v, "rewardProgress");
    expect(v.verdict).toBe("MISMATCH");
    expect(r.marker).toBe("semantic");
    expect(r.continuum).toBe("375/98");
    expect(r.reference).toBe("3.82653061224489743352705772849731147289276123046875");
  });
  it("a semantic difference on construction keeps the readable state text in the row", () => {
    const v = buildRunView(fixtureRun("lab-tf-semantic-construction-24h"));
    expect(row(v, "construction").continuum).toMatch(/level 2/);
  });
  it("a numeric difference keeps the state values in its row", () => {
    const v = buildRunView(fixtureRun("lab-tf-mismatch-iron-24h"));
    expect(row(v, "stock.iron").continuum).not.toBe("UNSUPPORTED");
    expect(row(v, "stock.iron").marker).toBe("numeric");
  });
});

describe("an unsupported field never shows a placeholder value", () => {
  /** SYNTHETIC, built in this test: the shape the real-engine adapter records when the engine does not model a field. */
  const unsupportedReward = () => {
    const run = syntheticRealEnginePass();
    run.status = "UNSUPPORTED";
    run.reason = "The engine does not model reward progress.";
    run.reference.state!.rewardProgress = dec("6");
    run.continuum.state!.rewardProgress = dec("0"); // the contract needs a decimal; this one is a placeholder
    run.parity = { compared: 14, exact: 13, differing: 0, unsupported: 1 };
    run.unsupported = ["rewardProgress"];
    run.diffs = [{ path: "rewardProgress", kind: "unsupported", reference: dec("6"), continuum: null, rawResidual: null, semanticReason: "not modelled", sameFloat64: null }];
    return run;
  };
  it("the Continuum cell reads UNSUPPORTED, not the placeholder 0", () => {
    const r = row(buildRunView(unsupportedReward()), "rewardProgress");
    expect(r.marker).toBe("unsupported");
    expect(r.continuum).toBe("UNSUPPORTED");
    expect(r.reference).toBe("6");
  });
  it("a path listed as unsupported without a diff entry is still shown as UNSUPPORTED", () => {
    const run = unsupportedReward();
    run.diffs = [];
    const r = row(buildRunView(run), "rewardProgress");
    expect(r.marker).toBe("unsupported");
    expect(r.continuum).toBe("UNSUPPORTED");
  });
  it("the verdict stays UNSUPPORTED (amber), never green", () => {
    const v = buildRunView(unsupportedReward());
    expect(v.verdict).toBe("UNSUPPORTED");
    expect(v.tone).toBe("amber");
  });
});

describe("an exact value without a terminating decimal is shown exactly", () => {
  it("a semantic difference on a numeric field shows the engine's exact text, not the placeholder", () => {
    /** SYNTHETIC, built in this test: the shape the adapter records for a fraction-only engine answer. */
    const run = syntheticRealEnginePass();
    run.status = "MISMATCH";
    run.reference.state!.rewardProgress = float64ExactDecimal(1 / 30); // continuum-lab/2: the double's exact value
    run.continuum.state!.rewardProgress = dec("0");
    run.parity = { compared: 14, exact: 13, differing: 1, unsupported: 0 };
    run.diffs = [{ path: "rewardProgress", kind: "semantic", reference: float64ExactDecimal(1 / 30), continuum: "1/30", rawResidual: null, semanticReason: "The fraction 1/30 has no terminating decimal.", sameFloat64: null }];
    const v = buildRunView(run);
    const r = row(v, "rewardProgress");
    expect(r.marker).toBe("semantic");
    expect(r.continuum).toBe("1/30");
    expect(v.verdict).toBe("MISMATCH");
  });
});

describe("continuum-lab/2: a representation-only difference is named, still red, never waived", () => {
  it("a numeric difference with sameFloat64 says so in the row and the difference list, and stays a MISMATCH", () => {
    /** SYNTHETIC, built in this test: what the adapter records for 416.32 against Frontier's float64. */
    const run = syntheticRealEnginePass();
    const ref = float64ExactDecimal(416.32);
    const cont = dec("416.320000");
    run.status = "MISMATCH";
    run.reference.state!.stock.iron = ref;
    run.continuum.state!.stock.iron = cont;
    run.parity = { compared: 14, exact: 13, differing: 1, unsupported: 0 };
    run.diffs = [{ path: "stock.iron", kind: "numeric", reference: ref, continuum: cont, rawResidual: "0.00000000000000682121026329696178436279296875", semanticReason: null, sameFloat64: true }];
    const v = buildRunView(run);
    expect(v.verdict).toBe("MISMATCH");
    expect(v.tone).toBe("red");
    const r = v.rows.find((x) => x.path === "stock.iron")!;
    expect(r.residual).toBe("0.00000000000000682121026329696178436279296875");
    expect(r.representation).toMatch(/same float64/i);
    expect(v.diffs[0].representation).toMatch(/same float64/i);
    expect(v.rows.find((x) => x.path === "stock.fuel")!.representation).toBeNull();
  });
});

describe("a missing measurement never looks like zero", () => {
  it("absent timings read 'not measured', never '0 ms'", () => {
    const run = syntheticRealEnginePass();
    run.continuum.timing = null;
    run.reference.timing = { computeMs: dec("0.200"), adapterMs: null, totalMs: dec("0.200") };
    const v = buildRunView(run);
    const cont = v.timing.find((t) => t.side === "Continuum")!;
    const ref = v.timing.find((t) => t.side === "Frontier reference")!;
    expect([cont.compute, cont.adapter, cont.total]).toEqual(["not measured", "not measured", "not measured"]);
    expect(ref.adapter).toBe("not measured");
    expect(ref.compute).toBe("0.200 ms");
  });
  it("a measured zero stays visibly a measurement, distinct from a missing one", () => {
    const run = syntheticRealEnginePass();
    run.reference.timing = { computeMs: dec("0"), adapterMs: null, totalMs: dec("0") };
    const ref = buildRunView(run).timing.find((t) => t.side === "Frontier reference")!;
    expect(ref.compute).toBe("0 ms");
    expect(ref.adapter).toBe("not measured");
  });
  it("a side that did not run has no timing figures at all", () => {
    const run = syntheticUnsupportedExperiment();
    run.continuum = { ...run.continuum, available: false, unavailableReason: "did not run", engineSha: null, engineMode: null, originalRepresentation: null, state: null, timing: null };
    run.diffs = []; run.parity = { compared: 0, exact: 0, differing: 0, unsupported: 0 }; run.unsupported = ["x"];
    const cont = buildRunView(run).timing.find((t) => t.side === "Continuum")!;
    expect(`${cont.compute} ${cont.adapter} ${cont.total}`).not.toMatch(/\d/);
  });
});

describe("duplicate difference paths (FI 1: the contract rejects them since continuum-lab/2; the panel says so too)", () => {
  const dup = () => {
    const run = fixtureRun("lab-tf-mismatch-iron-24h");
    run.diffs = [run.diffs[0], JSON.parse(JSON.stringify(run.diffs[0]))];
    return run;
  };
  it("is reported as a problem and can never be green", () => {
    const v = buildRunView(dup());
    expect(v.problems.join(" ")).toMatch(/more than once|duplicate/i);
    expect(v.tone).not.toBe("green");
  });
  it("still lists every reported difference", () => {
    expect(buildRunView(dup()).diffs).toHaveLength(2);
  });
});

describe("the verdict comes from the contract rule, never from the raw status (FI 2)", () => {
  it("a run whose raw status is PASS but which breaks the rules is red and has no exact-match wording", () => {
    const run = fixtureRun("lab-tf-pass-without-engine-24h");
    expect(run.status).toBe("PASS");
    const v = buildRunView(run);
    expect(v.tone).toBe("red");
    expect(v.headline).not.toMatch(/EXACT MATCH/);
  });
});

describe("correctness and performance are separate questions", () => {
  it("a green run keeps its performance numbers out of the verdict", () => {
    const run = syntheticRealEnginePass();
    run.continuum.timing = { computeMs: dec("999.000"), adapterMs: dec("999.000"), totalMs: dec("999.000") };
    const v = buildRunView(run);
    expect(v.verdict).toBe("EXPERIMENTAL_PASS");
    expect(v.headline).not.toMatch(/ms|fast|slow|speed/i);
  });
});

describe("pending evidence names the schema actually served", () => {
  it("says which schema the measurement is missing from, never an older one", async () => {
    const { LAB_PENDING_STATUS } = await import("./strings");
    const { CONTINUUM_LAB_SCHEMA } = await import("@shared/continuumLab");
    expect(LAB_PENDING_STATUS).toContain(CONTINUUM_LAB_SCHEMA);
  });
});

describe("continuum-lab/2: exact doubles, representation-only differences, invalid payloads", () => {
  const isolated = () => syntheticNumericMismatch([{ resource: "iron", frontier: 416.32, continuum: "416.320000" }]);
  it("a representation-only mismatch is still a red MISMATCH and says no difference is an exact match", () => {
    const v = buildRunView(isolated());
    expect(v.verdict).toBe("MISMATCH");
    expect(v.tone).toBe("red");
    expect(row(v, "stock.iron").marker).toBe("numeric");
    expect(v.representationSummary).toMatch(/1 of 1 difference/i);
    expect(v.representationSummary).toMatch(/same float64/i);
    expect(v.representationSummary).toMatch(/none is an exact (mathematical )?match/i);
  });
  it("counts only the differences that round to the same double", () => {
    const v = buildRunView(syntheticNumericMismatch([
      { resource: "iron", frontier: 416.32, continuum: "416.320000" },
      { resource: "fuel", frontier: 457, continuum: "457.500000" },
    ]));
    expect(v.verdict).toBe("MISMATCH");
    expect(v.representationSummary).toMatch(/1 of 2 differences/i);
    expect(row(v, "stock.iron").representation).not.toBeNull();
    expect(row(v, "stock.fuel").representation).toBeNull();
  });
  it("has no summary when no difference is representation-only", () => {
    expect(buildRunView(syntheticNumericMismatch([{ resource: "fuel", frontier: 457, continuum: "457.500000" }])).representationSummary).toBeNull();
    expect(buildRunView(syntheticRealEnginePass()).representationSummary).toBeNull();
  });
  it("shows the exact double verbatim, never shortened, and the raw residual unrounded", () => {
    const v = buildRunView(isolated());
    const exact = float64ExactDecimal(416.32).value;
    expect(exact.length).toBeGreaterThan(40);
    expect(row(v, "stock.iron").reference).toBe(exact);
    expect(row(v, "stock.iron").continuum).toBe("416.320000");
    expect(v.diffs[0].residual).toBe(labDecimalSub({ value: "416.320000", scale: 6 }, float64ExactDecimal(416.32)).value);
    expect(v.diffs[0].residual!.length).toBeGreaterThan(30);
  });
  it("a rounded float64 reference (not an exact double) can never be green, even if every field then looks equal", () => {
    const run = syntheticRealEnginePass();
    run.reference.state!.stock.iron = dec("416.32");
    run.continuum.state!.stock.iron = dec("416.320000");
    const v = buildRunView(run);
    expect(v.verdict).toBe("CONTRACT_VIOLATION");
    expect(v.tone).toBe("red");
    expect(v.problems.join(" ")).toMatch(/exact value of a float64/i);
  });
  it("a payload from the previous schema is INVALID and shows nothing", () => {
    const old = JSON.parse(JSON.stringify(syntheticRealEnginePass())) as Record<string, unknown>;
    old.schema = "continuum-lab/1";
    const v = buildRunView(old);
    expect(v.verdict).toBe("INVALID");
    expect(v.rows).toHaveLength(0);
    expect(v.headline).toMatch(/continuum-lab\/2/);
  });
  it("sameFloat64 claimed on a semantic difference is a contract violation and no indicator is shown", () => {
    const run = syntheticSemanticFraction();
    (run.diffs[0] as { sameFloat64: boolean | null }).sameFloat64 = true;
    const v = buildRunView(run);
    expect(v.verdict).toBe("CONTRACT_VIOLATION");
    expect(v.representationSummary).toBeNull();
    expect(v.rows.every((r) => r.representation === null)).toBe(true);
    expect(v.diffs.every((d) => d.representation === null)).toBe(true);
  });
  it("sameFloat64 claimed falsely on a numeric difference is a contract violation and shows no indicator", () => {
    const run = syntheticNumericMismatch([{ resource: "iron", frontier: 416.32, continuum: "416.330000" }]);
    (run.diffs[0] as { sameFloat64: boolean | null }).sameFloat64 = true;
    const v = buildRunView(run);
    expect(v.verdict).toBe("CONTRACT_VIOLATION");
    expect(v.tone).toBe("red");
    expect(row(v, "stock.iron").representation).toBeNull();
    expect(v.representationSummary).toBeNull();
  });
});

describe("an experiment that breaks the contract is not vouched for", () => {
  it("never says 'actual engines' once the run violates the result rules", () => {
    const run = syntheticRealEnginePass();
    run.targetMs = "1798848000001"; // breaks 'target minus start equals the horizon'
    const v = buildRunView(run);
    expect(v.verdict).toBe("CONTRACT_VIOLATION");
    expect(v.origin).toBe("experiment");
    expect(v.originLabel).not.toMatch(/actual engines/i);
    expect(v.originLabel).toMatch(/breaks the result rules/i);
  });
  it("a well-formed experiment still says so", () => {
    expect(buildRunView(syntheticRealEnginePass()).originLabel).toMatch(/actual engines/i);
  });
});

describe("headline grammar", () => {
  it("one differing field 'differs'; several 'differ'", () => {
    expect(buildRunView(syntheticNumericMismatch([{ resource: "fuel", frontier: 457, continuum: "457.500000" }])).headline).toBe("MISMATCH — 1 field differs");
    expect(buildRunView(syntheticNumericMismatch([{ resource: "fuel", frontier: 457, continuum: "457.500000" }, { resource: "food", frontier: 180, continuum: "181.000000" }])).headline).toBe("MISMATCH — 2 fields differ");
  });
});

describe("simulated time is stated with the verdict", () => {
  it.each([
    ["1h", "1 hour"], ["24h", "24 hours"], ["7d", "7 days"], ["30d", "30 days"],
  ] as const)("%s reads as %s, with its start and target", (h, words) => {
    const v = buildRunView(syntheticAtHorizon(h));
    expect(v.verdict).toBe("EXPERIMENTAL_PASS");
    expect(v.simulatedTime).toContain(`Simulated time: ${words}`);
    expect(v.simulatedTime).toContain("2027-01-01 00:00:00 UTC");
  });
  it("is not claimed for a run that breaks the contract or cannot be read", () => {
    const run = syntheticAtHorizon("7d"); run.targetMs = run.t0Ms;
    expect(buildRunView(run).simulatedTime).toBeNull();
    expect(buildRunView({}).simulatedTime).toBeNull();
  });
});

describe("the run's recorded reason", () => {
  it("two different texts (timeout fixture) are both kept", () => {
    const v = buildRunView(fixtureRun("lab-tf-timeout-24h"));
    expect(v.reason).toMatch(/exceeded the 5000 ms budget/);
    expect(v.unavailable.continuum).toMatch(/Timed out after 5000 ms/);
  });
  it("a reason identical to the unavailable reason is shown once", () => {
    const run = fixtureRun("lab-tf-failed-adapter-24h");
    expect(run.reason).toBe(run.continuum.unavailableReason);
    const v = buildRunView(run);
    expect(v.unavailable.continuum).toBe(run.reason);
    expect(v.reason).toBeNull();
  });
  it("a different reason is kept and labelled as the run's own", () => {
    const run = syntheticNumericMismatch([{ resource: "fuel", frontier: 457, continuum: "457.500000" }]);
    run.reason = "one field differs";
    const v = buildRunView(run);
    expect(v.reason).toBe("one field differs");
    expect(v.reasonLabel).toBe("Recorded reason");
  });
  it("on a run that breaks the contract it is labelled as an untrusted claim", () => {
    const run = syntheticRealEnginePass();
    run.reason = "everything matches";
    run.targetMs = run.t0Ms;
    const v = buildRunView(run);
    expect(v.verdict).toBe("CONTRACT_VIOLATION");
    expect(v.reasonLabel).toBe("The run's own claim (not trusted)");
  });
});
