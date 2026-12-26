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
import { mkdtempSync } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { removeTempDir } from "./cleanup";
import { APP_DIR, startPostgres } from "./database";

const freePort = () =>
  new Promise<number>((resolve) => {
    const probe = net.createServer().listen(0, "127.0.0.1", () => {
      const { port } = probe.address() as net.AddressInfo;
      probe.close(() => resolve(port));
    });
  });

async function main() {
  // Same selection as CI's `test:server:db`: every *.db.spec.ts file, unless files are named.
  // snapshot.db.spec.ts is excluded in both places: it needs a fully migrated, seeded database
  // that neither CI nor this script builds (see the note at the top of that file).
  const named = process.argv.slice(2);
  const files = named.length ? named : ["--exclude", "**/snapshot.db.spec.ts", ".db.spec.ts"];

  const root = mkdtempSync(path.join(os.tmpdir(), "frontier-testdb-"));
  // The test guard (server/testing/testEnvGuard.ts) accepts only a disposable-named local
  // database plus an explicit confirmation, so name it frontier_test_<random> and confirm.
  const postgres = await startPostgres({
    dataDir: path.join(root, "pg"),
    port: await freePort(),
    password: randomBytes(16).toString("hex"),
    database: `frontier_test_${randomBytes(4).toString("hex")}`,
    settings: ["track_commit_timestamp=on"], // the observer uses commit times when the database keeps them
  });
  let code = 1;
  try {
    const vitest = path.join(APP_DIR, "node_modules", "vitest", "vitest.mjs");
    const child = spawn(process.execPath, [vitest, "run", "--config", "vitest.server.config.ts", "--no-file-parallelism", ...files], {
      cwd: APP_DIR,
      stdio: "inherit",
      env: { ...process.env, DATABASE_URL: postgres.url, FRONTIER_TEST_DB_CONFIRM: "disposable" },
    });
    code = await new Promise<number>((resolve) => child.on("exit", (c) => resolve(c ?? 1)));
  } finally {
    await postgres.stop().catch(() => undefined);
    removeTempDir(root);
  }
  process.exit(code);
}

void main();
