/**
 * Every *.db.spec.ts file drops its own database in afterAll (DROP DATABASE ... WITH (FORCE)).
 * Under a loaded machine that hook exceeded vitest's default 10 s and failed the database suite
 * with no assertion failing (memory.db.spec.ts, verify:full on c8f4d87, 2026-12-25). Both the
 * local runner (script/local/test-db.ts) and CI (test:server:db) use vitest.server.config.ts,
 * so the hook limit lives there.
 */
import { describe, it, expect } from "vitest";
import config from "../../vitest.server.config";

describe("server vitest config", () => {
  it("gives setup and teardown hooks at least 30 s", () => {
    expect(config.test?.hookTimeout ?? 10_000).toBeGreaterThanOrEqual(30_000);
  });
});
