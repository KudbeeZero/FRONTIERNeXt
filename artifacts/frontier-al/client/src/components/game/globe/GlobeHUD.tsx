/**
 * GlobeHUD — all HTML overlay UI rendered outside the R3F Canvas:
 *   GlobeHUD       — telemetry readout, REC indicator, classification watermark
 *   GlobeCompass   — animated compass rose polling OrbitControls azimuth via rAF
 *   PlayerLegend   — "YOU" faction colour indicator
 *   ParcelHUD      — selected parcel info card with action buttons
 */

import { useRef, useEffect, useState } from "react";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import type { LandParcel, Player } from "@shared/schema";
import { Sword, HardHat, Factory, Zap, Gift, Crosshair } from "lucide-react";
import { useChainHealth } from "@/hooks/useGameSocket";
import { effectiveInCustody } from "@/lib/devSession";
import { StrikePanel } from "./StrikePanel";
import { purchaseButtonLabel, type PurchaseMode } from "@/lib/purchaseMode";
import { purchaseBlockReason } from "@/lib/purchaseGuard";
import { ascendRatePerDay } from "@/lib/ascendPending";

// ── GlobeHUD ──────────────────────────────────────────────────────────────────

interface GlobeHUDProps {
  activeBattleCount: number;
  replayTime?: number;
}

export function GlobeHUD({ activeBattleCount, replayTime }: GlobeHUDProps) {
  const now = replayTime ?? Date.now();
  const utc = new Date(now).toISOString().slice(11, 19) + " UTC";
  const chainHealth = useChainHealth();

  // Derive display values from chain health
  const chainOk = chainHealth?.ok ?? null;
  const chainColor = chainOk === null
    ? "rgba(0,229,255,0.35)"   // unknown — muted cyan (no data yet)
    : chainOk
      ? "#00ff6a"               // healthy — green
      : "#ff1744";              // degraded — red
  const chainLabel = chainOk === null ? "CHAIN: —" : chainOk ? "CHAIN: NOMINAL" : "CHAIN: DEGRADED";
  const chainRound = chainHealth?.algorand?.lastRound
    ? `BLK ${chainHealth.algorand.lastRound.toLocaleString()}`
    : null;

  return (
    <>
      {/* Bottom-left telemetry */}
      <div
        className="absolute bottom-28 left-4 z-20 pointer-events-none select-none"
        style={{ fontFamily: "monospace", fontSize: 9, letterSpacing: "0.15em", lineHeight: "1.8", color: "rgba(0,229,255,0.55)" }}
      >
        <div>38P NS 3942 7798</div>
        <div>22.14°N 045°21'37.73&quot;E</div>
      </div>

      {/* Bottom-right telemetry + chain health indicator */}
      <div
        className="absolute bottom-28 right-4 z-20 pointer-events-none select-none text-right"
        style={{ fontFamily: "monospace", fontSize: 9, letterSpacing: "0.15em", lineHeight: "1.8", color: "rgba(0,229,255,0.55)" }}
      >
        <div>GSD: 1404.42M NIIR</div>
        <div>ALT: 3745115M SUN: -20</div>
        {/* Chain health row — appears below the static telemetry */}
        <div
          style={{
            marginTop: 4,
            display: "flex",
            alignItems: "center",
            justifyContent: "flex-end",
            gap: 5,
          }}
        >
          <span
            style={{
              width: 5, height: 5, borderRadius: "50%",
              background: chainColor,
              display: "inline-block",
              boxShadow: chainOk ? `0 0 6px ${chainColor}` : undefined,
              animation: chainOk === null ? undefined : "pulse 2s infinite",
            }}
          />
          <span style={{ color: chainColor, letterSpacing: "0.2em" }}>{chainLabel}</span>
          {chainRound && (
            <span style={{ color: "rgba(0,229,255,0.35)", marginLeft: 4 }}>{chainRound}</span>
          )}
        </div>
      </div>

      {/* Top-right: REC indicator + timestamp */}
      <div
        className="absolute top-4 right-4 z-20 pointer-events-none select-none flex items-center gap-2"
        style={{ fontFamily: "monospace", fontSize: 9, letterSpacing: "0.15em", color: "rgba(0,229,255,0.5)" }}
      >
        {activeBattleCount > 0 && (
          <span style={{ color: "#ff1744", display: "flex", alignItems: "center", gap: 4 }}>
            <span style={{
              width: 6, height: 6, borderRadius: "50%", background: "#ff1744",
              display: "inline-block", animation: "pulse 1.2s infinite"
            }} />
            REC
          </span>
        )}
        <span>{utc}</span>
      </div>

      {/* Top-left: classification watermark */}
      <div
        className="absolute top-4 left-20 z-20 pointer-events-none select-none"
        style={{ fontFamily: "monospace", fontSize: 8, letterSpacing: "0.25em", color: "rgba(0,229,255,0.35)" }}
      >
        <div>CRET // SI-TK // NOFORN</div>
        <div>176 OPS-4179</div>
      </div>
    </>
  );
}

