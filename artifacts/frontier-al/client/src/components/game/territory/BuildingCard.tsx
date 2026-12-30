/** One building of the base: what it does now, what the next level brings and costs, and why it cannot start yet. */
import { Factory, FlaskConical, Hammer, Pickaxe, TriangleAlert, Warehouse, Wheat, Zap, type LucideIcon } from "lucide-react";
import {
  BUILDING_INFO, MAX_BUILDING_LEVEL, TERRITORY_RESOURCES, buildBlocker, buildSeconds, costOf, describeCost, leavesNoMine, missingFor,
  type BuildingType, type Stock, type TerritoryView,
} from "@shared/territory";
import { buildingNext, buildingNow } from "@/lib/buildingEffects";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** The colours these buildings have in the settlement itself. */
const LOOK: Record<BuildingType, { icon: LucideIcon; colour: string }> = {
  headquarters: { icon: Factory, colour: "#7dd3fc" },
  mine: { icon: Pickaxe, colour: "#fb923c" },
  farm: { icon: Wheat, colour: "#a3e635" },
  power_plant: { icon: Zap, colour: "#60a5fa" },
  warehouse: { icon: Warehouse, colour: "#cbd5e1" },
  research_facility: { icon: FlaskConical, colour: "#d8b4fe" },
};

const duration = (s: number) => (s >= 60 ? `${Math.floor(s / 60)}m${s % 60 ? ` ${s % 60}s` : ""}` : `${s}s`);

export function BuildingCard({ type, territory, inventory, busy, onBuild }: {
  type: BuildingType; territory: TerritoryView; inventory: Stock; busy: boolean; onBuild: (targetLevel: number) => void;
}) {
  const { base, terrain } = territory;
  const level = base.buildings[type] ?? 0;
  const max = level >= MAX_BUILDING_LEVEL;
  const next = level + 1;
  const cost = max ? {} : costOf(type, next);
  const missing = max ? {} : missingFor(cost, inventory);
  const short = Object.keys(missing).length > 0;
  const blocker = max ? null : buildBlocker(base, type);
  const underway = base.construction?.type === type;
  const now = buildingNow(base.buildings, type, terrain);
  const ahead = buildingNext(base.buildings, type, terrain);
  const { icon: Icon, colour } = LOOK[type];
  return (
    <article
      className={cn("rounded-lg border p-3", level > 0 ? "border-white/20 bg-white/[.04]" : "border-dashed border-white/15")}
      data-testid={`building-${type}`}
    >
      <div className="flex items-center gap-3">
        <span className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-md border", level === 0 && "opacity-60")} style={{ color: colour, borderColor: `${colour}66`, background: `${colour}1a` }} aria-hidden>
          <Icon className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold leading-tight">{BUILDING_INFO[type].name}</h3>
          <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
            <span className="flex gap-0.5" aria-hidden>
              {Array.from({ length: MAX_BUILDING_LEVEL }, (_, i) => <span key={i} className="h-1.5 w-4 rounded-sm" style={{ background: i < level ? colour : "rgba(255,255,255,.16)" }} />)}
            </span>
            {level === 0 ? "Not built" : max ? "Highest level" : `Level ${level} of ${MAX_BUILDING_LEVEL}`}
          </p>
        </div>
        {!max && (
          <Button
            size="sm" variant={level === 0 ? "default" : "outline"} className="h-9 shrink-0 text-xs"
            disabled={!!blocker || short || busy} onClick={() => onBuild(next)} data-testid={`button-build-${type}`}
          >
            <Hammer className="mr-1 h-3.5 w-3.5" aria-hidden />
            {level === 0 ? "Build" : "Upgrade"}
          </Button>
        )}
      </div>

      <p className="mt-2 text-xs leading-relaxed text-foreground/90">{now.length ? `${now.join(" · ")}.` : BUILDING_INFO[type].description}</p>

      {!max && ahead && (
        <div className="mt-2 border-t border-white/10 pt-2 text-xs leading-relaxed">
          {ahead.gains.length > 0 && <p><span className="text-muted-foreground">{level === 0 ? "Brings" : `Level ${next}`}:</span> {ahead.gains.join(", ")}</p>}
          <p className="flex flex-wrap gap-x-2.5" data-testid={`cost-${type}`}>
            <span className="text-muted-foreground">Costs:</span>
            {TERRITORY_RESOURCES.filter((r) => cost[r]).map((r) => <span key={r} className={cn("tabular-nums", missing[r] && "font-semibold text-amber-300")}>{cost[r]} {r}</span>)}
            <span className="text-muted-foreground">{duration(buildSeconds(type, next))}</span>
          </p>
          {underway ? <p className="font-semibold text-amber-300">Being built now.</p>
            : base.construction ? <p className="text-muted-foreground">Can start after the current building.</p>
            : blocker ? <p className="font-semibold text-amber-300">{blocker}.</p>
            : short ? <p className="font-semibold text-amber-300">You need {describeCost(missing)} more.</p>
            : null}
          {!blocker && ahead.warning && <p className="mt-1 flex gap-1.5 text-amber-200"><TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />{ahead.warning}</p>}
          {!blocker && !short && leavesNoMine(base, type, inventory) && (
            <p className="mt-1 text-amber-300" data-testid={`warn-no-mine-${type}`}>Build the Mine first. This would leave too little for one, and only a Mine makes iron.</p>
          )}
        </div>
      )}
    </article>
  );
}
