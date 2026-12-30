/** The way to every place: five choices, along the bottom of a phone and down the right edge of a wider screen. */
import type { ElementType } from "react";
import { Coins, Globe2, MapPinned, Shield, Swords } from "lucide-react";
import { RAIL_GROUPS } from "@/lib/railTabs";
import { cn } from "@/lib/utils";

const ICONS: Record<string, ElementType> = { land: MapPinned, battle: Swords, commander: Shield, market: Coins, world: Globe2 };

export function NavDock({ openId, onPick, alerts = {} }: {
  /** The place that is open now, or null over the planet. */
  openId: string | null;
  onPick: (groupId: string) => void;
  /** Places that need the player's attention, with the reason. */
  alerts?: Partial<Record<string, string>>;
}) {
  return (
    <nav aria-label="Game menu" data-chrome data-testid="bottom-nav" className="fixed inset-x-0 bottom-0 z-[46] flex h-[var(--nav-h)] gap-0.5 border-t border-white/10 bg-slate-950/95 px-1 pb-[env(safe-area-inset-bottom,0px)] pt-1 md:absolute md:inset-x-auto md:right-0 md:top-[var(--top-h)] md:h-auto md:w-[4.75rem] md:flex-col md:gap-1 md:border-l md:border-t-0 md:bg-slate-950/85 md:py-2">
      {RAIL_GROUPS.map((g) => {
        const Icon = ICONS[g.id];
        const active = openId === g.id;
        const alert = alerts[g.id];
        return (
          <button
            key={g.id}
            type="button"
            onClick={() => onPick(g.id)}
            title={alert ? `${g.help} ${alert}` : g.help}
            aria-current={active ? "true" : undefined}
            data-testid={`rail-group-${g.id}`}
            className={cn(
              "relative flex min-h-14 min-w-0 flex-1 md:flex-none md:min-h-[3.75rem] flex-col items-center justify-center gap-1.5 rounded-lg border text-[11px] tracking-tighter font-semibold leading-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80",
              active ? "border-cyan-300/50 bg-cyan-300/15 text-white" : "border-transparent text-white/70 hover:bg-white/10 hover:text-white",
            )}
          >
            <Icon className="h-5 w-5" aria-hidden />
            {g.label}
            {alert && <span className="absolute right-2 top-2 h-2.5 w-2.5 rounded-full bg-rose-400" role="img" aria-label={alert} data-testid={`rail-alert-${g.id}`} />}
          </button>
        );
      })}
    </nav>
  );
}
