import { afterAll, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LAB_HORIZON_MS, LAB_RUN_ID_PATTERN } from "@shared/continuumLab";
import { buildBlocker, buildSeconds } from "@shared/territory";
import { ENGINE_ENTRY, engineInput, runExperiment, type LabExperiment } from "../../server/continuumLab/engineAdapter";
import { PINNED_ENGINE_SHA, classify, compareWithEngine, runsFromFolder, stats } from "./compare";
import { RECONSTRUCT_EXPERIMENTS } from "./experiments";

const dirs: string[] = [];
const temp = () => { const d = mkdtempSync(join(tmpdir(), "rb-")); dirs.push(d); return d; };
afterAll(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }); });

/** TEST STUB ONLY: proves how answers are handled. It is never a measurement. */
function stub(body: object): string {
  const dir = temp();
  writeFileSync(join(dir, ENGINE_ENTRY), `process.stdin.resume(); process.stdin.on("end", () => process.stdout.write(${JSON.stringify(JSON.stringify(body))}));`);
  return dir;
}
const reaches = RECONSTRUCT_EXPERIMENTS.filter((ex) => "input" in engineInput(ex));
const two = reaches.slice(0, 2);
const refusing = (engineSha: string) => stub({ schema: "continuum-territory-output/1", engineSha, engineTreeClean: true, runtimeUnmodified: true, processed: false, unsupported: ["x"], reason: "not modelled" });
const via = (dir: string) => (ex: LabExperiment) => runExperiment(ex, { engineDir: dir, appSha: null });

describe("the published experiments", () => {
  const of = (prefix: string) => RECONSTRUCT_EXPERIMENTS.filter((e) => e.id.startsWith(prefix));
  it("are seeded, with ids the contract accepts and no 0 h window", () => {
    expect([of("sparse-").length, of("real-timer-").length, of("hour-grid-").length]).toEqual([120, 40, 40]);
    expect(new Set(RECONSTRUCT_EXPERIMENTS.map((e) => e.id)).size).toBe(200);
    for (const e of RECONSTRUCT_EXPERIMENTS) expect(`lab-${e.id}`).toMatch(LAB_RUN_ID_PATTERN);
    expect(reaches.length).toBeGreaterThan(0);
  });
  it("construction cases complete inside the window: real timers off the hour grid, invented timers on it", () => {
    const HOUR = 3_600_000;
    for (const e of [...of("real-timer-"), ...of("hour-grid-")]) {
      const c = e.start.construction!;
      const after = c.completesAt - e.t0Ms;
      expect(c.startedAt).toBeLessThanOrEqual(e.t0Ms);
      expect(after).toBeGreaterThan(0);
      expect(after).toBeLessThanOrEqual(LAB_HORIZON_MS[e.horizon]);
      expect(buildBlocker({ ...e.start, construction: null }, c.type)).toBeNull();
      if (e.id.startsWith("real-timer-")) {
        expect(c.completesAt - c.startedAt).toBe(buildSeconds(c.type, c.level) * 1000);
        expect(after % HOUR).not.toBe(0);
      } else {
        expect(after % HOUR).toBe(0);
        expect(e.title).toContain("invented timer");
      }
    }
  });
});

describe("the comparison", () => {
  it("is NOT RUN without engine results, and nothing stands in for them", async () => {
    expect(await compareWithEngine(two, null)).toEqual({ status: "NOT RUN — no engine results", compared: 0, rows: [] });
    const empty = await compareWithEngine(two, runsFromFolder(temp()));
    expect([empty.status, empty.compared, empty.rows.map((r) => r.class)]).toEqual(["NOT RUN — no engine results", 0, ["not-returned", "not-returned"]]);
  });
  it("an engine refusal is unsupported: neither a win nor a loss", async () => {
    const r = await compareWithEngine(two, via(refusing(PINNED_ENGINE_SHA)));
    expect([r.status, r.compared, r.rows.map((x) => x.class)]).toEqual(["RUN", 0, ["unsupported", "unsupported"]]);
  });
  it("reads returned files and rejects other inputs, a doctored reference and another engine", async () => {
    const dir = temp();
    const runs = await Promise.all(reaches.slice(0, 3).map(via(refusing(PINNED_ENGINE_SHA))));
    const [a, b, c] = runs.map((r) => structuredClone(r));
    b.fixture.hash = `sha256:${"0".repeat(64)}`;
    c.reference.state!.stock.iron = { value: "1", scale: 0 };
    for (const r of [a, b, c]) writeFileSync(join(dir, `${r.runId}.json`), JSON.stringify(r));
    const out = await compareWithEngine(reaches.slice(0, 3), runsFromFolder(dir));
    expect(out.rows.map((r) => [r.class, r.why])).toEqual([["unsupported", null], ["rejected", "it answers different inputs"], ["rejected", "its reference differs from settle() here"]]);
  });
  it("an answered state from another engine is rejected", async () => {
    const state = { stockMicro: { iron: "0", fuel: "0", crystal: "0", food: "0", research: "0" }, buildings: {}, construction: null, accruedAtMs: String(two[0].t0Ms), rewardProgress: "0" };
    const dir = stub({ schema: "continuum-territory-output/1", engineSha: "a".repeat(40), engineTreeClean: true, runtimeUnmodified: true, processed: true, unsupported: [], state });
    const out = await compareWithEngine(two.slice(0, 1), via(dir));
    expect([out.rows[0].class, out.compared]).toEqual(["rejected", 0]);
  });
});

describe("statistics", () => {
  it("median and nearest-rank p95 with n", () => {
    expect(stats(Array.from({ length: 100 }, (_, i) => i + 1))).toEqual({ median: 50.5, p95: 95, n: 100 });
    expect(stats([])).toBeNull();
  });
});

describe("a reward-progress fraction is judged by its size", () => {
  const withFraction = (continuum: string) => classify({
    status: "MISMATCH", continuum: { state: {} },
    diffs: [{ path: "rewardProgress", kind: "semantic", reference: { value: "0.142857142857142849212692681248881854116916656494140625", scale: 54 }, continuum, sameFloat64: null }],
  } as unknown as Parameters<typeof classify>[0]);
  it("next to Frontier's double it is accumulation", () => expect(withFraction("1/7")).toBe("beyond-representation"));
  it.each(["2/7", "1/1000", "7/1"])("%s is a different rule", (f) => expect(withFraction(f)).toBe("divergence"));
  it("a fraction that cannot be read is a different rule", () => expect(withFraction("1/0")).toBe("divergence"));
});
