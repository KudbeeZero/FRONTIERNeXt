/** The signed-in player's own subplot strikes and defences, newest first, each with a way to the territory. */
import { useEffect, useRef } from "react";
import { MapPin, Shield, Swords } from "lucide-react";
import type { SubplotWarView } from "@shared/subplotWar";

const ago = (ts: number, now = Date.now()) => {
  const mins = Math.max(0, Math.floor((now - ts) / 60_000));
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const h = Math.floor(mins / 60);
  return h < 48 ? `${h}h ago` : `${Math.floor(h / 24)}d ago`;
};

export function SubplotWarList({ views, onShow, onSeen }: {
  views: SubplotWarView[];
  onShow: (view: SubplotWarView) => void;
  onSeen?: (ids: string[]) => void;
}) {
  // Looking at the list is what acknowledges it; the server marks only this player's side.
  // Keyed on the unseen ids (not the array/callback identity) so a parent re-render never restarts the timer.
  const onSeenRef = useRef(onSeen);
  onSeenRef.current = onSeen;
  const unseenKey = views.filter((v) => v.unseen).map((v) => v.id).join(",");
  useEffect(() => {
    if (!unseenKey) return;
    const t = setTimeout(() => onSeenRef.current?.(unseenKey.split(",")), 1500);
    return () => clearTimeout(t);
  }, [unseenKey]);

  if (views.length === 0) {
    return (
      <div data-testid="subplot-war-empty" className="py-8 text-center text-muted-foreground">
        <Swords className="mx-auto mb-2 h-8 w-8 opacity-50" />
        <p className="font-display uppercase tracking-wide">No subplot battles yet</p>
        <p className="mt-1 text-xs">Strikes on your subplots, and yours on others, are recorded here.</p>
      </div>
    );
  }
  return (
    <ul data-testid="subplot-war-list" className="space-y-2">
      {views.map((v) => (
        <li key={v.id} data-testid={`subplot-war-${v.id}`} className={`rounded-md border p-3 ${v.unseen ? "border-amber-400/50 bg-amber-500/10" : "border-border bg-card"}`}>
          <div className="flex items-start gap-2">
            {v.role === "attacker" ? <Swords className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> : <Shield className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />}
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold">{v.headline}</p>
              <p className="text-xs text-muted-foreground">{v.role === "attacker" ? "You attacked" : "Your subplot was attacked"} · {ago(v.ts)}{v.unseen ? " · new" : ""}</p>
            </div>
          </div>
          <button type="button" data-testid={`subplot-war-show-${v.id}`} onClick={() => onShow(v)}
            className="mt-2 flex min-h-11 w-full items-center justify-center gap-2 rounded-md border border-cyan-300/30 bg-cyan-500/10 px-3 text-xs font-semibold uppercase tracking-wider text-cyan-100 hover:bg-cyan-500/20">
            <MapPin className="h-3.5 w-3.5" aria-hidden /> Show plot #{v.plotId}
          </button>
        </li>
      ))}
    </ul>
  );
}
