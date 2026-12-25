/**
 * Pilot 02 extension: the territory map while the world changes, on one and on several server processes.
 * Synthetic bases in a throwaway local PostgreSQL that is deleted afterwards; never the game's database.
 *
 *   node node_modules/tsx/dist/cli.mjs script/bench-map-writes.ts <new output folder> [--trial]
 *
 * Every write is a transaction sent to ONE server; reads go to any server. A read must show every write that was
 * acknowledged before the read was sent. Counted as errors, over every response:
 *   staleBuild / staleOwner  an acknowledged build or ownership change is missing
 *   torn                     two bases changed in one transaction show different versions
 *   lost                     a base is missing (a half-seen ownership change drops it from the map)
 *   backwards                a reader sees an older version than it saw before
 *   disagree                 after the writes stop, the servers do not return the same bytes
 */
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { brotliDecompressSync } from "node:zlib";
import { SEED, basesFixture, fixtureHash } from "./mapDensityFixtures.mjs";

const SERIES = ["map-baseline", "map-shared-read"] as const;
type Series = (typeof SERIES)[number];
const BASES = 2000, CLIENTS = 50, WRITERS = 10;
/** Plots 0-99 change in pairs, 100-149 change alone, 150-199 change owner. Each plot belongs to one writer. */
const HOT = 200, PAIRS = 100, SOLO = 150;
const FAR = 4_000_000_000_000;
const plotId = (i: number) => `00000001-0000-4000-8000-${String(i).padStart(12, "0")}`;
const ownerId = (v: number) => `00000009-0000-4000-8000-${String(v).padStart(12, "0")}`;

async function serve() {
  const [{ default: express }, { default: compression }, { db }, { DbTerritoryStore }, { territoryMapHandler }, { sql }] = await Promise.all([
    import("express"), import("compression"), import("../server/db"), import("../server/territory/dbStore"), import("../server/territory/mapRead"), import("drizzle-orm"),
  ]);
  const store = new DbTerritoryStore(db!);
  let reads = 0, checks = 0, requests = 0;
  const all = store.allBases.bind(store), version = store.mapVersion.bind(store);
  store.allBases = () => { reads++; return all(); };
  store.mapVersion = () => { checks++; return version(); };
  const app = express();
  app.use(compression());
  const handler = territoryMapHandler(store, { shared: process.env.BENCH_SERIES === "map-shared-read", fail: (res, e) => { console.error(e); return res.status(500).end(); } });
  app.get("/api/territory-map", (req, res) => { requests++; void handler(req, res); });
  app.get("/usage", (_req, res) => { const c = process.cpuUsage(); res.json({ cpuMs: (c.user + c.system) / 1000, reads, checks, requests }); });
  app.post("/write/:kind/:plot/:v", async (req, res) => {
    const p = Number(req.params.plot), v = Number(req.params.v);
    const construction = (building: string) => JSON.stringify({ type: building, level: 3, startedAt: v, completesAt: FAR });
    await db!.transaction(async (tx) => {
      if (req.params.kind === "owner") {
        await tx.execute(sql`UPDATE parcels SET owner_id = ${ownerId(v)} WHERE id = ${plotId(p)}`);
        await tx.execute(sql`UPDATE territory_bases SET owner_id = ${ownerId(v)} WHERE parcel_id = ${plotId(p)}`);
      } else for (const q of req.params.kind === "pair" ? [p, p + 1] : [p]) {
        await tx.execute(sql`UPDATE territory_bases SET construction = ${construction("mine")}::jsonb WHERE parcel_id = ${plotId(q)}`);
      }
    });
    res.json({ ok: true });
  });
  const s = app.listen(0, "127.0.0.1", () => process.stdout.write(`READY ${(s.address() as net.AddressInfo).port}\n`));
}

