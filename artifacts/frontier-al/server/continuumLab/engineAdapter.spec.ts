/**
 * Continuum Lab engine adapter. The reference side is Frontier's real settle(). Every "engine" in this file is a
 * STUB process written to a temp folder (no external engine code is involved): stubs prove the adapter's
 * reconciliation, refusal and failure handling, not anything about the real engine. The real engine is exercised
 * only by script/continuum-lab-record.ts.
 */
import { afterAll, describe, expect, it } from "vitest";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MAX_BUILDING_LEVEL, buildBlocker, settle, terrainOf, type BuildingType } from "@shared/territory";
import { evaluateLabRun, float64ExactDecimal, labDecimalSub } from "@shared/continuumLab";
import { engineInput, exactMicro, floatToDecimal, microToDecimal, runExperiment, ENGINE_ENTRY } from "./engineAdapter";
import { LAB_EXPERIMENTS } from "./experiments";

const APP = "a".repeat(40);
const ENG = "e".repeat(40);
const dirs: string[] = [];
afterAll(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }); });

/** A stub engine: a script at ENGINE_ENTRY that ignores its input and answers `body` (or misbehaves). */
function stubEngine(script: string): string {
  const dir = mkdtempSync(join(tmpdir(), "lab-stub-"));
  dirs.push(dir);
  writeFileSync(join(dir, ENGINE_ENTRY), `process.stdin.resume(); process.stdin.on("end", () => { ${script} });`);
  return dir;
}
const answer = (o: object) => stubEngine(`process.stdout.write(${JSON.stringify(JSON.stringify(o))});`);

const ONE_HOUR = LAB_EXPERIMENTS.find((e) => e.id === "ex-constant-rate-1h")!;
/** What a correct engine reports for ONE_HOUR, hand-computed: 40 + 376.32, 25 + 432, 5 + 47.04, 30 + 150, 0. */
const correct = (over: object = {}, state: object = {}) => ({
  schema: "continuum-territory-output/1", engineMode: "stub", engineSha: ENG, engineTreeClean: true, runtimeUnmodified: true,
  computeMs: "0.5", processed: true, unsupported: ["rewardProgress"],
  state: {
    stockMicro: { iron: "416320000", fuel: "457000000", crystal: "52040000", food: "180000000", research: "0" },
    buildings: { headquarters: 3, mine: 1, farm: 1, power_plant: 1, warehouse: 3, research_facility: 0 },
    construction: null, accruedAtMs: String(ONE_HOUR.t0Ms + 3_600_000), ...state,
  },
  ...over,
});

/** The 24 h construction base: every true result is an exact double (all stocks 1900), so an exact engine can PASS. */
const DAY = LAB_EXPERIMENTS.find((e) => e.id === "ex-construction-boundary-24h")!;
const exactDay = (over: object = {}, state: object = {}) => ({
  schema: "continuum-territory-output/1", engineMode: "stub", engineSha: ENG, engineTreeClean: true, runtimeUnmodified: true,
  computeMs: "0.5", processed: true, unsupported: ["rewardProgress"],
  state: {
    stockMicro: { iron: "1900000000", fuel: "1900000000", crystal: "1900000000", food: "1900000000", research: "0" },
    buildings: { headquarters: 3, mine: 2, farm: 1, power_plant: 1, warehouse: 3, research_facility: 0 },
    construction: null, accruedAtMs: String(DAY.t0Ms + 86_400_000), ...state,
  },
  ...over,
});

describe("exact conversions", () => {
  it("float64 to its shortest decimal, micro-units to scale 6, and exact micro products only", () => {
    expect(floatToDecimal(416.32)).toEqual({ value: "416.32", scale: 2 });
    expect(floatToDecimal(-0)).toEqual({ value: "0", scale: 0 });
    expect(() => floatToDecimal(1e-7)).toThrow();
    expect(microToDecimal("416320000")).toEqual({ value: "416.320000", scale: 6 });
    expect(microToDecimal("5")).toEqual({ value: "0.000005", scale: 6 });
    expect(exactMicro(6.272, 1440n)).toBe("9031680000");
    expect(exactMicro(0.44800000000000006, 1440n)).toBeNull();
  });
});

