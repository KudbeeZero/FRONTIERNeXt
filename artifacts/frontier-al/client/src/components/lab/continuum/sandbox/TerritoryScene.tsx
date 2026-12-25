/** The territory as a place: buildings, construction, power and the stores filling. Numbers come from the server. */
import { Castle, FlaskConical, Hammer, Pickaxe, Warehouse, Wheat, Zap } from "lucide-react";
import { BUILDING_INFO, BUILDING_TYPES, MAX_BUILDING_LEVEL, type BuildingType } from "@shared/territory";
import type { ShadowRow, ShadowView } from "@shared/continuumShadow";
import { cn } from "@/lib/utils";
import { elapsed } from "./elapsed";

const ICON: Record<BuildingType, typeof Castle> = { headquarters: Castle, mine: Pickaxe, farm: Wheat, power_plant: Zap, warehouse: Warehouse, research_facility: FlaskConical };
const COLOR: Record<string, string> = { iron: "bg-orange-400", fuel: "bg-blue-400", crystal: "bg-purple-400", food: "bg-lime-400", research: "bg-cyan-300" };
/** For drawing only; verdicts use the fractions. */
const approx = (q: { num: string; den: string }) => Number(q.num) / Number(q.den);

export function TerritoryScene({ view }: { view: ShadowView }) {
  const t = view.territory;
  const c = t.construction;
  const done = c ? Math.min(1, Math.max(0, (Number(view.nowMs) - c.startedAt) / (c.completesAt - c.startedAt))) : 0;
  const short = t.power.demand > t.power.supply;
  const bar = (q: ShadowRow["continuum"]) => `${q ? Math.min(100, (approx(q) / t.capacity) * 100) : 0}%`;
  return (
    <section className="space-y-3 rounded-md border border-emerald-500/30 bg-gradient-to-b from-emerald-950/40 to-card/60 p-3" data-testid="territory-scene">
      <p className="flex flex-wrap gap-x-3 text-xs uppercase tracking-wide text-muted-foreground">
        <span>{t.biome}</span><span>richness {t.richness}</span><span className={cn(t.yield !== 1 && "text-amber-300")}>yield ×{t.yield}</span>
      </p>
      <ul className="grid grid-cols-3 gap-2">
        {BUILDING_TYPES.map((type) => {
          const Icon = ICON[type], level = t.buildings[type] ?? 0, building = c?.type === type;
          return (
            <li key={type} data-testid={`building-${type}`} className={cn("flex flex-col items-center rounded-md border p-2 text-center", level ? "border-emerald-400/50 bg-emerald-500/10" : "border-dashed border-border/60 opacity-60", building && "animate-pulse border-amber-400 opacity-100")}>
              <Icon className="h-6 w-6" aria-hidden />
              <span className="mt-1 text-[10px] leading-tight">{BUILDING_INFO[type].name}</span>
              <span className="font-mono text-[10px]" aria-label={`level ${level} of ${MAX_BUILDING_LEVEL}`}>{"■".repeat(level)}{"□".repeat(MAX_BUILDING_LEVEL - level)}</span>
            </li>
          );
        })}
      </ul>
      <div data-testid="construction" className="text-xs">
        {c ? (
          <>
            <p className="flex items-center gap-1 text-amber-300"><Hammer className="h-3 w-3" aria-hidden />{BUILDING_INFO[c.type].name} level {c.level}: ready in {elapsed(Math.max(0, Math.ceil((c.completesAt - Number(view.nowMs)) / 1000) * 1000)).slice(1)}. Rates change when it finishes.</p>
            <div className="mt-1 h-1.5 rounded bg-border/60"><div className="h-full rounded bg-amber-400" style={{ width: `${done * 100}%` }} /></div>
          </>
        ) : <p className="text-muted-foreground">Nothing under construction.</p>}
      </div>
      <p data-testid="power" className={cn("text-xs", short ? "text-amber-300" : "text-emerald-300")}>
        Power {t.power.supply} supply / {t.power.demand} demand{short ? ` · short: production runs at ${Math.round(t.power.efficiency * 100)}%. Build or upgrade a Power Plant.` : " · fully powered"}
      </p>
      <div className="grid grid-cols-5 gap-1 text-center font-mono text-[10px]">
        {Object.entries(COLOR).map(([r, color]) => {
          const stored = view.stored.find((x) => x.name === r);
          const full = !!stored && approx(stored.frontier) >= t.capacity;
          return (
            <div key={r} data-testid={`store-${r}`}>
              <div className="flex h-20 items-end justify-center gap-0.5 rounded border border-border/60 p-0.5" title="left: Frontier, right: engine">
                <div className={cn("w-1/2 rounded-sm", color)} style={{ height: bar(stored?.frontier ?? null) }} />
                <div className={cn("w-1/2 rounded-sm opacity-50", color)} style={{ height: bar(stored?.continuum ?? null) }} />
              </div>
              <p className="uppercase text-muted-foreground">{r === "research" ? "res." : r.slice(0, 4)}</p>
              <p>{stored?.frontier.text ?? "—"}</p>
              {full && <p className="font-bold text-amber-300">FULL</p>}
              <p className="text-muted-foreground">+{t.ratesPerMinute[r as keyof typeof t.ratesPerMinute].toFixed(1)}/m</p>
            </div>
          );
        })}
      </div>
      <p className="text-[10px] text-muted-foreground">Store limit {t.capacity}: a full store loses whatever is produced after that. Each pair of bars: Frontier, then the engine.</p>
    </section>
  );
}
