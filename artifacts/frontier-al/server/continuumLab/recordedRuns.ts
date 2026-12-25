/**
 * Recorded Continuum Lab runs: JSON files written by script/continuum-lab-record.ts into CONTINUUM_LAB_RUNS_DIR
 * (outside the repository). Served alongside the TEST FIXTURE runs, never mixed with them: every run states its own
 * fixture kind and provenance. No computation happens here.
 *
 * Trust: the contract reads one file and cannot tell a consistent forgery (a fraction and its reason both changed) from
 * a recording. So a folder is evidence only as a whole and only against a TRUSTED manifest:
 *   1. its MANIFEST.sha256 must itself hash to a value pinned below, in reviewed code, outside the folder;
 *   2. it must hold exactly the runs that manifest lists, each with its recorded hash;
 *   3. every run must be a valid continuum-lab/2 experiment.
 * Anything else refuses the whole folder: no recorded run is served, and the lab status says why.
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { evaluateLabRun, type LabRun, type LabStatus } from "@shared/continuumLab";
import { LAB_TEST_FIXTURE_RUNS } from "@shared/continuumLabFixtures";
import { fixtureRunSource, type LabRunSource } from "./routes";

export const LAB_MANIFEST_FILE = "MANIFEST.sha256";
const RUN_FILE = /^lab-[a-z0-9-]+\.json$/;
const MANIFEST_LINE = /^([0-9a-f]{64}) [ *](lab-[a-z0-9-]+\.json)$/;

/** SHA-256 of each MANIFEST.sha256 whose recording was reviewed. A new recording needs a new line here. */
export const TRUSTED_LAB_MANIFESTS: readonly { set: string; sha256: string }[] = [
  { set: "app-c36bee2-engine-9489718 (9 experiments, historical)", sha256: "441feaa57fbda7c5735fae9ce0e37630f05272dbf469cfbbc81dfcdc22c0cb79" },
  { set: "app-36ecd5b-engine-9489718 (the original 12 experiments)", sha256: "c8541c65458bcf8480a355052349300c73b30aa872c9e255df5f23f4ce1a9809" },
  { set: "app-a570667-engine-9489718 (the original 12 recorded again, plus ex-power-underpowered-1h)", sha256: "f571196a0d343b94a68e90c27c2e0507ed8208420d753d0f2ff9b52cc54d5e74" },
];

const sha256 = (bytes: string | Buffer) => createHash("sha256").update(bytes).digest("hex");
const runFiles = (dir: string) => readdirSync(dir).filter((n) => RUN_FILE.test(n)).sort();

/** The manifest of a recording, in `sha256sum -c` format. */
export function manifestText(dir: string, set: string): string {
  const lines = runFiles(dir).map((n) => `${sha256(readFileSync(join(dir, n)))} *${n}`);
  return [`# SHA-256 of each recorded run. Set: ${set}. Verify: sha256sum -c ${LAB_MANIFEST_FILE}`, ...lines, ""].join("\n");
}

export interface RecordedEvidence {
  /** Every run of the folder, or none. */
  runs: LabRun[];
  /** Why the folder is not evidence; null when it is. */
  refusal: string | null;
}

export function loadRecordedEvidence(dir: string, trusted: readonly string[] = TRUSTED_LAB_MANIFESTS.map((m) => m.sha256)): RecordedEvidence {
  const refuse = (refusal: string): RecordedEvidence => ({ runs: [], refusal });
  let manifest: Buffer;
  try { manifest = readFileSync(join(dir, LAB_MANIFEST_FILE)); } catch { return refuse(`no ${LAB_MANIFEST_FILE} in the runs folder`); }
  if (!trusted.includes(sha256(manifest))) return refuse("the manifest is not one of the trusted manifests");

  const listed = new Map<string, string>();
  for (const line of manifest.toString("utf8").split(/\r?\n/)) {
    if (line === "" || line.startsWith("#")) continue;
    const m = MANIFEST_LINE.exec(line);
    if (!m || listed.has(m[2])) return refuse("the manifest has a malformed or repeated line");
    listed.set(m[2], m[1]);
  }
  const extra = runFiles(dir).find((n) => !listed.has(n));
  if (extra) return refuse(`${extra} is not in the manifest`);

  const runs: LabRun[] = [];
  for (const [name, hash] of listed) {
    let bytes: Buffer;
    try { bytes = readFileSync(join(dir, name)); } catch { return refuse(`${name} is missing`); }
    // The bytes that are hashed are the bytes that are parsed.
    if (sha256(bytes) !== hash) return refuse(`${name} does not match its recorded hash`);
    let run: LabRun | null = null;
    try { run = evaluateLabRun(JSON.parse(bytes.toString("utf8"))).run; } catch { /* not JSON */ }
    if (!run || `${run.runId}.json` !== name || run.fixture.kind !== "experiment") return refuse(`${name} is not a valid recorded experiment`);
    runs.push(run);
  }
  return { runs, refusal: null };
}

/** Recorded experiment runs first, then the seven TEST FIXTURE runs. The folder is checked again on every request. */
export function recordedRunSource(dir: string, trusted?: readonly string[]): LabRunSource {
  return {
    runs: () => [...loadRecordedEvidence(dir, trusted).runs, ...LAB_TEST_FIXTURE_RUNS],
    engine: (): LabStatus["engine"] => {
      const { runs, refusal } = loadRecordedEvidence(dir, trusted);
      if (refusal) return { ...fixtureRunSource().engine(), reason: `Recorded evidence refused: ${refusal}. Only TEST FIXTURE runs are served.` };
      const withEngine = runs.filter((r) => r.continuum.engineSha);
      if (withEngine.length === 0) return fixtureRunSource().engine();
      return { available: true, provenance: "real-engine", engineSha: withEngine[withEngine.length - 1].continuum.engineSha, reason: "Serving recorded runs of the external engine; nothing is computed on request." };
    },
  };
}

export function labRunSourceFromEnv(env: Record<string, string | undefined>): LabRunSource {
  return env.CONTINUUM_LAB_RUNS_DIR ? recordedRunSource(env.CONTINUUM_LAB_RUNS_DIR) : fixtureRunSource();
}
