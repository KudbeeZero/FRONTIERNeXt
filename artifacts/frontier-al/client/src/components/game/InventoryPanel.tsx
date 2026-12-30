import { useInPlace } from "./destination/inPlace";
import { useState, useEffect, useMemo } from "react";
import {
  Package, Pickaxe, Fuel, Gem, MapPin, Shield,
  ArrowDownToLine, Zap, Search, Sparkles, Factory, Wheat, FlaskRound,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import type { Player, LandParcel } from "@shared/schema";
import type { Stock } from "@shared/territory";
import { biomeColors } from "@shared/schema";
import { ascendRatePerDay, pendingAscendTotal } from "@/lib/ascendPending";

interface InventoryPanelProps {
  player: Player | null;
  parcels: LandParcel[];
  /** The same stores the top bar shows; food and research are only known here. */
  stores?: Stock | null;
  onCollectAll: () => void;
  onSelectParcel: (id: string) => void;
  /** Opens Base Management for a plot: mining, collecting and upgrades live there. */
  onOpenBase?: (parcelId: string) => void;
  isCollecting: boolean;
  className?: string;
  onClaimAscend?: () => void;
  isClaimingAscend?: boolean;
  onOpenLootBox?: (lootBoxId: string) => void;
  /** The loot box currently being opened (disables its button), or null. */
  openingLootBoxId?: string | null;
}

function LandCard({
  parcel,
  onSelect,
  onOpenBase,
}: {
  parcel: LandParcel;
  onSelect: () => void;
  onOpenBase?: (parcelId: string) => void;
}) {
  // Server state already includes accrual since the last claim.
  const liveAccum = parcel.ascendAccumulated ?? 0;
  const totalStored = parcel.ironStored + parcel.fuelStored + parcel.crystalStored;
  const storagePercent = (totalStored / parcel.storageCapacity) * 100;


  return (
    <div
      className="w-full border border-border rounded-md overflow-hidden bg-muted/10 hover:bg-muted/20 transition-colors"
      data-testid={`land-card-${parcel.plotId}`}
    >
      {/* Clickable card body — navigates to plot on map */}
      <button
        onClick={onSelect}
        className="w-full p-3 text-left"
      >
        <div className="flex items-center gap-2 mb-2">
          <div
            className="w-6 h-6 rounded-md flex items-center justify-center shrink-0"
            style={{ backgroundColor: biomeColors[parcel.biome] + "30" }}
          >
            <MapPin className="w-3 h-3" style={{ color: biomeColors[parcel.biome] }} />
          </div>
          <span className="font-display text-xs font-bold uppercase tracking-wide flex-1">
            Plot #{parcel.plotId}
          </span>
          <Badge variant="outline" className="text-[9px] capitalize shrink-0">
            {parcel.biome}
          </Badge>
        </div>

        <div className="flex items-center gap-3 mb-1.5 text-[10px]">
          <span className="flex items-center gap-1">
            <Shield className="w-3 h-3 text-primary" /> {parcel.defenseLevel}
          </span>
          <span className="flex items-center gap-1 text-iron">
            <Pickaxe className="w-3 h-3" /> {parcel.ironStored}
          </span>
          <span className="flex items-center gap-1 text-fuel">
            <Fuel className="w-3 h-3" /> {parcel.fuelStored}
          </span>
          <span className="flex items-center gap-1 text-crystal">
            <Gem className="w-3 h-3" /> {parcel.crystalStored}
          </span>
          <span className="flex items-center gap-1 text-primary ml-auto">
            <Zap className="w-3 h-3" /> {ascendRatePerDay(parcel).toFixed(1)}/day
          </span>
        </div>

        <Progress value={storagePercent} className="h-1" />
        <div className="flex items-center justify-between mt-1 text-[9px] text-muted-foreground">
          <span>{totalStored}/{parcel.storageCapacity} stored</span>
          {liveAccum > 0.001 && (
            <span className="text-yellow-400">{liveAccum.toFixed(4)} ASCEND pending</span>
          )}
        </div>
      </button>

      {/* Mining lives in the base: one place to produce, collect and upgrade. */}
      {onOpenBase && (
        <div className="px-3 pb-2 border-t border-border/50">
          <Button
            onClick={(e) => {
              e.stopPropagation();
              onOpenBase(parcel.id);
            }}
            size="sm"
            variant="outline"
            className="w-full h-7 font-display uppercase tracking-wide text-xs transition-all active:scale-95"
            data-testid={`button-inv-open-base-${parcel.plotId}`}
          >
            <Factory className="w-3 h-3 mr-1.5" />
            Open base
          </Button>
        </div>
      )}
    </div>
  );
}

export function InventoryPanel({
  player,
  parcels,
  stores,
  onCollectAll,
  onClaimAscend,
  onSelectParcel,
  onOpenBase,
  isCollecting,
  isClaimingAscend,
  className,
  onOpenLootBox,
  openingLootBoxId,
}: InventoryPanelProps) {
  if (!player) {
    return (
      <div className={cn("flex flex-col items-center justify-center h-full text-muted-foreground p-8", className)}>
        <Package className="w-12 h-12 mb-4 opacity-30" />
        <p className="font-display uppercase tracking-wide">Connect wallet to view inventory</p>
      </div>
    );
  }
  // The body owns all hooks, so signing in (player null -> set) never changes the hook order.
  return (
    <InventoryPanelBody
      player={player} parcels={parcels} stores={stores} onCollectAll={onCollectAll} onClaimAscend={onClaimAscend}
      onSelectParcel={onSelectParcel} onOpenBase={onOpenBase}
      isCollecting={isCollecting} isClaimingAscend={isClaimingAscend} className={className}
      onOpenLootBox={onOpenLootBox} openingLootBoxId={openingLootBoxId}
    />
  );
}

function InventoryPanelBody({
  player,
  parcels,
  stores,
  onCollectAll,
  onClaimAscend,
  onSelectParcel,
  onOpenBase,
  isCollecting,
  isClaimingAscend,
  className,
  onOpenLootBox,
  openingLootBoxId,
}: InventoryPanelProps & { player: Player }) {
  const inPlace = useInPlace();
  const [now, setNow] = useState(() => Date.now());
  const [searchQuery, setSearchQuery] = useState("");

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const ownedParcels = useMemo(
    () => parcels.filter((p) => p.ownerId === player.id),
    [parcels, player.id]
  );

  const filteredParcels = useMemo(() => {
    const q = searchQuery.trim();
    if (!q) return ownedParcels;
    return ownedParcels.filter((p) => String(p.plotId).includes(q));
  }, [ownedParcels, searchQuery]);

  const totalStoredIron = ownedParcels.reduce((s, p) => s + p.ironStored, 0);
  const totalStoredFuel = ownedParcels.reduce((s, p) => s + p.fuelStored, 0);
  const totalStoredCrystal = ownedParcels.reduce((s, p) => s + p.crystalStored, 0);
  const hasStored = totalStoredIron > 0 || totalStoredFuel > 0 || totalStoredCrystal > 0;

  const totalAscendPending = pendingAscendTotal(ownedParcels, player.id);
  const hasPending = totalAscendPending > 0.01;

  return (
    <div className={cn("flex flex-col h-full", className)} data-testid="inventory-panel">
      {/* ── Header ── */}
      <div className={cn("p-4", !inPlace && "border-b border-border")}>
        <div className={cn("flex items-center gap-2 mb-3", inPlace && "hidden")}>
          <Package className="w-5 h-5 text-primary" />
          <h2 className="font-display text-lg font-bold uppercase tracking-wide">Inventory</h2>
          <span className="text-xs text-muted-foreground ml-auto font-mono">
            {ownedParcels.length} plot{ownedParcels.length !== 1 ? "s" : ""}
          </span>
        </div>

        {/* Wallet resource balances */}
        <div className="grid grid-cols-3 gap-2 mb-1.5">
          <div className="p-2.5 rounded-md bg-muted/50 text-center">
            <Pickaxe className="w-4 h-4 mx-auto mb-1 text-iron" />
            <span className="font-mono text-lg font-bold tabular-nums block" data-testid="text-wallet-iron">{Math.floor(stores?.iron ?? player.iron).toLocaleString("en-US")}</span>
            <span className="text-[10px] text-muted-foreground font-display uppercase">Iron</span>
          </div>
          <div className="p-2.5 rounded-md bg-muted/50 text-center">
            <Fuel className="w-4 h-4 mx-auto mb-1 text-fuel" />
            <span className="font-mono text-lg font-bold tabular-nums block" data-testid="text-wallet-fuel">{Math.floor(stores?.fuel ?? player.fuel).toLocaleString("en-US")}</span>
            <span className="text-[10px] text-muted-foreground font-display uppercase">Fuel</span>
          </div>
          <div className="p-2.5 rounded-md bg-muted/50 text-center">
            <Gem className="w-4 h-4 mx-auto mb-1 text-crystal" />
            <span className="font-mono text-lg font-bold tabular-nums block" data-testid="text-wallet-crystal">{Math.floor(stores?.crystal ?? player.crystal).toLocaleString("en-US")}</span>
            <span className="text-[10px] text-muted-foreground font-display uppercase">Crystal</span>
          </div>
          {stores && (
            <div className="p-2.5 rounded-md bg-muted/50 text-center">
              <Wheat className="w-4 h-4 mx-auto mb-1 text-lime-300" />
              <span className="font-mono text-lg font-bold tabular-nums block" data-testid="text-wallet-food">{Math.floor(stores.food).toLocaleString("en-US")}</span>
              <span className="text-[10px] text-muted-foreground font-display uppercase">Food</span>
            </div>
          )}
          {stores && (
            <div className="p-2.5 rounded-md bg-muted/50 text-center">
              <FlaskRound className="w-4 h-4 mx-auto mb-1 text-violet-300" />
              <span className="font-mono text-lg font-bold tabular-nums block" data-testid="text-wallet-research">{Math.floor(stores.research).toLocaleString("en-US")}</span>
              <span className="text-[10px] text-muted-foreground font-display uppercase">Research</span>
            </div>
          )}
          <div className="p-2.5 rounded-md bg-muted/50 text-center">
            <Zap className="w-4 h-4 mx-auto mb-1 text-primary" />
            <span className="font-mono text-lg font-bold tabular-nums block" data-testid="text-wallet-frontier">{player.ascend.toLocaleString("en-US", { maximumFractionDigits: 1 })}</span>
            <span className="text-[10px] text-muted-foreground font-display uppercase">ASCEND</span>
          </div>
        </div>

        <p className="mb-3 text-xs leading-snug text-muted-foreground">In your stores, ready to spend. What your bases produce is added when you collect it.</p>

        {/* Rare Mineral Vaults */}
        {((player.xenoriteVault ?? 0) > 0 || (player.voidShardVault ?? 0) > 0 || (player.plasmaCoreVault ?? 0) > 0 || (player.darkMatterVault ?? 0) > 0) && (
          <div className="rounded-md bg-muted/30 p-2.5 mb-3">
            <div className="flex items-center gap-1 mb-1.5">
              <Sparkles className="w-3 h-3 text-amber-400" />
              <span className="text-[10px] font-display uppercase tracking-wide text-muted-foreground">Rare Minerals</span>
            </div>
            <div className="grid grid-cols-4 gap-1.5 text-center">
              <div>
                <span className="font-mono text-sm font-bold text-amber-400 block">{player.xenoriteVault ?? 0}</span>
                <span className="text-[9px] text-muted-foreground uppercase">Xenorite</span>
                <span className="text-[8px] text-muted-foreground block">/50</span>
              </div>
              <div>
                <span className="font-mono text-sm font-bold text-violet-400 block">{player.voidShardVault ?? 0}</span>
                <span className="text-[9px] text-muted-foreground uppercase">Void Shard</span>
                <span className="text-[8px] text-muted-foreground block">/50</span>
              </div>
              <div>
                <span className="font-mono text-sm font-bold text-cyan-400 block">{player.plasmaCoreVault ?? 0}</span>
                <span className="text-[9px] text-muted-foreground uppercase">Plasma Core</span>
                <span className="text-[8px] text-muted-foreground block">/50</span>
              </div>
              <div>
                <span className="font-mono text-sm font-bold text-rose-400 block">{player.darkMatterVault ?? 0}</span>
                <span className="text-[9px] text-muted-foreground uppercase">Dark Matter</span>
                <span className="text-[8px] text-muted-foreground block">/50</span>
              </div>
            </div>
          </div>
        )}

        {/* Loot Boxes — open unopened boxes for rare minerals */}
        {(() => {
          const unopened = (player.lootBoxes ?? []).filter((b) => b.openedAt == null);
          if (unopened.length === 0) return null;
          return (
            <div className="rounded-md bg-amber-500/10 border border-amber-500/20 p-2.5 mb-3">
              <div className="flex items-center gap-1.5 mb-2">
                <Package className="w-3.5 h-3.5 text-amber-400" />
                <span className="text-[10px] font-display uppercase tracking-wide text-amber-400">
                  {unopened.length} Loot Box{unopened.length !== 1 ? "es" : ""}
                </span>
              </div>
              <div className="space-y-1.5">
                {unopened.map((box) => {
                  const opening = openingLootBoxId === box.id;
                  return (
                    <div key={box.id} className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-display uppercase tracking-wide text-amber-300/90 capitalize flex items-center gap-1">
                        <Sparkles className="w-3 h-3" /> {box.tier}
                      </span>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-6 px-2 text-[10px] border-amber-500/40 text-amber-300 hover:bg-amber-500/20"
                        disabled={opening || !!openingLootBoxId || !onOpenLootBox}
                        onClick={() => onOpenLootBox?.(box.id)}
                        data-testid={`button-open-loot-box-${box.id}`}
                      >
                        {opening ? "Opening…" : "Open"}
                      </Button>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })()}

        {/* Action buttons */}
        <div className="flex gap-2">
          {hasStored && (
            <Button
              onClick={onCollectAll}
              disabled={isCollecting}
              className="flex-1 min-w-0 h-auto whitespace-normal py-2 font-display uppercase tracking-wide text-xs"
              data-testid="button-collect-all"
            >
              <ArrowDownToLine className="w-3.5 h-3.5 mr-1.5" />
              {isCollecting ? "Collecting..." : `Collect +${totalStoredIron}Fe +${totalStoredFuel}Fu +${totalStoredCrystal}Cr`}
            </Button>
          )}
        </div>

        {!inPlace && !hasStored && !hasPending && ownedParcels.length > 0 && (
          <p className="text-[10px] text-muted-foreground text-center mt-1">
            Open the side menu (≡) to manage plots and mint tokens
          </p>
        )}
      </div>

      {/* ── Territories header + search ── (a place shows the territories itself) */}
      {!inPlace && <div className="px-4 pt-3 pb-2 shrink-0">
        <div className="flex items-center gap-2 mb-2">
          <span className="text-xs font-display uppercase tracking-wide text-muted-foreground flex-1">
            Your Territories ({ownedParcels.length})
          </span>
        </div>

        {/* Search bar */}
        {ownedParcels.length > 0 && (
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
            <Input
              placeholder="Search by plot ID…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-8 h-8 text-xs font-mono"
              data-testid="input-inventory-plot-search"
            />
          </div>
        )}
      </div>}

      {/* ── Territory list ── */}
      {!inPlace && <ScrollArea className="flex-1 px-4 pb-4">
        <div className="space-y-2">
          {ownedParcels.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">
              <MapPin className="w-8 h-8 mx-auto mb-2 opacity-30" />
              <p className="text-sm">No territories yet</p>
              <p className="text-xs mt-1">Your first one is free. Press &ldquo;Start here&rdquo; on the map.</p>
            </div>
          ) : filteredParcels.length === 0 && searchQuery ? (
            <div className="text-center py-6 text-muted-foreground">
              <Search className="w-6 h-6 mx-auto mb-2 opacity-30" />
              <p className="text-xs">No plots match "{searchQuery}"</p>
            </div>
          ) : (
            filteredParcels.map((p) => (
              <LandCard
                key={p.id}
                parcel={p}
                onSelect={() => onSelectParcel(p.id)}
                onOpenBase={onOpenBase}
              />
            ))
          )}
        </div>
      </ScrollArea>}
    </div>
  );
}