// ── GlobeCompass ──────────────────────────────────────────────────────────────

export function GlobeCompass({ controlsRef }: { controlsRef: { current: OrbitControlsImpl } }) {
  const needleRef = useRef<HTMLDivElement>(null);
  const labelRef  = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    let raf: number;
    const tick = () => {
      const ctrl = controlsRef.current;
      if (ctrl && needleRef.current && labelRef.current) {
        const az  = ctrl.getAzimuthalAngle();
        const deg = ((az * 180 / Math.PI) % 360 + 360) % 360;
        needleRef.current.style.transform = `rotate(${deg}deg)`;
        const dirs = ["N","NE","E","SE","S","SW","W","NW"];
        labelRef.current.textContent = dirs[Math.round(deg / 45) % 8];
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [controlsRef]);

  return (
    <div
      style={{
        position: "absolute", top: 36, right: 12, zIndex: 30,
        display: "flex", flexDirection: "column", alignItems: "center", gap: 2,
        pointerEvents: "none", userSelect: "none",
      }}
    >
      <div style={{ position: "relative", width: 44, height: 44 }}>
        {(["N","E","S","W"] as const).map((d, i) => {
          const angle = i * 90;
          const r = 16;
          const x = 22 + r * Math.sin(angle * Math.PI / 180);
          const y = 22 - r * Math.cos(angle * Math.PI / 180);
          return (
            <span key={d} style={{
              position: "absolute", left: x, top: y,
              transform: "translate(-50%,-50%)",
              fontSize: 8, fontFamily: "monospace", fontWeight: "bold", letterSpacing: "0.05em",
              color: d === "N" ? "#ff4444" : "rgba(0,229,255,0.7)",
            }}>{d}</span>
          );
        })}
        <div ref={needleRef} style={{
          position: "absolute", inset: 0,
          display: "flex", alignItems: "center", justifyContent: "center",
          transformOrigin: "center",
        }}>
          <div style={{
            width: 2, height: 20, borderRadius: 1,
            background: "linear-gradient(to bottom, #ff4444 50%, rgba(0,229,255,0.5) 50%)",
          }} />
        </div>
        <div style={{
          position: "absolute", left: "50%", top: "50%",
          width: 4, height: 4, borderRadius: "50%",
          background: "rgba(0,229,255,0.9)",
          transform: "translate(-50%,-50%)",
        }} />
      </div>
      <span ref={labelRef} style={{
        fontSize: 8, fontFamily: "monospace", letterSpacing: "0.2em",
        color: "rgba(0,229,255,0.7)",
      }}>N</span>
    </div>
  );
}

// ── PlayerLegend ──────────────────────────────────────────────────────────────

export function PlayerLegend() {
  return (
    // TODO(test/mobile): pointer-events passthrough is covered by the manual
    // checklist in client/docs/testing/mobile-globe-regression-checklist.md.
    <div className="absolute top-4 left-4 z-20 flex flex-col gap-1.5 pointer-events-none select-none">
      <div className="flex items-center gap-2 px-2.5 py-1 rounded-md backdrop-blur-md"
        style={{ background: "#00ff6a12", border: "1px solid #00ff6a30" }}>
        <div className="w-2 h-2 rounded-full" style={{ background: "#00ff6a", boxShadow: "0 0 6px #00ff6a" }} />
        <span className="text-[10px] font-mono tracking-widest uppercase text-green-400">YOU</span>
      </div>
    </div>
  );
}

// ── ParcelHUD ─────────────────────────────────────────────────────────────────

interface ParcelHUDProps {
  /** What buying will really do, for the button label. */
  purchaseMode: PurchaseMode;
  parcel: LandParcel;
  currentPlayerId: string | null;
  playerMap: Map<string, Player>;
  onAttack?: () => void;
  /** Opens Base Management for this plot (mining and production live there). */
  onOpenBase?: () => void;
  onBuild?: () => void;
  onPurchase?: () => void;
  onParcelSelect: (id: string) => void;
  nftInfo?: { assetId: number; inCustody: boolean } | null;
  onDeliverNft?: () => void;
  isDeliveringNft?: boolean;
}

export function ParcelHUD({ purchaseMode, parcel, currentPlayerId, playerMap, onAttack, onOpenBase, onBuild, onPurchase, onParcelSelect, nftInfo, onDeliverNft, isDeliveringNft }: ParcelHUDProps) {
  const isPlayer = parcel.ownerId === currentPlayerId;
  const isUnclaimed = !parcel.ownerId;
  const [striking, setStriking] = useState(false);

  const accentColor = isPlayer ? "#00ff6a"
    : parcel.ownerId ? "#ff6e40"
    : "#4fc3f7";

  const statusLabel = isPlayer ? "SECURED"
    : parcel.ownerId ? "HOSTILE"
    : "UNCLAIMED";

  const hasSubParcels = parcel.isSubdivided && Array.isArray(parcel.subParcelOwnerIds);

  return (
    <div
      className="absolute z-30 pointer-events-none"
      style={{
        // Clears the top bar and the top-centre event cards. (This offset once cleared the
        // retired ObjectiveHud banner; kept so the plot card does not jump for players.)
        top: 130,
        right: 16,
        width: "min(300px, calc(100vw - 32px))",
        maxHeight: "calc(100vh - 210px)",
        display: "flex",
        flexDirection: "column",
      }}
    >
      <div
        className="pointer-events-auto flex flex-col gap-3 rounded-2xl p-4 backdrop-blur-xl shadow-2xl animate-in fade-in zoom-in-95 duration-200"
        style={{
          background: "rgba(4, 8, 20, 0.92)",
          border: `1px solid ${accentColor}40`,
          boxShadow: `0 0 40px ${accentColor}18, inset 0 1px 0 ${accentColor}20`,
          overflowY: "auto",
          maxHeight: "inherit",
        }}
      >
        {/* Header */}
        <div className="flex justify-between items-start flex-shrink-0">
          <div>
            <div className="text-[9px] tracking-[0.3em] uppercase mb-0.5" style={{ color: `${accentColor}99` }}>
              Plot #{parcel.plotId}
            </div>
            <div className="text-base font-mono font-bold uppercase tracking-wider text-white">
              {parcel.biome} Zone
            </div>
          </div>
          <div className="flex items-center gap-2">
            <div
              className="text-[9px] px-2 py-1 rounded tracking-widest uppercase font-mono"
              style={{ color: accentColor, background: `${accentColor}15`, border: `1px solid ${accentColor}40` }}
            >
              {statusLabel}
            </div>
            <button
              onClick={() => onParcelSelect("")}
              className="text-white/40 hover:text-white/80 transition-colors text-base leading-none font-mono"
              style={{ lineHeight: 1 }}
            >✕</button>
          </div>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-3 gap-2 text-center flex-shrink-0">
          {[
            { label: "Defense",  value: parcel.defenseLevel },
            { label: "Richness", value: parcel.richness },
            { label: "ASCEND/d",  value: ascendRatePerDay(parcel).toFixed(1) },
          ].map(({ label, value }) => (
            <div key={label} className="rounded-lg py-1.5"
              style={{ background: `${accentColor}0a`, border: `1px solid ${accentColor}18` }}>
              <div className="text-[9px] uppercase tracking-widest mb-0.5" style={{ color: `${accentColor}70` }}>{label}</div>
              <div className="text-sm font-mono font-bold" style={{ color: accentColor }}>{value}</div>
            </div>
          ))}
        </div>

        {/* Price row for unclaimed parcels */}
        {isUnclaimed && parcel.purchasePriceAlgo !== null && parcel.purchasePriceAlgo !== undefined && (
          <div
            className="flex items-center justify-between px-3 py-2 rounded-lg flex-shrink-0"
            style={{ background: "#4fc3f70a", border: "1px solid #4fc3f725" }}
          >
            <span className="text-[9px] uppercase tracking-widest font-mono" style={{ color: "#4fc3f799" }}>Acquisition Cost</span>
            <span className="text-sm font-mono font-bold" style={{ color: "#4fc3f7" }}>
              {parcel.purchasePriceAlgo} ALGO
            </span>
          </div>
        )}

        {/* Sub-parcel grid */}
        {hasSubParcels && (
          <div className="flex-shrink-0">
            <div className="text-[9px] uppercase tracking-widest mb-2 font-mono" style={{ color: `${accentColor}70` }}>
              Sub-Parcels (3×3)
            </div>
            <div className="grid grid-cols-3 gap-1">
              {(parcel.subParcelOwnerIds ?? []).map((ownerId, idx) => {
                const owner = ownerId ? playerMap.get(ownerId) : null;
                const isMe = ownerId === currentPlayerId;
                const cellColor = !ownerId ? "#334466"
                  : isMe ? "#00ff6a"
                  : "#ff6e40";
                return (
                  <div
                    key={idx}
                    className="rounded py-1.5 text-center"
                    style={{ background: `${cellColor}18`, border: `1px solid ${cellColor}40` }}
                  >
                    <div className="text-[8px] font-mono uppercase truncate px-1" style={{ color: cellColor }}>
                      {!ownerId ? "FREE" : isMe ? "MINE" : (owner?.name?.slice(0, 6) ?? "TAKEN")}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Action buttons — always at the end, always reachable */}
        <div className="grid grid-cols-2 gap-2 flex-shrink-0">
          {isPlayer ? (
            <>
              <button onClick={onOpenBase}
                data-testid="parcel-hud-open-base"
                className="flex items-center justify-center gap-1.5 h-9 rounded-lg text-[11px] font-mono uppercase tracking-widest transition-all hover:scale-[1.02] active:scale-95"
                style={{ background: "#00ff6a12", border: "1px solid #00ff6a35", color: "#00ff6a" }}>
                <Factory className="w-3.5 h-3.5" /> Base
              </button>
              <button onClick={onBuild}
                className="flex items-center justify-center gap-1.5 h-9 rounded-lg text-[11px] font-mono uppercase tracking-widest transition-all hover:scale-[1.02] active:scale-95"
                style={{ background: "#4fc3f712", border: "1px solid #4fc3f735", color: "#4fc3f7" }}>
                <HardHat className="w-3.5 h-3.5" /> Develop
              </button>
              {effectiveInCustody(nftInfo?.inCustody) && (
                <button
                  onClick={onDeliverNft}
                  disabled={isDeliveringNft}
                  className="col-span-2 flex items-center justify-center gap-1.5 h-9 rounded-lg text-[11px] font-mono uppercase tracking-widest transition-all hover:scale-[1.02] active:scale-95 disabled:opacity-50 disabled:pointer-events-none"
                  style={{ background: "#00e5ff12", border: "1px solid #00e5ff40", color: "#00e5ff" }}
                >
                  <Gift className="w-3.5 h-3.5" />
                  {isDeliveringNft ? "Delivering..." : "Claim Plot NFT"}
                </button>
              )}
            </>
          ) : parcel.ownerId ? (
            <>
              <button onClick={onAttack}
                className="col-span-2 flex items-center justify-center gap-2 h-10 rounded-lg text-[11px] font-mono uppercase tracking-widest transition-all hover:scale-[1.02] active:scale-95"
                style={{ background: `${accentColor}18`, border: `1px solid ${accentColor}50`, color: accentColor, boxShadow: `0 0 20px ${accentColor}20` }}>
                <Sword className="w-4 h-4" /> Initiate Invasion
              </button>
              {currentPlayerId && (
                <button onClick={() => setStriking(true)}
                  className="col-span-2 flex items-center justify-center gap-2 h-9 rounded-lg text-[11px] font-mono uppercase tracking-widest transition-all hover:scale-[1.02] active:scale-95"
                  style={{ background: "#ff5a5a12", border: "1px solid #ff5a5a45", color: "#ff7a7a" }}>
                  <Crosshair className="w-3.5 h-3.5" /> Weapon Strike
                </button>
              )}
              {striking && currentPlayerId && (
                <StrikePanel
                  playerId={currentPlayerId}
                  target={parcel}
                  accentColor="#ff5a5a"
                  onClose={() => setStriking(false)}
                />
              )}
            </>
          ) : (
            <button
              onClick={onPurchase}
              disabled={purchaseBlockReason(parcel) !== null}
              className="disabled:opacity-40 disabled:cursor-not-allowed col-span-2 flex flex-col items-center justify-center gap-0.5 h-12 rounded-lg text-[11px] font-mono uppercase tracking-widest transition-all hover:scale-[1.02] active:scale-95"
              style={{ background: "#4fc3f712", border: "1px solid #4fc3f740", color: "#4fc3f7" }}
            >
              <span className="flex items-center gap-2">
                <Zap className="w-4 h-4" /> {purchaseButtonLabel(parcel.purchasePriceAlgo ?? null, purchaseMode)}
              </span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