describe("inputs: explicit, documented units, never rounded", () => {
  it("maps the base into integer micro-units per day and hour-grid instants", () => {
    const p = engineInput(ONE_HOUR);
    expect("input" in p && p.input).toMatchObject({
      schema: "continuum-territory-input/1",
      targetMs: String(ONE_HOUR.t0Ms + 3_600_000),
      ratesMicroPerDay: { iron: "9031680000", fuel: "10368000000", crystal: "1128960000", food: "3600000000", research: "0" },
      capMicro: "1900000000",
      stockMicro: { iron: "40000000", fuel: "25000000", crystal: "5000000", food: "30000000", research: "0" },
    });
  });

  it("a float rate that is not exact in micro-units makes the run UNSUPPORTED, before any engine runs", async () => {
    const ex = { ...ONE_HOUR, id: "ex-inexact", terrain: terrainOf("tundra", 7, 1) };
    const run = await runExperiment(ex, { engineDir: answer(correct()), appSha: APP });
    expect(run.status).toBe("UNSUPPORTED");
    expect(run.continuum.unavailableReason).toMatch(/not exact/);
    expect(evaluateLabRun(run).verdict).toBe("UNSUPPORTED");
  });
});

describe("the reference side is Frontier's real settle()", () => {
  it("reports exactly what settle() returns", async () => {
    const run = await runExperiment(ONE_HOUR, { engineDir: undefined, appSha: APP });
    const s = settle(ONE_HOUR.start, ONE_HOUR.terrain, ONE_HOUR.t0Ms + 3_600_000);
    for (const r of ["iron", "fuel", "crystal", "food", "research"] as const) {
      // continuum-lab/2: the exact value of the double, never its shortest rendering
      expect(run.reference.state!.stock[r]).toEqual(float64ExactDecimal(s.stock[r]));
    }
    expect(run.reference.provenance).toBe("real-engine");
    expect(run.reference.engine).toBe("frontier-settle");
  });
});

describe("continuum-lab/2: a decimal-exact engine against float64 quantities (STUB engine)", () => {
  it("416.32 and 52.04 differ from Frontier's doubles by representation only: MISMATCH, sameFloat64, exact residuals, never PASS", async () => {
    const run = await runExperiment(ONE_HOUR, { engineDir: answer(correct({ unsupported: [] }, { rewardProgress: "6" })), appSha: APP });
    expect(run.status).toBe("MISMATCH");
    expect(run.diffs.map((d) => d.path)).toEqual(["stock.iron", "stock.crystal"]);
    for (const d of run.diffs) {
      expect(d.sameFloat64).toBe(true);
      expect(d.rawResidual).toBe(labDecimalSub(d.continuum as never, d.reference as never).value);
      expect(d.rawResidual!.length).toBeGreaterThan(20);
    }
    expect(run.diffs[0].rawResidual).toBe("0.00000000000000682121026329696178436279296875");
    expect(run.reason).toBe("2 numeric differences, exact and unrounded. 2 (stock.iron, stock.crystal) round to the very float64 Frontier holds: float64 representation of the same number, still not a match.");
    expect(evaluateLabRun(run).verdict).toBe("MISMATCH");
  });
});

