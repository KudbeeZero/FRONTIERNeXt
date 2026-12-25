import { afterAll, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TIMELINE_SCRIPTS } from "./timeline";
import { checkTimelines } from "./timelineCheck";
import { expectedOutput, reference } from "./timelineRef";

const dirs: string[] = [];
const folder = (runs: Record<string, object>) => {
  const d = mkdtempSync(join(tmpdir(), "tl-"));
  dirs.push(d);
  mkdirSync(join(d, "runs"));
  for (const [id, run] of Object.entries(runs)) writeFileSync(join(d, "runs", `${id}.json`), JSON.stringify(run));
  return d;
};
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

const scripts = TIMELINE_SCRIPTS.slice(0, 3);
const good = () => Object.fromEntries(scripts.map((s) => [s.id, { id: s.id, processed: true, unsupported: [], output: structuredClone(expectedOutput(reference(s))) }]));

describe("the timeline check can fail", () => {
  it("matching outputs are clean", () => expect(checkTimelines(scripts, folder(good()))).toMatchObject({ checked: 3, unequal: [], unbalanced: [], missing: [] }));
  it("a wrong total is unequal and unbalanced; an absent or refused run is missing", () => {
    const runs = good();
    runs["tl-0"].output.totals.iron.produced = { num: "1", den: "1000000007" };
    runs["tl-1"].processed = false;
    delete (runs as Record<string, unknown>)["tl-2"];
    expect(checkTimelines(scripts, folder(runs))).toMatchObject({ checked: 1, unequal: [{ id: "tl-0", paths: ["totals.iron.produced"] }], unbalanced: ["tl-0"], missing: ["tl-1", "tl-2"] });
  });
  it("some timelines grow a store again after its cap is raised", () => {
    expect(TIMELINE_SCRIPTS.filter((s) => reference(s).stats.grewAfterCapRaised.length > 0).length).toBeGreaterThan(0);
  });
});