const agent = new http.Agent({ keepAlive: true, maxSockets: 200 });
const call = (method: string, port: number, url: string) => new Promise<{ status: number; body: Buffer; br: boolean }>((ok, no) => {
  http.request({ method, host: "127.0.0.1", port, path: url, agent, headers: { "Accept-Encoding": "br" } }, (r) => {
    const parts: Buffer[] = [];
    r.on("data", (d) => parts.push(d)).on("end", () => ok({ status: r.statusCode!, body: Buffer.concat(parts), br: r.headers["content-encoding"] === "br" })).on("error", no);
  }).on("error", no).end();
});
const text = (r: { body: Buffer; br: boolean }) => (r.br ? brotliDecompressSync(r.body) : r.body).toString();
const quantile = (v: number[], q: number) => [...v].sort((a, b) => a - b)[Math.max(0, Math.ceil(q * v.length) - 1)];
const round = (n: number, d = 3) => Number(n.toFixed(d));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function start(series: Series, url: string): Promise<{ child: ChildProcess; port: number }> {
  const child = spawn(process.execPath, [...process.execArgv, process.argv[1], "--serve"], { stdio: ["ignore", "pipe", "inherit"], env: { ...process.env, DATABASE_URL: url, NEON_DATABASE_URL: "", BENCH_SERIES: series } });
  const port = await new Promise<number>((ok, no) => {
    let out = "";
    child.stdout!.on("data", (d) => { out += d; const m = /READY (\d+)/.exec(out); if (m) ok(Number(m[1])); });
    child.once("exit", (c) => no(new Error(`bench server exited (${c})`)));
  });
  return { child, port };
}

/** Versions of the changing plots in one response, or null when a base is missing. */
function versionsOf(body: string): Float64Array | null {
  const bases = JSON.parse(body).bases as { parcelId: string; ownerId: string; construction: { startedAt: number } | null }[];
  if (bases.length !== BASES) return null;
  const out = new Float64Array(HOT);
  for (const b of bases) {
    const i = Number(b.parcelId.slice(-12));
    if (i < SOLO) out[i] = b.construction && b.construction.startedAt < 1e9 ? b.construction.startedAt : 0;
    else if (i < HOT) out[i] = b.ownerId.startsWith("00000009") ? Number(b.ownerId.slice(-12)) : 0;
  }
  return out;
}

async function cell(ports: number[], writesPerSecond: number, windowMs: number, next: () => number, committed: Float64Array) {
  const usage = async () => (await Promise.all(ports.map(async (p) => JSON.parse(text(await call("GET", p, "/usage")))))).reduce((a, b) => ({ cpuMs: a.cpuMs + b.cpuMs, reads: a.reads + b.reads, checks: a.checks + b.checks, requests: a.requests + b.requests }));
  const before = await usage(), t0 = performance.now(), running = () => performance.now() - t0 < windowMs;
  const seen: { reader: number; at: number; before: Float64Array; r: { body: Buffer; br: boolean }; probe?: boolean }[] = [];
  const lat: number[] = [], writeLat: number[] = [];
  let bad = 0;
  const reader = async (id: number) => {
    for (let n = id; running(); n++) {
      const known = committed.slice(), a = performance.now(), r = await call("GET", ports[n % ports.length], "/api/territory-map");
      lat.push(round(performance.now() - a));
      if (r.status !== 200) bad++; else seen.push({ reader: id, at: performance.now(), before: known, r });
    }
  };
  /** The hardest case: a read sent the moment a write is acknowledged, to another server when there is one. */
  const probes: Promise<void>[] = [];
  const probe = async (reader: number, port: number) => {
    const known = committed.slice(), r = await call("GET", port, "/api/territory-map");
    if (r.status !== 200) bad++; else seen.push({ reader, at: performance.now(), before: known, r, probe: true });
  };
  const writer = async (id: number) => {
    if (!writesPerSecond) return;
    const every = (1000 * WRITERS) / writesPerSecond, mine = Array.from({ length: HOT }, (_, i) => i).filter((i) => (i >> 1) % WRITERS === id && (i >= PAIRS || i % 2 === 0));
    for (let n = 0; running(); n++) {
      const due = t0 + (n + id / WRITERS) * every, wait = due - performance.now();
      if (due - t0 >= windowMs) break;
      if (wait > 0) await sleep(wait);
      if (!running()) break;
      const p = mine[(n * 7) % mine.length], v = next(), kind = p < PAIRS ? "pair" : p < SOLO ? "solo" : "owner";
      const a = performance.now(), r = await call("POST", ports[(n + id) % ports.length], `/write/${kind}/${p}/${v}`);
      if (r.status !== 200) throw new Error(`write failed (${r.status})`);
      writeLat.push(performance.now() - a);
      committed[p] = v; if (kind === "pair") committed[p + 1] = v;
      probes.push(probe(CLIENTS + id, ports[(n + id + 1) % ports.length]));
    }
  };
  await Promise.all([...Array.from({ length: CLIENTS }, (_, i) => reader(i)), ...Array.from({ length: WRITERS }, (_, i) => writer(i))]);
  await Promise.all(probes);
  const seconds = (performance.now() - t0) / 1000, after = await usage();
  const last = await Promise.all(ports.map(async (p) => text(await call("GET", p, "/api/territory-map"))));

  const errors = { staleBuild: 0, staleOwner: 0, torn: 0, lost: 0, backwards: 0, disagree: new Set(last).size > 1 ? 1 : 0, staleAtRest: 0 };
  const rest = versionsOf(last[0]);
  if (!rest || rest.some((v, i) => v !== committed[i])) errors.staleAtRest = 1;
  const newest = new Map<number, Float64Array>();
  const parsed = new Map<string, Float64Array | null>(); // most shared answers are the same bytes
  for (const s of seen.sort((a, b) => a.at - b.at)) {
    const key = s.r.body.toString("latin1");
    if (!parsed.has(key)) parsed.set(key, versionsOf(text(s.r)));
    const got = parsed.get(key)!;
    if (!got) { errors.lost++; continue; }
    let build = false, owner = false, torn = false, back = false;
    const prev = newest.get(s.reader) ?? new Float64Array(HOT), max = prev.slice();
    for (let i = 0; i < HOT; i++) {
      if (got[i] < s.before[i]) { if (i < SOLO) build = true; else owner = true; }
      if (i < PAIRS && i % 2 === 0 && got[i] !== got[i + 1]) torn = true;
      if (got[i] < prev[i]) back = true; else max[i] = got[i];
    }
    newest.set(s.reader, max);
    // Probes of one writer overlap each other, so order means nothing for them.
    errors.staleBuild += +build; errors.staleOwner += +owner; errors.torn += +torn; errors.backwards += +(back && !s.probe);
  }
  const n = after.requests - before.requests;
  return { requests: n, seconds, checked: seen.length, writes: writeLat.length, bad, errors, lat, writeMedian: writeLat.length ? quantile(writeLat, 0.5) : null, cpuMs: after.cpuMs - before.cpuMs, reads: after.reads - before.reads, checks: after.checks - before.checks, distinct: parsed.size };
}

