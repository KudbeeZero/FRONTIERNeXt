/**
 * The hub workload against the local shadow program, which this starts and stops itself on a throwaway database.
 *
 *   CONTINUUM_ENGINE_DIR=<engine folder> node --import tsx script/continuum-workload/run.ts <output folder>
 *
 * Without CONTINUUM_ENGINE_DIR the two engine variants are reported as not recorded.
 * WORKLOAD_QUIET (default 2000) and WORKLOAD_IDLE_S (default 10) shrink a trial run.
 */
import { spawn } from "node:child_process";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { SHADOW_API, type ShadowView } from "@shared/continuumShadow";
import { hubPlan, markdown, stats, type VariantResult } from "./workload";

const QUIET = Number(process.env.WORKLOAD_QUIET ?? 2000);
const IDLE_MS = Number(process.env.WORKLOAD_IDLE_S ?? 10) * 1000;
const READERS = 8;
/** Each reader waits this long after an answer, like a client that polls; without it the readers only measure saturation. */
const PAUSE_MS = 1000;
const ENGINE_DIR = process.env.CONTINUUM_ENGINE_DIR;

const freePort = () => new Promise<number>((ok) => { const p = net.createServer().listen(0, "127.0.0.1", () => { const { port } = p.address() as net.AddressInfo; p.close(() => ok(port)); }); });

async function program(shared: boolean, engine: boolean) {
  const port = await freePort();
  const env: NodeJS.ProcessEnv = { ...process.env, CONTINUUM_SHADOW: "true", CONTINUUM_LOCAL_LAB: "true", APP_ENV: "local", CONTINUUM_SHADOW_QUIET: String(QUIET), CONTINUUM_SHADOW_STOP_ON_STDIN: "true", CONTINUUM_LAB_PORT: String(port), TERRITORY_MAP_SHARED: String(shared) };
  delete env.DATABASE_URL; delete env.NEON_DATABASE_URL; delete env.NODE_ENV;
  if (!engine) delete env.CONTINUUM_ENGINE_DIR;
  const child = spawn(process.execPath, ["--import", "tsx", "script/continuum-shadow.ts"], { env, stdio: ["pipe", "pipe", "pipe"] });
  let errors = "";
  child.stderr!.on("data", (d) => { errors = (errors + d).slice(-2000); });
  const exited = new Promise<void>((ok) => child.on("exit", () => ok()));
  await new Promise<void>((ok, fail) => {
    const timer = setTimeout(() => fail(new Error("the shadow program did not become ready")), 180_000);
    child.stdout!.on("data", (d) => { if (String(d).includes("ready on")) { clearTimeout(timer); ok(); } });
    void exited.then(() => { clearTimeout(timer); fail(new Error(`the shadow program stopped: ${errors}`)); });
  }).catch((e) => { child.stdin!.end(); throw e; });
  return {
    origin: `http://127.0.0.1:${port}`,
    async stop() {
      child.stdin!.end();
      const timer = setTimeout(() => child.kill(), 60_000);
      await exited;
      clearTimeout(timer);
    },
  };
}

