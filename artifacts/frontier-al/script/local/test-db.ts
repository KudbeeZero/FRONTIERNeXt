/**
 * Run the database tests against a throwaway PostgreSQL that is created for this
 * run and deleted afterwards. The tests drop tables, so they must never see the
 * game's own database.
 *
 *   pnpm test:db:local                     the whole database suite
 *   pnpm test:db:local server/x.db.spec.ts  one file
 */
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { APP_DIR, startPostgres } from "./database";

const freePort = () =>
  new Promise<number>((resolve) => {
    const probe = net.createServer().listen(0, "127.0.0.1", () => {
      const { port } = probe.address() as net.AddressInfo;
      probe.close(() => resolve(port));
    });
  });

async function main() {
  const scripts = JSON.parse(readFileSync(path.join(APP_DIR, "package.json"), "utf8")).scripts;
  const named = process.argv.slice(2);
  const files = named.length ? named : scripts["test:server:db"].split(" ").filter((a: string) => a.endsWith(".spec.ts"));

  const root = mkdtempSync(path.join(os.tmpdir(), "frontier-testdb-"));
  const postgres = await startPostgres({ dataDir: path.join(root, "pg"), port: await freePort(), password: randomBytes(16).toString("hex") });
  let code = 1;
  try {
    const vitest = path.join(APP_DIR, "node_modules", "vitest", "vitest.mjs");
    const child = spawn(process.execPath, [vitest, "run", "--config", "vitest.server.config.ts", "--no-file-parallelism", ...files], {
      cwd: APP_DIR,
      stdio: "inherit",
      env: { ...process.env, DATABASE_URL: postgres.url },
    });
    code = await new Promise<number>((resolve) => child.on("exit", (c) => resolve(c ?? 1)));
  } finally {
    await postgres.stop().catch(() => undefined);
    rmSync(root, { recursive: true, force: true });
  }
  process.exit(code);
}

void main();
