/**
 * PlanetGlobe — FRONTIER 3D globe orchestrator.
 * Wires props, mounts sub-components, and renders the Canvas.
 * Scene internals live in ./globe/ and hooks in @/hooks/.
 */

import { plotLookup } from "@/lib/plotIndex";
import * as THREE from "three";
import { latLngToVec3 } from "@/lib/globe/globeUtils";
import type { GroundSite } from "@/lib/globe/groundTint";
import { useDevMode } from "@/lib/devMode";
import { lazy, Suspense, useRef, useMemo, useState, useEffect } from "react";
import { LIVING } from "@/lib/living/flag";
import { leaveInspect, useInspect } from "@/lib/globe/inspect";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { warmShaders } from "@/lib/globe/warmShaders";
import { graphicsChoice, reportFrames, useGraphics } from "@/lib/globe/graphics";
import { OrbitControls } from "@react-three/drei";
import { useQuery } from "@tanstack/react-query";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import type { LandParcel, Player, Battle, OrbitalEvent } from "@shared/schema";
import type { WorldEvent } from "@shared/worldEvents";
import { GlobeEventOverlays } from "./GlobeEventOverlays";
import { GLOBE_RADIUS } from "@/lib/globe/globeConstants";
import { resolveApiUrl } from "@/lib/queryClient";
import { StarField }           from "./globe/StarField";
import { GlobeTerrain }        from "./globe/GlobeTerrain";
import { GlobeAtmosphere }     from "./globe/GlobeAtmosphere";
import { GlobeClouds }         from "./globe/GlobeClouds";
import { SelectionMarker }     from "./globe/SelectionMarker";
import { MIN_DISTANCE, MAX_DISTANCE } from "@/lib/globe/flight";
import { getPlotColor } from "@/lib/globe/globeUtils";
import { PlotOverlay, SubParcelOverlay } from "./globe/GlobeParcels";
import { ObserverLayer } from "./globe/ObserverLayer";
import { useVisualPrefs } from "@/hooks/useVisualPrefs";
import { BattleArcs, MiningPulseLayer, OrbitalZoneLayer, SatelliteOrbitLayer } from "./globe/GlobeEvents";
import { LiveWeaponLayer } from "./globe/LiveWeaponLayer";
import { GlobeLiveEvents } from "./globe/GlobeLiveEvents";
import { GlobeBattleSequence } from "./globe/GlobeBattleSequence";
import { GlobeShieldDome } from "./globe/GlobeShieldDome";
import { GlobeBattleScars } from "./globe/GlobeBattleScars";
import { BattleCalloutHUD } from "./globe/BattleCalloutHUD";
import { GlobeIncomingTelegraph } from "./globe/GlobeIncomingTelegraph";
import { GlobeMusterLayer } from "./globe/GlobeMusterLayer";
import { GlobeCinematicCamera } from "./globe/GlobeCinematicCamera";
import { BattleSoundLayer } from "./globe/BattleSoundLayer";
import { useContextRecovery } from "@/lib/globe/contextRecovery";
import { AttackPathPreview } from "./globe/AttackPathPreview";
import { GlobeHUD, GlobeCompass, PlayerLegend, ParcelHUD } from "./globe/GlobeHUD";
import { GlobeColorSettings } from "./globe/GlobeColorSettings";
import { CameraLevels } from "./globe/CameraLevels";
import { CameraController } from "@/hooks/useGlobeCamera";
import { factionColor } from "@/lib/battle/factionColor";
import type { BattleScarRecord } from "@/lib/battle/battleScars";

interface BattleHistoryRecord {
  id: string;
  attackerName: string;
  defenderName: string;
  plotId: number;
  outcome: "attacker_wins" | "defender_wins";
  attackerPower: number;
  defenderPower: number;
  resolvedAt: number;
}

