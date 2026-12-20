import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const helperSource = readFileSync(
  path.join(appDir, "script/local/verify-transfer-queue-postgres.mjs"),
  "utf8",
);

describe("PostgreSQL queue verifier subprocess", () => {
  it("does not let ComSpec select a shell executable for the Vitest command", () => {
    expect(helperSource).not.toContain("process.env.ComSpec");
    expect(helperSource).toMatch(/spawnSync\(process\.execPath/);
  });
});
