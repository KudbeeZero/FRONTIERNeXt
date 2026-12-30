/**
 * The private alpha: an invitation-only game with test resources, no wallet and no blockchain key.
 * On only when ALPHA_MODE is exactly "true". The server refuses to start when the rest of the configuration contradicts it.
 */
type Env = Record<string, string | undefined>;

export const isAlpha = (env: Env = process.env): boolean => env.ALPHA_MODE === "true";

/** A tester's identity inside the game. Never a valid Algorand address, so nothing can be sent to it or minted for it. */
export const isAlphaAddress = (address: string | null | undefined): boolean => /^ALPHA-[0-9a-f]{24}$/.test(address ?? "");
export const isAlphaPlayer = (address: string | null | undefined, env: Env = process.env): boolean => isAlpha(env) && isAlphaAddress(address);

/** Secrets that have no business inside the running game. */
const FOREIGN = ["ALGORAND_ADMIN_MNEMONIC", "FLY_API_TOKEN", "ELEVENLABS_API_KEY", "GITHUB_PRIVATE_KEY"];

/** Reasons this configuration must not start. Names only, never values. */
export function alphaErrors(env: Env = process.env): string[] {
  if (!isAlpha(env)) return [];
  const errors: string[] = [];
  if (env.ALGORAND_NETWORK !== "testnet") errors.push("ALPHA_MODE requires ALGORAND_NETWORK=testnet (no key is used)");
  if (env.APP_ENV === "local") errors.push("ALPHA_MODE cannot run with APP_ENV=local, which allows developer tools");
  if (env.DEV_LOGIN_ENABLED === "true") errors.push("ALPHA_MODE does not allow DEV_LOGIN_ENABLED: every visitor would share one player");
  if (env.WALLET_AUTH_REQUIRED === "false") errors.push("ALPHA_MODE requires sign-in; remove WALLET_AUTH_REQUIRED=false");
  if (env.FREE_PURCHASES !== "true" || env.ECONOMY_MODE === "production") errors.push("ALPHA_MODE uses test resources only: FREE_PURCHASES=true and no production economy");
  if (env.ATOMIC_PURCHASE === "true") errors.push("ALPHA_MODE has no wallet: remove ATOMIC_PURCHASE");
  for (const key of ["SESSION_SECRET", "ADMIN_KEY"]) if ((env[key] ?? "").length < 32) errors.push(`ALPHA_MODE requires ${key} with at least 32 characters`);
  for (const key of FOREIGN) if (env[key]) errors.push(`${key} must not be given to the alpha`);
  return errors;
}

export type Access = "open" | "closed" | "admin" | "player";
/** What a path needs in the alpha. Anything not named here needs a signed-in tester. */
export function accessFor(path: string): Access {
  const p = path.toLowerCase().replace(/\/+/g, "/");
  if (!/^\/api(\/|$)/.test(p)) return /^\/(nft\/metadata|faction)(\/|$)/.test(p) ? "closed" : "open";
  if (/^\/api\/alpha\/admin(\/|$)/.test(p) || /^\/api\/admin(\/|$)/.test(p)) return "admin";
  if (/^\/api\/alpha(\/|$)/.test(p) || p === "/api/auth/logout") return "open";
  // Erasing the world is never a request over the internet, not even with the administrator key.
  if (/^\/api\/game\/reset(\/|$)/.test(p)) return "closed";
  // Developer tools, wallet sign-in, chain operations, sign-ups for the public site, and betting.
  if (/^\/api\/(dev|testnet|waitlist|markets|nft\/deliver[^/]*)(\/|$)/.test(p) || /^\/api\/auth\/(nonce|verify)$/.test(p)) return "closed";
  return "player";
}