describe("engine outcomes, each a valid continuum-lab/2 run (STUB engines)", () => {
  it("no engine configured: UNAVAILABLE", async () => {
    const run = await runExperiment(ONE_HOUR, { engineDir: undefined, appSha: APP });
    expect(run.status).toBe("UNAVAILABLE");
    expect(evaluateLabRun(run).verdict).toBe("UNAVAILABLE");
  });

  it("the engine's entry file is configuration, never a private path written in this repository", async () => {
    expect(ENGINE_ENTRY).toBe("run-lab.mjs");
    const dir = stubEngine("process.exit(1);"); // the default entry crashes, so only the configured one can answer
    mkdirSync(join(dir, "module"), { recursive: true });
    writeFileSync(join(dir, "module", "entry.mjs"), `process.stdin.resume(); process.stdin.on("end", () => { process.stdout.write(${JSON.stringify(JSON.stringify(exactDay({ unsupported: [] }, { rewardProgress: "6" })))}); });`);
    const run = await runExperiment(DAY, { engineDir: dir, engineEntry: "module/entry.mjs", appSha: APP });
    expect(run.status).toBe("PASS");
  });
  it("engine too slow: TIMEOUT", async () => {
    const run = await runExperiment(ONE_HOUR, { engineDir: stubEngine("setTimeout(() => {}, 10000);"), appSha: APP, timeoutMs: 300 });
    expect(run.status).toBe("TIMEOUT");
    expect(evaluateLabRun(run).verdict).toBe("TIMEOUT");
  });

  it("engine crashes, or answers garbage: FAILED", async () => {
    for (const dir of [stubEngine("process.exit(1);"), stubEngine(`process.stdout.write("not json");`)]) {
      const run = await runExperiment(ONE_HOUR, { engineDir: dir, appSha: APP });
      expect(run.status).toBe("FAILED");
      expect(evaluateLabRun(run).verdict).toBe("FAILED");
    }
  });

  it("all 13 modelled fields exact, reward progress unsupported: UNSUPPORTED, never a PASS", async () => {
    const run = await runExperiment(DAY, { engineDir: answer(exactDay()), appSha: APP });
    expect(run.status).toBe("UNSUPPORTED");
    expect(run.parity).toEqual({ compared: 14, exact: 13, differing: 0, unsupported: 1 });
    expect(run.diffs).toEqual([expect.objectContaining({ path: "rewardProgress", kind: "unsupported", continuum: null })]);
    expect(run.continuum.engineSha).toBe(ENG);
    expect(evaluateLabRun(run).verdict).toBe("UNSUPPORTED");
  });

  it("one micro-unit of iron off: MISMATCH with the exact raw residual", async () => {
    const off = exactDay({}, { stockMicro: { ...exactDay().state.stockMicro, iron: "1900000001" } });
    const run = await runExperiment(DAY, { engineDir: answer(off), appSha: APP });
    expect(run.status).toBe("MISMATCH");
    expect(run.diffs[0]).toMatchObject({ path: "stock.iron", kind: "numeric", rawResidual: "0.000001", sameFloat64: false });
    expect(evaluateLabRun(run).verdict).toBe("MISMATCH");
  });

  it("an engine that omits reward progress without listing it is still UNSUPPORTED (never assumed)", async () => {
    const run = await runExperiment(DAY, { engineDir: answer(exactDay({ unsupported: [] })), appSha: APP });
    expect(run.unsupported).toContain("rewardProgress");
    expect(run.status).toBe("UNSUPPORTED");
  });

  it("a dirty engine tree or a modified runtime records no engineSha, so it can never pass", async () => {
    for (const o of [correct({ engineTreeClean: false }), correct({ runtimeUnmodified: false })]) {
      const run = await runExperiment(ONE_HOUR, { engineDir: answer(o), appSha: APP });
      expect(run.continuum.engineSha).toBeNull();
    }
  });

  it("an engine that refuses the semantics (construction inside the window): UNSUPPORTED with its reason", async () => {
    const ex = LAB_EXPERIMENTS.find((e) => e.id === "ex-construction-boundary-24h")!;
    const refuse = answer({ schema: "continuum-territory-output/1", engineSha: ENG, engineTreeClean: true, runtimeUnmodified: true, processed: false, unsupported: ["construction-boundary"], reason: "a construction completes inside the window" });
    const run = await runExperiment(ex, { engineDir: refuse, appSha: APP });
    expect(run.status).toBe("UNSUPPORTED");
    expect(run.unsupported).toEqual(["construction-boundary"]);
    expect(evaluateLabRun(run).verdict).toBe("UNSUPPORTED");
  });

  it("a malformed reported decimal is FAILED, not crashed", async () => {
    const run = await runExperiment(ONE_HOUR, { engineDir: answer(correct({ unsupported: [] }, { rewardProgress: "1e-3" })), appSha: APP });
    expect(run.status).toBe("FAILED");
    expect(evaluateLabRun(run).verdict).toBe("FAILED");
  });
});

