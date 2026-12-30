/** The last three seconds before the order is sent. Abort, or Escape, sends nothing. */
import { useEffect, useReducer, useRef, useState } from "react";
import { Crosshair } from "lucide-react";
import { Button } from "@/components/ui/button";
import { IDLE, launchReducer } from "@/lib/launchSequence";

export function useLaunchCountdown(fire: () => void) {
  const [phase, dispatch] = useReducer(launchReducer, IDLE);
  const order = useRef(fire);
  useEffect(() => {
    if (phase.kind === "countdown") {
      const t = setTimeout(() => dispatch({ type: "tick" }), 1_000);
      const escape = (e: KeyboardEvent) => { if (e.key === "Escape") dispatch({ type: "abort" }); };
      window.addEventListener("keydown", escape);
      return () => { clearTimeout(t); window.removeEventListener("keydown", escape); };
    }
    if (phase.kind === "firing") { order.current(); dispatch({ type: "settled" }); }
  }, [phase]);
  return {
    remaining: phase.kind === "countdown" ? phase.remaining : null,
    /** The order is taken as it stands now, not as the screen reads when the count ends. */
    arm: (send: () => void) => { order.current = send; dispatch({ type: "arm" }); },
    abort: () => dispatch({ type: "abort" }),
  };
}

export function LaunchCountdown({ remaining, plotId, onAbort }: { remaining: number; plotId: number | undefined; onAbort: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  // Read while rendering: by the time an effect runs, Abort has already taken the focus.
  const [from] = useState(() => (typeof document === "undefined" ? null : (document.activeElement as HTMLElement | null)));
  useEffect(() => {
    // Abort is the one thing to do here, so Tab stays on it.
    const hold = (e: KeyboardEvent) => { if (e.key === "Tab") { e.preventDefault(); box.current?.querySelector<HTMLElement>("[data-testid=command-abort]")?.focus(); } };
    window.addEventListener("keydown", hold);
    return () => { window.removeEventListener("keydown", hold); if (from?.isConnected) from.focus({ preventScroll: true }); };
  }, []);
  return (
    <div ref={box} className="absolute inset-0 z-20 grid place-items-center bg-black/85 backdrop-blur-sm" role="alertdialog" aria-label="Launch countdown" data-testid="command-countdown">
      <div className="flex flex-col items-center gap-6 text-center">
        <p className="font-display text-sm uppercase tracking-[0.35em] text-red-300">Strike authorized · Plot #{plotId}</p>
        <div className="relative grid h-48 w-48 place-items-center">
          <span className="absolute inset-0 rounded-full border-2 border-red-500/60 motion-safe:animate-ping" />
          <Crosshair className="absolute h-44 w-44 text-red-500/15" />
          <span key={remaining} className="font-display text-8xl font-bold text-red-400 motion-safe:animate-in motion-safe:zoom-in-50">{remaining}</span>
        </div>
        <Button autoFocus variant="outline" className="font-display uppercase tracking-widest" onClick={onAbort} data-testid="command-abort">Abort</Button>
      </div>
    </div>
  );
}
