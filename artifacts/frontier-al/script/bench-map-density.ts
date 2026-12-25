/**
 * Pilot 02 recorder (frontier-bench/1): what GET /api/territory-map costs as bases and clients grow, with and without the
 * shared read. Synthetic bases in a throwaway local PostgreSQL that is deleted afterwards; never the game's database.
 *
 *   node node_modules/tsx/dist/cli.mjs script/bench-map-density.ts <new output folder> [--trial]
 *
 * The parent creates the database and generates the load; the server runs in its own process (`--serve`), so its CPU and
 * memory are measured alone. Writes run.json (medians, p95) and samples.json (every latency), and refuses to overwrite.
 */
import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { SEED, SIZES, basesFixture, fixtureHash } from "./mapDensityFixtures.mjs";

const SERIES = ["map-baseline", "map-shared-read"] as const;
type Series = (typeof SERIES)[number];
const self = process.argv[1];

/** The measured process: only this endpoint, with the game's own handler, store and compression. */
async function serve() {
  const [{ default: express }, { default: compression }, { db }, { DbTerritoryStore }, { territoryMapHandler }] = await Promise.all([
    import("express"), import("compression"), import("../server/db"), import("../server/territory/dbStore"), import("../server/territory/mapRead"),
  ]);
  const store = new DbTerritoryStore(db!);
  let reads = 0, requests = 0;
  const all = store.allBases.bind(store);
  store.allBases = () => { reads++; return all(); };
  const app = express();
  app.use(compression());
  const fixed = process.env.BENCH_NOW ? () => Number(process.env.BENCH_NOW) : undefined;
  const handler = territoryMapHandler(store, {
    shared: process.env.BENCH_SERIES === "map-shared-read", revision: () => 0, now: fixed,
    fail: (res, e) => { console.error(e); return res.status(500).end(); },
  });
  app.get("/api/territory-map", (req, res) => { requests++; void handler(req, res); });
  app.get("/usage", (_req, res) => { const c = process.cpuUsage(); res.json({ cpuMs: (c.user + c.system) / 1000, rssMb: process.memoryUsage().rss / 1048576, reads, requests }); });
  const s = app.listen(0, "127.0.0.1", () => process.stdout.write(`READY ${(s.address() as net.AddressInfo).port}\n`));
}

const agent = new http.Agent({ keepAlive: true, maxSockets: 100 });
const get = (port: number, url: string) => new Promise<{ status: number; body: Buffer }>((ok, no) => {
  http.get({ host: "127.0.0.1", port, path: url, agent, headers: { "Accept-Encoding": "br" } }, (r) => {
    const parts: Buffer[] = [];
    r.on("data", (d) => parts.push(d)).on("end", () => ok({ status: r.statusCode!, body: Buffer.concat(parts) })).on("error", no);
  }).on("error", no);
});
const usage = async (port: number) => JSON.parse((await get(port, "/usage")).body.toString().replace(/^\uFEFF/, ""));
const quantile = (v: number[], q: number) => [...v].sort((a, b) => a - b)[Math.min(v.length - 1, Math.ceil(q * v.length) - 1)];
const round = (n: number, d = 3) => Number(n.toFixed(d));

async function withServer<T>(series: Series, url: string, extra: Record<string, string>, use: (port: number) => Promise<T>): Promise<T> {
  const child = spawn(process.execPath, [...process.execArgv, self, "--serve"], { stdio: ["ignore", "pipe", "inherit"], env: { ...process.env, ...extra, DATABASE_URL: url, NEON_DATABASE_URL: "", BENCH_SERIES: series } });
  try {
    const port = await new Promise<number>((ok, no) => {
      let out = "";
      child.stdout.on("data", (d) => { out += d; const m = /READY (\d+)/.exec(out); if (m) ok(Number(m[1])); });
      child.once("exit", (c) => no(new Error(`bench server exited (${c})`)));
    });
    return await use(port);
  } finally { child.kill(); }
}

