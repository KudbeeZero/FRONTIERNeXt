/**
 * Database and Redis guard for automated tests (vitest).
 *
 * Why this exists: on 2026-12-21 test runs executed DROP TABLE / CREATE TABLE
 * against a hosted database because a DATABASE_URL in the shell enabled the
 * DB integration specs. Rules enforced here, before any connection is made:
 *
 *  - A DATABASE_URL or FRONTIER_TEST_DATABASE_URL that is not a disposable
 *    local test database is REFUSED (the run fails). Hosted hosts are refused.
 *  - A database is used only with the explicit opt-in
 *    FRONTIER_TEST_DB_CONFIRM=disposable.
 *  - Redis / Upstash configuration is always removed, so tests can never reach
 *    a production cache.
 *  - NODE_ENV=production is refused.
 *
 * Pure function: it returns a new environment and never touches the process.
 * The vitest setup file applies the result. See testEnvGuard.spec.ts.
 */

export const TEST_DB_CONFIRM_VALUE = "disposable";

/** Hosts that count as local. Anything else is refused as a hosted database. */
const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);

/**
 * A disposable test database name: `frontier_test_<suffix>`, or `<name>_test`
 * (the CI service database is `lootbox_test`). Plain names such as `neondb`,
 * `frontier` or `postgres` are refused.
 */
const DISPOSABLE_DB_NAME = /^(frontier_test_[a-z0-9_]{1,48}|[a-z0-9_]{1,48}_test)$/;

/** Variables always removed from a test environment. */
const REDIS_VARS = [
  "REDIS_URL",
  "UPSTASH_REDIS_REST_URL",
  "UPSTASH_REDIS_REST_TOKEN",
  "KV_REST_API_URL",
  "KV_REST_API_TOKEN",
] as const;

/** Variables this guard owns: it sets or removes them. */
const MANAGED_VARS = ["DATABASE_URL", ...REDIS_VARS] as const;

export class TestEnvRefusal extends Error {
  constructor(message: string) {
    super(`[test-guard] refusing to run: ${message}`);
    this.name = "TestEnvRefusal";
  }
}

export type DatabaseCheck = { ok: true } | { ok: false; reason: string };

/** Is this URL a disposable local test database? Fails closed on any doubt. */
/**
 * Query keys that change where pg connects. pg lets a query value override the
 * URL host (auditor finding 1), so any of these makes the URL unverifiable.
 */
const CONNECTION_OVERRIDE_KEYS = ["host", "hostaddr", "port", "dbname", "user", "password", "service", "options"];

export function isDisposableTestDatabaseUrl(raw: string): DatabaseCheck {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, reason: "not a parseable URL" };
  }
  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") {
    return { ok: false, reason: `scheme "${url.protocol}" is not postgres` };
  }
  const override = CONNECTION_OVERRIDE_KEYS.find((k) => url.searchParams.has(k));
  if (override) {
    return { ok: false, reason: `query parameter "${override}" can override the connection target` };
  }
  if (!LOCAL_HOSTS.has(url.hostname)) {
    return { ok: false, reason: `host "${url.hostname}" is not a local test host` };
  }
  const database = decodeURIComponent(url.pathname.replace(/^\//, ""));
  if (!DISPOSABLE_DB_NAME.test(database)) {
    return { ok: false, reason: `database "${database}" is not a disposable test name` };
  }
  return { ok: true };
}

export interface ResolvedTestEnv {
  /** The environment to run tests with. A new object; the input is not changed. */
  env: Record<string, string | undefined>;
  /** The disposable database the tests will use, or null when none is configured. */
  databaseUrl: string | null;
  /** Redis/Upstash variables that were present and have been removed. */
  stripped: string[];
}

/**
 * Decide the test environment or throw TestEnvRefusal. Call before any
 * database connection is created.
 */
export function resolveTestDatabaseEnv(
  input: Readonly<Record<string, string | undefined>>,
): ResolvedTestEnv {
  if (input.NODE_ENV === "production") {
    throw new TestEnvRefusal("NODE_ENV=production");
  }

  const env: Record<string, string | undefined> = { ...input };
  const stripped = REDIS_VARS.filter((name) => env[name] !== undefined);
  for (const name of MANAGED_VARS) {
    if (name !== "DATABASE_URL") delete env[name];
  }

  const ambient = input.DATABASE_URL || undefined;
  const explicit = input.FRONTIER_TEST_DATABASE_URL || undefined;

  if (ambient !== undefined && explicit !== undefined && ambient !== explicit) {
    throw new TestEnvRefusal("DATABASE_URL and FRONTIER_TEST_DATABASE_URL name different databases");
  }
  const candidate = explicit ?? ambient;

  if (candidate === undefined) {
    // No database configured: the DB specs skip, and nothing connects.
    delete env.DATABASE_URL;
    delete env.FRONTIER_TEST_DATABASE_URL;
    return { env, databaseUrl: null, stripped: [...stripped] };
  }

  // Refuse any database that is not disposable and local, whichever variable it came from.
  const check = isDisposableTestDatabaseUrl(candidate);
  if (!check.ok) {
    throw new TestEnvRefusal(`the test database ${check.reason}; automated tests only use a disposable local database`);
  }
  if (input.FRONTIER_TEST_DB_CONFIRM !== TEST_DB_CONFIRM_VALUE) {
    throw new TestEnvRefusal(
      `a test database is configured but FRONTIER_TEST_DB_CONFIRM is not "${TEST_DB_CONFIRM_VALUE}"; ` +
        "the DB tests drop and recreate tables, so they require explicit confirmation",
    );
  }

  env.DATABASE_URL = candidate;
  delete env.FRONTIER_TEST_DATABASE_URL;
  return { env, databaseUrl: candidate, stripped: [...stripped] };
}

/** Apply a resolved environment to the live process environment. */
export function applyResolvedTestEnv(
  target: Record<string, string | undefined>,
  resolved: ResolvedTestEnv,
): void {
  for (const name of MANAGED_VARS) {
    const value = resolved.env[name];
    if (value === undefined) delete target[name];
    else target[name] = value;
  }
}
