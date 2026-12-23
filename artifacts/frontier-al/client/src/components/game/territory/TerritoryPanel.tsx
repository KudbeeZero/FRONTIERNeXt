/**
 * Territory management: resources, production, buildings, construction and the
 * first-time checklist. Every figure comes from the server; costs and blockers
 * use the same pure rules the server enforces.
 */
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Crosshair, Hammer, MapPin, Shield, TerminalSquare, X, Zap } from "lucide-react";
import {
  BUILDING_INFO,
  BUILDING_TYPES,
  MAX_BUILDING_LEVEL,
  TERRITORY_RESOURCES,
  buildBlocker,
  buildSeconds,
  costOf,
  describeCost,
  missingFor,
  type TerritoryResource,
  type TerritoryView,
} from "@shared/territory";
import { errorText, useTerritory, useTerritoryActions } from "@/hooks/useTerritory";
import { collectSummary } from "@/lib/collectSummary";
import { ProductionOverview } from "./ProductionOverview";
import { territoryUi, type BaseSection } from "@/lib/territoryUi";
import { usePrefersReducedMotion } from "@/hooks/usePrefersReducedMotion";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const RESOURCE_COLOR: Record<TerritoryResource, string> = {
  iron: "text-orange-400",
  fuel: "text-blue-400",
  crystal: "text-purple-400",
  food: "text-lime-400",
  research: "text-cyan-300",
};

interface Props {
  playerId: string;
  parcelId: string | null;
  /** A section to bring into view and highlight when the window opens. */
  section?: BaseSection | null;
  /** Changes on every open, so a repeated request scrolls and highlights again. */
  request?: number;
  /** The unclaimed plot selected on the globe, offered as the starter. */
  selectedUnclaimed: { id: string; plotId: number } | null;
  onShowOnMap: (parcelId: string) => void;
}

function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, []);
  return now;
}

const duration = (seconds: number) =>
  seconds >= 60 ? `${Math.floor(seconds / 60)}m ${seconds % 60}s` : `${seconds}s`;

const rate = (n: number) => (n === 0 ? "—" : `+${n >= 10 ? n.toFixed(0) : n.toFixed(1)}/min`);

