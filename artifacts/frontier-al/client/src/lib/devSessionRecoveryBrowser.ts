/** Browser wiring for devSessionRecovery. Candidate for client/src/lib/devSessionRecoveryBrowser.ts. */
import { clearAuthToken, getAuthToken, setAuthToken } from "@/lib/authToken";
import { DEV_MODE, startDevSession } from "@/lib/devSession";
import { resolveApiUrl } from "@/lib/queryClient";
import type { RecoveryDeps } from "@/lib/devSessionRecovery";

const ATTEMPTS_KEY = "frontier_dev_recovery_attempts";

export function browserRecoveryDeps(): RecoveryDeps {
  return {
    devMode: DEV_MODE,
    getToken: getAuthToken,
    setToken: setAuthToken,
    clearToken: clearAuthToken,
    startDevSession,
    fetch: (url, init) => fetch(resolveApiUrl(url), { ...init, credentials: "include" }),
    attempts: {
      read: () => { try { return JSON.parse(sessionStorage.getItem(ATTEMPTS_KEY) || "[]"); } catch { return []; } },
      write: (v) => { try { sessionStorage.setItem(ATTEMPTS_KEY, JSON.stringify(v)); } catch { /* storage unavailable */ } },
    },
    now: () => Date.now(),
    timeoutMs: 5_000,
  };
}
