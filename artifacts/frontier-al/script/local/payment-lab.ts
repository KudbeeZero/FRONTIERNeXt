/**
 * A disposable game for testing paid-land recovery by hand: its own PostgreSQL, the mock chain and the real
 * server in TestNet configuration with every chain address on this machine. No wallet, key or payment is real.
 *
 *   pnpm exec tsx script/local/payment-lab.ts <data folder>     Ctrl+C stops it; delete the folder to reset.
 *
 * Writes <data folder>/lab.json: addresses, ports, the admin key and session tokens for two extra players.
 */
import { spawn, spawnSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import algosdk from "algosdk";
import pg from "pg";
import { APP_DIR, migrate, startPostgres } from "./database";
import { startMockChain } from "./mock-chain";

const PORTS = { app: 5050, database: 5584, chain: 4999 };

async function main() {
  if (!process.argv[2]) throw new Error("Give a data folder outside the repository");
  const root = path.resolve(process.argv[2]);
  mkdirSync(root, { recursive: true });
  const file = path.join(root, "lab.json");
  const fresh = () => {
    const admin = algosdk.generateAccount();
    return {
      pgPassword: randomBytes(16).toString("hex"), sessionSecret: randomBytes(32).toString("hex"),
      adminKey: randomBytes(16).toString("hex"), adminMnemonic: algosdk.secretKeyToMnemonic(admin.sk),
      adminAddress: admin.addr.toString(), devAddress: algosdk.generateAccount().addr.toString(),
      players: ["rival", "spare"].map((name) => ({ name, id: randomUUID(), address: algosdk.generateAccount().addr.toString(), token: "" })),
      url: `http://127.0.0.1:${PORTS.app}`, chainUrl: `http://127.0.0.1:${PORTS.chain}`,
    };
  };
  const lab: ReturnType<typeof fresh> = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : fresh();

  const postgres = await startPostgres({ dataDir: path.join(root, "pg"), port: PORTS.database, password: lab.pgPassword, database: "payment_lab" });
  await migrate(postgres.url);
  const chain = await startMockChain(PORTS.chain);

  const env: NodeJS.ProcessEnv = {
    ...process.env,
    NEON_DATABASE_URL: undefined, DATABASE_URL: postgres.url, PORT: String(PORTS.app), NODE_ENV: "development", APP_ENV: undefined,
    SERVE_BUILT_CLIENT: "true", ALGORAND_NETWORK: "testnet", ALGOD_URL: chain.url, INDEXER_URL: chain.url,
    ALGORAND_ADMIN_MNEMONIC: lab.adminMnemonic, ALGORAND_ADMIN_ADDRESS: lab.adminAddress, SESSION_SECRET: lab.sessionSecret,
    ADMIN_KEY: lab.adminKey, PUBLIC_BASE_URL: lab.url, FREE_PURCHASES: "false", ATOMIC_PURCHASE: "false", AI_ENABLED: "false",
    DEV_LOGIN_ENABLED: "true", DEV_LOGIN_ADDRESS: lab.devAddress, UPSTASH_REDIS_REST_URL: undefined, UPSTASH_REDIS_REST_TOKEN: undefined,
    VITE_DEV_MODE: "true", VITE_ALGOD_URL: chain.url, VITE_API_URL: undefined,
  };
  const tsx = path.join(APP_DIR, "node_modules", "tsx", "dist", "cli.mjs");
  if (spawnSync(process.execPath, [tsx, "script/build.ts"], { cwd: APP_DIR, env, stdio: "inherit" }).status !== 0) throw new Error("build failed");
  const server = spawn(process.execPath, [tsx, "server/index.ts"], { cwd: APP_DIR, env, stdio: "inherit" });

  const stop = async () => {
    server.kill();
    await chain.close();
    await postgres.stop().catch(() => undefined);
    process.exit(0);
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  server.on("exit", stop);

  for (let i = 0; i < 600; i++) {
    if (await fetch(`${lab.url}/health`).then((r) => r.ok, () => false)) break;
    await new Promise((r) => setTimeout(r, 500));
  }
  process.env.SESSION_SECRET = lab.sessionSecret;
  const { signSession } = await import("../../server/auth");
  const client = new pg.Client({ connectionString: postgres.url });
  await client.connect();
  for (const p of lab.players) {
    await client.query("INSERT INTO players (id, address, name) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING", [p.id, p.address, p.name]);
    p.token = signSession({ playerId: p.id, address: p.address });
  }
  await client.end();
  writeFileSync(file, JSON.stringify(lab, null, 2));
  console.log(`\nPayment lab ready at ${lab.url} (mock chain ${lab.chainUrl}). Details: ${file}`);
}

void main();
