import { rmSync } from "node:fs";

type Rm = (dir: string, opts: { recursive: true; force: true; maxRetries: number; retryDelay: number }) => void;

/**
 * Delete a throwaway directory. Postgres on Windows can hold a file handle for a moment after it
 * stops, so rm retries (Node retries EBUSY, EMFILE, ENFILE, ENOTEMPTY and EPERM). If the directory
 * still cannot be removed, say so and carry on: a leftover temp directory is not a test failure.
 * Returns whether the directory was removed.
 */
export function removeTempDir(dir: string, rm: Rm = rmSync, warn: (msg: string) => void = console.warn): boolean {
  try {
    rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 250 });
    return true;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code ?? "";
    warn(`[test-db] could not remove ${dir} (${code} ${(err as Error).message}); delete it by hand when nothing holds it.`);
    return false;
  }
}
