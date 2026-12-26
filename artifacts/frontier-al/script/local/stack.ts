/**
 * One command for the whole local game:  pnpm local
 *
 * Starts PostgreSQL and a private Algorand chain, creates and funds test
 * accounts, migrates the database, builds the client if it changed and runs the
 * server. Everything it creates lives in artifacts/frontier-al/.local (never
 * committed). Nothing here talks to TestNet or MainNet.
 *
 *   pnpm local                start here (Ctrl+C stops everything it started)
 *   pnpm local --background   start, then return; output goes to .local/stack.log
 *   pnpm local --stop         stop it, including anything a killed run left behind
 *   pnpm local --reset        wipe the local database and chain first
 *   pnpm local --rebuild      force a client build
 *
 * LOCAL_FREE_PURCHASES=false also charges for commander avatars (land is always
 * paid for with local ALGO). LOCAL_INSTANCE=1..9 runs a second, separate game
 * from another checkout (see instance.ts).
 */
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  existsSync, mkdirSync, openSync, readFileSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import net from "node:net";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import algosdk from "algosdk";
import { APP_DIR, migrate, startPostgres } from "./database";
import { localInstance } from "./instance";
import { privateIPv4s, startRelay, type Relay } from "./relay";

const LOCAL = path.join(APP_DIR, ".local");
const REPO = path.resolve(APP_DIR, "..", "..");
const INSTANCE = localInstance(process.env);
const { port: PORT, pgPort: PG_PORT, algodPort: ALGOD_PORT, kmdPort: KMD_PORT, relayPort: RELAY_PORT } = INSTANCE;
const TOKEN = "a".repeat(64);
const WINDOWS = process.platform === "win32";
const LOG_FILE = path.join(LOCAL, "stack.log");
const PID_FILE = path.join(LOCAL, "stack.pid");
const STOP_FILE = path.join(LOCAL, "stop-requested");
const READY_FILE = path.join(LOCAL, "ready");

/** Where the game and the browser reach the chain: always this machine. */
const ALGOD_URL = `http://127.0.0.1:${WINDOWS ? RELAY_PORT : ALGOD_PORT}`;
/** There is no local indexer; this keeps the server from using a public one. */
const INDEXER_URL = "http://127.0.0.1:8980";

const PLAYERS = [
  { key: "alice", name: "Alice" },
  { key: "bravo", name: "Bravo" },
  { key: "charlie", name: "Charlie" },
];

