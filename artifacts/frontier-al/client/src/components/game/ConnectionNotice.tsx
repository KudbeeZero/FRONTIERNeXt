/** One line while the game cannot be reached: what is on screen may be old, and nothing sent now arrives. */
import { useEffect, useState } from "react";
import { WifiOff } from "lucide-react";
import { useConnectionLost } from "@/hooks/useGameSocket";

/** A server that restarts or a phone that changes masts is back within this time; then nothing is said. */
const PATIENCE_MS = 5_000;

export function ConnectionNotice() {
  const [offline, setOffline] = useState(() => navigator.onLine === false);
  useEffect(() => {
    const read = () => setOffline(navigator.onLine === false);
    window.addEventListener("online", read);
    window.addEventListener("offline", read);
    return () => { window.removeEventListener("online", read); window.removeEventListener("offline", read); };
  }, []);
  const lost = useConnectionLost();
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (!lost) { setLate(false); return; }
    const timer = setTimeout(() => setLate(true), PATIENCE_MS);
    return () => clearTimeout(timer);
  }, [lost]);
  if (!offline && !late) return null;
  return (
    <div role="status" data-testid="connection-notice" className="pointer-events-none fixed inset-x-0 top-[calc(var(--top-h)+0.5rem)] z-[70] flex justify-center px-3">
      <p className="flex items-center gap-2 rounded-lg border border-amber-300/60 bg-slate-950/95 px-4 py-2 text-sm text-amber-100 shadow-lg">
        <WifiOff className="h-4 w-4 shrink-0" aria-hidden />
        {offline ? "You are offline. Your game is safe; it continues when you are connected again." : "Reconnecting to the game. What you see may be a little old."}
      </p>
    </div>
  );
}
