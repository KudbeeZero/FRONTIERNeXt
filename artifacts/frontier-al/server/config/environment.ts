/**
 * Keeps local, TestNet and MainNet apart, and decides whether the development
 * control panel may exist. Fails closed: anything unknown means "no dev tools".
 *
 * APP_ENV is optional. Where it is unset (today's deployments) only the MainNet
 * rules apply, so existing hosts keep booting.
 */
export type AppEnv = "local" | "testnet" | "mainnet";

type Env = Record<string, string | undefined>;

export function appEnv(env: Env = process.env): AppEnv | null {
  const v = env.APP_ENV;
  return v === "local" || v === "testnet" || v === "mainnet" ? v : null;
}

export function isLoopbackUrl(url: string | undefined): boolean {
  if (!url) return false;
  try {
    const host = new URL(url).hostname.replace(/^\[|\]$/g, "");
    return host === "localhost" || host === "127.0.0.1" || host === "::1";
  } catch {
    return false;
  }
}

/** Reasons this configuration must not start. Empty means it may. */
export function environmentErrors(env: Env = process.env): string[] {
  const errors: string[] = [];
  const name = appEnv(env);
  const network = env.ALGORAND_NETWORK ?? "testnet";

  if (env.APP_ENV && !name) errors.push(`APP_ENV must be local, testnet or mainnet (got "${env.APP_ENV}")`);
  if (name === "local" && network !== "localnet") errors.push("APP_ENV=local requires ALGORAND_NETWORK=localnet");
  if (name === "testnet" && network !== "testnet") errors.push("APP_ENV=testnet requires ALGORAND_NETWORK=testnet");
  if (name === "mainnet" && network !== "mainnet") errors.push("APP_ENV=mainnet requires ALGORAND_NETWORK=mainnet");

  if (network === "localnet") {
    if (!isLoopbackUrl(env.ALGOD_URL)) errors.push("LocalNet requires ALGOD_URL on this machine");
    if (!isLoopbackUrl(env.DATABASE_URL)) errors.push("LocalNet requires a database on this machine");
  }
  if (network === "mainnet") {
    if (env.DEV_LOGIN_ENABLED === "true") errors.push("DEV_LOGIN_ENABLED is not allowed on MainNet");
    if (env.FREE_PURCHASES === "true") errors.push("FREE_PURCHASES is not allowed on MainNet");
    for (const key of ["ALGOD_URL", "DATABASE_URL"]) {
      if (isLoopbackUrl(env[key])) errors.push(`${key} points at this machine; MainNet must not use local services`);
    }
  }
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