const args = new Set(process.argv.slice(2));
const step = (message: string) => console.log(`\n▸ ${message}`);
const ok = (message: string) => console.log(`  ✓ ${message}`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ── Shell helpers (Linux commands run through WSL on Windows) ────────────────

const linuxPath = (p: string) =>
  WINDOWS ? p.replace(/^([A-Za-z]):/, (_m, d: string) => `/mnt/${d.toLowerCase()}`).replace(/\\/g, "/") : p;

const linux = (command: string[]): [string, string[]] =>
  WINDOWS ? ["wsl", ["-e", ...command]] : [command[0], command.slice(1)];

async function portFree(port: number): Promise<boolean> {
  const inUse = await new Promise<boolean>((resolve) => {
    const socket = net.connect({ port, host: "127.0.0.1" });
    socket.once("connect", () => { socket.destroy(); resolve(true); });
    socket.once("error", () => resolve(false));
    socket.setTimeout(800, () => { socket.destroy(); resolve(false); });
  });
  return !inUse;
}

/** The address the node answers on, once it is really our private chain. */
async function findNode(): Promise<string | null> {
  let candidates = ["127.0.0.1"];
  if (WINDOWS) {
    const r = spawnSync("wsl", ["-e", "hostname", "-I"], { encoding: "utf8", windowsHide: true });
    candidates = [...privateIPv4s(r.stdout ?? ""), ...candidates];
  }
  for (const host of candidates) {
    try {
      const get = (url: string, header: string) =>
        fetch(url, { headers: { [header]: TOKEN }, signal: AbortSignal.timeout(1000) });
      const params = await get(`http://${host}:${ALGOD_PORT}/v2/transactions/params`, "X-Algo-API-Token");
      const genesis = ((await params.json()) as { "genesis-id"?: string })["genesis-id"];
      const wallet = await get(`http://${host}:${KMD_PORT}/versions`, "X-KMD-API-Token");
      if (genesis?.startsWith("frontierlocal") && wallet.ok) return host;
    } catch {
      // not listening yet, or not at this address
    }
  }
  return null;
}

async function waitFor(what: string, check: () => Promise<boolean>, seconds: number) {
  for (let i = 0; i < seconds * 2; i++) {
    if (await check()) return;
    await sleep(500);
  }
  throw new Error(`${what} did not become ready within ${seconds}s`);
}

// ── Steps ────────────────────────────────────────────────────────────────────

const running = (): number | null => {
  if (!existsSync(PID_FILE) || Date.now() - statSync(PID_FILE).mtimeMs > 30_000) return null;
  const pid = Number(readFileSync(PID_FILE, "utf8"));
  try {
    process.kill(pid, 0);
    return pid;
  } catch {
    return null;
  }
};

/** A database that outlived a killed run is shut down properly, keeping its data. */
async function stopLeftoverDatabase() {
  const dataDir = path.join(LOCAL, "pg");
  if (!existsSync(path.join(dataDir, "postmaster.pid")) || (await portFree(PG_PORT))) return;
  const fromEmbedded = createRequire(createRequire(import.meta.url).resolve("embedded-postgres"));
  const platform = `@embedded-postgres/${WINDOWS ? "windows" : process.platform}-${process.arch}`;
  const { pg_ctl } = await import(pathToFileURL(fromEmbedded.resolve(platform)).href);
  spawnSync(pg_ctl, ["stop", "-D", dataDir, "-m", "fast", "-w"], { stdio: "ignore", windowsHide: true });
  ok("stopped a database left over from an earlier run");
}

async function diagnose() {
  step("Checking this machine");
  if (Number(process.versions.node.split(".")[0]) < 22) throw new Error("Node 22 or newer is required");
  ok(`Node ${process.versions.node}`);
  if (WINDOWS) {
    const [cmd, a] = linux(["uname", "-m"]);
    const r = spawnSync(cmd, a, { encoding: "utf8", windowsHide: true });
    if (r.status !== 0) throw new Error("WSL with a Linux distribution is required for the local chain: run `wsl --install`");
    ok("WSL available");
  }
  const other = running();
  if (other) throw new Error(`The local stack is already running (process ${other}). Stop it with: pnpm local --stop`);
  await stopLeftoverDatabase();
  const ports: [number, string][] = [[PORT, "game"], [PG_PORT, "database"]];
  if (WINDOWS) ports.push([RELAY_PORT, "chain relay"]);
  for (const [port, label] of ports) {
    // A run that was just stopped can take a few seconds to let go of its ports.
    await waitFor(`Port ${port}`, () => portFree(port), 20).catch(() => {
      throw new Error(`Port ${port} (${label}) is in use by another program`);
    });
  }
  ok(`Ports ${ports.map(([port]) => port).join(", ")} are free`);
}

function secrets(): { pgPassword: string; sessionSecret: string } {
  const file = path.join(LOCAL, "state.json");
  if (existsSync(file)) return JSON.parse(readFileSync(file, "utf8"));
  const state = { pgPassword: randomBytes(16).toString("hex"), sessionSecret: randomBytes(32).toString("hex") };
  writeFileSync(file, JSON.stringify(state, null, 2));
  return state;
}

interface Account { key: string; name: string; address: string; mnemonic: string }
interface Wallets { admin: Account; players: Account[] }

function wallets(): { file: string; data: Wallets } {
  const file = path.join(LOCAL, "wallets.json");
  if (existsSync(file)) return { file, data: JSON.parse(readFileSync(file, "utf8")) };
  const make = (key: string, name: string): Account => {
    const a = algosdk.generateAccount();
    return { key, name, address: a.addr.toString(), mnemonic: algosdk.secretKeyToMnemonic(a.sk) };
  };
  const data = { admin: make("admin", "Game treasury"), players: PLAYERS.map((p) => make(p.key, p.name)) };
  writeFileSync(file, JSON.stringify(data, null, 2));
  return { file, data };
}

/**
 * Always starts the node afresh. A node left over from a killed run is stopped
 * first, so that it can never be the one that answers the readiness check.
 */
async function startChain(): Promise<{ child: ChildProcess; host: string }> {
  step("Local Algorand chain (LocalNet-compatible, dev mode)");
  const script = (name: string) => {
    // Line endings matter to bash, so run a normalised copy.
    const copy = path.join(LOCAL, name);
    writeFileSync(copy, readFileSync(path.join(REPO, "ops", "localnet", name), "utf8").replace(/\r\n/g, "\n"));
    return linuxPath(copy);
  };
  const chainEnv = ["env", `LOCALNET_HOME=${INSTANCE.chainHome}`, `LOCALNET_ALGOD_PORT=${ALGOD_PORT}`, `LOCALNET_KMD_PORT=${KMD_PORT}`];
  const [installCmd, installArgs] = linux([...chainEnv, "bash", script("install.sh")]);
  const installed = spawnSync(installCmd, installArgs, { encoding: "utf8", windowsHide: true });
  console.log(`  ${(installed.stdout ?? "").trim()}`);
  if (installed.status !== 0) throw new Error(`Algorand node install failed: ${installed.stderr}`);

  stopChain();
  await waitFor("The previous chain to stop", async () => (await findNode()) === null, 20);

  const [cmd, a] = linux([...chainEnv, "bash", script("run-node.sh"), ...(args.has("--reset") ? ["reset"] : [])]);
  const log: string[] = [];
  const child = spawn(cmd, a, { stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
  const keep = (d: Buffer) => { log.push(d.toString()); if (log.length > 40) log.shift(); };
  child.stdout?.on("data", keep);
  child.stderr?.on("data", keep);
  let host: string | null = null;
  try {
    await waitFor("The local chain", async () => {
      if (child.exitCode !== null) throw new Error("The chain stopped while starting");
      return (host = await findNode()) !== null;
    }, 90);
  } catch (error) {
    console.error(log.join(""));
    child.kill();
    stopChain();
    throw error;
  }
  ok(`node and wallet service answering at ${host}:${ALGOD_PORT} / :${KMD_PORT}`);
  return { child, host: host! };
}

function stopChain() {
  const [cmd, a] = linux(["bash", "-c", INSTANCE.stopCommand]);
  spawnSync(cmd, a, { stdio: "ignore", timeout: 20_000, windowsHide: true });
}

/** Pay the test accounts from the genesis wallet until each is comfortably funded. */
async function fund(host: string, data: Wallets) {
  const algod = new algosdk.Algodv2(TOKEN, `http://${host}`, ALGOD_PORT);
  const kmd = new algosdk.Kmd(TOKEN, `http://${host}`, KMD_PORT);
  const balance = async (address: string) => Number((await algod.accountInformation(address).do()).amount);

  const short: { account: Account; amount: number }[] = [];
  for (const [account, target] of [[data.admin, 10_000], ...data.players.map((p) => [p, 1_000])] as [Account, number][]) {
    const have = await balance(account.address);
    if (have < (target / 2) * 1e6) short.push({ account, amount: target * 1e6 - have });
  }
  if (!short.length) return ok("test accounts already funded");

  await waitFor("The wallet service", async () => kmd.listWallets().then(() => true, () => false), 30);
  const dispenserWallet = (await kmd.listWallets()).wallets.find((w: { name: string }) => w.name === "unencrypted-default-wallet");
  if (!dispenserWallet) throw new Error("The local chain has no dispenser wallet; run with --reset");
  const { wallet_handle_token: handle } = await kmd.initWalletHandle(dispenserWallet.id, "");
  try {
    let source: { address: string; amount: number } | null = null;
    for (const address of (await kmd.listKeys(handle)).addresses as string[]) {
      const amount = await balance(address);
      if (!source || amount > source.amount) source = { address, amount };
    }
    if (!source) throw new Error("The dispenser wallet is empty");
    const sk = (await kmd.exportKey(handle, "", source.address)).private_key;
    for (const { account, amount } of short) {
      const txn = algosdk.makePaymentTxnWithSuggestedParamsFromObject({
        sender: source.address, receiver: account.address, amount, suggestedParams: await algod.getTransactionParams().do(),
      });
      await algod.sendRawTransaction(txn.signTxn(sk)).do();
      await algosdk.waitForConfirmation(algod, txn.txID(), 4);
    }
  } finally {
    await kmd.releaseWalletHandle(handle);
  }
  ok(`funded ${short.length} account(s) with local ALGO`);
}

function newest(dir: string): number {
  if (!existsSync(dir)) return 0;
  const info = statSync(dir);
  if (!info.isDirectory()) return info.mtimeMs;
  return readdirSync(dir).reduce((max, name) => Math.max(max, newest(path.join(dir, name))), 0);
}

async function buildClient() {
  step("Game client");
  // The stamp records what was compiled in: the chain address and the inspector.
  const stamp = path.join(LOCAL, "client-built");
  const compiledIn = process.env.VITE_CONTINUUM_INSPECTOR === "true" ? `${ALGOD_URL} inspector` : ALGOD_URL;
  const sources = ["client/src", "client/index.html", "client/public", "shared", "vite.config.ts"];
  const changed = Math.max(...sources.map((s) => newest(path.join(APP_DIR, s))));
  const built = path.join(APP_DIR, "dist", "public", "index.html");
  if (
    !args.has("--rebuild") && existsSync(built) && existsSync(stamp) &&
    statSync(stamp).mtimeMs >= changed && readFileSync(stamp, "utf8") === compiledIn
  ) {
    return ok("up to date");
  }
  console.log("  building (about a minute)…");
  const vite = path.join(APP_DIR, "node_modules", "vite", "bin", "vite.js");
  const child = spawn(process.execPath, [vite, "build"], {
    cwd: APP_DIR,
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
    env: { ...process.env, VITE_DEV_MODE: "true", VITE_ALGOD_URL: ALGOD_URL, VITE_ALGOD_TOKEN: TOKEN, VITE_INDEXER_URL: INDEXER_URL },
  });
  let output = "";
  child.stdout?.on("data", (d) => (output += d));
  child.stderr?.on("data", (d) => (output += d));
  const code = await new Promise<number | null>((resolve) => child.on("close", resolve));
  if (code !== 0) throw new Error(`Client build failed:\n${output.slice(-3000)}`);
  writeFileSync(stamp, compiledIn);
  ok("built");
}

/** Only what the local server needs: nothing about real networks is inherited. */
function serverEnv(databaseUrl: string, sessionSecret: string, data: Wallets): NodeJS.ProcessEnv {
  const inherited = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !/^(ALGO|ASCEND|INDEXER|DATABASE|UPSTASH|ANTHROPIC|VITE_|SESSION|PUBLIC_|DEV_LOGIN|FREE_|ECONOMY|APP_ENV|ATOMIC_|CLIENT_ORIGIN|FORCE_|DD_)/i.test(k)),
  );
  return {
    ...inherited,
    DOTENV_CONFIG_PATH: path.join(LOCAL, "no-dotenv"),
    APP_ENV: "local",
    NODE_ENV: "development",
    SERVE_BUILT_CLIENT: "true",
    PORT: String(PORT),
    PUBLIC_BASE_URL: `http://localhost:${PORT}`,
    DATABASE_URL: databaseUrl,
    SESSION_SECRET: sessionSecret,
    ALGORAND_NETWORK: "localnet",
    ALGOD_URL,
    ALGOD_TOKEN: TOKEN,
    INDEXER_URL,
    ALGORAND_ADMIN_MNEMONIC: data.admin.mnemonic,
    ALGORAND_ADMIN_ADDRESS: data.admin.address,
    DEV_LOGIN_ENABLED: "true",
    DEV_LOGIN_ADDRESS: data.players[0].address,
    // Land is always bought with local ALGO; this only makes commander avatars free.
    FREE_PURCHASES: process.env.LOCAL_FREE_PURCHASES === "false" ? "false" : "true",
    AI_ENABLED: "true",
    AUTH_RATE_LIMIT: "300",
    LOCAL_TEST_WALLETS: "true",
  };
}

/** Run detached, and return once the game answers. */
async function startInBackground() {
  if (running()) throw new Error("The local stack is already running. Stop it with: pnpm local --stop");
  rmSync(READY_FILE, { force: true });
  const out = openSync(LOG_FILE, "w");
  const rest = process.argv.slice(2).filter((a) => a !== "--background");
  const child = spawn(process.execPath, ["--import", "tsx", fileURLToPath(import.meta.url), ...rest], {
    cwd: APP_DIR, detached: true, stdio: ["ignore", out, out], windowsHide: true,
  });
  let code: number | null = null;
  child.on("exit", (c) => (code = c ?? 1));
  await waitFor("The local stack", async () => {
    if (code !== null) throw new Error(`The local stack failed to start:\n${readFileSync(LOG_FILE, "utf8").slice(-3000)}`);
    return existsSync(READY_FILE);
  }, 420);
  child.unref();
  console.log(readFileSync(LOG_FILE, "utf8").split("\n").filter((l) => /^▸| {2}✓|FRONTIER is running/.test(l)).join("\n"));
  console.log(`\nRunning in the background (process ${child.pid}). Log: ${LOG_FILE}\nStop it with: pnpm local --stop`);
}

async function stopEverything() {
  const pid = running();
  if (pid) {
    step(`Stopping the local stack (process ${pid})`);
    writeFileSync(STOP_FILE, "");
    await waitFor("The local stack to stop", async () => running() === null, 60);
  }
  step("Cleaning up anything left behind");
  await stopLeftoverDatabase();
  stopChain();
  rmSync(STOP_FILE, { force: true });
  ok("local stack stopped; data kept");
}

async function main() {
  mkdirSync(LOCAL, { recursive: true });
  if (args.has("--stop")) return stopEverything();
  if (args.has("--background")) return startInBackground();
  await diagnose();
  if (args.has("--reset")) {
    rmSync(path.join(LOCAL, "pg"), { recursive: true, force: true });
    ok("local database wiped");
  }
  const { pgPassword, sessionSecret } = secrets();
  const { data } = wallets();

  let chain: ChildProcess | null = null;
  let relay: Relay | null = null;
  let server: ChildProcess | null = null;
  let postgres: Awaited<ReturnType<typeof startPostgres>> | null = null;
  let stopping = false;
  const stop = async (code: number) => {
    if (stopping) return;
    stopping = true;
    console.log("\nStopping…");
    server?.kill();
    await relay?.stop();
    if (chain) {
      stopChain();
      chain.kill();
    }
    await postgres?.stop().catch(() => undefined);
    for (const file of [PID_FILE, STOP_FILE, READY_FILE]) rmSync(file, { force: true });
    console.log("Stopped.");
    process.exit(code);
  };
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP", "SIGBREAK"] as const) process.on(signal, () => void stop(0));

  rmSync(STOP_FILE, { force: true });
  rmSync(READY_FILE, { force: true });
  writeFileSync(PID_FILE, String(process.pid));
  setInterval(() => {
    if (stopping) return;
    if (existsSync(STOP_FILE)) return void stop(0);
    const now = new Date();
    utimesSync(PID_FILE, now, now);
  }, 1000);
  /** A part that dies takes the rest down, rather than leaving a half-working game. */
  const watch = (part: string, child: ChildProcess) =>
    child.on("exit", (code) => {
      if (stopping) return;
      console.error(`\nThe ${part} stopped unexpectedly (exit ${code}).`);
      void stop(1);
    });

  try {
    step("PostgreSQL");
    postgres = await startPostgres({ dataDir: path.join(LOCAL, "pg"), port: PG_PORT, password: pgPassword, settings: process.env.CONTINUUM_OBSERVE === "true" ? ["track_commit_timestamp=on"] : [] });
    ok(`running on :${PG_PORT}`);
    const applied = await migrate(postgres.url);
    ok(applied.length ? `applied: ${applied.join(", ")}` : "schema up to date");

    const node = await startChain();
    chain = node.child;
    watch("local chain", chain);
    if (WINDOWS) {
      relay = await startRelay({ listenPort: RELAY_PORT, host: node.host, port: ALGOD_PORT });
      ok(`relay ${ALGOD_URL} → ${node.host}:${ALGOD_PORT} (this computer only)`);
    }
    await fund(node.host, data);
    await buildClient();

    step("Game server");
    server = spawn(process.execPath, ["--import", "tsx", "server/index.ts"], {
      cwd: APP_DIR,
      env: serverEnv(postgres.url, sessionSecret, data),
      stdio: "inherit",
      windowsHide: true,
    });
    watch("game server", server);
    await waitFor("The game server", async () =>
      fetch(`http://localhost:${PORT}/health`, { signal: AbortSignal.timeout(1500) }).then((r) => r.ok, () => false), 180);
    await waitFor("Blockchain setup", async () =>
      fetch(`http://localhost:${PORT}/api/blockchain/status`, { signal: AbortSignal.timeout(3000) })
        .then(async (r) => {
          const status = (await r.json()) as { ready: boolean; network: string };
          return r.ok && status.ready && status.network === "localnet";
        }, () => false), 90);

    writeFileSync(READY_FILE, String(process.pid));
    console.log(`\n════════════════════════════════════════════════════
  FRONTIER is running:  http://localhost:${PORT}
  Test players: ${data.players.map((p) => p.name).join(", ")}
  Chain: local only
════════════════════════════════════════════════════\n`);
  } catch (error) {
    console.error(`\n✗ ${(error as Error).message}`);
    await stop(1);
  }
}

void main().catch((error) => {
  console.error(`\n✗ ${(error as Error).message}`);
  process.exit(1);
});
