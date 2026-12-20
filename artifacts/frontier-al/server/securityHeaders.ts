import helmet from "helmet";

/**
 * Security headers for the game app. Wallet extensions complete sign-in in a
 * cross-origin popup and must be able to post the signature back to the opener.
 * `same-origin-allow-popups` preserves that popup reference while retaining
 * same-origin isolation for ordinary top-level navigations.
 */
export function createSecurityHeaders(isDev = process.env.NODE_ENV !== "production") {
  return helmet({
    contentSecurityPolicy: isDev
      ? false
      : {
          directives: {
            defaultSrc: ["'self'"],
            scriptSrc: ["'self'", "'unsafe-inline'"],
            styleSrc: ["'self'", "'unsafe-inline'"],
            imgSrc: ["'self'", "data:", "blob:"],
            connectSrc: ["'self'", "wss:", "ws:", "https:"],
            fontSrc: ["'self'", "data:"],
            workerSrc: ["'self'", "blob:"],
            objectSrc: ["'none'"],
            upgradeInsecureRequests: [],
          },
        },
    crossOriginEmbedderPolicy: false,
    crossOriginOpenerPolicy: { policy: "same-origin-allow-popups" },
  });
}