async function record(outDir: string, trial: boolean) {
  if (existsSync(outDir)) throw new Error("The output folder already exists: a recording is never overwritten.");
  const git = (...a: string[]) => execFileSync("git", a, { encoding: "utf8" }).trim();
  const appSha = git("status", "--porcelain") === "" ? git("rev-parse", "HEAD") : null;
  const { startPostgres, migrate } = await import("./local/database");
  const { removeTempDir } = await import("./local/cleanup");
  const { default: pg } = await import("pg");
  const root = mkdtempSync(path.join(os.tmpdir(), "frontier-bench-"));
  const free = await new Promise<number>((ok) => { const p = net.createServer().listen(0, "127.0.0.1", () => { const { port } = p.address() as net.AddressInfo; p.close(() => ok(port)); }); });
  const postgres = await startPostgres({ dataDir: path.join(root, "pg"), port: free, password: randomBytes(16).toString("hex"), database: "frontier_bench" });
  const rates = trial ? [1, 10, 100] : [0, 1, 10, 100, 300], instanceCounts = [1, 3], repetitions = trial ? 1 : 3, windowMs = trial ? 1000 : 1200;
  const cells: any[] = [];
  try {
    await migrate(postgres.url);
    const client = new pg.Client({ connectionString: postgres.url });
    client.on("error", () => undefined);
    await client.connect();
    const rows = JSON.stringify(basesFixture(BASES).map((b: any, i: number) => ({ ...b, parcelId: plotId(i) })));
    await client.query(`INSERT INTO parcels (id, plot_id, lat, lng, biome, richness, owner_id, owner_type)
      SELECT "parcelId", "plotId", lat, lng, biome, richness, "ownerId", 'player' FROM jsonb_to_recordset($1::jsonb)
      AS r("parcelId" text, "plotId" int, lat real, lng real, biome text, richness int, "ownerId" text)`, [rows]);
    await client.query(`INSERT INTO territory_bases (parcel_id, owner_id, buildings, construction, stock, accrued_at, reward_progress)
      SELECT "parcelId", "ownerId", buildings, NULLIF(construction, 'null'::jsonb), stock, "accruedAt", 0 FROM jsonb_to_recordset($1::jsonb)
      AS r("parcelId" text, "ownerId" text, buildings jsonb, construction jsonb, stock jsonb, "accruedAt" bigint)`, [rows]);
    await client.query("ANALYZE");
    let version = 0;
    const committed = new Float64Array(HOT);
    for (const instances of instanceCounts) for (let rep = 0; rep < repetitions; rep++) for (const series of rep % 2 ? [...SERIES].reverse() : SERIES) {
      const servers = await Promise.all(Array.from({ length: instances }, () => start(series, postgres.url)));
      try {
        const ports = servers.map((s) => s.port);
        const warm = performance.now() + 400;
        while (performance.now() < warm) await Promise.all(ports.map((p) => call("GET", p, "/api/territory-map")));
        for (const writesPerSecond of rates) cells.push({ series, instances, writesPerSecond, rep, ...(await cell(ports, writesPerSecond, windowMs, () => ++version, committed)) });
      } finally { for (const s of servers) s.child.kill(); }
    }
    await client.end();
  } finally { agent.destroy(); await postgres.stop().catch(() => undefined); removeTempDir(root); }

  const summary = instanceCounts.flatMap((instances) => rates.flatMap((rate) => SERIES.map((series) => {
    const c = cells.filter((x) => x.series === series && x.instances === instances && x.writesPerSecond === rate), lat = c.flatMap((x) => x.lat);
    const sum = (k: string) => c.reduce((a, x) => a + x.errors[k], 0), med = (f: (x: any) => number) => round(quantile(c.map(f), 0.5), 3);
    return { instances, writesPerSecond: rate, series, repetitions: c.length, responsesChecked: c.reduce((a, x) => a + x.checked, 0), httpErrors: c.reduce((a, x) => a + x.bad, 0),
      staleBuild: sum("staleBuild"), staleOwner: sum("staleOwner"), torn: sum("torn"), lost: sum("lost"), backwards: sum("backwards"), disagree: sum("disagree"), staleAtRest: sum("staleAtRest"),
      achievedWritesPerSecond: med((x) => x.writes / x.seconds), throughputRps: med((x) => x.requests / x.seconds), latencyMs: { median: quantile(lat, 0.5), p95: quantile(lat, 0.95), n: lat.length },
      cpuMsPerRequest: med((x) => x.cpuMs / x.requests), mapReadsPerRequest: med((x) => x.reads / x.requests), versionChecksPerRequest: med((x) => x.checks / x.requests), writeMedianMs: c[0].writeMedian === null ? null : med((x) => x.writeMedian) };
  })));
  const run = { schema: "frontier-bench-writes/1", recordedAt: new Date().toISOString(), source: "benchmark-synthetic-bases", appSha, bases: BASES, clients: CLIENTS, writers: WRITERS, seed: SEED, fixtureHash: fixtureHash(BASES),
    machine: { cpu: os.cpus()[0].model.trim(), cores: os.cpus().length, ramGb: Math.round(os.totalmem() / 2 ** 30), os: `${os.type()} ${os.release()}`, node: process.version }, summary };
  mkdirSync(outDir, { recursive: true });
  writeFileSync(path.join(outDir, "run.json"), JSON.stringify(run, null, 2));
  writeFileSync(path.join(outDir, "samples.json"), JSON.stringify(cells));
  console.table(summary.map((s) => ({ srv: s.instances, "w/s": s.writesPerSecond, got: s.achievedWritesPerSecond, series: s.series.slice(4), n: s.responsesChecked, staleB: s.staleBuild, staleO: s.staleOwner, torn: s.torn, lost: s.lost, back: s.backwards, disagree: s.disagree, rest: s.staleAtRest, rps: s.throughputRps, med: s.latencyMs.median, p95: s.latencyMs.p95, cpu: s.cpuMsPerRequest, reads: s.mapReadsPerRequest, chk: s.versionChecksPerRequest })));
}

const out = process.argv.slice(2).find((a) => !a.startsWith("--"));
if (process.argv.includes("--serve")) void serve();
else if (!out) { console.error("Usage: bench-map-writes.ts <new output folder> [--trial]"); process.exit(1); }
else void record(path.resolve(out), process.argv.includes("--trial")).then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
