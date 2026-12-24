/**
 * Wallet-free entry recovery for dev/playtest builds (VITE_DEV_MODE). Candidate for
 * artifacts/frontier-al/client/src/lib/devSessionRecovery.ts.
 *
 * A stored session token is not proof of a session: it can be expired (7-day TTL), signed by an
 * earlier stack's secret, or for another server. Before this, such a token made the game skip the
 * wallet-free sign-in and show the wallet gate. Rules:
 *  - valid token (GET /api/auth/me → 200)        → keep it, do nothing;
 *  - rejected token (401, or 403 session mismatch) → clear it and sign in again via quick-auth;
 *  - server unreachable / timeout / 5xx / 429     → KEEP the token and report "unreachable" (retry);
 *  - quick-auth 403/404 (dev login disabled)       → "disabled": production wallet flow is untouched;
 *  - never more than MAX_ATTEMPTS automatic recoveries per window (no loops).
 * Pure apart from the injected dependencies, so it is unit-tested without a browser.
 */
export type RecoveryResult = "valid" | "recovered" | "unreachable" | "disabled" | "failed" | "off";

export interface RecoveryDeps {
  devMode: boolean;
  getToken(): string | null;
  setToken(token: string): void;
  clearToken(): void;
  startDevSession(address: string): void;
  fetch(url: string, init: { method: string; headers: Record<string, string>; signal?: AbortSignal }): Promise<{ status: number; json(): Promise<unknown> }>;
  /** Attempt bookkeeping (sessionStorage in the browser). */
  attempts: { read(): number[]; write(times: number[]): void };
  now(): number;
  timeoutMs?: number;
}

export const MAX_ATTEMPTS = 3;
export const ATTEMPT_WINDOW_MS = 60_000;
const SESSION_MISMATCH = "SESSION_MISMATCH";

async function call(deps: RecoveryDeps, method: string, url: string, token: string | null) {
  const ctrl = typeof AbortController !== "undefined" ? new AbortController() : undefined;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), deps.timeoutMs ?? 5_000) : undefined;
  try {
    const headers: Record<string, string> = { Accept: "application/json" };
    if (token) headers.Authorization = `Bearer ${token}`;
    if (method === "POST") headers["Content-Type"] = "application/json";
    const res = await deps.fetch(url, { method, headers, signal: ctrl?.signal });
    let body: unknown = null;
    try { body = await res.json(); } catch { /* non-JSON body */ }
    return { status: res.status, body: body as Record<string, unknown> | null };
  } catch {
    return { status: 0, body: null }; // network error or timeout
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export type TokenVerdict = "valid" | "rejected" | "unreachable";
/** Classify a stored token. Only an explicit authentication rejection counts as "rejected". */
export async function checkToken(deps: RecoveryDeps, token: string): Promise<TokenVerdict> {
  const r = await call(deps, "GET", "/api/auth/me", token);
  if (r.status >= 200 && r.status < 300) return "valid";
  if (r.status === 401) return "rejected";
  if (r.status === 403 && r.body && (r.body as { code?: string }).code === SESSION_MISMATCH) return "rejected";
  return "unreachable"; // 0 (network/timeout), 5xx, 429, other 4xx: do not discard credentials
}

let inflight: Promise<RecoveryResult> | null = null;
/** Single-flight: concurrent callers share one recovery. */
export function ensureDevSession(deps: RecoveryDeps): Promise<RecoveryResult> {
  inflight ??= run(deps).finally(() => { inflight = null; });
  return inflight;
}

async function run(deps: RecoveryDeps): Promise<RecoveryResult> {
  if (!deps.devMode) return "off";
  const token = deps.getToken();
  if (token) {
    const verdict = await checkToken(deps, token);
    if (verdict === "valid") return "valid";
    if (verdict === "unreachable") return "unreachable";
  }
  const now = deps.now();
  const recent = deps.attempts.read().filter((t) => now - t < ATTEMPT_WINDOW_MS);
  if (recent.length >= MAX_ATTEMPTS) return "failed";

  const r = await call(deps, "POST", "/api/dev/quick-auth", null);
  if (r.status === 0 || r.status >= 500 || r.status === 429) return "unreachable"; // keep any token we still hold; not counted: the server never answered
  deps.attempts.write([...recent, now]); // only answered attempts count toward the loop limit
  if (r.status === 403 || r.status === 404) return "disabled";
  const data = r.body as { token?: string; address?: string } | null;
  if (r.status >= 200 && r.status < 300 && data?.token && data?.address) {
    if (token) deps.clearToken();
    deps.setToken(data.token);
    deps.startDevSession(data.address);
    return "recovered";
  }
  return "failed";
}

/** Quiet retries for a server that is briefly unreachable (restart, slow start). The player sees a banner only if all fail. */
export const RETRY_DELAYS_MS = [1_500, 3_000, 6_000];
export async function ensureWithRetry(
  deps: RecoveryDeps,
  sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
  delays: number[] = RETRY_DELAYS_MS,
): Promise<RecoveryResult> {
  let result = await ensureDevSession(deps);
  for (const delay of delays) {
    if (result !== "unreachable") break;
    await sleep(delay);
    result = await ensureDevSession(deps);
  }
  return result;
}

/** The faction gate must not dismiss itself on these: the player would be left on the wallet gate with a chosen faction and no session. */
export function entryBlocked(result: RecoveryResult): boolean { return result === "unreachable" || result === "failed"; }

/** Test hook. */
export function __resetForTests(): void { inflight = null; }
