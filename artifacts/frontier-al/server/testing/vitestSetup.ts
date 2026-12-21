/**
 * Vitest setup for the server suite. Runs before any spec file is imported, so a
 * refused database or Redis configuration fails the run before any connection
 * is created. See testEnvGuard.ts for the rules.
 */
import { applyResolvedTestEnv, resolveTestDatabaseEnv } from "./testEnvGuard";

applyResolvedTestEnv(process.env, resolveTestDatabaseEnv(process.env));
