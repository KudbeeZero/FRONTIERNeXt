/**
 * Keeps local, TestNet and MainNet apart, and decides whether the development
 * control panel may exist. Fails closed: anything unknown means "no dev tools".
 *
 * APP_ENV is optional. Where it is unset (today's deployments) only the MainNet
 * rules apply, so existing hosts keep booting.
 */
import { alphaErrors, isAlpha } from "../alpha/mode";

export type AppEnv = "local" | "testnet" | "mainnet";

type Env = Record<string, string | undefined>;

export function appEnv(env: Env = process.env): AppEnv | null {
  const v = env.APP_ENV;
  return v === "local" || v === "testnet" || v === "mainnet" ? v : null;
}

const LOOPBACK = new Set(["localhost", "127.0.0.1", "::1"]);

/** Loopback only: a private network address is another machine as often as not. */
export function isLoopbackUrl(url: string | undefined): boolean {
  if (!url) return false;
  try {
    return LOOPBACK.has(new URL(url).hostname.replace(/^\[|\]$/g, ""));
  } catch {
    return false;
  }
}

/** A loopback URL can still lead to a public chain (a tunnel, a forward): ask the node who it is. */
export function publicChainError(genesisId: string): string | null {
  return /^(mainnet|testnet|betanet)-/.test(genesisId)
    ? `LocalNet configuration reached the public chain "${genesisId}"`
    : null;
}

/**
 * The request came from a browser or tool on this machine, under a local name.
 * The Host and Origin checks stop other web pages from driving the dev controls.
 */
export function isLocalRequest(request: { remoteAddress?: string; host?: string; origin?: string }): boolean {
  const address = (request.remoteAddress ?? "").replace(/^::ffff:/, "");
  if (address !== "127.0.0.1" && address !== "::1") return false;
  if (!isLoopbackUrl(`http://${request.host ?? ""}`)) return false;
  return request.origin === undefined || isLoopbackUrl(request.origin);
}

/** Reasons this configuration must not start. Empty means it may. */
export function environmentErrors(env: Env = process.env): string[] {
  const errors: string[] = [];
  const name = appEnv(env);
  const network = env.ALGORAND_NETWORK ?? "testnet";

  if (env.APP_ENV && !name) errors.push(`APP_ENV must be local, testnet or mainnet (got "${env.APP_ENV}")`);
  if (network !== "localnet" && network !== "testnet" && network !== "mainnet") {
    errors.push("ALGORAND_NETWORK must be localnet, testnet or mainnet");
  }
  if (name === "local" && network !== "localnet") errors.push("APP_ENV=local requires ALGORAND_NETWORK=localnet");
  if (name === "testnet" && network !== "testnet") errors.push("APP_ENV=testnet requires ALGORAND_NETWORK=testnet");
  if (name === "mainnet" && network !== "mainnet") errors.push("APP_ENV=mainnet requires ALGORAND_NETWORK=mainnet");

  if (network === "localnet") {
    if (!isLoopbackUrl(env.ALGOD_URL)) errors.push("LocalNet requires ALGOD_URL on this machine");
    if (!isLoopbackUrl(env.DATABASE_URL)) errors.push("LocalNet requires a database on this machine");
  }
  if (network === "mainnet") {
    if (!env.ALGOD_URL) errors.push("MainNet requires ALGOD_URL to be set explicitly");
    if (!env.INDEXER_URL) errors.push("MainNet requires INDEXER_URL to be set explicitly");
    if (!env.ASCEND_ASA_ID) errors.push("MainNet requires ASCEND_ASA_ID to be pinned explicitly");
    if (env.DEV_LOGIN_ENABLED === "true") errors.push("DEV_LOGIN_ENABLED is not allowed on MainNet");
    if (env.FREE_PURCHASES === "true") errors.push("FREE_PURCHASES is not allowed on MainNet");
    for (const key of ["ALGOD_URL", "DATABASE_URL"]) {
      if (isLoopbackUrl(env[key])) errors.push(`${key} points at this machine; MainNet must not use local services`);
    }
  }
  errors.push(...alphaErrors(env));
  return errors;
}

export function devToolsEnabled(env: Env = process.env): boolean {
  return (
    appEnv(env) === "local" &&
    env.NODE_ENV !== "production" &&
    env.ALGORAND_NETWORK === "localnet" &&
    isLoopbackUrl(env.ALGOD_URL) &&
    isLoopbackUrl(env.DATABASE_URL)
  );
}

/**
 * Free starter territories: one per player with no land (the store enforces
 * that). Local stack, and the private alpha, where an invitation makes exactly one account.
 */
export function starterEnabled(env: Env = process.env): boolean {
  return (devToolsEnabled(env) || isAlpha(env)) && env.ECONOMY_MODE !== "production";
}
