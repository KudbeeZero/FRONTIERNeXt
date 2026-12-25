/**
 * Recorded evidence is accepted only against a trusted manifest. EXECUTED on temp folders: a recording made here with
 * a STUB engine process, its manifest, and altered copies of it. No real recording is read or changed.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LAB_TEST_FIXTURE_RUNS } from "@shared/continuumLabFixtures";
import { evaluateLabRun, type LabRun } from "@shared/continuumLab";
import { ENGINE_ENTRY, runExperiment } from "./engineAdapter";
import { LAB_EXPERIMENTS } from "./experiments";
import { LAB_MANIFEST_FILE, loadRecordedEvidence, manifestText, recordedRunSource, TRUSTED_LAB_MANIFESTS } from "./recordedRuns";

const sha = (b: string | Buffer) => createHash("sha256").update(b).digest("hex");
const dirs: string[] = [];
const temp = () => { const d = mkdtempSync(join(tmpdir(), "lab-evidence-")); dirs.push(d); return d; };
afterAll(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }); });

const FRACTION = LAB_EXPERIMENTS.find((e) => e.id === "ex-reward-fraction-1h")!;
let recorded: LabRun;
beforeAll(async () => {
  const engine = temp();
  const out = {
    schema: "continuum-territory-output/1", engineMode: "stub", engineSha: "e".repeat(40), engineTreeClean: true, runtimeUnmodified: true, computeMs: "0.5", processed: true, unsupported: [],
    state: {
      stockMicro: { iron: "1900000000", fuel: "457000000", crystal: "1900000000", food: "180000000", research: "0" },
      buildings: { headquarters: 3, mine: 1, farm: 1, power_plant: 1, warehouse: 3, research_facility: 0 },
      construction: null, accruedAtMs: String(FRACTION.t0Ms + 3_600_000), rewardProgressFraction: "375/98",
    },
  };
  writeFileSync(join(engine, ENGINE_ENTRY), `process.stdin.resume(); process.stdin.on("end", () => process.stdout.write(${JSON.stringify(JSON.stringify(out))}));`);
  recorded = await runExperiment(FRACTION, { engineDir: engine, appSha: "a".repeat(40) });
});

/** Writes a one-run evidence folder and returns the hash of its manifest, as the recorder and the pin do. */
function evidence(): { dir: string; file: string; pin: string } {
  const dir = temp();
  const file = join(dir, `${recorded.runId}.json`);
  writeFileSync(file, JSON.stringify(recorded, null, 2));
  const manifest = manifestText(dir, "test");
  writeFileSync(join(dir, LAB_MANIFEST_FILE), manifest);
  return { dir, file, pin: sha(manifest) };
}
const forge = (file: string) => writeFileSync(file, readFileSync(file, "utf8").replaceAll("375/98", "1/3"));
const refused = (dir: string, pins: string[], reason: RegExp) => {
  const got = loadRecordedEvidence(dir, pins);
  expect(got.runs).toEqual([]);
  expect(got.refusal).toMatch(reason);
};

describe("recorded evidence needs a trusted manifest", () => {
  it("control: a complete, unaltered folder whose manifest is trusted is accepted", () => {
    const { dir, pin } = evidence();
    expect(loadRecordedEvidence(dir, [pin])).toEqual({ runs: [recorded], refusal: null });
  });

  it("the altered fraction (375/98 -> 1/3 everywhere) satisfies the contract and is refused by the manifest", () => {
    const { dir, file, pin } = evidence();
    forge(file);
    expect(evaluateLabRun(JSON.parse(readFileSync(file, "utf8"))).verdict).toBe("MISMATCH"); // the contract alone cannot tell
    refused(dir, [pin], /lab-ex-reward-fraction-1h\.json does not match its recorded hash/);
  });

  it("rewriting the manifest to fit the forgery does not help: that manifest is not trusted", () => {
    const { dir, file, pin } = evidence();
    forge(file);
    writeFileSync(join(dir, LAB_MANIFEST_FILE), manifestText(dir, "test"));
    refused(dir, [pin], /manifest is not one of the trusted manifests/);
  });

  it("one changed byte is enough, even one that changes no value", () => {
    const { dir, file, pin } = evidence();
    writeFileSync(file, readFileSync(file, "utf8") + "\n");
    refused(dir, [pin], /does not match its recorded hash/);
  });

  it("no manifest, a missing run, an unlisted run and an unreadable folder are each refused", () => {
    const a = evidence();
    rmSync(join(a.dir, LAB_MANIFEST_FILE));
    refused(a.dir, [a.pin], /no MANIFEST\.sha256/);
    const b = evidence();
    rmSync(b.file);
    refused(b.dir, [b.pin], /lab-ex-reward-fraction-1h\.json is missing/);
    const c = evidence();
    writeFileSync(join(c.dir, "lab-ex-extra-1h.json"), JSON.stringify(recorded));
    refused(c.dir, [c.pin], /lab-ex-extra-1h\.json is not in the manifest/);
    refused(join(temp(), "missing"), [c.pin], /no MANIFEST\.sha256/);
  });

  it("a trusted manifest does not vouch for a file the contract calls INVALID, or for a test fixture", () => {
    for (const [name, body] of [["lab-broken.json", "{ nope"], [`${LAB_TEST_FIXTURE_RUNS[0].runId}.json`, JSON.stringify(LAB_TEST_FIXTURE_RUNS[0])]]) {
      const dir = temp();
      writeFileSync(join(dir, name), body);
      const manifest = manifestText(dir, "test");
      writeFileSync(join(dir, LAB_MANIFEST_FILE), manifest);
      refused(dir, [sha(manifest)], /is not a valid recorded experiment/);
    }
  });
});

describe("the lab API source", () => {
  it("serves trusted evidence first, then the TEST FIXTURE runs, and reports the engine", () => {
    const { dir, pin } = evidence();
    const source = recordedRunSource(dir, [pin]);
    expect(source.runs().map((r) => r.runId)).toEqual([recorded.runId, ...LAB_TEST_FIXTURE_RUNS.map((r) => r.runId)]);
    expect(source.engine()).toMatchObject({ available: true, provenance: "real-engine", engineSha: "e".repeat(40) });
  });

  it("refused evidence: only the TEST FIXTURE runs are served, and the status says why", () => {
    const { dir, file, pin } = evidence();
    const source = recordedRunSource(dir, [pin]);
    forge(file); // altered while the server runs: every request checks again
    expect(source.runs()).toEqual(LAB_TEST_FIXTURE_RUNS);
    expect(source.engine()).toMatchObject({ available: false, provenance: "fixture", engineSha: null, reason: expect.stringMatching(/Recorded evidence refused: .*does not match/) });
  });

  it("the default pins are well formed and unique", () => {
    const pins = TRUSTED_LAB_MANIFESTS.map((m) => m.sha256);
    expect(pins.length).toBeGreaterThan(0);
    for (const p of pins) expect(p).toMatch(/^[0-9a-f]{64}$/);
    expect(new Set(pins).size).toBe(pins.length);
  });
});