describe("reward progress (phase 2): explicit inputs, exact comparison (STUB engines)", () => {
  const modelled = (state: object) => exactDay({ unsupported: [] }, state);
  it("passes the stored progress and Frontier's two reward constants to the engine as decimal strings", () => {
    const p = engineInput(ONE_HOUR);
    expect("input" in p && p.input.reward).toEqual({ progress: "0", rollMinutes: "10", progressCap: "6" });
  });
  it("STUB: every field exact, reward progress included, is a PASS and the only route to green", async () => {
    const run = await runExperiment(DAY, { engineDir: answer(modelled({ rewardProgress: "6" })), appSha: APP });
    expect(run.status).toBe("PASS");
    expect(run.unsupported).toEqual([]);
    expect(run.parity).toEqual({ compared: 14, exact: 14, differing: 0, unsupported: 0 });
    expect(evaluateLabRun(run).verdict).toBe("EXPERIMENTAL_PASS");
  });
  it("STUB: a reward progress one hundred-thousandth short is a MISMATCH with the exact residual", async () => {
    const run = await runExperiment(DAY, { engineDir: answer(modelled({ rewardProgress: "5.99999" })), appSha: APP });
    expect(run.status).toBe("MISMATCH");
    expect(run.diffs).toEqual([expect.objectContaining({ path: "rewardProgress", kind: "numeric", rawResidual: "-0.00001", sameFloat64: false })]);
    // Nothing here is representation: the reason must not say it is.
    expect(run.reason).toBe("1 numeric difference, exact and unrounded. 1 (rewardProgress) differs beyond float64 representation.");
  });
  it("STUB: an exact value that does not terminate in decimal is a semantic MISMATCH naming the fraction, never rounded", async () => {
    const run = await runExperiment(DAY, { engineDir: answer(modelled({ rewardProgressFraction: "1/30" })), appSha: APP });
    expect(run.status).toBe("MISMATCH");
    const d = run.diffs.find((x) => x.path === "rewardProgress")!;
    expect(d.kind).toBe("semantic");
    expect(d.semanticReason).toMatch(/1\/30/);
    expect(d.continuum).toBe("1/30");
    expect(d.rawResidual).toBeNull();
    // Diagnostic only: the fraction's nearest float64 against the float64 Frontier holds.
    expect(d.semanticReason).toMatch(/Its nearest float64 is 0\.03333333333333333; Frontier holds a different float64\./);
    expect(run.reason).toBe("1 semantic difference (rewardProgress).");
    expect(evaluateLabRun(run).verdict).toBe("MISMATCH");
  });
});

describe("every experiment starts from a base the game can actually reach", () => {
  it.each(LAB_EXPERIMENTS.map((e) => [e.id, e] as const))("%s: levels 0..MAX_BUILDING_LEVEL, a construction one level up", (_id, ex) => {
    for (const lv of Object.values(ex.start.buildings)) expect(Number.isInteger(lv) && lv! >= 0 && lv! <= MAX_BUILDING_LEVEL).toBe(true);
    const c = ex.start.construction;
    if (c) expect(c.level).toBe((ex.start.buildings[c.type] ?? 0) + 1);
    if (c) expect(c.level).toBeLessThanOrEqual(MAX_BUILDING_LEVEL);
  });
  // The game's own rule (buildBlocker): a Headquarters first, and no building above the Headquarters' level.
  it.each(LAB_EXPERIMENTS.map((e) => [e.id, e] as const))("%s: every level was buildable under the Headquarters rule", (_id, ex) => {
    const b = ex.start.buildings as Record<string, number | undefined>;
    const hq = b.headquarters ?? 0;
    for (const [type, lv] of Object.entries(b)) if (type !== "headquarters" && (lv ?? 0) > 0) expect({ type, lv, hq }).toEqual({ type, lv: Math.min(lv!, hq), hq });
    const c = ex.start.construction;
    if (c) expect(buildBlocker({ ...ex.start, construction: null }, c.type as BuildingType)).toBeNull();
  });
});

