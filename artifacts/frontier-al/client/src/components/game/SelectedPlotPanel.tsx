/**
 * SelectedPlotPanel — unified plot action surface.
 *
 * Renders the correct variant based on device:
 *  - Mobile  → MobilePlotSheet (slides above BottomNav)
 *  - Desktop → Floating card panel with smart edge-aware positioning
 *
 * This is the primary entry point for all plot interactions:
 * claim, manage, future attack/defend/commander assignment.
 */

import { useState } from "react";
import { X, MapPin, Shield, Trees, Mountain, Flame, Droplets, Snowflake, Zap, GripHorizontal, Minus, Crosshair } from "lucide-react";
import { createPortal } from "react-dom";
import { motion, AnimatePresence, useDragControls } from "framer-motion";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { useIsMobile } from "@/hooks/use-mobile";
import { MobilePlotSheet } from "./MobilePlotSheet";
import { PlotTerminalReadout } from "./PlotTerminalReadout";
import { purchaseButtonLabel, purchaseNote, type PurchaseMode } from "@/lib/purchaseMode";
import { purchaseBlockReason } from "@/lib/purchaseGuard";
import { DEFAULT_DESKTOP_POSITION, type PanelPositionHint } from "@/lib/plotPanelPosition";
import { ZClass } from "@/lib/uiLayers";
import { canWeaponStrike } from "@/lib/plotSurfaces";
import { StrikePanel } from "./globe/StrikePanel";
import { biomeColors } from "@shared/schema";
import type { LandParcel, Player, BiomeType } from "@shared/schema";

// ─── Biome display helpers (shared with MobilePlotSheet) ─────────────────────

const BIOME_ICONS: Record<BiomeType, React.ElementType> = {
  forest: Trees,
  desert: Flame,
  mountain: Mountain,
  plains: MapPin,
  water: Droplets,
  tundra: Snowflake,
  volcanic: Zap,
  swamp: Droplets,
};

const BIOME_LABELS: Record<BiomeType, string> = {
  forest: "Forest",
  desert: "Desert",
  mountain: "Mountain",
  plains: "Plains",
  water: "Ocean",
  tundra: "Tundra",
  volcanic: "Volcanic",
  swamp: "Swamp",
};

function richnessBadge(richness: number): { label: string; className: string } {
  if (richness >= 80) return { label: "Rich", className: "bg-yellow-500/20 text-yellow-400 border-yellow-500/30" };
  if (richness >= 50) return { label: "Moderate", className: "bg-blue-500/20 text-blue-400 border-blue-500/30" };
  return { label: "Sparse", className: "bg-muted/50 text-muted-foreground border-border" };
}

// ─── Props ────────────────────────────────────────────────────────────────────

export interface SelectedPlotPanelProps {
  parcel: LandParcel;
  player: Player | null;
  isOpen: boolean;

  onClaim: () => void;
  isClaiming: boolean;
  isWalletConnected: boolean;
  /** Which chain, and whether payment is taken. */
  purchaseMode: PurchaseMode;

  /** Opens the full LandSheet for owned plots */
  onOpenFullSheet?: () => void;

  onClose: () => void;

  /**
   * Mobile-only: close the bottom sheet without clearing the selected parcel.
   * Falls back to `onClose` for desktop or when not provided.
   */
  onSheetClose?: () => void;

  /**
   * Optional hint for smart desktop panel positioning.
   * Pass normalised (0–1) plot screen-space coordinates.
   */
  positionHint?: PanelPositionHint;
}

// ─── Desktop Panel ────────────────────────────────────────────────────────────