/** Seeds GlobeBattleScars from the existing public battle-history endpoint. */
function useBattleScarSeed(): BattleScarRecord[] {
  const { data } = useQuery<{ battles: BattleHistoryRecord[] }>({
    queryKey: ["/api/battles/history", "scars-seed"],
    queryFn: () =>
      fetch(resolveApiUrl("/api/battles/history?limit=50")).then((r) => r.json()),
    staleTime: 60_000,
  });
  return useMemo(() => {
    if (!data?.battles) return [];
    return data.battles.map((b): BattleScarRecord => {
      const captured = b.outcome === "attacker_wins";
      return {
        battleId: b.id,
        plotId: b.plotId,
        outcome: b.outcome,
        attackerPower: b.attackerPower,
        defenderPower: b.defenderPower,
        resolvedAt: b.resolvedAt,
        color: captured
          ? factionColor(b.attackerName)
          : factionColor(b.defenderName === "Unclaimed" ? null : b.defenderName),
      };
    });
  }, [data]);
}

export type { LivePulse } from "@/lib/globe/globeTypes";

import { GlobeBases } from "./globe/GlobeBases";
import { useTerritoryMap } from "@/hooks/useTerritory";
import type { MapBase } from "@shared/territory";
import type { PurchaseMode } from "@/lib/purchaseMode";

// Living Architecture, off by default: with the flag off neither file is part of what the browser loads.
const LivingBases = LIVING ? lazy(() => import("./globe/LivingBases")) : null;
const InspectOverlay = LIVING ? lazy(() => import("./globe/InspectOverlay")) : null;

// ── Types ─────────────────────────────────────────────────────────────────────

import type { LivePulse } from "@/lib/globe/globeTypes";

interface SceneProps {
  drills: boolean;
  parcels: LandParcel[];
  players: Player[];
  currentPlayerId: string | null;
  selectedPlotId: string | null;
  onPlotSelect: (parcelId: string) => void;
  controlsRef: React.RefObject<OrbitControlsImpl>;
  targetLat: number | null;
  targetLng: number | null;
  battles: Battle[];
  livePulses: LivePulse[];
  orbitalEvents: OrbitalEvent[];
  replayEvents?: WorldEvent[];
  replayTime?: number;
  replayVisibleTypes?: Set<string>;
  streamMode?: boolean;
  flyRequestId?: number;
  returnRequestId?: number;
  onReturnAvailable?: (available: boolean) => void;
  onObserverOffset?: (ms: number) => void;
  battleScarSeed: BattleScarRecord[];
  plannerOriginParcel?: LandParcel | null;
  plannerTargetParcel?: LandParcel | null;
  bases: MapBase[];
}

// ── Scene ─────────────────────────────────────────────────────────────────────

