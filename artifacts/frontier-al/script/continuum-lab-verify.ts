/**
 * Checks a folder of recorded Continuum Lab runs exactly as the lab API does (trusted manifest, then hashes, then the
 * contract) and prints each verdict. Reads files only: no engine, service, database or chain. Exit code 1 on refusal.
 *
 *   node node_modules/tsx/dist/cli.mjs script/continuum-lab-verify.ts <runs folder>
 */
import { evaluateLabRun } from "@shared/continuumLab";
import { loadRecordedEvidence } from "../server/continuumLab/recordedRuns";

const dir = process.argv[2];
if (!dir) throw new Error("Usage: continuum-lab-verify.ts <runs folder>");
const { runs, refusal } = loadRecordedEvidence(dir);
if (refusal) {
  console.error(`REFUSED: ${refusal}`);
  process.exit(1);
}
const counts: Record<string, number> = {};
for (const run of runs) {
  const { verdict } = evaluateLabRun(run);
  counts[verdict] = (counts[verdict] ?? 0) + 1;
  console.log(`${verdict.padEnd(18)} ${run.runId}`);
}
console.log(`ACCEPTED: ${runs.length} runs, ${Object.entries(counts).map(([v, n]) => `${n} ${v}`).join(", ")}`);
if (counts.CONTRACT_VIOLATION) process.exit(1);
