/**
 * Keeps wallet-free (dev/playtest) entry working for returning browsers. Candidate for
 * client/src/components/game/DevSessionGuard.tsx, mounted first in pages/game.tsx.
 * Renders nothing unless something needs the player: a server that cannot be reached, or a
 * sign-in that could not be completed — both with a visible Retry. Production builds: renders nothing.
 */
import { useCallback, useEffect, useState } from "react";
import { DEV_MODE } from "@/lib/devSession";
import { getAuthToken } from "@/lib/authToken";
import { chosenFaction } from "@/lib/factions";
import { ensureWithRetry, type RecoveryResult } from "@/lib/devSessionRecovery";
import { browserRecoveryDeps } from "@/lib/devSessionRecoveryBrowser";

const RELOADED_KEY = "frontier_dev_recovered_at";
const RELOAD_GUARD_MS = 30_000;

export function DevSessionGuard() {
  const [state, setState] = useState<RecoveryResult | "checking">("checking");

  const check = useCallback(async () => {
    setState("checking");
    const result = await ensureWithRetry(browserRecoveryDeps()); // quiet retries first; the banner only appears if they all fail
    if (result === "recovered") {
      // The app read the old token at start-up; reload once so every query uses the new session.
      let last = 0;
      try { last = Number(sessionStorage.getItem(RELOADED_KEY) || 0); } catch { /* ignore */ }
      if (Date.now() - last > RELOAD_GUARD_MS) {
        try { sessionStorage.setItem(RELOADED_KEY, String(Date.now())); } catch { /* ignore */ }
        window.location.reload();
        return;
      }
    }
    setState(result);
  }, []);

  // First-time visitors keep the normal flow (the faction gate signs them in). The guard acts for
  // returning browsers: a stored token to verify, or a remembered faction that skips the gate.
  useEffect(() => { if (DEV_MODE && (getAuthToken() || chosenFaction())) void check(); }, [check]);

  if (!DEV_MODE || (state !== "unreachable" && state !== "failed")) return null;
  const message = state === "unreachable"
    ? "Can't reach the game server. Your session is kept."
    : "Couldn't start a test session.";
  return (
    <div
      role="alert"
      data-testid="dev-session-banner"
      className="fixed left-1/2 top-3 z-[1000] -translate-x-1/2 flex items-center gap-3 rounded-md border border-amber-400/40 bg-black/85 px-4 py-2 font-mono text-xs text-amber-200 shadow-lg"
    >
      <span>{message}</span>
      <button
        type="button"
        data-testid="dev-session-retry"
        onClick={() => void check()}
        className="rounded border border-amber-300/60 px-2 py-1 text-amber-100 hover:bg-amber-300/10"
      >
        Retry
      </button>
    </div>
  );
}