function Scene({
  drills,
  parcels, players, currentPlayerId, selectedPlotId, onPlotSelect,
  controlsRef, targetLat, targetLng, battles, livePulses, orbitalEvents,
  replayEvents, replayTime, replayVisibleTypes, streamMode, flyRequestId, returnRequestId, onReturnAvailable,
  onObserverOffset, battleScarSeed, plannerOriginParcel, plannerTargetParcel, bases,
}: SceneProps) {
  const prefs = useVisualPrefs(), graphicsNow = useGraphics();
  // The same colour as the owner's tiles.
  const colourOf = useMemo(() => {
    const plots = plotLookup(parcels).byId;
    const custom = { player: new THREE.Color(prefs.territoryColor), enemy: new THREE.Color(prefs.enemyColor) };
    return (parcelId: string) => {
      const plot = plots.get(parcelId);
      return getPlotColor(plot, currentPlayerId, custom, plot?.effectiveFaction ?? null);
    };
  }, [parcels, currentPlayerId, prefs.territoryColor, prefs.enemyColor]);
  const factionOf = useMemo(() => { const plots = plotLookup(parcels).byId; return (parcelId: string) => plots.get(parcelId)?.effectiveFaction ?? null; }, [parcels]);
  // Where the real terrain has to show up close: every settlement, the player's land and whatever is selected.
  const dividedOf = useMemo(() => { const plots = plotLookup(parcels).byId; return (parcelId: string) => !!plots.get(parcelId)?.isSubdivided; }, [parcels]);
  const biomeOf = useMemo(() => { const plots = plotLookup(parcels).byId; return (parcelId: string) => plots.get(parcelId)?.biome ?? null; }, [parcels]);
  const groundSites = useMemo<GroundSite[]>(() => {
    const settled = new Set(bases.map((b) => b.parcelId));
    return parcels
      .filter((p) => settled.has(p.id) || p.id === selectedPlotId || (!!currentPlayerId && p.ownerId === currentPlayerId))
      .map((p) => ({ id: p.id, direction: latLngToVec3(p.lat, p.lng, 1), biome: p.biome }));
  }, [parcels, bases, selectedPlotId, currentPlayerId]);
  const battleHotspots = useMemo(() => {
    if (!streamMode) return [];
    const parcelMap = plotLookup(parcels).byId;
    return battles
      .filter(b => b.status === "pending")
      .map(b => parcelMap.get(b.targetParcelId))
      .filter((p): p is LandParcel => !!p)
      .map(p => ({ lat: p.lat, lng: p.lng }));
  }, [streamMode, battles, parcels]);

  return (
    <>
      <CameraController
        targetLat={targetLat}
        targetLng={targetLng}
        controlsRef={controlsRef}
        streamMode={streamMode}
        battleHotspots={battleHotspots}
        flyRequestId={flyRequestId}
        returnRequestId={returnRequestId}
        onReturnAvailable={onReturnAvailable}
      />
      <StarField />
      {/* Low enough that building sides stay darker than their roofs. */}
      <ambientLight intensity={1.0} color="#d8eaff" />
      <directionalLight position={[8, 4, 5]}   intensity={1.6} color="#fff4e0" />
      <directionalLight position={[-6, -2, -4]} intensity={1.2} color="#c0d4ff" />
      <directionalLight position={[0, 8, 0]}   intensity={0.7} color="#e0eeff" />
      <group>
        <GlobeTerrain sites={groundSites} />
        {graphicsNow.clouds && <GlobeClouds />}
        <GlobeAtmosphere />
        <PlotOverlay
          parcels={parcels}
          players={players}
          currentPlayerId={currentPlayerId}
          selectedPlotId={selectedPlotId}
          onPlotSelect={onPlotSelect}
        />
        {LivingBases
          ? <Suspense fallback={<GlobeBases bases={bases} currentPlayerId={currentPlayerId} colourOf={colourOf} onSelect={onPlotSelect} />}><LivingBases bases={bases} currentPlayerId={currentPlayerId} colourOf={colourOf} factionOf={factionOf} biomeOf={biomeOf} dividedOf={dividedOf} onSelect={onPlotSelect} /></Suspense>
          : <GlobeBases bases={bases} currentPlayerId={currentPlayerId} colourOf={colourOf} onSelect={onPlotSelect} />}
        <SelectionMarker lat={targetLat} lng={targetLng} requestId={flyRequestId} />
        {/* Sub-parcel 3×3 grids — archetype-colored, LOD-gated (only visible when zoomed in) */}
        {/* The living settlements show subplots as places of their own; the low graphics setting keeps the plain grid. */}
        {!streamMode && (!LIVING || graphicsChoice() === "low") && (
          <SubParcelOverlay
            parcels={parcels}
            players={players}
            currentPlayerId={currentPlayerId}
          />
        )}
        {prefs.observerMode ? (
          <ObserverLayer events={replayEvents ?? []} onOffsetChange={onObserverOffset} />
        ) : (
          replayEvents && replayEvents.length > 0 && replayVisibleTypes && replayTime !== undefined && (
            <GlobeEventOverlays
              events={replayEvents}
              replayTime={replayTime}
              visibleTypes={replayVisibleTypes}
            />
          )
        )}
      </group>
      <BattleArcs battles={battles} parcels={parcels} players={players} currentPlayerId={currentPlayerId} />
      <AttackPathPreview originParcel={plannerOriginParcel ?? null} targetParcel={plannerTargetParcel ?? null} />
      <GlobeIncomingTelegraph battles={battles} parcels={parcels} />
      <GlobeMusterLayer battles={prefs.calmMap ? battles.filter((b) => !!currentPlayerId && (b.attackerId === currentPlayerId || b.defenderId === currentPlayerId)) : battles} parcels={parcels} players={players} />
      <GlobeBattleScars seedRecords={battleScarSeed} parcels={parcels} />
      <MiningPulseLayer pulses={livePulses} />
      <OrbitalZoneLayer events={orbitalEvents} />
      <SatelliteOrbitLayer players={players} />
      <LiveWeaponLayer drills={drills} />
      <GlobeBattleSequence battles={battles} parcels={parcels} players={players} currentPlayerId={currentPlayerId} />
      <GlobeShieldDome />
      <GlobeCinematicCamera controlsRef={controlsRef} />
      <GlobeLiveEvents />
      <OrbitControls
        ref={controlsRef as any}
        enablePan={false}
        enableDamping={true}
        dampingFactor={0.08}
        zoomSpeed={0.9}
        minDistance={MIN_DISTANCE}
        maxDistance={MAX_DISTANCE}
        // TWO-finger pinch should zoom only (dolly). DOLLY_ROTATE made the globe
        // spin unexpectedly during pinch gestures, and the rotation often moved
        // the user's finger onto UI elements (dock, buttons) which then opened
        // menus/sheets. With enablePan={false}, DOLLY_PAN is effectively a
        // pure zoom, matching mobile user expectations.
        // TODO(test/mobile): multi-touch behavior is covered by the manual
        // checklist in client/docs/testing/mobile-globe-regression-checklist.md.
        touches={{ ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN }}
        makeDefault
      />
    </>
  );
}

