import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { localAccounts } from "./wallets";

const dir = mkdtempSync(path.join(tmpdir(), "wallets-"));
mkdirSync(path.join(dir, ".local"));
writeFileSync(path.join(dir, ".local", "wallets.json"), JSON.stringify({ players: [{ key: "alice" }] }));

afterEach(() => vi.unstubAllEnvs());
process.on("exit", () => rmSync(dir, { recursive: true, force: true }));

describe("local test wallets", () => {
  it("are read only from the app's own folder, and only when switched on", () => {
    vi.stubEnv("LOCAL_WALLETS_FILE", path.join(dir, "elsewhere.json"));
    expect(localAccounts(dir)).toEqual([]);
    vi.stubEnv("LOCAL_TEST_WALLETS", "true");
    expect(localAccounts(dir)).toEqual([{ key: "alice" }]);
  });
});