describe("construction completing inside the window (phase 3): post-construction rates and cap as data", () => {
  const BOUNDARY = LAB_EXPERIMENTS.find((e) => e.id === "ex-construction-boundary-24h")!;
  it("passes the rates and cap of the buildings after the construction, exact in micro-units", () => {
    const p = engineInput(BOUNDARY);
    // Mine 1 -> 2 at T0+5h: iron 12.544/min, crystal 1.568/min; fuel and food unchanged; cap unchanged at 1900.
    expect("input" in p && p.input.afterConstruction).toEqual({
      ratesMicroPerDay: { iron: "18063360000", fuel: "10368000000", crystal: "2257920000", food: "3600000000", research: "0" },
      capMicro: "1900000000",
    });
  });
  const byId = (id: string) => LAB_EXPERIMENTS.find((e) => e.id === id)!;
  const perDay = (perMinute: number) => String(perMinute * 1440 * 1_000_000);
  it("power boundary (plains, exact in binary): efficiency 1/2 before, 1 after; the cap stays 500", () => {
    const p = engineInput(byId("ex-power-boundary-hq2-24h"));
    expect("input" in p && p.input.ratesMicroPerDay).toEqual({ iron: perDay(2), fuel: "0", crystal: perDay(0.25), food: "0", research: perDay(2) });
    expect("input" in p && p.input.afterConstruction).toEqual({
      ratesMicroPerDay: { iron: perDay(4), fuel: perDay(4), crystal: perDay(0.5), food: "0", research: perDay(4) },
      capMicro: "500000000",
    });
  });
  it("warehouse boundary (plains): rates unchanged, the cap rises from 1100 to 1500", () => {
    const p = engineInput(byId("ex-warehouse-boundary-hq3-24h"));
    expect("input" in p && p.input.capMicro).toBe("1100000000");
    expect("input" in p && p.input.afterConstruction).toEqual({
      ratesMicroPerDay: { iron: perDay(8), fuel: perDay(4), crystal: perDay(1), food: "0", research: "0" },
      capMicro: "1500000000",
    });
  });
  it("long horizons: 7 d and 30 d targets, rates exact in micro-units, a boundary on day 7", () => {
    expect(engineInput(byId("ex-long-7d"))).toMatchObject({ input: { ratesMicroPerDay: { crystal: perDay(0.125) }, capMicro: "1900000000" } });
    expect(engineInput(byId("ex-long-30d"))).toMatchObject({ input: { ratesMicroPerDay: { crystal: "36000000" } } });
    expect(engineInput(byId("ex-long-boundary-7d"))).toMatchObject({ input: { afterConstruction: { ratesMicroPerDay: { crystal: perDay(0.25) } } } });
  });
  it("warehouse boundary on the realistic tundra base: the cap rises from 1500 to 1900", () => {
    const p = engineInput(byId("ex-warehouse-boundary-tundra-24h"));
    expect("input" in p && p.input.capMicro).toBe("1500000000");
    expect("input" in p && p.input.afterConstruction).toEqual({
      ratesMicroPerDay: { iron: "9031680000", fuel: "10368000000", crystal: "1128960000", food: "3600000000", research: "0" },
      capMicro: "1900000000",
    });
  });
  it("no construction, or one completing after the target: no afterConstruction is sent", () => {
    const p = engineInput(ONE_HOUR);
    expect("input" in p && p.input.afterConstruction).toBeUndefined();
  });
});

describe("an underpowered base with a Power Plant (efficiency 55/64)", () => {
  const ex = LAB_EXPERIMENTS.find((e) => e.id === "ex-power-underpowered-1h");
  // By hand: supply 3x10 + 1x25 = 55; demand 2x8 + 2x5 + 3x12 + 1x2 = 64. Everything scales by 55/64 except fuel.
  it("fuel is not scaled by the shortage; the other four resources are", () => {
    const p = engineInput(ex!);
    const perDay = (perMinute: number) => String(perMinute * 1440 * 1_000_000);
    expect("input" in p && p.input.ratesMicroPerDay).toEqual({ iron: perDay(13.75), fuel: perDay(4), crystal: perDay(1.71875), food: perDay(12.890625), research: perDay(5.15625) });
    expect("input" in p && p.input.capMicro).toBe("1100000000");
  });
  it("Frontier's settle() gives the hand-computed stocks after one hour, none of them at the cap", () => {
    expect(settle(ex!.start, ex!.terrain, ex!.t0Ms + 3_600_000).stock).toEqual({ iron: 825, fuel: 240, crystal: 103.125, food: 773.4375, research: 309.375 });
  });
  it("the original 12 experiments are still there, in order, before it", () => {
    expect(LAB_EXPERIMENTS.map((e) => e.id)).toEqual([
      "ex-constant-rate-1h", "ex-cap-saturation-24h", "ex-reward-partial-1h", "ex-reward-fraction-1h", "ex-construction-boundary-24h", "ex-construction-at-target-1h",
      "ex-power-boundary-hq2-24h", "ex-warehouse-boundary-hq3-24h", "ex-long-7d", "ex-long-boundary-7d", "ex-long-30d", "ex-warehouse-boundary-tundra-24h", "ex-power-underpowered-1h",
    ]);
  });
});
