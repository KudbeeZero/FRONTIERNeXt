/**
 * Records Continuum Lab experiment runs: Frontier settle() against the external engine, offline, one JSON per run.
 *
 *   CONTINUUM_ENGINE_DIR=<private engine repo> CONTINUUM_ENGINE_ENTRY=<entry file inside it, default run-lab.mjs> \
 *     CONTINUUM_LAB_RUNS_DIR=<folder outside this repo> \
 *     node node_modules/tsx/dist/cli.mjs script/continuum-lab-record.ts
 *
 * Reads no database and changes no game state. The app commit is recorded only when this tree is clean.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { evaluateLabRun } from "@shared/continuumLab";
import { runExperiment } from "../server/continuumLab/engineAdapter";
import { LAB_EXPERIMENTS } from "../server/continuumLab/experiments";

const git = (...a: string[]) => execFileSync("git", a, { encoding: "utf8" }).trim();
const out = process.env.CONTINUUM_LAB_RUNS_DIR;
if (!out) throw new Error("Set CONTINUUM_LAB_RUNS_DIR to a folder outside this repository.");
const repoRoot = resolve(git("rev-parse", "--show-toplevel"));
if (resolve(out).toLowerCase().startsWith(repoRoot.toLowerCase())) throw new Error("CONTINUUM_LAB_RUNS_DIR must be outside the repository.");
const clean = git("status", "--porcelain").length === 0;
const appSha = clean ? git("rev-parse", "HEAD") : null;
if (!clean) console.warn("[record] working tree not clean: appSha is not recorded, so no run can be an experimental PASS.");
mkdirSync(out, { recursive: true });
for (const ex of LAB_EXPERIMENTS) {
  const run = await runExperiment(ex, { engineDir: process.env.CONTINUUM_ENGINE_DIR, engineEntry: process.env.CONTINUUM_ENGINE_ENTRY || undefined, appSha });
  writeFileSync(join(out, `${run.runId}.json`), JSON.stringify(run, null, 2));
  const e = evaluateLabRun(run);
  console.log(`${run.runId}  status=${run.status}  verdict=${e.verdict}  exact=${run.parity.exact}/${run.parity.compared}  diffs=${run.diffs.length}  unsupported=${run.unsupported.join(",") || "-"}  engineSha=${run.continuum.engineSha ?? "-"}${e.problems.length ? "  problems=" + e.problems.join("; ") : ""}`);
}