function DesktopPlotPanel({
  parcel,
  player,
  isOpen,
  onClaim,
  isClaiming,
  isWalletConnected,
  purchaseMode,
  onOpenFullSheet,
  onClose,
  positionHint,
}: SelectedPlotPanelProps) {
  const isOwnedByPlayer = !!player && parcel.ownerId === player.id;
  const isEnemyOwned = !!parcel.ownerId && parcel.ownerId !== player?.id;
  const isUnclaimed = !parcel.ownerId;

  const BiomeIcon = BIOME_ICONS[parcel.biome] ?? MapPin;
  const biomeColor = biomeColors[parcel.biome] ?? "#555";
  const biomeLabel = BIOME_LABELS[parcel.biome] ?? parcel.biome;
  const { label: richnessLabel, className: richnessClass } = richnessBadge(parcel.richness);

  const claimPrice = parcel.purchasePriceAlgo;
  const priceLabel = claimPrice !== null ? `${claimPrice} ALGO` : "—";

  // Use default top-right position when no hint
  const cssPosition = DEFAULT_DESKTOP_POSITION;

  // Minimized state — collapses the card to a small glowing chip that pops
  // back out on click, instead of the card being a stationary fixture. Resets
  // whenever a *different* plot is selected so re-selecting always shows the
  // full card first.
  const [minimized, setMinimized] = useState(false);
  const [lastPlotId, setLastPlotId] = useState(parcel.id);
  if (parcel.id !== lastPlotId) {
    setLastPlotId(parcel.id);
    setMinimized(false);
  }

  // Drag is scoped to the header handle only (dragListener={false} +
  // dragControls), so the scrollable body and buttons stay fully clickable —
  // only grabbing the header moves the card.
  const dragControls = useDragControls();

  // Held as a plot id so selecting another plot closes the strike window.
  const [strikingPlotId, setStrikingPlotId] = useState<string | null>(null);

  let ownershipBadge: { label: string; className: string };
  if (isOwnedByPlayer) {
    ownershipBadge = { label: "Owned by You", className: "bg-green-500/20 text-green-400 border-green-500/30" };
  } else if (isEnemyOwned) {
    ownershipBadge = { label: parcel.ownerType === "ai" ? "AI Territory" : "Enemy Territory", className: "bg-red-500/20 text-red-400 border-red-500/30" };
  } else {
    ownershipBadge = { label: "Unclaimed", className: "bg-emerald-500/15 text-emerald-400 border-emerald-500/25" };
  }

  if (typeof document === "undefined") return null;

  // Portal to <body> so the card has its OWN stacking context and can never be
  // trapped behind an ancestor's transform/blur or the right tab rail.
  return createPortal(
    <>
    <AnimatePresence>
      {isOpen && minimized && (
        <motion.button
          key={`chip-${parcel.id}`}
          onClick={() => setMinimized(false)}
          className={cn("hidden md:flex fixed items-center justify-center rounded-full", ZClass.selectedPlotPanel)}
          style={{
            ...cssPosition,
            width: 52, height: 52,
            background: `radial-gradient(circle, ${biomeColor}40 0%, rgba(8,12,20,0.9) 75%)`,
            border: `1.5px solid ${biomeColor}`,
            boxShadow: `0 0 18px ${biomeColor}80, 0 0 36px ${biomeColor}30`,
          }}
          initial={{ opacity: 0, scale: 0.4 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.4 }}
          whileHover={{ scale: 1.12 }}
          whileTap={{ scale: 0.94 }}
          transition={{ type: "spring", stiffness: 500, damping: 28 }}
          aria-label={`Reopen ${biomeLabel} plot ${parcel.plotId} panel`}
          data-testid="selected-plot-panel-chip"
        >
          <BiomeIcon className="w-5 h-5" style={{ color: biomeColor }} />
        </motion.button>
      )}

      {isOpen && !minimized && (
        <motion.div
          key={`panel-${parcel.id}`}
          drag
          dragControls={dragControls}
          dragListener={false}
          dragMomentum={false}
          dragElastic={0.08}
          className={cn(
            "hidden md:flex fixed flex-col w-80",
            ZClass.selectedPlotPanel,
            "bg-card/95 backdrop-blur-md border rounded-2xl overflow-hidden max-h-[calc(100vh-120px)]"
          )}
          style={{ ...cssPosition, borderColor: `${biomeColor}55`, boxShadow: `0 0 30px ${biomeColor}25, 0 12px 40px rgba(0,0,0,0.5)` }}
          initial={{ opacity: 0, scale: 0.95, y: -8 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: -8 }}
          whileHover={{ scale: 1.008 }}
          transition={{ type: "spring", stiffness: 400, damping: 35 }}
          data-testid="selected-plot-panel-desktop"
        >
          {/* Header — grab anywhere here to drag the card around the screen */}
          <div
            onPointerDown={(e) => dragControls.start(e)}
            className="flex items-center justify-between px-4 py-3 border-b border-border/50 flex-shrink-0 cursor-grab active:cursor-grabbing select-none"
            style={{ borderLeftColor: biomeColor, borderLeftWidth: 3 }}
          >
            <div className="flex items-center gap-2 min-w-0">
              <GripHorizontal className="w-3.5 h-3.5 text-muted-foreground/50 shrink-0" />
              <div
                className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
                style={{ backgroundColor: `${biomeColor}33` }}
              >
                <BiomeIcon className="w-4.5 h-4.5" style={{ color: biomeColor }} />
              </div>
              <div className="min-w-0">
                <p className="font-display uppercase tracking-wider text-sm font-semibold text-foreground truncate">
                  {biomeLabel} Plot #{parcel.plotId}
                </p>
                <p className="text-[10px] text-muted-foreground font-mono">
                  {parcel.lat.toFixed(2)}°, {parcel.lng.toFixed(2)}°
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => setMinimized(true)}
                className="w-7 h-7 rounded-full flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-colors"
                aria-label="Minimize panel"
                data-testid="button-minimize-plot-panel"
              >
                <Minus className="w-4 h-4" />
              </button>
              <button
                onPointerDown={(e) => e.stopPropagation()}
                onClick={onClose}
                className="w-7 h-7 rounded-full flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-colors"
                aria-label="Close panel"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Body */}
          <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3 min-h-0">
            {/* Badges */}
            <div className="flex items-center gap-2 flex-wrap">
              <Badge variant="outline" className={cn("text-[10px] font-mono uppercase", ownershipBadge.className)}>
                {ownershipBadge.label}
              </Badge>
              <Badge variant="outline" className={cn("text-[10px] font-mono uppercase", richnessClass)}>
                {richnessLabel} Yield
              </Badge>
              {parcel.isSubdivided && (
                <Badge variant="outline" className="text-[10px] font-mono uppercase bg-purple-500/15 text-purple-400 border-purple-500/25">
                  Subdivided
                </Badge>
              )}
            </div>

            {/* Resource yields */}
            <div className="grid grid-cols-3 gap-1.5">
              <div className="bg-muted/30 rounded-lg p-2 text-center">
                <p className="text-[9px] uppercase tracking-wide text-muted-foreground font-display">Iron</p>
                <p className="text-xs font-mono font-semibold text-orange-400">{(parcel.richness * 0.01).toFixed(2)}</p>
              </div>
              <div className="bg-muted/30 rounded-lg p-2 text-center">
                <p className="text-[9px] uppercase tracking-wide text-muted-foreground font-display">Fuel</p>
                <p className="text-xs font-mono font-semibold text-blue-400">{(parcel.richness * 0.008).toFixed(2)}</p>
              </div>
              <div className="bg-muted/30 rounded-lg p-2 text-center">
                <p className="text-[9px] uppercase tracking-wide text-muted-foreground font-display">Crystal</p>
                <p className="text-xs font-mono font-semibold text-purple-400">{(parcel.richness * 0.005).toFixed(2)}</p>
              </div>
            </div>

            {/* Defense */}
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Shield className="w-3.5 h-3.5" />
              <span>Defense Level {parcel.defenseLevel}</span>
            </div>

            {/* Pricing block — unclaimed */}
            {isUnclaimed && (
              <div className="rounded-xl p-3 border bg-muted/20 border-border">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-display">
                      Purchase Price
                    </p>
                    <p className="text-xl font-display font-bold text-foreground">
                      {priceLabel}
                    </p>
                    <p className="mt-0.5 text-[10px] text-muted-foreground" data-testid="purchase-note">
                      {purchaseNote(purchaseMode)}
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* Command terminal — live AI briefing, replaces the old static
                "Your Territory"/"Hostile Territory" hint blocks. */}
            <PlotTerminalReadout plotId={parcel.plotId} ownerId={parcel.ownerId} />
          </div>

          {/* CTA — always visible at panel bottom */}
          <div className="flex-shrink-0 px-4 pb-4 pt-2 border-t border-border/50 bg-card/90 space-y-2">
            {isUnclaimed && player && isWalletConnected && (
              <Button
                size="lg"
                className="w-full font-display uppercase tracking-widest bg-primary hover:bg-primary/90"
                onClick={onClaim}
                disabled={isClaiming || purchaseBlockReason(parcel) !== null}
                data-testid="desktop-panel-claim-btn"
              >
                {isClaiming ? (
                  <span className="flex items-center gap-2">
                    <span className="w-4 h-4 rounded-full border-2 border-white/30 border-t-white animate-spin" />
                    Purchasing…
                  </span>
                ) : (
                  purchaseButtonLabel(claimPrice, purchaseMode)
                )}
              </Button>
            )}

            {isUnclaimed && (!player || !isWalletConnected) && (
              <Button size="lg" variant="outline" className="w-full font-display uppercase tracking-widest" disabled>
                Connect Wallet to Purchase
              </Button>
            )}

            {isOwnedByPlayer && onOpenFullSheet && (
              <Button
                size="lg"
                variant="outline"
                className="w-full font-display uppercase tracking-widest"
                onClick={onOpenFullSheet}
                data-testid="desktop-panel-manage-btn"
              >
                Manage Plot
              </Button>
            )}

            {canWeaponStrike(parcel.ownerId, player?.id ?? null) && (
              <Button
                size="lg"
                variant="outline"
                className="w-full font-display uppercase tracking-widest border-red-500/40 text-red-400 hover:bg-red-500/10"
                onClick={() => setStrikingPlotId(parcel.id)}
                data-testid="desktop-panel-strike-btn"
              >
                <Crosshair className="w-4 h-4 mr-2" /> Weapon Strike
              </Button>
            )}

            {isEnemyOwned && onOpenFullSheet && (
              <Button
                size="lg"
                variant="outline"
                className="w-full font-display uppercase tracking-widest border-red-500/40 text-red-400 hover:bg-red-500/10"
                onClick={onOpenFullSheet}
                data-testid="desktop-panel-attack-btn"
              >
                Attack
              </Button>
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
    {/* Outside the draggable card, whose transform would trap the fixed overlay. */}
    {isOpen && strikingPlotId === parcel.id && player && (
      <StrikePanel playerId={player.id} target={parcel} onClose={() => setStrikingPlotId(null)} />
    )}
    </>,
    document.body,
  );
}

// ─── Unified component ────────────────────────────────────────────────────────

/**
 * SelectedPlotPanel renders the correct variant automatically:
 * - Mobile: MobilePlotSheet (above BottomNav, z-55)
 * - Desktop: floating card (top-right, z-55)
 */
export function SelectedPlotPanel(props: SelectedPlotPanelProps) {
  const isMobile = useIsMobile();
  // Mobile bottom sheet uses the sheet-only close handler so tapping its X
  // or backdrop dismisses the sheet while keeping the globe peek card.
  const sheetOnClose = props.onSheetClose ?? props.onClose;

  if (isMobile) {
    return (
      <MobilePlotSheet
        parcel={props.parcel}
        player={props.player}
        isOpen={props.isOpen}
        onClaim={props.onClaim}
        isClaiming={props.isClaiming}
        isWalletConnected={props.isWalletConnected}
        purchaseMode={props.purchaseMode}
        onOpenFullSheet={props.onOpenFullSheet}
        onClose={sheetOnClose}
      />
    );
  }

  return <DesktopPlotPanel {...props} />;
}