async function variant(shared: boolean, engine: boolean): Promise<VariantResult> {
  const empty = { shared, engine, skipped: null, alone: { actions: null, game: null, sql: null }, together: { actions: null, map: null }, idle: { map: null, sqlPerRead: 0, cpuMsPerRead: 0 }, accepted: 0, refused: 0, simulatedHours: 0, engineEvents: null, engineByLength: [] };
  if (engine && !ENGINE_DIR) return { ...empty, skipped: "CONTINUUM_ENGINE_DIR is unset" };
  const app = await program(shared, engine);
  try {
    const timed = async (url: string, body?: object) => {
      const t = performance.now();
      const res = await fetch(app.origin + url, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : undefined);
      const text = await res.text();
      return { status: res.status, text, ms: performance.now() - t };
    };
    const ok = async <T>(url: string, body?: object) => {
      const r = await timed(url, body);
      if (r.status !== 200) throw new Error(`${url} answered ${r.status}`);
      return JSON.parse(r.text) as T;
    };
    const usage = () => ok<{ sqlStatements: number; cpuMs: number }>("/api/dev/continuum/shadow-usage");
    const play = async () => {
      await ok(SHADOW_API.reset, { scenario: "hub" });
      const times: number[] = [];
      for (const action of hubPlan()) {
        const r = await timed(SHADOW_API.act, { action });
        if (r.status !== 200 && r.status !== 409) throw new Error(`an action answered ${r.status}`);
        if (r.status === 200) times.push(r.ms);
      }
      return times;
    };
    /** Every reader asks again as soon as it is answered, until `until` settles. */
    const readMap = async (until: Promise<unknown>) => {
      let over = false;
      void until.finally(() => { over = true; });
      const times: number[] = [];
      await Promise.all(Array.from({ length: READERS }, async () => {
        while (!over) {
          const r = await timed("/api/territory-map");
          if (r.status !== 200) throw new Error(`the map answered ${r.status}`);
          times.push(r.ms);
          await new Promise((next) => setTimeout(next, PAUSE_MS));
        }
      }));
      return times;
    };

    const alone = await play();
    const view = await ok<ShadowView>(SHADOW_API.view);
    if (engine && !view.engine.connected) throw new Error(`the engine is not connected: ${view.engine.reason}`);
    const done = view.steps.filter((s) => !s.refused);
    const answered = done.flatMap((s) => (s.cost?.engine ? [s.cost.engine] : []));
    const longest = answered.reduce((m, e) => Math.max(m, e.events), 0);
    const byLength = Array.from({ length: Math.ceil(longest / 50) }, (_, i) => {
      const inside = answered.filter((e) => e.events > i * 50 && e.events <= (i + 1) * 50);
      return { from: i * 50 + 1, to: (i + 1) * 50, computeMs: stats(inside.map((e) => e.computeMs))?.median ?? 0, roundTripMs: stats(inside.map((e) => e.roundTripMs))?.median ?? 0, samples: inside.length };
    }).filter((b) => b.samples);

    const before = await usage();
    const idle = await readMap(new Promise((r) => setTimeout(r, IDLE_MS)));
    const after = await usage();

    let finish!: (times: number[]) => void, broke!: (e: unknown) => void;
    const actions = new Promise<number[]>((a, b) => { finish = a; broke = b; });
    void play().then(finish, broke);
    const [during, mixed] = await Promise.all([readMap(actions.catch(() => undefined)), actions]);

    return {
      ...empty,
      alone: { actions: stats(alone), game: stats(done.map((s) => s.cost!.gameMs)), sql: stats(done.map((s) => s.cost!.sqlStatements)) },
      together: { actions: stats(mixed), map: stats(during) },
      idle: { map: stats(idle), sqlPerRead: (after.sqlStatements - before.sqlStatements) / idle.length, cpuMsPerRead: (after.cpuMs - before.cpuMs) / idle.length },
      accepted: done.length, refused: view.steps.length - done.length,
      simulatedHours: (Number(view.nowMs) - Number(view.startedAtMs)) / 3_600_000,
      engineEvents: answered.length ? longest : null, engineByLength: byLength,
    };
  } finally {
    await app.stop();
  }
}

async function main() {
  const out = process.argv[2];
  if (!out) throw new Error("give an output folder");
  const results: VariantResult[] = [];
  for (const [shared, engine] of [[false, false], [true, false], [false, true], [true, true]]) {
    const started = Date.now();
    results.push(await variant(shared, engine));
    console.log(`shared=${shared} engine=${engine}: ${results.at(-1)!.skipped ?? `${Math.round((Date.now() - started) / 1000)} s`}`);
  }
  mkdirSync(out, { recursive: true });
  const meta = { frontierSha: execFileSync("git", ["rev-parse", "HEAD"]).toString().trim(), dirty: execFileSync("git", ["status", "--porcelain", "--", "."]).toString().trim() !== "", quiet: QUIET, readers: READERS, readerPauseMs: PAUSE_MS, idleSeconds: IDLE_MS / 1000, cpu: os.cpus()[0]?.model, cpus: os.cpus().length, recordedAt: new Date().toISOString() };
  writeFileSync(path.join(out, "results.json"), JSON.stringify({ meta, results }, null, 2));
  writeFileSync(path.join(out, "RESULTS.md"), `${markdown(results)}\nFrontier \`${meta.frontierSha}\`${meta.dirty ? " with uncommitted changes" : ""}, ${meta.quiet} quiet bases, ${meta.readers} map readers, each waiting ${meta.readerPauseMs} ms between reads.\n`);
}

main().catch((error) => { console.error(error instanceof Error ? error.message : error); process.exit(1); });