export function TerritoryPanel({ playerId, parcelId, section = null, request = 0, selectedUnclaimed, onShowOnMap }: Props) {
  const scroller = useRef<HTMLDivElement>(null);
  const reduced = usePrefersReducedMotion();
  const [highlight, setHighlight] = useState<BaseSection | null>(null);
  const query = useTerritory(playerId);
  const { claimStarter, build, collect } = useTerritoryActions(playerId);
  const { toast } = useToast();
  const now = useNow();

  const overview = query.data;
  const territory = overview?.territories.find((t) => t.parcelId === parcelId) ?? overview?.territories[0] ?? null;

  // Opened for a section (View Defenses, Review Resources): bring it into view and mark it briefly.
  // A named territory that is not (or no longer) the player's falls back to the first base; its
  // section is not highlighted, so another base's defences are never presented as the target's.
  const requestedFound = !parcelId || overview?.territories.some((t) => t.parcelId === parcelId) === true;
  // Each request is acted on once, when its data is ready, so a later refetch never scrolls the panel again.
  const handledRequest = useRef<number | null>(null);
  /** The highlight's timer: replaced by a new request, cleared on unmount, never cut short by a refetch. */
  const highlightTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (highlightTimer.current) clearTimeout(highlightTimer.current); }, []);
  useEffect(() => {
    if (handledRequest.current === request || !overview) return;
    // A new request with no section, or for a territory that is not the player's: clear any highlight.
    if (!section || !territory || !requestedFound) {
      handledRequest.current = request;
      if (highlightTimer.current) clearTimeout(highlightTimer.current);
      setHighlight(null);
      return;
    }
    handledRequest.current = request;
    const el = scroller.current?.querySelector<HTMLElement>(`[data-testid="territory-${section}"]`);
    el?.scrollIntoView({ block: "start", behavior: reduced ? "auto" : "smooth" });
    setHighlight(section);
    if (highlightTimer.current) clearTimeout(highlightTimer.current);
    highlightTimer.current = setTimeout(() => setHighlight(null), 4000); // always fires, so it never sticks
    // territory and requestedFound only gate readiness; the request number decides when to act.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [section, territory?.parcelId, request, requestedFound]);
  // Countdowns follow the server's clock, not this device's.
  const serverNow = overview ? now + (overview.serverNow - query.dataUpdatedAt) : now;

  // Re-read as soon as a timer runs out, so the new level appears at once.
  const completesAt = territory?.base.construction?.completesAt;
  const finished = completesAt !== undefined && completesAt <= serverNow;
  const { refetch } = query;
  useEffect(() => {
    if (finished) void refetch();
  }, [finished, refetch]);

  const onError = (error: unknown) =>
    toast({ title: "Not done", description: errorText(error), variant: "destructive" });

  const claim = (id: string | null) =>
    claimStarter.mutate(id, {
      onSuccess: (result) => {
        toast({ title: "Territory claimed", description: `Plot #${result.plotId} is yours. Build a Headquarters first.` });
        onShowOnMap(result.parcelId);
        territoryUi.openBase(result.parcelId);
      },
      onError,
    });

  return createPortal(
    <section
      className="fixed inset-x-0 bottom-16 top-14 z-[58] flex flex-col border-t border-cyan-500/30 bg-card/95 backdrop-blur-md md:inset-x-auto md:bottom-4 md:left-4 md:top-16 md:w-[26rem] md:rounded-2xl md:border md:shadow-2xl"
      data-testid="territory-panel"
      aria-label="Territory management"
    >
      <header className="flex items-center gap-2 border-b border-border/60 px-4 py-3">
        <MapPin className="h-4 w-4 text-cyan-400" />
        <h2 className="min-w-0 flex-1 truncate font-display text-sm font-semibold uppercase tracking-wider">
          {territory ? `Base · Plot #${territory.plotId} · ${territory.terrain.biome}` : "Territory"}
        </h2>
        {territory && (
          <button
            className="rounded-md p-1.5 text-muted-foreground hover:bg-muted/50 hover:text-foreground"
            onClick={() => onShowOnMap(territory.parcelId)}
            aria-label="Show on map"
            title="Show on map"
          >
            <Crosshair className="h-4 w-4" />
          </button>
        )}
        <button
          className="rounded-md p-1.5 text-muted-foreground hover:bg-muted/50 hover:text-foreground"
          onClick={territoryUi.openTerminal}
          aria-label="Open the commander terminal"
          title="Commander"
        >
          <TerminalSquare className="h-4 w-4" />
        </button>
        <button
          className="rounded-md p-1.5 text-muted-foreground hover:bg-muted/50 hover:text-foreground"
          onClick={territoryUi.closeBase}
          aria-label="Close territory panel"
          data-testid="territory-close"
        >
          <X className="h-4 w-4" />
        </button>
      </header>

      <div ref={scroller} className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-3">
        {query.isLoading && <p className="font-mono text-xs text-muted-foreground">Loading territory…</p>}
        {query.isError && <p className="font-mono text-xs text-destructive">{errorText(query.error)}</p>}

        {overview && overview.territories.length > 0 && (
          <ProductionOverview playerId={playerId} territories={overview.territories} activeParcelId={territory?.parcelId ?? null} />
        )}

        {overview && overview.territories.length > 1 && (
          <div className="flex flex-wrap gap-1.5">
            {overview.territories.map((t) => (
              <button
                key={t.parcelId}
                onClick={() => territoryUi.openBase(t.parcelId)}
                className={cn(
                  "rounded-md border px-2 py-1 font-mono text-[11px]",
                  t.parcelId === territory?.parcelId
                    ? "border-cyan-400 bg-cyan-500/15 text-cyan-200"
                    : "border-border text-muted-foreground",
                )}
              >
                #{t.plotId}
              </button>
            ))}
          </div>
        )}

        {overview && <Checklist steps={overview.tutorial} />}

        {overview && (
          <div className="rounded-lg border border-cyan-500/25 bg-cyan-500/5 p-3" data-testid="territory-advice">
            <p className="font-display text-xs uppercase tracking-wider text-cyan-300">
              {(territory?.advice ?? overview.advice).title}
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">{(territory?.advice ?? overview.advice).detail}</p>
          </div>
        )}

        {territory && (
          <div
            className={cn(
              "rounded-lg border p-3 transition-shadow",
              territory.underAttack ? "border-red-500/50 bg-red-500/5" : "border-border/60",
              highlight === "defenses" && "ring-2 ring-cyan-400",
            )}
            data-testid="territory-defenses"
          >
            <p className="flex items-center gap-1.5 font-display text-xs uppercase tracking-wider text-muted-foreground">
              <Shield className="h-3.5 w-3.5" /> Defences
            </p>
            <div className="mt-2 grid grid-cols-3 gap-2 font-mono text-xs">
              <div>
                <p className="text-[10px] uppercase text-muted-foreground">Level</p>
                <p className="text-base text-foreground" data-testid="defense-level">{territory.defenseLevel}</p>
              </div>
              <div>
                <p className="text-[10px] uppercase text-muted-foreground">Influence</p>
                <p className="text-base text-foreground">{Math.round(territory.influence)}</p>
              </div>
              <div>
                <p className="text-[10px] uppercase text-muted-foreground">Status</p>
                <p className={cn("text-base", territory.underAttack ? "text-red-400" : "text-emerald-400")} data-testid="defense-status">
                  {territory.underAttack ? "Under attack" : "Secure"}
                </p>
              </div>
            </div>
          </div>
        )}

        {overview && !territory && (
          <div className="space-y-2">
            {overview.starterAvailable ? (
              <>
                <p className="text-xs text-muted-foreground">
                  Your first territory is <strong className="text-foreground">free</strong>: no ALGO, and no NFT is minted for it.
                </p>
                {selectedUnclaimed && (
                  <Button className="w-full" onClick={() => claim(selectedUnclaimed.id)} disabled={claimStarter.isPending}>
                    Claim Plot #{selectedUnclaimed.plotId} — free
                  </Button>
                )}
                <Button
                  className="w-full"
                  variant={selectedUnclaimed ? "outline" : "default"}
                  onClick={() => claim(null)}
                  disabled={claimStarter.isPending}
                  data-testid="button-claim-starter"
                >
                  {claimStarter.isPending ? "Claiming…" : "Claim a free starter territory"}
                </Button>
              </>
            ) : (
              <p className="text-xs text-muted-foreground">Buy a plot on the map to get started.</p>
            )}
          </div>
        )}

        {overview && territory && (
          <>
            <Resources territory={territory} inventory={overview.inventory} highlighted={highlight === "resources"} />

            <Button
              className="w-full font-display uppercase tracking-widest"
              onClick={() =>
                collect.mutate(territory.parcelId, {
                  onSuccess: ({ moved, rewards }) => toast(collectSummary(moved, rewards)),
                  onError,
                })
              }
              disabled={collect.isPending || !TERRITORY_RESOURCES.some((r) => territory.base.stock[r] >= 1)}
              data-testid="button-territory-collect"
            >
              Collect production
            </Button>

            <ConstructionBar territory={territory} serverNow={serverNow} />

            <div className="space-y-2">
              {BUILDING_TYPES.map((type) => {
                const level = territory.base.buildings[type] ?? 0;
                const next = level + 1;
                const max = level >= MAX_BUILDING_LEVEL;
                const cost = max ? {} : costOf(type, next);
                const missing = max ? {} : missingFor(cost, overview.inventory);
                const blocker = max ? null : buildBlocker(territory.base, type);
                const short = Object.keys(missing).length > 0;
                return (
                  <article
                    key={type}
                    className={cn("rounded-lg border p-2.5", level > 0 ? "border-cyan-500/30 bg-muted/20" : "border-border/60")}
                    data-testid={`building-${type}`}
                  >
                    <div className="flex items-start gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="font-display text-xs font-semibold uppercase tracking-wider">
                          {BUILDING_INFO[type].name}
                          <span className="ml-2 font-mono text-[10px] text-muted-foreground">
                            {level === 0 ? "not built" : `level ${level}/${MAX_BUILDING_LEVEL}`}
                          </span>
                        </p>
                        <p className="text-[11px] text-muted-foreground">{BUILDING_INFO[type].description}</p>
                        {!max && (
                          <p className="mt-1 font-mono text-[10px] text-muted-foreground">
                            {describeCost(cost)} · {duration(buildSeconds(type, next))}
                          </p>
                        )}
                        {!max && (blocker || short) && (
                          <p className="mt-0.5 font-mono text-[10px] text-amber-400">
                            {blocker ?? `Need ${describeCost(missing)} more`}
                          </p>
                        )}
                      </div>
                      {max ? (
                        <span className="font-mono text-[10px] text-green-400">MAX</span>
                      ) : (
                        <Button
                          size="sm"
                          variant={level === 0 ? "default" : "outline"}
                          className="h-8 shrink-0 text-[11px] uppercase"
                          disabled={!!blocker || short || build.isPending}
                          onClick={() =>
                            build.mutate(
                              { parcelId: territory.parcelId, building: type, targetLevel: next },
                              { onError },
                            )
                          }
                          data-testid={`button-build-${type}`}
                        >
                          <Hammer className="mr-1 h-3 w-3" />
                          {level === 0 ? "Build" : "Upgrade"}
                        </Button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>

            <p className="pb-2 font-mono text-[10px] text-muted-foreground">
              Terrain: richness {territory.terrain.richness} · ore ×{territory.terrain.ore} · fuel ×{territory.terrain.fuel} ·
              crystal ×{territory.terrain.crystal} · fertility ×{territory.terrain.fertility}
            </p>
          </>
        )}
      </div>
    </section>,
    document.body,
  );
}

function Checklist({ steps }: { steps: { id: string; label: string; done: boolean }[] }) {
  const done = steps.filter((s) => s.done).length;
  const next = steps.find((s) => !s.done);
  const [open, setOpen] = useState(done < 3);
  if (!next) return null;
  return (
    <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3" data-testid="tutorial-checklist">
      <button className="flex w-full items-center justify-between text-left" onClick={() => setOpen(!open)}>
        <span className="font-display text-xs uppercase tracking-wider text-amber-300">
          First steps {done}/{steps.length}
        </span>
        <span className="font-mono text-[10px] text-muted-foreground">{open ? "hide" : `next: ${next.label}`}</span>
      </button>
      {open && (
        <ol className="mt-2 space-y-1">
          {steps.map((s) => (
            <li key={s.id} className="flex items-center gap-2 text-xs">
              <span
                className={cn(
                  "flex h-4 w-4 items-center justify-center rounded-full border",
                  s.done ? "border-green-500 bg-green-500/20" : s.id === next.id ? "border-amber-400" : "border-border",
                )}
              >
                {s.done && <Check className="h-3 w-3 text-green-400" />}
              </span>
              <span className={s.done ? "text-muted-foreground line-through" : ""}>{s.label}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function Resources({ territory, inventory, highlighted = false }: { territory: TerritoryView; inventory: Record<TerritoryResource, number>; highlighted?: boolean }) {
  const { power, capacity, base, rates } = territory;
  return (
    <div className={cn("rounded-lg border border-border/60 p-3 transition-shadow", highlighted && "ring-2 ring-cyan-400")} data-testid="territory-resources">
      <div className="mb-1 grid grid-cols-[4.5rem_1fr_3.5rem_4.5rem] gap-2 font-mono text-[9px] uppercase tracking-wider text-muted-foreground">
        <span>Resource</span>
        <span>Waiting (limit {capacity})</span>
        <span className="text-right">Held</span>
        <span className="text-right">Rate</span>
      </div>
      {TERRITORY_RESOURCES.map((r) => {
        const waiting = Math.floor(base.stock[r]);
        const full = waiting >= capacity;
        return (
          <div key={r} className="grid grid-cols-[4.5rem_1fr_3.5rem_4.5rem] items-center gap-2 py-0.5 font-mono text-[11px]">
            <span className={cn("capitalize", RESOURCE_COLOR[r])}>{r}</span>
            <span className="relative h-4 overflow-hidden rounded bg-muted/40">
              <span
                className={cn("absolute inset-y-0 left-0", full ? "bg-amber-500/50" : "bg-cyan-500/30")}
                style={{ width: `${Math.min(100, (base.stock[r] / capacity) * 100)}%` }}
              />
              <span className="absolute inset-0 pl-1.5 text-[10px] leading-4">{full ? "FULL" : waiting}</span>
            </span>
            <span className="text-right" data-testid={`held-${r}`}>{Math.floor(inventory[r])}</span>
            <span className="text-right text-muted-foreground">{rate(rates[r])}</span>
          </div>
        );
      })}
      <p className={cn("mt-2 flex items-center gap-1.5 font-mono text-[10px]", power.efficiency < 1 ? "text-amber-400" : "text-muted-foreground")}>
        <Zap className="h-3 w-3" />
        Power {power.demand}/{power.supply}
        {power.efficiency < 1 && ` — short: production at ${Math.round(power.efficiency * 100)}%`}
      </p>
    </div>
  );
}

function ConstructionBar({ territory, serverNow }: { territory: TerritoryView; serverNow: number }) {
  const c = territory.base.construction;
  if (!c) return null;
  const total = Math.max(1, c.completesAt - c.startedAt);
  const left = Math.max(0, c.completesAt - serverNow);
  return (
    <div className="rounded-lg border border-amber-500/40 p-2.5" data-testid="construction-progress">
      <div className="flex justify-between font-mono text-[11px]">
        <span>
          Building {BUILDING_INFO[c.type].name} level {c.level}
        </span>
        <span className="text-amber-300">{left > 0 ? duration(Math.ceil(left / 1000)) : "finishing…"}</span>
      </div>
      <div className="mt-1.5 h-1.5 overflow-hidden rounded bg-muted/40">
        <div className="h-full bg-amber-400 transition-all" style={{ width: `${Math.min(100, 100 - (left / total) * 100)}%` }} />
      </div>
    </div>
  );
}
