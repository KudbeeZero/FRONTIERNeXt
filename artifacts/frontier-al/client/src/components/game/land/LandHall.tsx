/** My Land on a desktop: what is in store on the left, every territory with what stands on it on the right. */
import { useState, type ReactNode } from "react";
import { Factory, Globe2, Hammer, Search } from "lucide-react";
import { BUILDING_INFO, TERRITORY_RESOURCES, type TerritoryOverview, type TerritoryView } from "@shared/territory";
import { biomeColors } from "@shared/schema";
import { buildingsLine } from "@/lib/headquarters";
import { cn } from "@/lib/utils";
import { formatCountdown } from "../commander/shared";
import { Card, Empty, Failed, LINK, Meter, PRIMARY, SECONDARY } from "../destination/ui";
import { useServerSecond } from "../headquarters/CommanderHeadquarters";

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

export function LandHall({ overview, failed, onRetry, stores, claims, onOpenBase, onShow, onFindLand }: {
  overview: TerritoryOverview | null; failed: boolean; onRetry: () => void;
  /** The stores, rare minerals and loot boxes: the same panel a phone shows. */
  stores: ReactNode; claims: ReactNode;
  onOpenBase: (parcelId: string) => void; onShow: (parcelId: string) => void; onFindLand: () => void;
}) {
  const now = useServerSecond();
  const [search, setSearch] = useState("");
  const all = overview?.territories ?? [];
  const shown = all.filter((t) => `${t.plotId} ${t.terrain.biome}`.includes(search.trim().toLowerCase()));
  return (
    <div className="dest-cols grid min-h-0 flex-1 grid-cols-[18rem_minmax(0,1fr)] text-white xl:grid-cols-[24rem_minmax(0,1fr)]" data-testid="land-hall">
      <div className="overflow-y-auto border-r border-white/10">{stores}{claims}</div>
      <div className="overflow-y-auto p-3 lg:p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h3 className="dest-label">Territories <span className="ml-1 font-sans font-normal normal-case tracking-normal text-white/70">{all.length}</span></h3>
          {all.length > 3 && <label className="relative"><span className="sr-only">Find a territory by number or biome</span><Search className="absolute left-2.5 top-2.5 h-4 w-4 text-white/60" aria-hidden /><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Number or biome" className="h-9 w-52 rounded-lg border border-white/20 bg-black/30 pl-8 pr-2 text-[13px] placeholder:text-white/55 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80" /></label>}
        </div>
        {!overview ? (failed ? <Failed onRetry={onRetry}>Your territories could not be loaded. Nothing is lost.</Failed> : <p className="text-[13px] text-white/75">Loading your territories…</p>)
          : all.length === 0 ? <Empty action={<button type="button" className={PRIMARY} onClick={onFindLand}>Find land</button>}>You hold no land yet. Your first plot is free.</Empty>
            : shown.length === 0 ? <Empty>No territory matches “{search}”.</Empty>
              : <ul className="grid gap-3 xl:grid-cols-2">{shown.map((t, i) => <li key={t.parcelId}><Territory t={t} now={now} order={i} onOpenBase={onOpenBase} onShow={onShow} /></li>)}</ul>}
      </div>
    </div>
  );
}

function Territory({ t, now, order, onOpenBase, onShow }: { t: TerritoryView; now: number; order: number; onOpenBase: (id: string) => void; onShow: (id: string) => void }) {
  const makes = TERRITORY_RESOURCES.filter((r) => t.rates[r] > 0);
  const site = t.base.construction;
  const short = t.power.demand > t.power.supply;
  return (
    <Card className={cn("relative h-full overflow-hidden", t.underAttack && "border-rose-300/60")} delay={Math.min(order, 5)} testId={`land-territory-${t.plotId}`}>
      <span aria-hidden className="absolute inset-x-0 top-0 h-1" style={{ background: biomeColors[t.terrain.biome] }} />
      <div className="flex items-baseline justify-between gap-3">
        <h4 className="text-lg font-bold">Plot #{t.plotId}</h4>
        <span className={cn("text-[13px]", t.underAttack ? "font-semibold text-rose-300" : "text-white/75")}>{t.underAttack ? "Under attack" : cap(t.terrain.biome)}</span>
      </div>
      <p className="mt-1 text-[13px] leading-snug text-white/85">{buildingsLine(t)}</p>
      {site && (
        <div className="mt-3"><p className="mb-1.5 flex items-center gap-1.5 text-[13px] text-cyan-200"><Hammer className="h-4 w-4" aria-hidden />{BUILDING_INFO[site.type].name} level {site.level}<span className="ml-auto tabular-nums">{formatCountdown(Math.max(0, site.completesAt - now))}</span></p>
          <Meter value={Math.min(site.completesAt - site.startedAt, Math.max(0, now - site.startedAt))} max={site.completesAt - site.startedAt} label="Construction" /></div>
      )}
      <dl className="mt-3 grid grid-cols-3 gap-3 border-t border-white/10 pt-3 text-[13px]">
        <div><dt className="text-xs text-white/65">Makes a minute</dt><dd className="mt-0.5">{makes.length ? makes.map((r) => `${t.rates[r].toFixed(1)} ${r}`).join(", ") : "Nothing yet"}</dd></div>
        <div><dt className="text-xs text-white/65">Power</dt><dd className={cn("mt-0.5", short && "text-amber-300")}>{t.power.demand} of {t.power.supply} used{short && ", too little"}</dd></div>
        <div><dt className="text-xs text-white/65">Defence</dt><dd className="mt-0.5">Level {t.defenseLevel}</dd></div>
      </dl>
      <p className="mt-3 text-[13px] text-white/80"><strong className="font-semibold text-white">{t.advice.title}.</strong> {t.advice.detail}</p>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button type="button" className={SECONDARY} onClick={() => onOpenBase(t.parcelId)} data-testid={`button-inv-open-base-${t.plotId}`}><Factory className="h-4 w-4" aria-hidden />Open base</button>
        <button type="button" className={cn(LINK, "flex items-center gap-1.5")} onClick={() => onShow(t.parcelId)}><Globe2 className="h-4 w-4" aria-hidden />Show on planet</button>
      </div>
    </Card>
  );
}
