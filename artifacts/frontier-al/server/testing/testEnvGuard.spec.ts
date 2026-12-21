/**
 * Regression tests for the automated-test database guard.
 *
 * Incident 2026-12-21: test runs executed DROP TABLE / CREATE TABLE against a
 * hosted database because DATABASE_URL was set in the shell. These tests pin the
 * rules that prevent that: hosted URLs are refused, only a disposable local
 * database with explicit confirmation is used, and Redis is never connected.
 */
import { describe, it, expect } from "vitest";
import {
  resolveTestDatabaseEnv,
  isDisposableTestDatabaseUrl,
  TestEnvRefusal,
  TEST_DB_CONFIRM_VALUE,
} from "./testEnvGuard";

const LOCAL = "postgresql://postgres:postgres@127.0.0.1:5544/frontier_test_9f3a?sslmode=disable";
const CI_LOCAL = "postgresql://postgres:postgres@localhost:5432/lootbox_test?sslmode=disable";
const NEON = "postgresql://user:secret@ep-holy-darkness-blmadpwh-pooler.c-17.us-east-1.aws.neon.tech/neondb?sslmode=require";
const CONFIRM = { FRONTIER_TEST_DB_CONFIRM: TEST_DB_CONFIRM_VALUE };

describe("isDisposableTestDatabaseUrl", () => {
  it("accepts a local frontier_test_ database", () => {
    expect(isDisposableTestDatabaseUrl(LOCAL).ok).toBe(true);
  });

  it("accepts the CI service database (a *_test name on localhost)", () => {
    expect(isDisposableTestDatabaseUrl(CI_LOCAL).ok).toBe(true);
  });

  it("refuses a hosted Neon URL", () => {
    expect(isDisposableTestDatabaseUrl(NEON).ok).toBe(false);
  });

  it("refuses a lookalike host that only contains a local name", () => {
    const lookalike = "postgresql://u:p@127.0.0.1.evil.example.com:5432/frontier_test_1";
    expect(isDisposableTestDatabaseUrl(lookalike).ok).toBe(false);
  });

  it("refuses a local database that is not named as a test database", () => {
    const dev = "postgresql://u:p@127.0.0.1:5544/frontier";
    expect(isDisposableTestDatabaseUrl(dev).ok).toBe(false);
  });

  it("refuses a non-postgres scheme", () => {
    expect(isDisposableTestDatabaseUrl("https://127.0.0.1/frontier_test_1").ok).toBe(false);
  });

  it("fails closed on an unparsable URL", () => {
    expect(isDisposableTestDatabaseUrl("not a url").ok).toBe(false);
  });
});

describe("resolveTestDatabaseEnv", () => {
  it("refuses a hosted DATABASE_URL, even with the confirm flag set", () => {
    expect(() =>
      resolveTestDatabaseEnv({ DATABASE_URL: NEON, ...CONFIRM }),
    ).toThrow(TestEnvRefusal);
  });

  it("refuses a hosted FRONTIER_TEST_DATABASE_URL", () => {
    expect(() =>
      resolveTestDatabaseEnv({ FRONTIER_TEST_DATABASE_URL: NEON, ...CONFIRM }),
    ).toThrow(TestEnvRefusal);
  });

  it("refuses a local database without the explicit confirm flag", () => {
    expect(() => resolveTestDatabaseEnv({ FRONTIER_TEST_DATABASE_URL: LOCAL })).toThrow(/FRONTIER_TEST_DB_CONFIRM/);
  });

  it("refuses a confirm value other than 'disposable'", () => {
    expect(() =>
      resolveTestDatabaseEnv({ FRONTIER_TEST_DATABASE_URL: LOCAL, FRONTIER_TEST_DB_CONFIRM: "yes" }),
    ).toThrow(TestEnvRefusal);
  });

  it("refuses when FRONTIER_TEST_DATABASE_URL and DATABASE_URL disagree", () => {
    expect(() =>
      resolveTestDatabaseEnv({ FRONTIER_TEST_DATABASE_URL: LOCAL, DATABASE_URL: CI_LOCAL, ...CONFIRM }),
    ).toThrow(TestEnvRefusal);
  });

  it("uses a confirmed disposable database and exports it as DATABASE_URL", () => {
    const r = resolveTestDatabaseEnv({ FRONTIER_TEST_DATABASE_URL: LOCAL, ...CONFIRM });
    expect(r.databaseUrl).toBe(LOCAL);
    expect(r.env.DATABASE_URL).toBe(LOCAL);
  });

  it("accepts the CI form: DATABASE_URL on localhost with the confirm flag", () => {
    const r = resolveTestDatabaseEnv({ DATABASE_URL: CI_LOCAL, ...CONFIRM });
    expect(r.env.DATABASE_URL).toBe(CI_LOCAL);
  });

  it("with no database configured, leaves DATABASE_URL unset so DB specs skip", () => {
    const r = resolveTestDatabaseEnv({ PATH: "/bin" });
    expect(r.databaseUrl).toBeNull();
    expect(r.env.DATABASE_URL).toBeUndefined();
  });

  it("always removes Redis and Upstash configuration", () => {
    const r = resolveTestDatabaseEnv({
      REDIS_URL: "redis://prod.example.com:6379",
      UPSTASH_REDIS_REST_URL: "https://prod.upstash.io",
      UPSTASH_REDIS_REST_TOKEN: "tok",
      KV_REST_API_URL: "https://kv.example.com",
      KV_REST_API_TOKEN: "tok2",
      ...CONFIRM,
      FRONTIER_TEST_DATABASE_URL: LOCAL,
    });
    expect(r.env.REDIS_URL).toBeUndefined();
    expect(r.env.UPSTASH_REDIS_REST_URL).toBeUndefined();
    expect(r.env.UPSTASH_REDIS_REST_TOKEN).toBeUndefined();
    expect(r.env.KV_REST_API_URL).toBeUndefined();
    expect(r.env.KV_REST_API_TOKEN).toBeUndefined();
    expect(r.stripped).toEqual(
      expect.arrayContaining(["REDIS_URL", "UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN"]),
    );
  });

  it("refuses to run in production", () => {
    expect(() => resolveTestDatabaseEnv({ NODE_ENV: "production", FRONTIER_TEST_DATABASE_URL: LOCAL, ...CONFIRM })).toThrow(
      TestEnvRefusal,
    );
  });

  it("does not mutate the input environment", () => {
    const input = { DATABASE_URL: CI_LOCAL, REDIS_URL: "redis://x", ...CONFIRM };
    resolveTestDatabaseEnv(input);
    expect(input.DATABASE_URL).toBe(CI_LOCAL);
    expect(input.REDIS_URL).toBe("redis://x");
  });
});

// Regression, auditor finding 1: a query-string host override made a "local"
// URL connect to a hosted server (pg prefers the query value over the URL host).
describe("query-string overrides (auditor finding 1)", () => {
  it.each(["host", "hostaddr", "port", "dbname", "user", "password", "service", "options"])(
    "refuses a local URL that overrides %s in the query string",
    (key) => {
      const url = `postgresql://u:p@127.0.0.1:5544/frontier_test_9f3a?sslmode=disable&${key}=ep-holy-darkness-blmadpwh-pooler.c-17.us-east-1.aws.neon.tech`;
      expect(isDisposableTestDatabaseUrl(url).ok).toBe(false);
    },
  );
});
