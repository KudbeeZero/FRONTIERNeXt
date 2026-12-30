import helmet from "helmet";
import { devToolsEnabled } from "./config/environment";

/**
 * Security headers for the game app. Wallet extensions complete sign-in in a
 * cross-origin popup and must be able to post the signature back to the opener.
 * `same-origin-allow-popups` preserves that popup reference while retaining
 * same-origin isolation for ordinary top-level navigations.
 *
 * On the local stack only, the page may also read the private chain on this
 * computer (plain http on another port), which is where the wallet balance is.
 */
export function createSecurityHeaders(
  isDev = process.env.NODE_ENV !== "production",
  env: Record<string, string | undefined> = process.env,
) {
  const localChain = devToolsEnabled(env) ? [new URL(env.ALGOD_URL!).origin] : [];
  return helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", "'unsafe-inline'", ...(isDev ? ["'unsafe-eval'"] : [])],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", "data:", "blob:"],
        connectSrc: ["'self'", "wss:", "ws:", "https:", ...localChain],
        fontSrc: ["'self'", "data:"],
        workerSrc: ["'self'", "blob:"],
        objectSrc: ["'none'"],
        ...(isDev ? {} : { upgradeInsecureRequests: [] }),
        },
    },
    crossOriginEmbedderPolicy: false,
    crossOriginOpenerPolicy: { policy: "same-origin-allow-popups" },
  });
}
