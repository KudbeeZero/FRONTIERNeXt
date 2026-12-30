/** Iron, Fuel, Crystal, Food, Research and ASCEND, always in the same place, with an answer to "why do these differ?" */
import { FlaskRound, Fuel, Gem, Pickaxe, Wheat, Zap } from "lucide-react";
import type { TerritoryOverview, TerritoryResource } from "@shared/territory";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { resourceRows, shortNumber } from "@/lib/resourceSummary";
import { cn } from "@/lib/utils";

const LOOK: Record<TerritoryResource, { icon: typeof Gem; name: string; tone: string }> = {
  iron: { icon: Pickaxe, name: "Iron", tone: "text-iron" },
  fuel: { icon: Fuel, name: "Fuel", tone: "text-fuel" },
  crystal: { icon: Gem, name: "Crystal", tone: "text-crystal" },
  food: { icon: Wheat, name: "Food", tone: "text-lime-300" },
  research: { icon: FlaskRound, name: "Research", tone: "text-violet-300" },
};

const amount = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 1 });

export function ResourceBar({ overview, ascend, ascendUnclaimed, ascendPerDay }: {
  overview: TerritoryOverview | undefined; ascend: number; ascendUnclaimed: number; ascendPerDay: number;
}) {
  if (!overview) return null;
  const rows = resourceRows(overview);
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={`Resources: ${rows.map((r) => `${r.held} ${r.resource}`).join(", ")}, ${amount(ascend)} ASCEND. Open details.`}
          data-testid="resource-bar"
          className="flex min-w-0 items-center gap-2.5 rounded-lg border border-white/10 bg-black/30 px-2.5 max-md:grid max-md:w-full max-md:grid-cols-6 max-md:gap-0 max-md:px-0 py-1.5 max-md:py-0.5 font-mono text-xs font-semibold tabular-nums hover:border-cyan-400/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 xl:gap-4 xl:px-3 xl:text-sm"
        >
          {rows.map((r) => {
            const { icon: Icon, name, tone } = LOOK[r.resource];
            return (
              <span key={r.resource} title={name} className={cn("flex items-center gap-1 max-md:flex-col max-md:justify-center max-md:gap-0.5", tone)}>
                <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden />{shortNumber(r.held)}
                {r.waiting > 0 && <span className="hidden text-[11px] font-normal text-emerald-300 min-[1440px]:inline" title="Waiting in your bases">+{shortNumber(r.waiting)}</span>}
              </span>
            );
          })}
          <span title="ASCEND" className="flex items-center gap-1 border-l border-white/15 pl-2.5 text-primary max-md:flex-col max-md:justify-center max-md:gap-0.5 max-md:pl-0 xl:pl-4"><Zap className="h-3.5 w-3.5 shrink-0" aria-hidden />{shortNumber(ascend)}</span>
        </button>
      </PopoverTrigger>
      <PopoverContent className="z-[70] w-[min(26rem,calc(100vw-1rem))] space-y-3 text-sm" data-testid="resource-details">
        <table className="w-full text-left">
          <thead className="text-xs text-muted-foreground">
            <tr><th className="pb-1 font-medium">Resource</th><th className="pb-1 text-right font-medium">In stores</th><th className="pb-1 text-right font-medium">In bases</th><th className="pb-1 text-right font-medium">Per minute</th></tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const { icon: Icon, name, tone } = LOOK[r.resource];
              return (
                <tr key={r.resource} className="border-t border-border tabular-nums">
                  <td className={cn("py-1.5 font-semibold", tone)}><Icon className="mr-1.5 inline h-4 w-4" aria-hidden />{name}</td>
                  <td className="text-right font-mono">{r.held.toLocaleString("en-US")}</td>
                  <td className="text-right font-mono">{r.waiting.toLocaleString("en-US")}{r.full && <span className="ml-1 text-amber-300">full</span>}</td>
                  <td className="text-right font-mono">{r.perMinute > 0 ? `+${amount(r.perMinute)}` : "0"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <ul className="space-y-1 text-xs leading-relaxed text-muted-foreground">
          <li><strong className="text-foreground">In stores</strong> is yours to spend, from any base.</li>
          <li><strong className="text-foreground">In bases</strong> has been produced but not collected. Collect it to move it to your stores. A base that is full stops producing.</li>
        </ul>
        <p className="border-t border-border pt-2 text-xs leading-relaxed text-muted-foreground">
          <strong className="text-primary">ASCEND {amount(ascend)}</strong> is the game&rsquo;s token, not a building resource. Your land earns about {amount(ascendPerDay)} a day
          {ascendUnclaimed > 0 ? `; ${amount(ascendUnclaimed)} is waiting to be claimed.` : "."}
        </p>
      </PopoverContent>
    </Popover>
  );
}