async function record(outDir: string, trial: boolean) {
  if (existsSync(outDir)) throw new Error("The output folder already exists: a recording is never overwritten.");
  const git = (...a: string[]) => execFileSync("git", a, { encoding: "utf8" }).trim();
  const appSha = git("status", "--porcelain") === "" ? git("rev-parse", "HEAD") : null;
  const { startPostgres, migrate } = await import("./local/database");
  const { removeTempDir } = await import("./local/cleanup");
  const { default: pg } = await import("pg");
  const root = mkdtempSync(path.join(os.tmpdir(), "frontier-bench-"));
  const freePort = await new Promise<number>((ok) => { const p = net.createServer().listen(0, "127.0.0.1", () => { const { port } = p.address() as net.AddressInfo; p.close(() => ok(port)); }); });
  const postgres = await startPostgres({ dataDir: path.join(root, "pg"), port: freePort, password: randomBytes(16).toString("hex"), database: "frontier_bench" });
  const sizes = trial ? [15, 2000] : SIZES, clientCounts = trial ? [1, 50] : [1, 10, 50];
  const repetitions = trial ? 2 : 5, windowMs = trial ? 700 : 1000;
  const cells: Record<string, unknown>[] = [], samples: Record<string, unknown>[] = [];
  try {
    await migrate(postgres.url);
    const client = new pg.Client({ connectionString: postgres.url });
    client.on("error", () => undefined); // the failure that matters is thrown by a query, not by the shutdown
    await client.connect();
    for (const bases of sizes) {
      const rows = basesFixture(bases);
      await client.query("TRUNCATE territory_bases, parcels CASCADE");
      await client.query(`INSERT INTO parcels (id, plot_id, lat, lng, biome, richness, owner_id, owner_type)
        SELECT "parcelId", "plotId", lat, lng, biome, richness, "ownerId", 'player' FROM jsonb_to_recordset($1::jsonb)
        AS r("parcelId" text, "plotId" int, lat real, lng real, biome text, richness int, "ownerId" text)`, [JSON.stringify(rows)]);
      await client.query(`INSERT INTO territory_bases (parcel_id, owner_id, buildings, construction, stock, accrued_at, reward_progress)
        SELECT "parcelId", "ownerId", buildings, NULLIF(construction, 'null'::jsonb), stock, "accruedAt", 0 FROM jsonb_to_recordset($1::jsonb)
        AS r("parcelId" text, "ownerId" text, buildings jsonb, construction jsonb, stock jsonb, "accruedAt" bigint)`, [JSON.stringify(rows)]);
      await client.query("ANALYZE");
      // Gate 1: the same rows and the same clock give the same bytes, and every base is there.
      const bodies: Buffer[] = [];
      for (const s of SERIES) bodies.push(await withServer(s, postgres.url, { BENCH_NOW: String(rows[0].accruedAt + 90_000_000) }, async (p) => { await get(p, "/api/territory-map"); return (await get(p, "/api/territory-map")).body; }));
      const { brotliDecompressSync } = await import("node:zlib");
      const plain = (b: Buffer) => { try { return brotliDecompressSync(b).toString(); } catch { return b.toString(); } };
      const passed = plain(bodies[0]) === plain(bodies[1]) && JSON.parse(plain(bodies[0])).bases.length === bases;
      const seen = new Map<string, { lat: number[]; rps: number[]; cpu: number[]; reads: number[]; rss: number[]; bytes: number; bad: number }>();
      for (let rep = 0; rep < repetitions; rep++) for (const series of rep % 2 ? [...SERIES].reverse() : SERIES) {
        await withServer(series, postgres.url, {}, async (port) => {
          const warm = performance.now() + 400;
          while (performance.now() < warm) await get(port, "/api/territory-map");
          for (const clients of clientCounts) {
            const key = `${series}|${clients}`, c = seen.get(key) ?? { lat: [], rps: [], cpu: [], reads: [], rss: [], bytes: 0, bad: 0 };
            seen.set(key, c);
            const before = await usage(port), t0 = performance.now(), lat: number[] = [];
            await Promise.all(Array.from({ length: clients }, async () => {
              while (performance.now() - t0 < windowMs) {
                const a = performance.now(), r = await get(port, "/api/territory-map");
                lat.push(round(performance.now() - a)); c.bytes = r.body.length; if (r.status !== 200) c.bad++;
              }
            }));
            const seconds = (performance.now() - t0) / 1000, after = await usage(port), n = after.requests - before.requests;
            c.lat.push(...lat); c.rps.push(n / seconds); c.cpu.push((after.cpuMs - before.cpuMs) / n); c.reads.push((after.reads - before.reads) / n); c.rss.push(after.rssMb);
            samples.push({ series, bases, clients, rep, seconds: round(seconds), requests: n, dbReads: after.reads - before.reads, cpuMs: round(after.cpuMs - before.cpuMs), rssMb: round(after.rssMb, 1), latencyMs: lat });
          }
        });
      }
      for (const [key, c] of seen) {
        const [series, clients] = key.split("|");
        cells.push({ series, bases, clients: Number(clients), repetitions, correctness: passed && c.bad === 0 ? "passed" : "failed",
          latencyMs: { median: quantile(c.lat, 0.5), p95: quantile(c.lat, 0.95), n: c.lat.length }, throughputRps: round(quantile(c.rps, 0.5), 1),
          cpuMsPerRequest: round(quantile(c.cpu, 0.5)), dbReadsPerRequest: round(quantile(c.reads, 0.5), 4), rssMb: round(quantile(c.rss, 0.5), 1), bodyBytes: c.bytes });
      }
      console.log(`[bench] ${bases} bases done`);
    }
    await client.end();
  } finally { agent.destroy(); await postgres.stop().catch(() => undefined); removeTempDir(root); }
  const run = { schema: "frontier-bench/1", runId: `bench-map-density-${trial ? "trial-" : ""}${(appSha ?? "uncommitted").slice(0, 7)}`, recordedAt: new Date().toISOString(), source: "benchmark-synthetic-bases", appSha,
    machine: { cpu: os.cpus()[0].model.trim(), cores: os.cpus().length, ramGb: Math.round(os.totalmem() / 2 ** 30), os: `${os.type()} ${os.release()}`, node: process.version },
    seed: SEED, fixtureHashes: Object.fromEntries(sizes.map((n) => [n, fixtureHash(n)])), cells };
  mkdirSync(outDir, { recursive: true });
  writeFileSync(path.join(outDir, "run.json"), JSON.stringify(run, null, 2));
  writeFileSync(path.join(outDir, "samples.json"), JSON.stringify(samples));
  console.table(cells.map((c: any) => ({ bases: c.bases, clients: c.clients, series: c.series, median: c.latencyMs.median, p95: c.latencyMs.p95, rps: c.throughputRps, cpuMs: c.cpuMsPerRequest, dbReads: c.dbReadsPerRequest, rss: c.rssMb, bytes: c.bodyBytes, ok: c.correctness })));
}

const out = process.argv.slice(2).find((a) => !a.startsWith("--"));
if (process.argv.includes("--serve")) void serve();
else if (!out) { console.error("Usage: bench-map-density.ts <new output folder> [--trial]"); process.exit(1); }
else void record(path.resolve(out), process.argv.includes("--trial")).then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
