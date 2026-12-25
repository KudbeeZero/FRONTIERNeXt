/**
 * The throwaway-database runner deletes its temp directory after Postgres stops. On Windows
 * Postgres can still hold a file handle for a moment, and a bare rmSync then throws EPERM, which
 * failed whole database suites whose tests had all passed (2026-12-25, verify:full on c8f4d87 and
 * on Kilo's #302 merge). The cleanup must retry, and a directory left behind must be reported,
 * never turned into a test failure.
 */
import { describe, it, expect, vi } from "vitest";
import { removeTempDir } from "./cleanup";

describe("removeTempDir", () => {
  it("asks rm to retry, so a briefly held file does not fail the run", () => {
    const rm = vi.fn();
    expect(removeTempDir("C:/tmp/frontier-testdb-x", rm, () => undefined)).toBe(true);
    const [dir, opts] = rm.mock.calls[0];
    expect(dir).toBe("C:/tmp/frontier-testdb-x");
    expect(opts).toMatchObject({ recursive: true, force: true });
    expect(opts.maxRetries).toBeGreaterThanOrEqual(5);
    expect(opts.retryDelay).toBeGreaterThan(0);
  });

  it("reports a directory it could not remove instead of throwing", () => {
    const rm = vi.fn(() => { throw Object.assign(new Error("EPERM, Permission denied"), { code: "EPERM" }); });
    const warn = vi.fn();
    expect(() => removeTempDir("C:/tmp/frontier-testdb-y", rm, warn)).not.toThrow();
    expect(removeTempDir("C:/tmp/frontier-testdb-y", rm, warn)).toBe(false);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("C:/tmp/frontier-testdb-y"));
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("EPERM"));
  });
});