/** Sits beside the scene, so it runs once the scene's own parts are in place. */
function WarmShaders({ onReady }: { onReady: () => void }) {
  const gl = useThree((s) => s.gl), scene = useThree((s) => s.scene), camera = useThree((s) => s.camera);
  useEffect(() => {
    let here = true;
    void warmShaders(gl, scene, camera).then(() => { if (here) onReady(); });
    return () => { here = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per canvas
  }, [gl, scene, camera]);
  return null;
}

/** Tells "automatic" graphics how long frames take, once every few seconds. */
function FrameWatch() {
  const frames = useRef<number[]>([]);
  useFrame((_, delta) => { if (frames.current.push(delta * 1000) >= 300) { reportFrames(frames.current); frames.current = []; } });
  return null;
}

/** Formats an observer look-back offset (ms) as "LIVE" / "T-MINUS Xh Ym". */
function formatLookback(offsetMs: number): string {
  if (offsetMs < 60_000) return "LIVE";
  const totalMin = Math.round(offsetMs / 60_000);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return `T-MINUS ${h > 0 ? `${h}h ` : ""}${m}m`;
}

// ── PlanetGlobe ───────────────────────────────────────────────────────────────

interface PlanetGlobeProps {
  parcels: LandParcel[];
  players: Player[];
  currentPlayerId: string | null;
  selectedParcelId: string | null;
  onParcelSelect: (parcelId: string) => void;
  onAttack?: () => void;
  onOpenBase?: () => void;
  onBuild?: () => void;
  onPurchase?: () => void;
  purchaseMode: PurchaseMode;
  className?: string;
  battles?: Battle[];
  livePulses?: LivePulse[];
  orbitalEvents?: OrbitalEvent[];
  replayEvents?: WorldEvent[];
  replayTime?: number;
  replayVisibleTypes?: Set<string>;
  activeBattleCount?: number;
  /** Enable stream mode: fullscreen hotspot camera + no HUD chrome. */
  streamMode?: boolean;
  /** Increment to force a camera re-fly even when coordinates haven't changed. */
  flyRequestId?: number;
  /** Insets the on-globe controls so side panels drawn over the globe do not cover them. */
  hudClassName?: string;
  /** NFT claim props forwarded to ParcelHUD */
  nftInfo?: { assetId: number; inCustody: boolean } | null;
  onDeliverNft?: () => void;
  isDeliveringNft?: boolean;
  /** Phone only: the bottom sheet is already showing this plot, so the peek card must not repeat it. */
  hideMobileParcelCard?: boolean;
  /** Battle Planner attack path preview */
  plannerOriginParcel?: LandParcel | null;
  plannerTargetParcel?: LandParcel | null;
}

function readDrillPreference() {
  try { return window.localStorage.getItem("frontier:missile-drills") !== "off"; }
  catch { return true; }
}

export default function PlanetGlobe({
  parcels,
  players,
  currentPlayerId,
  selectedParcelId,
  onParcelSelect,
  onAttack,
  onOpenBase,
  onBuild,
  onPurchase,
  purchaseMode,
  className,
  battles = [],
  livePulses = [],
  orbitalEvents = [],
  replayEvents,
  replayTime,
  replayVisibleTypes,
  activeBattleCount = 0,
  streamMode = false,
  flyRequestId,
  hudClassName = "",
  nftInfo,
  onDeliverNft,
  isDeliveringNft,
  hideMobileParcelCard = false,
  plannerOriginParcel,
  plannerTargetParcel,
}: PlanetGlobeProps) {
  const controlsRef = useRef<OrbitControlsImpl>(null!);
  const { canvasKey, onCanvas } = useContextRecovery();
  /** The canvas whose materials are ready to draw; a new canvas starts again. */
  const [warm, setWarm] = useState<string | null>(null);
  const prefs = useVisualPrefs();
  const quality = useGraphics();
  // Smooth edges can only be chosen when a canvas is made, so changing them makes a new one.
  const stage = `${canvasKey}${quality.smoothEdges ? "" : "-plain"}`;
  const [drills, setDrills] = useState(() =>
    typeof window !== "undefined" && !window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches
    && readDrillPreference()
  );
  const devMode = useDevMode();
  // Practice missiles look like a real attack to a new player, so they are a developer tool.
  const canShowDrills = devMode && !streamMode && !prefs.observerMode
    && !selectedParcelId && !plannerTargetParcel;
  const [observerOffset, setObserverOffset] = useState(0);
  // Planet view hides every panel and button so only the world is left.
  const [planetView, setPlanetView] = useState(false);
  const [returnAvailable, setReturnAvailable] = useState(false);
  const [returnRequestId, setReturnRequestId] = useState(0);
  useEffect(() => {
    if (!planetView) return;
    document.body.classList.add("planet-view");
    const leave = (e: KeyboardEvent) => { if (e.key === "Escape") setPlanetView(false); };
    window.addEventListener("keydown", leave);
    return () => {
      document.body.classList.remove("planet-view");
      window.removeEventListener("keydown", leave);
    };
  }, [planetView]);
  // Walking round a settlement also puts the panels away; its own small bar takes their place.
  const walking = useInspect();
  useEffect(() => {
    if (!walking) return;
    document.body.classList.add("planet-view");
    return () => document.body.classList.remove("planet-view");
  }, [!!walking]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => leaveInspect(), []);
  const battleScarSeed = useBattleScarSeed();
  // Read outside the canvas and passed in, like the rest of the scene's data.
  const bases = useTerritoryMap().data?.bases ?? [];

  const playerMap = useMemo(() => {
    const m = new Map<string, Player>();
    players.forEach(p => m.set(p.id, p));
    return m;
  }, [players]);

  const selectedParcel = useMemo(
    () => parcels.find(p => p.id === selectedParcelId),
    [parcels, selectedParcelId]
  );

  const ownLand = useMemo(() => (currentPlayerId ? parcels.find((p) => p.ownerId === currentPlayerId) : undefined), [parcels, currentPlayerId]);

  return (
    <div className={className} data-planet style={{ position: "relative", width: "100%", height: "100%", background: "#000000" }}>
      <Canvas
        key={stage}
        dpr={quality.dpr}
        shadows={LIVING && quality.shadows && graphicsChoice() !== "low" ? "soft" : false}
        frameloop={warm === stage ? "always" : "never"}
        onCreated={({ gl }) => onCanvas(gl.domElement)}
        camera={{ position: [0, 0, GLOBE_RADIUS * 3.8], fov: 45, near: 0.05, far: 200 }}
        gl={{ antialias: quality.smoothEdges, alpha: false, preserveDrawingBuffer: true, toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1.15 }}
        style={{ background: "#000000", touchAction: "none" }}
      >
        <Scene
          drills={canShowDrills && drills}
          parcels={parcels}
          players={players}
          currentPlayerId={currentPlayerId}
          selectedPlotId={selectedParcelId}
          onPlotSelect={onParcelSelect}
          controlsRef={controlsRef}
          targetLat={selectedParcel?.lat ?? null}
          targetLng={selectedParcel?.lng ?? null}
          battles={battles}
          livePulses={livePulses}
          orbitalEvents={orbitalEvents}
          replayEvents={replayEvents}
          replayTime={replayTime}
          replayVisibleTypes={replayVisibleTypes}
          streamMode={streamMode}
          flyRequestId={flyRequestId}
          returnRequestId={returnRequestId}
          onReturnAvailable={setReturnAvailable}
          onObserverOffset={setObserverOffset}
          battleScarSeed={battleScarSeed}
          plannerOriginParcel={plannerOriginParcel}
          plannerTargetParcel={plannerTargetParcel}
          bases={bases}
        />
        <FrameWatch />
        <WarmShaders onReady={() => setWarm(stage)} />
      </Canvas>

      <div className={`map-area absolute inset-0 pointer-events-none ${hudClassName}`} data-testid="globe-hud-layer">
      {prefs.observerMode && !streamMode && (
        <div style={{
          position: "absolute", top: 12, left: "50%", transform: "translateX(-50%)",
          zIndex: 30, pointerEvents: "none",
          background: "rgba(4,8,20,0.72)", border: "1px solid rgba(167,139,250,0.4)",
          borderRadius: 6, padding: "5px 12px", fontFamily: "monospace",
          fontSize: 12, letterSpacing: "0.15em", color: "rgba(190,170,255,0.95)",
          textTransform: "uppercase", display: "flex", alignItems: "center", gap: 8,
        }}>
          <span style={{ color: "#a78bfa" }}>◎ OBSERVER</span>
          <span style={{ color: "rgba(190,170,255,0.7)" }}>{formatLookback(observerOffset)}</span>
        </div>
      )}

      <GlobeHUD activeBattleCount={activeBattleCount} replayTime={replayTime} />

      <BattleCalloutHUD />
      <BattleSoundLayer />

      <GlobeCompass controlsRef={controlsRef} />

      {/* Zoom buttons */}
      {/* Low on desktop, so the plot card does not cover them. */}
      <div
        className="absolute right-3 top-1/2 -translate-y-1/2 md:top-auto md:translate-y-0 md:bottom-36"
        style={{ zIndex: 30, display: "flex", flexDirection: "column", gap: 4, pointerEvents: "auto" }}
      >
        {(["+", "−"] as const).map((label, i) => (
          <button
            key={label}
            onClick={() => {
              // A zoom press ends any flight under way, as a drag or wheel does.
              window.dispatchEvent(new Event("frontier:stop-flight"));
              const cam = controlsRef.current?.object;
              if (!cam) return;
              const d = (cam as THREE.PerspectiveCamera).position.length();
              const next = i === 0
                ? Math.max(MIN_DISTANCE, d * 0.82)
                : Math.min(MAX_DISTANCE, d * 1.20);
              (cam as THREE.PerspectiveCamera).position.setLength(next);
              controlsRef.current.update();
            }}
            style={{
              width: 40, height: 40,
              background: "rgba(4,8,20,0.7)",
              border: "1px solid rgba(79,195,247,0.3)",
              borderRadius: 6, color: "rgba(0,229,255,0.85)",
              fontSize: 18, lineHeight: 1, cursor: "pointer",
              display: "flex", alignItems: "center", justifyContent: "center",
              fontFamily: "monospace",
            }}
          >{label}</button>
        ))}
        {canShowDrills && (
          <button
            type="button"
            aria-label="Demo strikes"
            aria-pressed={drills}
            title="Demo strikes: practice missiles drawn on the map. They are not real attacks and cost nothing."
            data-testid="missile-drills"
            onClick={() => {
              setDrills(!drills);
              try { window.localStorage.setItem("frontier:missile-drills", drills ? "off" : "on"); }
              catch { /* Session-only switch when browser storage is disabled. */ }
            }}
            style={{
              width: 44, height: 46, borderRadius: 6, cursor: "pointer",
              border: "1px solid currentColor", background: "rgba(4,8,20,0.86)",
              color: drills ? "#ffc176" : "#96a7b9", font: "bold 10px/14px monospace",
            }}
          >
            DEMO<br />{drills ? "ON" : "OFF"}
          </button>
        )}
        {returnAvailable && (
          <button
            onClick={() => setReturnRequestId((n) => n + 1)}
            aria-label="Return to previous view"
            title="Return to previous view"
            data-testid="camera-return"
            style={{
              width: 40, height: 40,
              background: "rgba(4,8,20,0.7)",
              border: "1px solid rgba(0,229,255,0.6)",
              borderRadius: 6, color: "rgba(0,229,255,0.95)",
              fontSize: 18, lineHeight: 1, cursor: "pointer",
              display: "flex", alignItems: "center", justifyContent: "center",
              fontFamily: "monospace",
            }}
          >↩</button>
        )}
        <button
          onClick={() => setPlanetView(true)}
          aria-label="Planet view: hide all panels"
          title="Planet view"
          data-testid="planet-view-enter"
          style={{
            width: 40, height: 40,
            background: "rgba(4,8,20,0.7)",
            border: "1px solid rgba(79,195,247,0.3)",
            borderRadius: 6, color: "rgba(0,229,255,0.85)",
            fontSize: 16, cursor: "pointer",
          }}
        >⛶</button>
      </div>

      <PlayerLegend />
      {!streamMode && <CameraLevels bases={bases} currentPlayerId={currentPlayerId} selected={selectedParcel} land={ownLand} />}

      {!streamMode && <GlobeColorSettings />}
      {/* "Planet" brings a player back out; this puts the raw camera back for a developer. */}
      {devMode && <button
        data-chrome
        onClick={() => controlsRef.current?.reset()}
        className="pointer-events-auto absolute bottom-24 right-4 z-20 backdrop-blur-xl text-white/50 hover:text-white/90 px-3 py-2 rounded-lg transition-all"
        style={{ background: "rgba(4, 8, 20, 0.6)", border: "1px solid rgba(79, 195, 247, 0.15)", fontSize: 12, fontFamily: "monospace", letterSpacing: "0.2em" }}
      >
        RESET
      </button>}
      </div>
      {/* end globe-hud-layer */}

      {/* Mobile only. On desktop this card sat underneath the right menu, so
          SelectedPlotPanel is the one plot card there. */}
      {selectedParcel && !hideMobileParcelCard && (
        <div className="md:hidden" data-chrome>
        <ParcelHUD
          parcel={selectedParcel}
          currentPlayerId={currentPlayerId}
          playerMap={playerMap}
          onAttack={onAttack}
          onOpenBase={onOpenBase}
          onBuild={onBuild}
          onPurchase={onPurchase}
          purchaseMode={purchaseMode}
          onParcelSelect={onParcelSelect}
          nftInfo={nftInfo}
          onDeliverNft={onDeliverNft}
          isDeliveringNft={isDeliveringNft}
        />
        </div>
      )}

      {InspectOverlay && walking && <Suspense fallback={null}><InspectOverlay bases={bases} parcels={parcels} players={players} currentPlayerId={currentPlayerId} onOpenBase={onOpenBase} /></Suspense>}

      {planetView && (
        <button
          onClick={() => setPlanetView(false)}
          data-testid="planet-view-exit"
          className="absolute bottom-6 left-1/2 -translate-x-1/2 z-20 rounded-full border border-white/20 bg-black/60 px-4 py-2 font-mono text-xs uppercase tracking-widest text-white/80 backdrop-blur-md hover:text-white"
        >
          Exit planet view
        </button>
      )}

    </div>
  );
}
