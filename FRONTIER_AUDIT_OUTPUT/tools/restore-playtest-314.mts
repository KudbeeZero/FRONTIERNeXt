// Restore the #314 playtest stack WITHOUT migrating and WITHOUT the working tree's server code.
// Same parts as script/local/stack.ts (Postgres :5544, chain via WSL, relay :4101, game :5000) but:
//  - no migrate()  - the existing database schema is left exactly as it is
//  - the game server is the preserved #314 build: node dist/index.cjs
//  - no client build step
// Honors .local/stack.pid + .local/stop-requested so `pnpm local --stop` also stops this.
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { existsSync, openSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import { pathToFileURL } from "node:url";

const APP = "C:/Users/domin/Downloads/testLM/FRONTIERNeXt/artifacts/frontier-al";
const LOCAL = path.join(APP, ".local");
const { startPostgres } = await import(pathToFileURL(path.join(APP, "script/local/database.ts")).href);
const { privateIPv4s, startRelay } = await import(pathToFileURL(path.join(APP, "script/local/relay.ts")).href);

const PORT = 5000, PG_PORT = 5544, ALGOD_PORT = 4001, KMD_PORT = 4002, RELAY_PORT = 4101;
const TOKEN = "a".repeat(64);
const ALGOD_URL = `http://127.0.0.1:${RELAY_PORT}`;
const INDEXER_URL = "http://127.0.0.1:8980";
const PID_FILE = path.join(LOCAL, "stack.pid"), STOP_FILE = path.join(LOCAL, "stop-requested"), READY_FILE = path.join(LOCAL, "ready");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const say = (m: string) => console.log(`${new Date().toISOString()} ${m}`);
const linuxPath = (p: string) => p.replace(/^([A-Za-z]):/, (_m, d: string) => `/mnt/${d.toLowerCase()}`).replace(/\\/g, "/");

async function portFree(port: number) {
  return !(await new Promise<boolean>((resolve) => {
    const s = net.connect({ port, host: "127.0.0.1" });
    s.once("connect", () => { s.destroy(); resolve(true); });
    s.once("error", () => resolve(false));
    s.setTimeout(800, () => { s.destroy(); resolve(false); });
  }));
}
async function waitFor(what: string, check: () => Promise<boolean>, seconds: number) {
  for (let i = 0; i < seconds * 2; i++) { if (await check()) return; await sleep(500); }
  throw new Error(`${what} did not become ready within ${seconds}s`);
}
async function findNode(): Promise<string | null> {
  const r = spawnSync("wsl", ["-e", "hostname", "-I"], { encoding: "utf8", windowsHide: true });
  for (const host of [...privateIPv4s(r.stdout ?? ""), "127.0.0.1"]) {
    try {
      const get = (url: string, h: string) => fetch(url, { headers: { [h]: TOKEN }, signal: AbortSignal.timeout(1000) });
      const params = await get(`http://${host}:${ALGOD_PORT}/v2/transactions/params`, "X-Algo-API-Token");
      const genesis = ((await params.json()) as { "genesis-id"?: string })["genesis-id"];
      const wallet = await get(`http://${host}:${KMD_PORT}/versions`, "X-KMD-API-Token");
      if (genesis?.startsWith("frontierlocal") && wallet.ok) return host;
    } catch { /* not up yet */ }
  }
  return null;
}
const stopChain = () => spawnSync("wsl", ["-e", "bash", "-c", '~/frontier-localnet/bin/goal node stop -d ~/frontier-localnet/net/node; pkill -f "frontier-localnet/bin/kmd" || true'], { stdio: "ignore", timeout: 20_000, windowsHide: true });

// refuse to start over anything that is already running
for (const [p, l] of [[PORT, "game"], [PG_PORT, "database"], [RELAY_PORT, "relay"]] as [number, string][]) {
  if (!(await portFree(p))) { say(`PORT_IN_USE ${p} (${l}); not starting`); process.exit(2); }
}
if (existsSync(PID_FILE) && Date.now() - statSync(PID_FILE).mtimeMs < 30_000) { say("STACK_ALREADY_RUNNING"); process.exit(2); }

const { pgPassword, sessionSecret } = JSON.parse(readFileSync(path.join(LOCAL, "state.json"), "utf8"));
const wallets = JSON.parse(readFileSync(path.join(LOCAL, "wallets.json"), "utf8"));

let chain: ChildProcess | null = null, server: ChildProcess | null = null, relay: any = null, postgres: any = null, stopping = false;
const stop = async (code: number) => {
  if (stopping) return; stopping = true; say("STOPPING");
  server?.kill(); await relay?.stop?.(); if (chain) { stopChain(); chain.kill(); } await postgres?.stop().catch(() => undefined);
  for (const f of [PID_FILE, STOP_FILE, READY_FILE]) rmSync(f, { force: true });
  say("STOPPED"); process.exit(code);
};
for (const s of ["SIGINT", "SIGTERM", "SIGHUP", "SIGBREAK"] as const) process.on(s, () => void stop(0));
rmSync(STOP_FILE, { force: true }); rmSync(READY_FILE, { force: true });
writeFileSync(PID_FILE, String(process.pid));
setInterval(() => { if (stopping) return; if (existsSync(STOP_FILE)) return void stop(0); const n = new Date(); utimesSync(PID_FILE, n, n); }, 1000);
const watch = (part: string, c: ChildProcess) => c.on("exit", (code) => { if (!stopping) { say(`${part.toUpperCase()}_EXITED ${code}`); void stop(1); } });

try {
  say("POSTGRES_STARTING (existing data dir, no migration)");
  postgres = await startPostgres({ dataDir: path.join(LOCAL, "pg"), port: PG_PORT, password: pgPassword });
  say(`POSTGRES_UP :${PG_PORT}`);

  say("CHAIN_STARTING (existing ~/frontier-localnet state, no reset)");
  chain = spawn("wsl", ["-e", "bash", linuxPath(path.join(LOCAL, "run-node.sh"))], { stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
  const tail: string[] = []; const keep = (d: Buffer) => { tail.push(d.toString()); if (tail.length > 30) tail.shift(); };
  chain.stdout?.on("data", keep); chain.stderr?.on("data", keep);
  let host: string | null = null;
  try { await waitFor("The local chain", async () => { if (chain!.exitCode !== null) throw new Error("chain exited"); return (host = await findNode()) !== null; }, 90); }
  catch (e) { say("CHAIN_FAILED " + tail.join("").slice(-800)); throw e; }
  watch("chain", chain);
  say(`CHAIN_UP ${host}`);
  relay = await startRelay({ listenPort: RELAY_PORT, host: host!, port: ALGOD_PORT });
  say(`RELAY_UP :${RELAY_PORT}`);

  const inherited = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(ALGO|ASCEND|INDEXER|DATABASE|NEON|UPSTASH|ANTHROPIC|VITE_|SESSION|PUBLIC_|DEV_LOGIN|FREE_|ECONOMY|APP_ENV|ATOMIC_|CLIENT_ORIGIN|FORCE_|DD_)/i.test(k)));
  const env = {
    ...inherited, DOTENV_CONFIG_PATH: path.join(LOCAL, "no-dotenv"), APP_ENV: "local", NODE_ENV: "development", SERVE_BUILT_CLIENT: "true",
    PORT: String(PORT), PUBLIC_BASE_URL: `http://localhost:${PORT}`, DATABASE_URL: postgres.url, SESSION_SECRET: sessionSecret,
    ALGORAND_NETWORK: "localnet", ALGOD_URL, ALGOD_TOKEN: TOKEN, INDEXER_URL,
    ALGORAND_ADMIN_MNEMONIC: wallets.admin.mnemonic, ALGORAND_ADMIN_ADDRESS: wallets.admin.address,
    DEV_LOGIN_ENABLED: "true", DEV_LOGIN_ADDRESS: wallets.players[0].address, FREE_PURCHASES: "true", AI_ENABLED: "true", AUTH_RATE_LIMIT: "300", LOCAL_TEST_WALLETS: "true",
  };
  const out = openSync(path.join(LOCAL, "restore-server.log"), "w");
  say("SERVER_STARTING dist/index.cjs (#314 build)");
  server = spawn(process.execPath, [path.join(APP, "dist/index.cjs")], { cwd: APP, env, stdio: ["ignore", out, out], windowsHide: true });
  watch("server", server);
  await waitFor("The game server", async () => fetch(`http://localhost:${PORT}/health`, { signal: AbortSignal.timeout(1500) }).then((r) => r.ok, () => false), 180);
  await waitFor("Blockchain setup", async () => fetch(`http://localhost:${PORT}/api/blockchain/status`, { signal: AbortSignal.timeout(3000) })
    .then(async (r) => { const s = (await r.json()) as { ready: boolean; network: string }; return r.ok && s.ready && s.network === "localnet"; }, () => false), 90);
  writeFileSync(READY_FILE, String(process.pid));
  say(`READY http://localhost:${PORT}`);
} catch (e) { say("FAILED " + (e as Error).message); await stop(1); }
