/**
 * The engine's `/3` outputs against the exact reference: state, totals and rolls as fractions, equal or not.
 *
 *   tsx script/reconstruct-bench/timelineCheck.ts <evidence folder holding runs/<id>.json>
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { TERRITORY_RESOURCES } from "@shared/territory";
import { differences } from "./exactCheck";
import { add, eq, meant, rat, type R } from "./exact";
import { TIMELINE_REFUSALS, TIMELINE_SCRIPTS, type Script } from "./timeline";
import { expectedOutput, floatReport, reference } from "./timelineRef";

type Q = { num: string; den: string };
export interface TimelineRun {
  id: string; processed: boolean; unsupported: string[];
  output: { state: { stock: Record<string, Q> }; totals: Record<string, { produced: Q; collected: Q; overflow: Q }>; rolls: string };
}
const of = (x: Q): R => rat(BigInt(x.num), BigInt(x.den));

export function checkTimelines(scripts: Script[], dir: string) {
  const missing: string[] = [], unequal: { id: string; paths: string[] }[] = [], unbalanced: string[] = [];
  let checked = 0, stores = 0, neverReachedCap = 0, filling = 0, casesGrewAfterCapRaised = 0, storesGrewAfterCapRaised = 0;
  for (const s of scripts) {
    const ref = reference(s);
    stores += TERRITORY_RESOURCES.length;
    neverReachedCap += TERRITORY_RESOURCES.length - ref.stats.reachedCap.length;
    filling += ref.stats.filling.length;
    storesGrewAfterCapRaised += ref.stats.grewAfterCapRaised.length;
    if (ref.stats.grewAfterCapRaised.length) casesGrewAfterCapRaised++;
    let run: TimelineRun;
    try { run = JSON.parse(readFileSync(join(dir, "runs", `${s.id}.json`), "utf8")) as TimelineRun; } catch { missing.push(s.id); continue; }
    if (run.id !== s.id || !run.processed) { missing.push(s.id); continue; }
    checked++;
    const { state, totals, rolls } = run.output;
    const paths = differences(expectedOutput(ref), { state, totals, rolls });
    if (paths.length) unequal.push({ id: s.id, paths });
    // The engine's own numbers must balance, whatever the reference says.
    const balances = TERRITORY_RESOURCES.every((r) => eq(add(meant(s.start.stock[r]), of(totals[r].produced)), add(add(of(state.stock[r]), of(totals[r].collected)), of(totals[r].overflow))));
    if (!balances) unbalanced.push(s.id);
  }
  return { cases: scripts.length, checked, missing, unequal, unbalanced, stores, neverReachedCap, filling, casesGrewAfterCapRaised, storesGrewAfterCapRaised };
}

export function checkRefusals(dir: string) {
  return TIMELINE_REFUSALS.map((r) => {
    try {
      const run = JSON.parse(readFileSync(join(dir, "runs", `${r.id}.json`), "utf8")) as TimelineRun;
      return { id: r.id, expect: r.expect, got: run.processed ? "processed" : run.unsupported.join(",") };
    } catch { return { id: r.id, expect: r.expect, got: "not returned" }; }
  });
}

if (process.argv[1]?.endsWith("timelineCheck.ts")) {
  const dir = process.argv[2];
  const { unequal, ...summary } = checkTimelines(TIMELINE_SCRIPTS, dir);
  const float = floatReport(TIMELINE_SCRIPTS);
  console.log(JSON.stringify({ ...summary, unequalCases: unequal.length, unequal: unequal.slice(0, 5), refusals: checkRefusals(dir),
    float64: { outcomes: float.outcomes, wholeUnitDifferences: float.collectedDiffers.length, rollDifferences: float.rollsDiffer.length } }, null, 1));
}
