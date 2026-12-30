import { leaveInspect, SUBPLOTS_EVENT, VISIT_EVENT } from "@/lib/globe/inspect";
import { ALPHA_MODE } from "@/lib/devSession";
import { lazyPart } from "@/lib/missingPart";
import { plotIndex } from "@/lib/plotIndex";
import { useNetworkName } from "@/hooks/useNetworkName";
import { Suspense, useState, useEffect, useRef, useCallback, useMemo } from "react";
import { TopBar } from "./TopBar";
import PlanetGlobe from "./PlanetGlobe";
import { readPanels, savePanels } from "@/lib/sidePanels";
import { territoryUi, useTerritoryUi } from "@/lib/territoryUi";
import { OPEN_LAYER, panelToClose, shouldHandleEscape } from "@/lib/panelStack";
import { claimMessage, pendingAscendTotal } from "@/lib/ascendPending";
import type { LivePulse } from "@/components/game/PlanetGlobe";
import { BattleWatchModal } from "./BattleWatchModal";
import { BattleLaunchDialog } from "./BattleLaunchDialog";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { CommTerminal } from "./CommTerminal";
import { type NavTab } from "@/lib/panelNav";
import { LandSheet } from "./LandSheet";
import { InventoryPanel } from "./InventoryPanel";
import { LeaderboardPanel } from "./LeaderboardPanel";
import { TradeStationPanel } from "./TradeStation";
import { CommanderPanel, type CommanderPanelProps } from "./CommanderPanel";
import { GamerTagModal } from "./GamerTagModal";
import { PersonalCommanderCeremony } from "./commander/PersonalCommanderCeremony";
import { FirstCampaignGuide, type GuidePlace } from "./guide/FirstCampaignGuide";
import { useGuideProgress } from "@/lib/guide";
import { describeAtomicFailure } from "@/lib/paymentWords";
import { createAccountCacheGuard } from "@/lib/accountCache";
import { NAME_COMMANDER_EVENT, deferCeremony, isCeremonyDeferred, requestCommanderNaming, usePersonalCommander } from "@/lib/personalCommander";
import { FIRST_ENTRY_EVENT, ceremonyMayAutoOpen, firstEntryOverlayOpen } from "@/lib/firstEntry";
import { CommandCenterPanel } from "./CommandCenterPanel";
import { WarRoomPanel } from "./WarRoomPanel";
import { ArmoryPanel } from "./armory/ArmoryPanel";
import { UniversityPanel } from "./university/UniversityPanel";
import { WorldIntelPanel } from "./WorldIntelPanel";
import { FactionPanel } from "./FactionPanel";
import { PredictionMarketsPanel } from "./PredictionMarkets";
import { DashboardCanvas } from "./dashboard/DashboardCanvas";
import { useWidgetLayout } from "./dashboard/useWidgetLayout";
import { DEFAULT_DASHBOARD } from "./dashboard/defaults";
import { isDashboardEnabled, setDashboardEnabled } from "@/lib/dashboard/flag";
import { useWorldEvents } from "@/hooks/useWorldEvents";
import { WalletConnect } from "./WalletConnect";
import { OrbitalEventToast } from "./OrbitalEventToast";
import { useOrbitalEngine } from "@/hooks/useOrbitalEngine";
import { useWallet } from "@/hooks/useWallet";
import { useIsMobile } from "@/hooks/use-mobile";
import { readDraft, writeDraft, clearDraft } from "@/hooks/usePlannerDraft";
import { showsPlotSurface } from "@/lib/plotSurfaces";
import { weaponHitNotice } from "@/lib/weaponHitNotice";
import { IncomingRaidBanner } from "./IncomingRaidBanner";
import { PlanetGuard } from "./PlanetGuard";
import { TEST_GLOBE } from "@/lib/testMode";
import { useBlockchainActions } from "@/hooks/useBlockchainActions";
import { useGameSocket, useLiveWorldEvents } from "@/hooks/useGameSocket";
import { useQuery, useQueries } from "@tanstack/react-query";
import { useGameState, useCurrentPlayer, useUpgrade, useAttack, useBuild, usePurchase, useCollectAll, useClaimAscend, useMintAvatar, useSwitchCommander, useSpecialAttack, useDeployDrone, useDeploySatellite, useOpenLootBox } from "@/hooks/useGameState";
import { useToast } from "@/hooks/use-toast";
import { useWarNotices } from "@/hooks/useWarNotices";
import { queryClient, apiRequest, resolveApiUrl } from "@/lib/queryClient";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { Coins, Shield, Globe, Trophy, ArrowLeftRight, AlertTriangle, Clock, Flag, Swords, Crosshair, GraduationCap, BarChart3, Radar, Package, PictureInPicture2, LayoutDashboard } from "lucide-react";
import { DetachedPlaceholder, FloatingPanel, useFloatingPanels } from "./FloatingPanel";
import { DestinationWindow } from "./destination/DestinationWindow";
import { LandHall } from "./land/LandHall";
import { MarketHall } from "./destination/MarketHall";
import { WarRoomHall } from "./warroom/WarRoomHall";
import { commandStatus } from "@/lib/headquarters";
import { NavDock } from "./destination/NavDock";
import { CommanderHeadquarters } from "./headquarters/CommanderHeadquarters";
import { DoctrineEmblem } from "./commander/DoctrineEmblem";
import { CommanderPortrait } from "./commander/CommanderIdentityMark";
import { incomingRaids } from "./IncomingRaidBanner";
import { placeOf, type HqSection, type WarSection } from "@/lib/destinations";
import { WarTable } from "./warroom/WarTable";
import { Operations } from "./warroom/Operations";
import { placeInHistory, usePlaceHistory } from "@/hooks/usePlaceHistory";
import { DOCTRINES } from "@shared/doctrines";
import { cn } from "@/lib/utils";
import { safeUuid } from "@/lib/safeUuid";
import { serverNow } from "@/lib/serverClock";
import { shouldRecoverGamerTag } from "@/lib/gamertag";
import type { ImprovementType, CommanderTier, SpecialAttackType, LandParcel } from "@shared/schema";
import { useGameSound } from "@/hooks/useGameSound";
import { useCameraLevel } from "@/lib/globe/cameraLevel";
import { audio } from "@/audio/engine";
import { cue, onceFor } from "@/audio/director";
import { commanderVoice } from "@/audio/voice";
import { lineForEvent } from "@/audio/voiceCues";
import { cueFor } from "@/audio/scenes";
import { StreamOverlay } from "./StreamOverlay";
import { NftClaimNotification } from "./NftClaimNotification";
import { ConnectionNotice } from "./ConnectionNotice";
import { clearShift, holdCamera, requestCamera, setViewShift } from "@/lib/globe/cameraLevel";
import type { GoalAction, GuideFacts, GuideStep } from "@shared/onboarding";
import { ascendRatePerDay } from "@/lib/ascendPending";
import { useUiScale } from "@/lib/uiScale";
import { useTerritory } from "@/hooks/useTerritory";
import { ResourceBar } from "./ResourceBar";
import { SelectedPlotPanel } from "./SelectedPlotPanel";
import { TerritoryHud } from "./territory/TerritoryHud";
import { buyPlotAtomically } from "@/lib/atomicPurchase";
import { loadPendingPayment, officerPurchaseId, NOT_SENT_TITLE, runPaidPurchase } from "@/lib/purchaseRecovery";
import { PurchaseRecoveryNotice, recoveryQueryKey } from "@/components/game/PurchaseRecoveryNotice";
import { purchaseButtonLabel } from "@/lib/purchaseMode";
import { errorText, refreshTerritory } from "@/hooks/useTerritory";
import { sendPaymentTransaction, batchOptInToASAs } from "@/lib/algorand";
import algosdk from "algosdk";
import { ActivityFeed } from "./ActivityFeed";
import { ToastAction } from "@/components/ui/toast";
import { useFilledTrades, useStrategicFeed } from "@/hooks/useStrategicFeed";
import { noticeFor, type FeedPlace } from "@/lib/strategicEvents";
import { openCampaign } from "@/lib/guide";
import { RAIL_TABS, RAIL_GROUPS, groupOfTab } from "@/lib/railTabs";
import { isRailTab, type RailTab } from "@/lib/panelNav";

/** Brings the chart library, which only this screen needs. */
const EconomicsPanel = lazyPart(() => import("./EconomicsPanel").then((m) => ({ default: m.EconomicsPanel })));

/** Panels that can be detached into floating desktop windows: the Command Center and every section of a place. */
const COMMAND_CENTER_ID = "command-center";
const FLOATABLE_IDS: readonly string[] = [COMMAND_CENTER_ID, ...RAIL_TABS.map((t) => t.id)];
const panelTitle = (id: string) => (id === COMMAND_CENTER_ID ? "Your territories" : RAIL_TABS.find((t) => t.id === id)?.label ?? id);

export function GameLayout() {
  const networkLabel = useNetworkName();
  const wallet = useWallet();
  const {
    isConnected,
    balance,
    walletStatus,
    requestConnection,
    isAuthenticated,
    isAuthenticating,
    authenticate,
  } = wallet;
  const {
    freePurchases,
    atomicPurchase,
    network,
    signPurchaseAction,
    signOptInToAscend,
    signOptInToPlotNft,
    signCommanderMintAction,
    queueMineAction,
    queueUpgradeAction,
    queueAttackAction,
    queueBuildAction,
    queueMintAvatarAction,
    queueSpecialAttackAction,
    queueSwitchCommanderAction,
    queueDeployDroneAction,
    queueDeploySatelliteAction,
    isWalletConnected,
    ascendAsaId,
    isOptedInToAscend,
    treasuryAddress,
    isSigningBusy,
  } = useBlockchainActions();
  // Drive the socket off authVersion (bumps on every fresh token) so a re-auth
  // reconnects cleanly; onSessionRejected self-heals a rejected/stale token
  // instead of the old silent retry-to-death loop.
  useGameSocket(wallet.authVersion, wallet.onSessionRejected);
  const { data: gameState, isLoading, error, refetch: retryGameState, isFetching: gameStateLoading } = useGameState();
  const player = useCurrentPlayer(wallet.address);
  const { toast } = useToast();
  // A live private notice to the attacker or defender of a subplot battle; the durable list is read again on reconnect.
  useWarNotices(player?.id, (v) => toast({
    title: v.role === "attacker" ? (v.won ? "Subplot captured" : "Subplot strike repelled") : (v.won ? "Subplot defended" : "Subplot lost"),
    description: v.headline,
    variant: v.role === "defender" && !v.won ? "destructive" : undefined,
  }));
  const isMobile = useIsMobile();
  const { events: orbitalEvents, impactEvents } = useOrbitalEngine();

  const initializedAddressRef = useRef<string | null>(null);

  const [selectedParcelId, setSelectedParcelId] = useState<string | null>(null);
  /** Planner origin parcel ID — flows from CommanderPanel to globe for attack path preview */
  const [plannerSourceParcelId, setPlannerSourceParcelId] = useState<string | null>(null);

  const plots = useMemo(() => plotIndex(gameState?.parcels, player?.id), [gameState?.parcels, player?.id]);

  // Planner parcels for the globe's attack path preview
  const plannerOriginParcel = plots.get(plannerSourceParcelId);
  const plannerTargetParcel = plots.get(selectedParcelId);

  // Hydrate planner draft once parcels are available; validate IDs still exist.
  const draftHydratedRef = useRef(false);
  useEffect(() => {
    if (draftHydratedRef.current) return;
    if (!gameState?.parcels) return;
    const draft = readDraft();
    if (!draft) {
      draftHydratedRef.current = true;
      return;
    }
    const parcelIds = new Set(gameState.parcels.map((p) => p.id));
    if (draft.plannerSourceParcelId && parcelIds.has(draft.plannerSourceParcelId)) {
      setPlannerSourceParcelId(draft.plannerSourceParcelId);
    }
    if (draft.selectedParcelId && parcelIds.has(draft.selectedParcelId)) {
      setSelectedParcelId(draft.selectedParcelId);
    }
    draftHydratedRef.current = true;
  }, [gameState?.parcels]);

  // Persist planner draft on every change after hydration.
  useEffect(() => {
    if (!draftHydratedRef.current) return;
    writeDraft({ selectedParcelId, plannerSourceParcelId });
  }, [selectedParcelId, plannerSourceParcelId]);

  /** Controls whether the full LandSheet is open (vs. the lightweight SelectedPlotPanel) */
  const [showFullLandSheet, setShowFullLandSheet] = useState(false);
  // Set by "Manage upgrades" shortcuts: the plot sheet opens on its upgrade panel.
  const [landSheetFocusUpgrades, setLandSheetFocusUpgrades] = useState(false);
  const [savedPanels, setSavedPanels] = useState(readPanels);
  /** The guide needs the map: the left panel steps aside while it runs, and the player's own layout comes back after. */
  const [guideLayout, setGuideLayout] = useState<{ left: boolean } | null>(null);
  const uiScale = useUiScale();
  const panels = guideLayout ?? savedPanels;
  const floating = useFloatingPanels(FLOATABLE_IDS);
  const layoutCustomized = floating.windows.length > 0 || !savedPanels.left;
  const restoreDefaultLayout = () => {
    floating.reset();
    const next = { left: true, right: true };
    savePanels(next);
    setSavedPanels(next);
    setGuideLayout(null);
  };
  const toggleLeftPanel = () => {
    if (guideLayout) { setGuideLayout({ left: !panels.left }); return; }
    const next = { ...savedPanels, left: !savedPanels.left };
    savePanels(next);
    setSavedPanels(next);
  };
  const [isBuyingAtomically, setIsBuyingAtomically] = useState(false);
  /** Controls whether the mobile bottom sheet (MobilePlotSheet) is open.
   *  Kept separate from selectedParcelId so the sheet can be dismissed while the
   *  globe peek card remains visible, and vice versa. */
  const [showMobileSheet, setShowMobileSheet] = useState(false);

  const handleParcelSelect = useCallback((id: string) => {
    const nextId = id || null;
    setSelectedParcelId(nextId);
    setShowMobileSheet(!!nextId);
    setShowFullLandSheet(false); // Always open lightweight panel first
  }, []);

  /** Close the bottom sheet only. Keeps selectedParcelId so the globe peek card
   *  (ParcelHUD) stays visible and the user can reopen the sheet. */
  const handleMobileSheetClose = useCallback(() => {
    setShowMobileSheet(false);
  }, []);

  /** Full dismiss of the selected plot UI — both the desktop panel and the
   *  mobile bottom sheet / peek card. */
  const handleSelectedPlotPanelClose = useCallback(() => {
    setSelectedParcelId(null);
    setShowMobileSheet(false);
    setShowFullLandSheet(false);
    clearDraft();
  }, []);

  // Desktop shows the panel whenever a parcel is selected and the full sheet
  // is not open. Mobile only shows the sheet while showMobileSheet is true.
  const showSelectedPlotPanel = !showFullLandSheet && (!isMobile || showMobileSheet);

  /** Bumped each time the player requests an attack — signals the Commander
   *  Battlefront to open (replaces the retired global AttackModal). */
  const [attackIntent, setAttackIntent] = useState(0);
  const [watchingBattleId, setWatchingBattleId] = useState<string | null>(null);
  /** The centered battle window (War Table). Every attack request opens it. */
  const [launchOpen, setLaunchOpen] = useState(false);
  /**
   * What is open: the map, or one section of a place. A phone shows it full screen; a desktop shows it as a large
   * window over the planet (DestinationWindow).
   */
  const [activeTab, setActiveTab] = useState<NavTab>(() => placeInHistory() ?? "map");
  const [hqSection, setHqSection] = useState<HqSection>("overview");
  /** Which of the three battle rooms is open, and who the player wants to lead the attack being planned. */
  const [warSection, setWarSection] = useState<WarSection>("room");
  const [warLeader, setWarLeader] = useState<string | null>(null);
  usePlaceHistory(isRailTab(activeTab) ? activeTab : null, (tab) => setActiveTab(tab ?? "map"));
  /** The guide's own place inside an open window. */
  const [guideSlot, setGuideSlot] = useState<HTMLDivElement | null>(null);
  const lastTabByGroupRef = useRef<Partial<Record<string, RailTab>>>({});
  /** How the open place is being left: "return" puts the earlier view and base window back, "map" only the view,
   *  "elsewhere" neither, because the player is being taken to something else. */
  const leavingRef = useRef<"return" | "map" | "elsewhere">("return");
  // Draggable snap-grid dashboard. Lives in state so the TopBar toggle can flip
  // it live; seeded from the flag (?dashboard=1 / persisted). When on, the fixed
  // desktop rails are replaced by a movable widget canvas.
  const [dashboardPref, setDashboardOn] = useState(() => isDashboardEnabled());
  const dashboardOn = dashboardPref && !isMobile;
  const toggleDashboard = useCallback(() => {
    setDashboardOn((on) => {
      const next = !on;
      setDashboardEnabled(next);
      return next;
    });
  }, []);
  const dashboard = useWidgetLayout(DEFAULT_DASHBOARD);
  const place = !dashboardOn && isRailTab(activeTab) && (isMobile || !floating.isDetached(activeTab)) ? placeOf(activeTab, hqSection, warSection) : null;
  const placeOpen = place !== null;
  const inHeadquarters = place?.id === "commander";
  // Leaving the Battlefront ends the watching; otherwise the battle opened again, as a window over the next place.
  const onFront = place?.current.war === "front";
  const wasOnFront = useRef(false);
  useEffect(() => {
    if (wasOnFront.current && !onFront) setWatchingBattleId(null);
    wasOnFront.current = onFront;
  }, [onFront]);
  // A section the player keeps in a small window of its own comes forward there instead.
  useEffect(() => {
    if (isMobile || dashboardOn || !isRailTab(activeTab) || !floating.isDetached(activeTab)) return;
    floating.focus(activeTab);
    setActiveTab("map");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, isMobile, dashboardOn]);
  // Entering a place sets the base window aside; returning opens it again.
  const baseAtEntryRef = useRef<number | null>(null);
  useEffect(() => {
    if (!placeOpen) return;
    const base = territoryUi.get().base;
    leavingRef.current = "return";
    baseAtEntryRef.current = base?.request ?? null;
    territoryUi.closeBase();
    territoryUi.closeTerminal();
    return () => {
      if (leavingRef.current === "return" && base) territoryUi.openBase(base.parcelId, base.section);
    };
  }, [placeOpen]);
  // The Headquarters is seen with the whole planet behind it. Returning puts the camera back where it was.
  useEffect(() => {
    if (!inHeadquarters) return;
    holdCamera("hold");
    return () => holdCamera(leavingRef.current === "elsewhere" ? "drop" : "restore");
  }, [inHeadquarters]);
  // One step of the guide leads into the next place; opening the page on that step does not.
  const guideStepRef = useRef<GuideStep | null>(null);
  const handleGuideStep = useCallback((step: GuideStep | null) => {
    const before = guideStepRef.current;
    guideStepRef.current = step;
    setGuideLayout(step ? { left: false } : null);
    if (dashboardOn) { if (step === "next") requestCamera("planet"); return; }
    if (step === "next") { leavingRef.current = "elsewhere"; setActiveTab("map"); requestCamera("planet"); return; }
    if (!before || !step || before === step) return;
    if (step === "commander") setHqSection("overview");
    setActiveTab(({ commander: "commander", battle: "battles", market: "trade" } as Partial<Record<GuideStep, NavTab>>)[step] ?? "map");
  }, [dashboardOn]);
  const [showGamerTag, setShowGamerTag] = useState(false);
  const [newPlayerId, setNewPlayerId] = useState<string | null>(null);
  // Set once the player dismisses or saves the tag modal this session, so it is
  // not re-opened in a loop during the same render/route transition. Resets on a
  // full page reload, allowing the prompt to return on a future authenticated
  // visit until a valid gamertag is actually saved.
  const [gamerTagDismissed, setGamerTagDismissed] = useState(false);

  // ── Private caches follow the signed-in player: a different player never sees the last one's Commander data ──
  const accountCacheGuard = useMemo(() => createAccountCacheGuard(queryClient), []);
  useEffect(() => accountCacheGuard(player?.id), [accountCacheGuard, player?.id]);

  // ── Personal Commander: the free, account-bound Commander every player names once ──
  const personalCommanderQuery = usePersonalCommander(player?.id, !!player && !player.isAI);
  const [ceremonyOpen, setCeremonyOpen] = useState(false);
  const guideProgress = useGuideProgress(player?.id);
  const ceremonyMode: "new" | "returning" =
    player && ((player.ownedParcels?.length ?? 0) > 0 || (player.attacksWon ?? 0) + (player.attacksLost ?? 0) > 0) ? "returning" : "new";
  useEffect(() => {
    const open = () => setCeremonyOpen(true);
    window.addEventListener(NAME_COMMANDER_EVENT, open);
    return () => window.removeEventListener(NAME_COMMANDER_EVENT, open);
  }, []);
  // Offer the ceremony once, shortly after arriving, to a player who has not named a Commander and has not said "Later",
  // and only after the intro and the faction picker are gone: as a modal dialog it would block the picker (audit C1).
  const [firstEntryTick, setFirstEntryTick] = useState(0);
  useEffect(() => {
    const changed = () => setFirstEntryTick((t) => t + 1);
    window.addEventListener(FIRST_ENTRY_EVENT, changed);
    return () => window.removeEventListener(FIRST_ENTRY_EVENT, changed);
  }, []);
  useEffect(() => {
    if (!ceremonyMayAutoOpen({
      hasPlayer: !!player,
      showGamerTag,
      ceremonyOpen,
      commanderStatus: personalCommanderQuery.data?.status,
      deferred: !!player && isCeremonyDeferred(player.id),
      firstEntryOverlayOpen: firstEntryOverlayOpen(),
      guideStatus: guideProgress.isError ? "none" : guideProgress.data?.status,
    })) return;
    const timer = setTimeout(() => { if (!firstEntryOverlayOpen()) setCeremonyOpen(true); }, 2500);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [player?.id, showGamerTag, personalCommanderQuery.data?.status, firstEntryTick, guideProgress.data?.status, guideProgress.isError]);
  const [now, setNow] = useState(() => Date.now());
  const [livePulses, setLivePulses] = useState<LivePulse[]>([]);
  const [flyRequestId, setFlyRequestId] = useState(0);
  const [mapTransitioning, setMapTransitioning] = useState(false);

  // ── Stream mode & season countdown ────────────────────────────────────────
  /** Detect ?stream=1 in URL to enable the fullscreen streaming HUD. */
  const streamMode = useMemo(() => {
    try {
      return new URLSearchParams(window.location.search).get("stream") === "1";
    } catch {
      return false;
    }
  }, []);

  /** Tick `now` every second to drive the live season countdown display. */
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(tick);
  }, []);

  const seasonEndsAt = (gameState as any)?.seasonEndsAt as number | null | undefined;
  const seasonName   = (gameState as any)?.seasonName as string | null | undefined;

  const seasonCountdown = useMemo(() => {
    if (!seasonEndsAt) return null;
    const ms = seasonEndsAt - now;
    if (ms <= 0) return "SEASON ENDED";
    const totalSec = Math.floor(ms / 1000);
    const d = Math.floor(totalSec / 86400);
    const h = Math.floor((totalSec % 86400) / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    if (d > 0) return `${d}d ${h}h ${m}m`;
    if (h > 0) return `${h}h ${m}m ${s}s`;
    return `${m}m ${s}s`;
  }, [seasonEndsAt, now]);

  useEffect(() => {
    if (livePulses.length === 0) return;
    const timer = setTimeout(() => {
      const now = Date.now();
      setLivePulses(prev => prev.filter(p => now - p.startMs < 700));
    }, 700);
    return () => clearTimeout(timer);
  }, [livePulses]);

  const lastLocatedOwnedId = useRef<string | null>(null);
  const lastLocatedEnemyId = useRef<string | null>(null);
  const [replayTime, setReplayTime] = useState<number>(Date.now());
  const [replayVisibleTypes, setReplayVisibleTypes] = useState<Set<string>>(new Set());
  const replayWindowStart = useMemo(() => Date.now() - 24 * 60 * 60_000, []);
  const { data: replayEvents = [] } = useWorldEvents({ start: replayWindowStart, limit: 500 });
  const handleReplayStateChange = useCallback(({ replayTime: rt, visibleTypes: vt }: { replayTime: number; visibleTypes: Set<string> }) => {
    setReplayTime(rt);
    setReplayVisibleTypes(vt);
  }, []);

  const openLootBoxMutation = useOpenLootBox();
  const [openingLootBoxId, setOpeningLootBoxId] = useState<string | null>(null);
  const upgradeMutation = useUpgrade();
  const attackMutation = useAttack();
  const buildMutation = useBuild();
  const purchaseMutation = usePurchase();
  const collectMutation = useCollectAll();
  const claimAscendMutation = useClaimAscend();
  const mintAvatarMutation = useMintAvatar();
  const specialAttackMutation = useSpecialAttack();
  const switchCommanderMutation = useSwitchCommander();
  const deployDroneMutation = useDeployDrone();
  const deploySatelliteMutation = useDeploySatellite();


  useEffect(() => {
    if (!wallet.address || !wallet.isConnected) return;
    if (initializedAddressRef.current === wallet.address) return;

    initializedAddressRef.current = wallet.address;

    fetch(resolveApiUrl(`/api/game/player-by-address/${encodeURIComponent(wallet.address)}`))
      .then((r) => r.json())
      .then((data) => {
        if (data.welcomeBonus) {
          setNewPlayerId(data.id);
          setShowGamerTag(true);
          toast({
            title: "Welcome Commander!",
            description: "You've received 500 ASCEND tokens as a welcome bonus. Use them to build facilities and grow your empire!",
          });
        }
        queryClient.invalidateQueries({ queryKey: ["/api/game/state"] });
      })
      .catch((err) => console.error("Failed to initialise player for address:", err));
  }, [wallet.address, wallet.isConnected]);

  // ── Gamertag recovery ──────────────────────────────────────────────────────
  // The welcome-bonus flow above only opens the tag modal on a player's FIRST
  // visit. A player whose earlier save failed (or who skipped) keeps the
  // server-generated default name and would never be prompted again. Once the
  // canonical player record is loaded, re-open the modal for any human player
  // still unnamed — no new wallet, no second purchase, no manual DB edit.
  // `gamerTagDismissed` prevents an immediate reopen loop after a skip/save.
  useEffect(() => {
    if (player && shouldRecoverGamerTag({ player, dismissed: gamerTagDismissed, showGamerTag })) {
      setNewPlayerId(player.id);
      setShowGamerTag(true);
    }
  }, [player, showGamerTag, gamerTagDismissed]);


  // Tell the owner about missile hits, including ones that landed while away.
  // It stays until closed: the intro screen covers the first seconds after load.
  useEffect(() => {
    if (!player || !gameState?.events) return;
    const key = `weapon_hits_seen:${player.id}`;
    const notice = weaponHitNotice(gameState.events, player.id, Number(localStorage.getItem(key)) || 0);
    if (!notice) return;
    localStorage.setItem(key, String(notice.seenUpTo));
    toast({ title: notice.title, description: notice.description, variant: "destructive", duration: Infinity });
  }, [gameState?.events, player?.id]);

  const selectedParcel = plots.get(selectedParcelId);

  // Mining lives in Base Management (owner decision 2026-12-23): every "mine" entry point opens the base.
  const handleOpenBase = () => {
    if (!selectedParcel) {
      toast({ title: "Select one of your plots", description: "Pick a plot on the globe, then open its base." });
      return;
    }
    territoryUi.openBase(selectedParcel.id);
  };

  const handleOpenBaseFor = (parcelId: string) => {
    territoryUi.openBase(parcelId);
  };

  const MINERAL_LABELS: Record<string, string> = {
    xenorite: "Xenorite", void_shard: "Void Shard", plasma_core: "Plasma Core", dark_matter: "Dark Matter",
  };

  const handleOpenLootBox = async (lootBoxId: string) => {
    if (!isConnected) {
      toast({ title: "Authorization Required", description: "Connect your wallet to perform game actions.", variant: "destructive" });
      return;
    }
    if (!player || openingLootBoxId) return;
    setOpeningLootBoxId(lootBoxId);
    openLootBoxMutation.mutate(
      { playerId: player.id, lootBoxId },
      {
        onSuccess: (data: any) => {
          const reward = data?.reward as { mineral: string; amount: number } | undefined;
          toast({
            title: "Loot Box Opened",
            description: reward
              ? `+${reward.amount} ${MINERAL_LABELS[reward.mineral] ?? reward.mineral}`
              : "Reward credited to your vault.",
          });
        },
        onError: (error: unknown) => toast({ title: "Open Failed", description: (error as Error).message, variant: "destructive" }),
        onSettled: () => setOpeningLootBoxId(null),
      },
    );
  };

  const handleUpgrade = async (type: string) => {
    if (!isConnected) {
      toast({ title: "Authorization Required", description: "Connect your wallet to perform game actions.", variant: "destructive" });
      return;
    }
    if (!player || !selectedParcelId || !selectedParcel) return;
    // One nonce per logical action — reused if React-Query retries this mutate().
    upgradeMutation.mutate(
      { playerId: player.id, parcelId: selectedParcelId, upgradeType: type as any, idempotencyKey: safeUuid() },
      {
        onSuccess: () => {
          queueUpgradeAction(selectedParcel.plotId, type);
          toast({ title: "Upgrade Complete", description: `${type} upgraded.` });
        },
        onError: (error) => toast({ title: "Upgrade Failed", description: error.message, variant: "destructive" }),
      }
    );
  };

  /**
   * Every attack request opens the centered battle window (War Table), prefilled with the selected
   * parcel. The attack itself still fires via handleAttackConfirm → attackMutation (unchanged).
   */
  const handleRequestAttack = (parcelId?: string) => {
    if (parcelId) setSelectedParcelId(parcelId);
    // The War Table is the room for it; the older dashboard uses the centered window.
    if (!dashboardOn && (isMobile || !floating.isDetached("battles"))) { setWatchingBattleId(null); setWarSection("table"); setActiveTab("battles"); }
    else setLaunchOpen(true);
  };
  /** Opens one battle: on the Battlefront's stage, or in its own window on the dashboard. */
  const watchBattle = (battleId: string) => {
    setWatchingBattleId(battleId);
    if (!dashboardOn && (isMobile || !floating.isDetached("battles"))) { setWarSection("front"); setActiveTab("battles"); }
  };

  const handleAttackConfirm = async (troops: number, iron: number, fuel: number, crystal: number, commanderId?: string, sourceParcelId?: string) => {
    if (!isConnected) {
      toast({ title: "Authorization Required", description: "Connect your wallet to perform game actions.", variant: "destructive" });
      return;
    }
    if (!player || !selectedParcelId || !selectedParcel) return;
    // One stable idempotency key per explicit Launch action. Reused across any
    // retry of THIS launch (so the server dedups a lost-response replay into
    // the original battle); a subsequent user action generates a fresh one.
    const idempotencyKey = safeUuid();
    attackMutation.mutate(
      { attackerId: player.id, targetParcelId: selectedParcelId, troopsCommitted: troops, resourcesBurned: { iron, fuel }, crystalBurned: crystal, commanderId, sourceParcelId, idempotencyKey },
      {
        onSuccess: (data: any) => {
          queueAttackAction(selectedParcel.plotId, troops, iron, fuel, crystal);
          const battleId = (data?.battle?.id ?? data?.id) as string | undefined;
          toast({ title: "Attack Deployed", description: "Battle will resolve in 10 minutes." });
          setLaunchOpen(false);
          if (battleId) watchBattle(battleId);
          // Battle launched — planner draft is consumed; clear it.
          clearDraft();
        },
        onError: (error) => toast({ title: "Attack Failed", description: error.message, variant: "destructive" }),
      }
    );
  };

  const handleBuild = (type: ImprovementType) => {
    if (!isConnected) {
      toast({ title: "Authorization Required", description: "Connect your wallet to perform game actions.", variant: "destructive" });
      return;
    }
    if (!player || !selectedParcelId || !selectedParcel) return;
    // One nonce per logical action — reused if React-Query retries this mutate().
    buildMutation.mutate(
      { playerId: player.id, parcelId: selectedParcelId, improvementType: type, idempotencyKey: safeUuid() },
      {
        onSuccess: () => {
          queueBuildAction(selectedParcel.plotId, type);
          toast({ title: "Construction Complete", description: `${type} has been built.` });
        },
        onError: (error) => toast({ title: "Build Failed", description: error.message, variant: "destructive" }),
      }
    );
  };

  /**
   * Ensure the user has a valid backend session before any mutating action.
   * A connected Algorand wallet does NOT automatically have a backend session
   * token — the server requires a signed auth challenge exchange. Returns
   * true if authenticated (or freshly authenticated here), false otherwise.
   * Triggers exactly one wallet signature prompt for the auth challenge.
   */
  const ensureBackendAuthenticated = async (): Promise<boolean> => {
    if (isAuthenticated) return true;
    if (!isConnected || !wallet.address) {
      const connected = await requestConnection();
      if (!connected) {
        toast({
          title: "Wallet Required",
          description: "Connect your Algorand wallet to continue.",
          variant: "destructive",
        });
        return false;
      }
    }
    try {
      await wallet.authenticate();
      return isAuthenticated;
    } catch (err) {
      const msg = (err as Error)?.message ?? String(err);
      if (msg.includes("cancel") || msg.includes("reject")) {
        toast({ title: "Authentication Cancelled", description: "Sign the auth challenge in your wallet to continue.", variant: "destructive" });
      } else {
        toast({ title: "Authentication Failed", description: msg, variant: "destructive" });
      }
      return false;
    }
  };

  const purchaseMode = { free: freePurchases && !atomicPurchase, network };

  const handlePurchase = async () => {
    if (!player || !selectedParcelId || !selectedParcel) return;

    // Ensure wallet is connected before proceeding — triggers connect flow if needed
    if (!isWalletConnected) {
      const connected = await requestConnection();
      if (!connected) {
        toast({
          title: "Wallet Required",
          description: "Connect your Algorand wallet to purchase territory.",
          variant: "destructive",
        });
        return;
      }
    }

    // Ensure backend session exists — a connected wallet alone is insufficient.
    if (!(await ensureBackendAuthenticated())) return;

    const algoAmount = selectedParcel.purchasePriceAlgo;
    if (algoAmount === null || algoAmount === undefined) {
      toast({ title: "Price Unavailable", description: "This plot has no purchase price set.", variant: "destructive" });
      return;
    }

    // Payment, opt-in and NFT delivery in one group: nothing to claim afterwards.
    if (atomicPurchase) {
      if (!wallet.address || isBuyingAtomically) return;
      setIsBuyingAtomically(true);
      try {
        const bought = await buyPlotAtomically(player.id, selectedParcelId, wallet.address);
        cue("confirmed"); commanderVoice.say("settlement.established"); toast({ title: "Territory Acquired", description: `Plot #${bought.plotId} is yours, and NFT ${bought.assetId} is in your wallet.` });
        refreshTerritory();
      } catch (error) {
        refreshTerritory();
        const failure = describeAtomicFailure(error);
        toast({ title: failure.title, description: failure.description, variant: failure.kind === "cancelled" ? "default" : "destructive" });
      } finally {
        setIsBuyingAtomically(false);
        void wallet.refreshBalance();
      }
      return;
    }

    const purchasedPlotId = selectedParcel.plotId;
    const parcelId = selectedParcelId;
    const playerId = player.id;
    const claim = async (algoPaymentTxId?: string) => {
      const send = () => purchaseMutation.mutateAsync({ playerId, parcelId, algoPaymentTxId });
      try {
        return await send();
      } catch (error) {
        // 401: the backend session is missing or expired. Re-authenticate and send the same claim once.
        if (!/^401:/.test((error as Error)?.message ?? "") || isAuthenticating) throw error;
        await wallet.authenticate();
        return send();
      }
    };
    const granted = () => {
      setSelectedParcelId(null);
      void pollAndAutoClaimPlotNft(purchasedPlotId);
    };

    // FREE_PURCHASES (TestNet testing toggle): the server claims the plot without a payment.
    if (freePurchases) {
      claim().then(
        () => { cue("confirmed"); commanderVoice.say("settlement.established"); toast({ title: "Territory Acquired", description: "New land is now yours — delivering your Plot NFT..." }); granted(); },
        (error) => toast({ title: "Purchase Failed", description: (error as Error)?.message ?? "Purchase failed.", variant: "destructive" }),
      );
      return;
    }

    // Paid: the payment's id is kept until the server confirms the plot, and a kept id is never paid for again.
    const outcome = await runPaidPurchase({
      playerId,
      parcelId,
      plotId: purchasedPlotId,
      amount: algoAmount,
      pay: (onSubmitting) => signPurchaseAction(purchasedPlotId, algoAmount, onSubmitting),
      claim,
      confirmDiscard: (pending) => window.confirm(
        `An earlier payment (TX ${pending.txId}) was never confirmed. Clear it only if your wallet shows it did not go through. Clear it?`),
    });
    queryClient.invalidateQueries({ queryKey: recoveryQueryKey(playerId) });
    // Nothing was sent: the signing step has already said why.
    if (!outcome || (outcome.phase === "failed" && outcome.title === NOT_SENT_TITLE)) return;
    toast({ title: outcome.title, description: outcome.description, variant: outcome.phase === "owned" ? "default" : "destructive" });
    if (outcome.phase === "owned") granted();
  };

  const handleCollectAll = () => {
    if (!isConnected) {
      toast({ title: "Authorization Required", description: "Connect your wallet to perform game actions.", variant: "destructive" });
      return;
    }
    if (!player) return;
    collectMutation.mutate(player.id, {
      onSuccess: (data: any) => {
        const c = data.collected;
        queueMineAction(0, c);
        toast({ title: "Resources Collected", description: `+${c.iron} Iron, +${c.fuel} Fuel, +${c.crystal} Crystal` });
      },
      onError: (error) => toast({ title: "Collection Failed", description: error.message, variant: "destructive" }),
    });
  };

  // Total unclaimed ASCEND accumulated across the player's owned land — drives the
  // always-visible TopBar "Claim ASCEND" button.
  const totalClaimableAscend = Math.floor(pendingAscendTotal(plots.own, player?.id));

  // Claim accumulated ASCEND from owned land (server-authoritative, idempotent).
  const handleClaimAscend = () => {
    if (!isConnected) {
      toast({ title: "Authorization Required", description: "Connect your wallet to claim ASCEND.", variant: "destructive" });
      return;
    }
    if (!player) return;
    claimAscendMutation.mutate(player.id, {
      onSuccess: (data: unknown) => { toast(claimMessage(data, totalClaimableAscend)); },
      onError: (error) => toast({ title: "Claim Failed", description: (error as Error).message, variant: "destructive" }),
    });
  };

  const [isClaimingCommanderNft, setIsClaimingCommanderNft] = useState(false);
  const [isRetryingCommanderMintId, setIsRetryingCommanderMintId] = useState<string | null>(null);
  const retryingCommanderRef = useRef<Set<string>>(new Set());
  const [isRetryingPlotMintId, setIsRetryingPlotMintId] = useState<number | null>(null);
  const [isDeliveringPlotNftId, setIsDeliveringPlotNftId] = useState<number | null>(null);

  // Land NFTs mint server-side as a distinct ASA per plot; Algorand asset
  // transfers are pull-only, so the buyer's wallet must opt in before the
  // admin-custody NFT can be handed over. This mirrors handleClaimCommanderNft's
  // opt-in → retry → deliver pattern for /api/nft/deliver/:plotId.
  const handleDeliverPlotNft = async (plotId: number, assetId: number) => {
    if (!wallet.address) return;
    setIsDeliveringPlotNftId(plotId);
    try {
      const attemptDeliver = async (): Promise<boolean> => {
        const res = await fetch(resolveApiUrl(`/api/nft/deliver/${plotId}`), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ address: wallet.address }),
        });
        const data = await res.json();

        if (data.success) {
          toast({ title: "Land NFT Delivered!", description: `Plot #${plotId} is now in your wallet. TX: ${data.txId?.slice(0, 8)}...` });
          queryClient.invalidateQueries({ queryKey: ["nft-plot", plotId] });
          return true;
        }

        if (data.reason === "not_in_custody") {
          toast({ title: "Already In Your Wallet", description: data.message || "NFT has already been delivered." });
          queryClient.invalidateQueries({ queryKey: ["nft-plot", plotId] });
          return true;
        }

        if (data.reason === "not_opted_in") {
          // Prompt user to opt-in to this plot's ASA first (a real wallet signature).
          const optedIn = await signOptInToPlotNft(data.assetId ?? assetId);
          if (!optedIn) return false;

          // Algorand block time is ~3.3s — retry up to 3 times with 4s gaps
          // to give the opt-in transaction time to be confirmed on-chain.
          for (let attempt = 1; attempt <= 3; attempt++) {
            await new Promise(resolve => setTimeout(resolve, 4000));
            const retryRes = await fetch(resolveApiUrl(`/api/nft/deliver/${plotId}`), {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ address: wallet.address }),
            });
            const retryData = await retryRes.json();
            if (retryData.success) {
              toast({ title: "Land NFT Delivered!", description: `Plot #${plotId} is now in your wallet. TX: ${retryData.txId?.slice(0, 8)}...` });
              queryClient.invalidateQueries({ queryKey: ["nft-plot", plotId] });
              return true;
            }
            if (retryData.reason !== "not_opted_in") break;
          }
          toast({
            title: "Opt-In Confirmed",
            description: "Your opt-in was approved. Click 'Claim NFT' one more time to complete the transfer.",
          });
          return false;
        }

        toast({ title: "Claim Info", description: data.message || "Unexpected state — try again.", variant: "destructive" });
        return false;
      };

      await attemptDeliver();
    } catch (err) {
      toast({ title: "Claim Failed", description: err instanceof Error ? err.message : "Unexpected error", variant: "destructive" });
    } finally {
      setIsDeliveringPlotNftId(null);
    }
  };

  // Land NFTs mint asynchronously (fire-and-forget) server-side after a
  // purchase confirms, so the ASA doesn't exist yet at the moment the purchase
  // response returns. Poll briefly for it to appear, then immediately run the
  // same claim flow as the manual "Claim NFT" button — so every purchase,
  // even a free (0 ALGO) TestNet one, still prompts a real wallet signature
  // and ends with the NFT actually delivered, instead of silently sitting in
  // admin custody until the player notices the "awaiting claim" banner.
  const pollAndAutoClaimPlotNft = async (plotId: number) => {
    for (let attempt = 1; attempt <= 8; attempt++) {
      await new Promise(resolve => setTimeout(resolve, 3000));
      try {
        const res = await fetch(resolveApiUrl(`/api/nft/plot/${plotId}`));
        if (res.ok) {
          const data = await res.json();
          if (data?.assetId) {
            await handleDeliverPlotNft(plotId, data.assetId);
            return;
          }
        }
      } catch {
        // Transient network hiccup — keep polling.
      }
    }
    toast({
      title: "NFT Still Minting",
      description: `Plot #${plotId}'s NFT is taking longer than usual — claim it from the Commander tab once it's ready.`,
    });
  };

  const [isClaimingAllPlotNfts, setIsClaimingAllPlotNfts] = useState(false);

  // Claiming N pending plots one at a time means N separate wallet opt-in
  // popups (owner feedback: "why don't you have a queue system for claiming
  // NFTs?"). Algorand can't merge distinct opt-ins into one transaction, but
  // it CAN group them into one atomic group the wallet signs in a SINGLE
  // approval (batchOptInToASAs, chunked at the 16-txn group cap) — so this
  // turns N popups into ceil(N/16). Delivery itself is admin-signed (no
  // wallet needed), so once opted in every plot can be delivered concurrently.
  const handleClaimAllPlotNfts = async (plots: { plotId: number; assetId: number }[]) => {
    if (!wallet.address || plots.length === 0) return;
    setIsClaimingAllPlotNfts(true);
    try {
      await batchOptInToASAs(wallet.address, plots.map(p => p.assetId));
      const results = await Promise.all(
        plots.map(async (p) => {
          const res = await fetch(resolveApiUrl(`/api/nft/deliver/${p.plotId}`), {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ address: wallet.address }),
          });
          const data = await res.json();
          return { plotId: p.plotId, ok: !!data.success };
        })
      );
      const delivered = results.filter(r => r.ok).length;
      queryClient.invalidateQueries({ queryKey: ["nft-plot"] });
      if (delivered === plots.length) {
        toast({ title: "All Land NFTs Delivered!", description: `${delivered} plot${delivered === 1 ? "" : "s"} now in your wallet.` });
      } else {
        toast({
          title: "Partially Delivered",
          description: `${delivered}/${plots.length} delivered — retry the rest from the Claim list.`,
          variant: delivered === 0 ? "destructive" : "default",
        });
      }
    } catch (err) {
      toast({
        title: "Batch Claim Failed",
        description: err instanceof Error ? err.message : "Opt-in was cancelled or failed — try again.",
        variant: "destructive",
      });
    } finally {
      setIsClaimingAllPlotNfts(false);
    }
  };

  const handleRetryCommanderMint = async (commanderId: string) => {
    if (!player) return;
    // Parallel-click guard: rapid "Tap Retry" clicks must not fire duplicate
    // requests. The server also blocks concurrent mints; this keeps the UI
    // single-flight and avoids redundant toasts.
    if (retryingCommanderRef.current.has(commanderId)) return;
    retryingCommanderRef.current.add(commanderId);
    setIsRetryingCommanderMintId(commanderId);
    try {
      // apiRequest attaches the session (Bearer token + credentials); the
      // retry endpoint is session-bound, so a raw fetch would be rejected 401.
      const res = await apiRequest("POST", `/api/nft/retry-commander/${commanderId}`, { playerId: player.id });
      const data = await res.json();
      if (data.success) {
        toast({ title: "Mint Restarted", description: "Your Officer NFT is being minted. The badge will update when it's ready to claim." });
        queryClient.invalidateQueries({ queryKey: ["/api/nft/commander", commanderId] });
      } else if (data.reason === "already_minted") {
        toast({ title: "Already Minted", description: `ASA ${data.assetId} — check your badge to claim.` });
        queryClient.invalidateQueries({ queryKey: ["/api/nft/commander"] });
      } else if (data.reason === "already_minting") {
        toast({ title: "Mint In Progress", description: "Your Officer NFT is already minting — the badge will update when it's ready." });
        queryClient.invalidateQueries({ queryKey: ["/api/nft/commander", commanderId] });
      } else {
        toast({ title: "Retry Failed", description: data.error || "Could not restart mint.", variant: "destructive" });
      }
    } catch (err) {
      // Convert raw backend JSON into a clean user-facing status.
      const raw = err instanceof Error ? err.message : "Unexpected error";
      const clean = raw.includes("401")
        ? "Session expired — reconnect your wallet and try again."
        : raw.includes("chain_unverified")
          ? "Couldn't check the chain for an earlier mint, so nothing was started. Try again shortly."
          : "Officer NFT retry failed. The badge will keep polling for updates.";
      toast({ title: "Retry Failed", description: clean, variant: "destructive" });
    } finally {
      retryingCommanderRef.current.delete(commanderId);
      setIsRetryingCommanderMintId(null);
    }
  };

  const handleRetryPlotMint = async (plotId: number) => {
    if (!player) return;
    setIsRetryingPlotMintId(plotId);
    try {
      const res = await apiRequest("POST", `/api/nft/retry-plot/${plotId}`, { playerId: player.id });
      const data = await res.json();
      if (data.success) {
        toast({ title: "Mint Restarted", description: "Your Plot NFT is being minted. The badge will update when it's ready to claim." });
        queryClient.invalidateQueries({ queryKey: ["nft-plot-notification", plotId] });
      } else if (data.reason === "already_minted") {
        toast({ title: "Already Minted", description: `ASA ${data.assetId} — check your badge to claim.` });
        queryClient.invalidateQueries({ queryKey: ["nft-plot-notification", plotId] });
      } else {
        toast({ title: "Retry Failed", description: data.error || "Could not restart mint.", variant: "destructive" });
      }
    } catch (err) {
      toast({ title: "Retry Failed", description: err instanceof Error ? err.message : "Unexpected error", variant: "destructive" });
    } finally {
      setIsRetryingPlotMintId(null);
    }
  };

  const handleMintAvatar = async (tier: CommanderTier) => {
    if (!player) return;

    // Fetch pricing — response now returns ascendCost (primary currency) and
    // algoNetworkFee (unavoidable Algorand tx fee, ~0.001 ALGO, wallet handles automatically).
    let ascendCost = 0;
    let algoPrice = 0;
    try {
      const priceRes = await fetch(resolveApiUrl(`/api/nft/commander-price/${tier}`));
      if (!priceRes.ok) throw new Error("Could not fetch commander price");
      const priceData: { ascendCost: number; algoGamePrice: number; algoNetworkFee: number; note: string; economyMode: string } = await priceRes.json();
      ascendCost = priceData.ascendCost;
      algoPrice = priceData.algoGamePrice;

      toast({
        title: "Minting Commander",
        description: `Cost: ${ascendCost} ASCEND${priceData.economyMode === "testing" ? " (testing price)" : ""}.${ALPHA_MODE ? "" : ` The Algorand network fee (~${priceData.algoNetworkFee} ALGO) is handled by your wallet automatically.`}`,
      });
    } catch (fetchErr) {
      toast({
        title: "Price Fetch Failed",
        description: fetchErr instanceof Error ? fetchErr.message : "Could not load commander pricing",
        variant: "destructive",
      });
      return;
    }

    // Step 1: Open wallet for confirmation BEFORE touching the server.
    // This matches the land purchase flow (wallet → confirm → success popup).
    if (!wallet.address) {
      toast({ title: "Wallet Required", description: "Connect your wallet to mint an Officer.", variant: "destructive" });
      return;
    }

    const playerId = player.id;
    // Step 2: Server creates avatar + fires async NFT mint (ASCEND deducted via clawback).
    const announce = (data: any) => {
      const nft = data?.nft;
      const name = data?.avatar?.name || tier;
      toast(nft?.assetId
        ? { title: "Officer Minted + NFT Created!", description: `${name} Commander is ready. ${ascendCost} ASCEND spent. NFT ASA ${nft.assetId} held in custody — open Commander Panel to claim.` }
        : { title: "Officer Minted!", description: `${name} — NFT claim coming to bottom-left panel.` });
      // Invalidate the NFT status query so CommanderNftStatus begins polling
      // for the on-chain confirmation (fire-and-forget mint in progress).
      if (data?.avatar?.id) queryClient.invalidateQueries({ queryKey: ["/api/nft/commander", data.avatar.id] });
    };
    const explain = (error: unknown) => {
      // Raw backend JSON (e.g. a 401 or validation error) is not shown to the player.
      const raw = error instanceof Error ? error.message : "Unexpected error";
      const clean = raw.includes("401")
        ? "Authentication required — reconnect your wallet and try again."
        : raw.includes("Insufficient ASCEND")
          ? raw
          : "Officer mint could not start. The badge will keep polling, or use Retry Mint.";
      toast({ title: "Mint Failed", description: clean, variant: "destructive" });
    };

    // FREE_PURCHASES (TestNet testing toggle): no wallet payment; the server skips the ALGO + ASCEND charge.
    if (freePurchases) {
      mintAvatarMutation.mutate({ playerId, tier }, { onSuccess: announce, onError: explain });
      return;
    }

    // Do not take a payment the server is bound to refuse. A payment already made is finished regardless.
    if (!loadPendingPayment(playerId, officerPurchaseId(tier)) && (player.ascend ?? 0) < ascendCost) {
      toast({ title: "Not Enough ASCEND", description: `This Officer needs ${ascendCost} ASCEND. Nothing was charged.`, variant: "destructive" });
      return;
    }

    // Paid: the payment's id is kept until the server mints, and a kept id is never paid for again.
    let minted: unknown;
    const outcome = await runPaidPurchase({
      playerId,
      parcelId: officerPurchaseId(tier),
      plotId: 0,
      amount: algoPrice,
      pay: (onSubmitting) => signCommanderMintAction(tier, ascendCost, algoPrice, onSubmitting),
      claim: async (algoPaymentTxId) => { minted = await mintAvatarMutation.mutateAsync({ playerId, tier, algoPaymentTxId }); },
      confirmDiscard: (pending) => window.confirm(
        `An earlier payment (TX ${pending.txId}) was never confirmed. Clear it only if your wallet shows it did not go through. Clear it?`),
    });
    queryClient.invalidateQueries({ queryKey: recoveryQueryKey(playerId) });
    if (!outcome || (outcome.phase === "failed" && outcome.title === NOT_SENT_TITLE)) return;
    if (outcome.phase === "owned") announce(minted);
    else toast({ title: outcome.title, description: outcome.description, variant: "destructive" });
  };

  const handleClaimCommanderNft = async (commanderId: string) => {
    if (!wallet.address) return;
    setIsClaimingCommanderNft(true);
    try {
      const attemptCommanderDeliver = async (): Promise<boolean> => {
        const res = await fetch(resolveApiUrl(`/api/nft/deliver-commander/${commanderId}`), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ address: wallet.address }),
        });
        const data = await res.json();

        if (data.success) {
          toast({ title: "Officer NFT Delivered!", description: `Your Officer NFT is now in your wallet. TX: ${data.txId?.slice(0, 8)}...` });
          queryClient.invalidateQueries({ queryKey: ["/api/nft/commander"] });
          return true;
        }

        if (data.reason === "not_in_custody") {
          toast({ title: "Already In Your Wallet", description: data.message || "NFT has already been delivered." });
          queryClient.invalidateQueries({ queryKey: ["/api/nft/commander"] });
          return true;
        }

        if (data.reason === "not_opted_in") {
          // Prompt user to opt-in to the ASA first
          const optedIn = await signOptInToPlotNft(data.assetId);
          if (!optedIn) return false;

          // Algorand block time is ~3.3s — retry up to 3 times with 4s gaps
          // to give the opt-in transaction time to be confirmed on-chain
          for (let attempt = 1; attempt <= 3; attempt++) {
            await new Promise(resolve => setTimeout(resolve, 4000));
            const retryRes = await fetch(resolveApiUrl(`/api/nft/deliver-commander/${commanderId}`), {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ address: wallet.address }),
            });
            const retryData = await retryRes.json();
            if (retryData.success) {
              toast({ title: "Officer NFT Delivered!", description: `Your Officer NFT is now in your wallet. TX: ${retryData.txId?.slice(0, 8)}...` });
              queryClient.invalidateQueries({ queryKey: ["/api/nft/commander"] });
              return true;
            }
            if (retryData.reason !== "not_opted_in") break;
          }
          // Opt-in confirmed but delivery still pending — badge stays visible for retry
          toast({
            title: "Opt-In Confirmed",
            description: "Your opt-in was approved. Click 'Claim NFT' one more time to complete the transfer.",
          });
          return false;
        }

        toast({ title: "Claim Info", description: data.message || "Unexpected state — try again.", variant: "destructive" });
        return false;
      };

      await attemptCommanderDeliver();
    } catch (err) {
      toast({ title: "Claim Failed", description: err instanceof Error ? err.message : "Unexpected error", variant: "destructive" });
    } finally {
      setIsClaimingCommanderNft(false);
    }
  };

  const handleSpecialAttack = (attackType: SpecialAttackType) => {
    if (!player || !selectedParcelId || !selectedParcel) return;
    specialAttackMutation.mutate(
      { playerId: player.id, attackType, targetParcelId: selectedParcelId },
      {
        onSuccess: (data: any) => {
          queueSpecialAttackAction(selectedParcel.plotId, attackType);
          const result = data.result;
          toast({ title: "Special Attack Launched", description: `${result?.effect || "Attack successful"} - ${result?.damage || 0} damage dealt` });
        },
        onError: (error) => toast({ title: "Attack Failed", description: error.message, variant: "destructive" }),
      }
    );
  };

  const handleSwitchCommander = (index: number) => {
    if (!player) return;
    switchCommanderMutation.mutate(
      { playerId: player.id, commanderIndex: index },
      {
        onSuccess: () => {
          queueSwitchCommanderAction(index);
          toast({ title: "Commander Switched", description: "Active commander updated." });
        },
        onError: (error) => toast({ title: "Switch Failed", description: error.message, variant: "destructive" }),
      }
    );
  };

  const handleDeployDrone = (targetParcelId?: string) => {
    if (!player) return;
    const targetParcel = targetParcelId
      ? gameState?.parcels.find((p) => p.id === targetParcelId)
      : null;
    deployDroneMutation.mutate(
      { playerId: player.id, targetParcelId },
      {
        onSuccess: () => {
          queueDeployDroneAction(targetParcel?.plotId);
          toast({ title: "Drone Deployed", description: "Recon Drone is now scouting enemy territory." });
        },
        onError: (error) => toast({ title: "Deploy Failed", description: error.message, variant: "destructive" }),
      }
    );
  };

  const handleDeploySatellite = () => {
    if (!player) return;
    deploySatelliteMutation.mutate(
      { playerId: player.id },
      {
        onSuccess: () => {
          queueDeploySatelliteAction();
          toast({ title: "Satellite Launched", description: "+25% mining yield on all your territories for 1 hour." });
        },
        onError: (error) => toast({ title: "Launch Failed", description: error.message, variant: "destructive" }),
      }
    );
  };

  const handleTabChange = (tab: NavTab) => {
    setActiveTab(tab);
    if (tab !== "map") setShowFullLandSheet(false);
    if (tab === "map") setSelectedParcelId(selectedParcelId);
  };

  // ── Panel framework: one territory panel at a time, and Escape/back steps toward the globe ──
  const territoryWindows = useTerritoryUi();
  const soundPlace = place;
  useGameSound({
    place: soundPlace?.current.id ?? null, room: soundPlace?.id ?? null, base: !!territoryWindows.base,
    // Only the raids the banner and the menu show this player as well.
    threat: incomingRaids(gameState?.battles ?? [], player?.id, serverNow()).length > 0,
    level: useCameraLevel(), biome: plots.get(selectedParcelId)?.biome ?? null, selected: selectedParcelId,
  });
  useEffect(() => {
    // Opening the base, or the command console, from inside a place goes to it.
    if (placeOpen && ((territoryWindows.base && territoryWindows.base.request !== baseAtEntryRef.current) || territoryWindows.terminal)) {
      leavingRef.current = "elsewhere";
      setActiveTab("map");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [territoryWindows.base, territoryWindows.terminal]);
  useEffect(() => {
    // Opening the base window replaces the plot sheet instead of stacking on it.
    if (territoryWindows.base) {
      setShowFullLandSheet(false);
      setLandSheetFocusUpgrades(false);
    }
  }, [territoryWindows.base]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!shouldHandleEscape({ key: e.key, defaultPrevented: e.defaultPrevented, target: e.target as HTMLElement | null })) return;
      if (document.querySelector(OPEN_LAYER)) return; // a dialog or menu on top closes first
      const target = panelToClose({
        destination: placeOpen,
        plotSheet: showFullLandSheet,
        base: !!territoryWindows.base,
        terminal: territoryWindows.terminal,
        fullscreenTab: isMobile && activeTab !== "map",
      });
      if (!target) return; // nothing open: the globe keeps its own Escape
      e.preventDefault();
      e.stopPropagation();
      if (target === "plotSheet") { setShowFullLandSheet(false); setLandSheetFocusUpgrades(false); }
      else if (target === "base") territoryUi.closeBase();
      else if (target === "terminal") territoryUi.closeTerminal();
      else setActiveTab("map"); // a place on a desktop, a full-screen panel on a phone
    };
    // Capture phase so an open panel closes before the globe leaves planet view.
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [showFullLandSheet, territoryWindows.base, territoryWindows.terminal, isMobile, activeTab, placeOpen]);

  /** Navigate to a parcel on the globe, forcing a camera fly-to and showing a brief transition overlay. */
  const flyToParcelOnMap = (parcelId: string) => {
    setSelectedParcelId(parcelId);
    setFlyRequestId(prev => prev + 1);
    leavingRef.current = "elsewhere";
    if (activeTab !== "map") {
      setMapTransitioning(true);
      setTimeout(() => setMapTransitioning(false), 600);
    }
    setActiveTab("map");
  };

  // ── First-game guide: opens the place an objective talks about, never acts for the player ──
  const stores = useTerritory(player?.id);
  // The Academy's own query, so passing a lesson there counts here at once.
  const lessonsPassed = useQuery<{ passed: string[] }>({
    queryKey: ["university-passed", player?.id],
    enabled: !!player && !player.isAI,
    queryFn: async () => (await apiRequest("GET", `/api/university/passed?playerId=${encodeURIComponent(player!.id)}`)).json(),
  });
  const guideActive = guideProgress.data?.status === "active";
  // Opening a base brings the camera down to it, so building and collecting happen in view.
  const openedBase = territoryWindows.base ? parcelOfOpenBase() : null;
  function parcelOfOpenBase() {
    const id = territoryWindows.base?.parcelId ?? null;
    const own = plots.own;
    return own.find((p) => p.id === id) ?? (id ? null : own[0] ?? null);
  }
  const openedBaseId = openedBase?.id ?? null;
  useEffect(() => {
    if (!openedBase || isMobile) return;
    const { lat, lng } = openedBase;
    // After a flight started by selecting the same plot, so this one decides where the camera ends.
    const timer = setTimeout(() => requestCamera("settlement", { lat, lng }), 80);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openedBaseId, territoryWindows.base?.request]);

  const leftWindowOpen = !!territoryWindows.base || territoryWindows.terminal;
  // The base window covers the left panel, so the panel steps aside instead of showing round its edges.
  const leftPanelShown = panels.left && !leftWindowOpen && !placeOpen;
  useEffect(() => {
    if (isMobile || dashboardOn) { setViewShift(0, 0); return; }
    const rem = 16 * uiScale.scale;
    const card = guideActive && territoryWindows.base ? 23.5 : 0;
    setViewShift(clearShift(uiScale.width, leftWindowOpen ? 27.5 * rem : 0, (4.75 + card) * rem), territoryWindows.base ? 30 : 0);
  }, [isMobile, dashboardOn, uiScale, guideActive, leftWindowOpen, territoryWindows.base]);

  // On a desktop the Base window already shows everything about the plot it is open on.
  const plotWindowOpen = showsPlotSurface(activeTab, isMobile) && !!selectedParcel && showSelectedPlotPanel && !launchOpen && !placeOpen
    && (isMobile || territoryWindows.base?.parcelId !== selectedParcel.id);
  const guideGo = (place: GuidePlace) => {
    if (place === "name-commander") { requestCommanderNaming(); return; }
    // A phone shows one full-screen window at a time; on a desktop the base comes back after the place is closed.
    if (isMobile || place === "map") { territoryUi.closeBase(); territoryUi.closeTerminal(); leavingRef.current = "map"; }
    if (place === "commander") setHqSection("overview");
    handleTabChange(({ map: "map", commander: "commander", armory: "armory", university: "university", battle: "battles", market: "trade", faction: "factions" } as const)[place]);
  };
  // Somebody asked to be taken to a settlement from another screen (an officer's post): the screens step aside.
  const goThere = useRef(guideGo); goThere.current = guideGo;
  useEffect(() => { const go = () => goThere.current("map"); window.addEventListener(VISIT_EVENT, go); return () => window.removeEventListener(VISIT_EVENT, go); }, []);
  // The walk hands over to the one sheet where subplots are bought and built on.
  useEffect(() => {
    const open = (e: Event) => { leaveInspect(); handleParcelSelect((e as CustomEvent<string>).detail); setActiveTab("map"); setShowFullLandSheet(true); };
    window.addEventListener(SUBPLOTS_EVENT, open); return () => window.removeEventListener(SUBPLOTS_EVENT, open);
  }, [handleParcelSelect]);
  const guideBattles = useMemo(
    () => (player ? (player.attacksWon ?? 0) + (player.attacksLost ?? 0) + (gameState?.battles ?? []).filter((b) => b.attackerId === player.id).length : 0),
    [player, gameState?.battles],
  );

  const filledTrades = useFilledTrades(!!player);
  const guideFacts: GuideFacts | null = useMemo(
    () => (stores.data && player ? {
      overview: stores.data, marks: guideProgress.data?.marks ?? [], commanderNamed: !!personalCommanderQuery.data?.commander, commanderUnknown: !personalCommanderQuery.data,
      doctrine: personalCommanderQuery.data?.commander?.archetype ?? null, battles: guideBattles,
      lessons: lessonsPassed.data?.passed.length ?? 0, officers: player.commanders?.length ?? 0,
      trades: filledTrades?.filter((o) => o.offererId === player.id || o.filledById === player.id).length ?? 0,
      attacksWon: player.attacksWon ?? 0, faction: player.playerFactionId ?? null,
    } : null),
    [stores.data, player, guideProgress.data, personalCommanderQuery.data, guideBattles, lessonsPassed.data, filledTrades],
  );
  const goToEvent = (place: FeedPlace) => {
    if (place.to === "base") territoryUi.openBase(place.parcelId);
    else if (place.to === "battle") watchBattle(place.battleId);
    else if (place.to === "officers") { setHqSection("officers"); handleTabChange("commander"); }
    else if (place.to === "campaign") { setActiveTab("map"); openCampaign(); }
    else handleTabChange(place.to === "market" ? "trade" : "armory");
  };
  const feed = useStrategicFeed({
    player: player ?? null, facts: guideFacts, battles: gameState?.battles, trades: filledTrades,
    plotOf: (id) => plots.get(id)?.plotId, nameOf: (id) => gameState?.players.find((p) => p.id === id)?.name,
    onFresh: (items) => {
      const sound = cueFor(items);
      // A page loaded again while the same raid runs does not sound the alarm again.
      if (sound && (sound.cue !== "threat" || onceFor(sound.id))) cue(sound.cue, { patient: true });
      if (sound?.cue === "chapter" && onceFor(sound.id)) audio.playMoment("beyond-the-horizon");
      const n = noticeFor(items);
      // The most pressing of them is also spoken, once per browser.
      const spoken = sound && lineForEvent(sound.id);
      if (spoken && onceFor(`said:${sound.id}`)) commanderVoice.say(spoken);
      // The stage already shows the battle being watched, and the guide speaks for itself.
      if (!n || guideActive || (n.item?.place.to === "battle" && n.item.place.battleId === watchingBattleId)) return;
      const item = n.item;
      toast({ title: n.title, description: n.detail, action: item ? <ToastAction altText={item.go} onClick={() => goToEvent(item.place)}>{item.go}</ToastAction> : undefined });
    },
  });
  /** An objective or recommendation picked in the Headquarters. */
  const goToGoal = (action: GoalAction) => {
    if (action === "base") { territoryUi.openBase(guideFacts?.overview.territories[0]?.parcelId ?? null); return; }
    if (action === "commander") {
      if (personalCommanderQuery.data?.status === "none") requestCommanderNaming(); else setHqSection("doctrine");
      return;
    }
    if (action === "map") { leavingRef.current = "elsewhere"; requestCamera("planet"); }
    handleTabChange(({ map: "map", battle: "battles", market: "trade", lessons: "university", faction: "factions" } as const)[action]);
  };
  const openGroup = (groupId: string) => {
    if (place?.id === groupId) { setActiveTab("map"); return; }
    if (place) lastTabByGroupRef.current[place.id] = place.current.tab;
    const group = RAIL_GROUPS.find((g) => g.id === groupId)!;
    if (groupId === "commander") setHqSection("overview");
    if (groupId === "battle") { setWarSection("room"); setWatchingBattleId(null); }
    // The Headquarters always opens on its overview; the others where the player left them.
    handleTabChange((groupId !== "commander" && lastTabByGroupRef.current[groupId]) || group.tabs[0]);
  };

  const handleParcelSelectFromInventory = (id: string) => {
    flyToParcelOnMap(id);
  };

  const handleLocateTerritory = () => {
    if (!player || !gameState) return;
    const ownedPlots = gameState.parcels.filter(p => p.ownerId === player.id);
    if (ownedPlots.length > 0) {
      let candidates = ownedPlots.filter(p => p.id !== lastLocatedOwnedId.current);
      if (candidates.length === 0) candidates = ownedPlots;
      const pick = candidates[Math.floor(Math.random() * candidates.length)];
      lastLocatedOwnedId.current = pick.id;
      flyToParcelOnMap(pick.id);
    }
  };

  const handleFindEnemyTarget = () => {
    if (!gameState) return;
    const enemyPlots = gameState.parcels.filter(p => p.ownerId && p.ownerId !== player?.id);
    if (enemyPlots.length > 0) {
      let candidates = enemyPlots.filter(p => p.id !== lastLocatedEnemyId.current);
      if (candidates.length === 0) candidates = enemyPlots;
      const randomEnemy = candidates[Math.floor(Math.random() * candidates.length)];
      lastLocatedEnemyId.current = randomEnemy.id;
      flyToParcelOnMap(randomEnemy.id);
      toast({ title: "Enemy Located", description: `Plot #${randomEnemy.plotId} owned by ${randomEnemy.ownerType === "ai" ? "AI Faction" : "Player"} — tap to attack!` });
    } else {
      toast({ title: "No Enemies Found", description: "No enemy territories detected yet." });
    }
  };

  const handleViewOnGlobe = (parcelId: string) => {
    flyToParcelOnMap(parcelId);
  };

  const playerHasOwnedPlots = plots.own.length > 0;

  // Only show the full-screen connection error on the INITIAL load (no data yet).
  // Once gameState is cached, a transient refetch failure (flaky mobile signal,
  // the 30s poll blipping) must NOT blow the whole game away and snap back — that
  // read as the wallet/screen "flashing". Keep rendering the game with last-good
  // state; the next successful refetch recovers silently.
  if (error && !gameState) {
    return (
      <div className="flex items-center justify-center h-screen bg-background" data-testid="game-error">
        <div className="text-center p-8">
          <p className="text-destructive font-display text-xl uppercase tracking-wide">Connection Error</p>
          <p className="text-muted-foreground mt-2 max-w-xs">The game server did not answer. Nothing you own is affected. Trying again every 30 seconds.</p>
          <Button className="mt-4" onClick={() => void retryGameState()} disabled={gameStateLoading} data-testid="game-error-retry">{gameStateLoading ? "Trying…" : "Try now"}</Button>
        </div>
      </div>
    );
  }

  if (showGamerTag && newPlayerId) {
    return (
      <GamerTagModal
        playerId={newPlayerId}
        walletAddress={wallet.address || ""}
        onComplete={(name) => {
          setShowGamerTag(false);
          setNewPlayerId(null);
          setGamerTagDismissed(true);
          queryClient.invalidateQueries({ queryKey: ["/api/game/state"] });
          toast({ title: `Welcome, ${name}!`, description: "Your commander tag has been set." });
        }}
        onSkip={() => {
          setShowGamerTag(false);
          setNewPlayerId(null);
          setGamerTagDismissed(true);
        }}
      />
    );
  }

  if (walletStatus === "restoring") {
    return (
      <div className="flex items-center justify-center h-screen bg-background" data-testid="wallet-restoring">
        <div className="text-center">
          <div className="w-16 h-16 border-4 border-primary border-t-transparent rounded-full animate-spin mx-auto mb-4" />
          <p className="font-display text-lg uppercase tracking-wide text-muted-foreground">Reconnecting Wallet...</p>
        </div>
      </div>
    );
  }

  if (!isConnected && !TEST_GLOBE) {
    // No redirect here: "/" mounts this component, so sending a session-less
    // dev visitor there reloads forever and wipes the faction picker, which is
    // what signs them in.
    return (
      <div className="min-h-screen overflow-y-auto bg-background flex flex-col" data-testid="wallet-gate">
        <div className="flex-1 flex flex-col items-center justify-center px-6 py-16">
          <div className="text-center w-full max-w-sm space-y-6">
            <div className="flex justify-center">
              <div className="w-20 h-20 rounded-full bg-primary/10 flex items-center justify-center">
                <Globe className="w-10 h-10 text-primary" />
              </div>
            </div>
            <h1 className="font-display text-3xl uppercase tracking-wide text-primary">FRONTIER</h1>
            <p className="text-muted-foreground text-sm leading-relaxed">
              Connect your Algorand wallet to enter the game. Compete for 21,000 land plots on a 3D globe, build facilities, and earn ASCEND tokens.
            </p>
            <div className="flex items-center gap-2 text-xs text-muted-foreground justify-center">
              <Shield className="w-4 h-4" />
              <span>New players receive 500 ASCEND tokens</span>
            </div>
            <WalletConnect className="w-full" />
            <p className="text-[10px] text-muted-foreground/60">Algorand {networkLabel} | Pera Wallet & LUTE Wallet Supported</p>
          </div>
        </div>
      </div>
    );
  }

  const commandCenterProps = {
    player,
    parcels: gameState?.parcels ?? [],
    selectedParcel,
    onSelectParcel: (id: string) => {
      setSelectedParcelId(id);
    },
    onCollectAll: handleCollectAll,
    onOpenBase: handleOpenBase,
    onOpenBaseFor: handleOpenBaseFor,
    onUpgrade: handleUpgrade,
    // One upgrade location: the plot sheet (mobile shows it on the map tab).
    onManageUpgrades: () => {
      territoryUi.closeBase();
      if (isMobile) setActiveTab("map");
      setLandSheetFocusUpgrades(true);
      setShowFullLandSheet(true);
    },
    onAttack: () => handleRequestAttack(),
    onClaim: handlePurchase,
    claimLabel: purchaseButtonLabel(selectedParcel?.purchasePriceAlgo ?? null, purchaseMode),
    isUpgrading: upgradeMutation.isPending,
    isCollecting: collectMutation.isPending,
  };

  const mobileMenuContent = (
    <CommandCenterPanel {...commandCenterProps} className="h-full" />
  );


  // ── Panel registry ──────────────────────────────────────────────────────────
  // Single source of truth for "what panels exist and what they render." Only
  // the flag-gated (off-by-default) dashboard-canvas widget map is built from
  // this today — the desktop rail and mobile fullscreen panel below still have
  // their own hand-written blocks. Migrating those is tracked as a follow-up;
  // this proves the registry shape before touching the two live-by-default
  // rendering paths every player actually uses.
  const dashboardPanelRegistry: { id: string; title: string; content: React.ReactNode }[] = [
    { id: "commandcenter", title: "Your territories", content: <CommandCenterPanel {...commandCenterProps} className="h-full" /> },
    {
      id: "warroom",
      title: "War Room",
      content: gameState ? (
        <WarRoomPanel
          battles={gameState.battles}
          parcels={gameState.parcels}
          events={gameState.events}
          players={gameState.players}
          equippedCommander={player?.commander ?? null}
          playerId={player?.id}
          onWatchBattle={setWatchingBattleId}
          onViewOnGlobe={handleViewOnGlobe}
          onPlotSelect={setSelectedParcelId}
          onAttackTarget={handleRequestAttack}
          className="h-full border-0 rounded-none overflow-auto"
        />
      ) : null,
    },
    {
      id: "rankings",
      title: "Rankings",
      content: gameState ? (
        <LeaderboardPanel
          entries={gameState.leaderboard}
          currentPlayerId={player?.id || null}
          className="h-full border-0 rounded-none overflow-auto"
        />
      ) : null,
    },
    {
      id: "armory",
      title: "Armory",
      content: player ? (
        <ArmoryPanel playerId={player.id} ascend={player.ascend ?? undefined} />
      ) : (
        <div className="p-6 text-center text-sm text-muted-foreground">
          Connect your wallet to access the Armory.
        </div>
      ),
    },
    { id: "university", title: "Academy", content: <UniversityPanel playerId={player?.id} /> },
    {
      id: "commander",
      title: "Commander",
      content: (
        <CommanderPanel
          player={player}
          onMintAvatar={handleMintAvatar}
          onDeployDrone={handleDeployDrone}
          onDeploySatellite={handleDeploySatellite}
          onSwitchCommander={handleSwitchCommander}
          onClaimCommanderNft={handleClaimCommanderNft}
          onDeliverPlotNft={handleDeliverPlotNft}
          isDeliveringPlotNftId={isDeliveringPlotNftId}
          onClaimAllPlotNfts={handleClaimAllPlotNfts}
          isClaimingAllPlotNfts={isClaimingAllPlotNfts}
          onAttack={handleAttackConfirm}
          isMinting={mintAvatarMutation.isPending || isSigningBusy}
          isDeployingDrone={deployDroneMutation.isPending}
          isDeployingSatellite={deploySatelliteMutation.isPending}
          isClaimingCommanderNft={isClaimingCommanderNft}
          isAttacking={attackMutation.isPending}
          openBattlefrontSignal={attackIntent}
          selectedParcel={selectedParcel}
          allParcels={gameState?.parcels ?? []}
          ownedParcels={plots.own}
          battles={gameState?.battles ?? []}
            onSelectTarget={setSelectedParcelId}
            onSourceParcelChange={setPlannerSourceParcelId}
            onOpenMap={() => setActiveTab("map")}
            wallet={{ isConnected: wallet.isConnected, address: wallet.address }}
            className="h-full border-0 rounded-none overflow-auto"
        />
      ),
    },
    {
      id: "trade",
      title: "Trade",
      content: (
        <TradeStationPanel
          currentPlayerId={player?.id ?? ""}
          currentPlayerName={player?.name ?? ""}
          className="h-full border-0 rounded-none overflow-hidden"
        />
      ),
    },
    { id: "factions", title: "Factions", content: <FactionPanel player={player} className="h-full border-0 rounded-none overflow-hidden" /> },
    {
      id: "markets",
      title: "Markets",
      content: (
        <PredictionMarketsPanel
          currentPlayerId={player?.id ?? ""}
          currentPlayerAscend={player?.ascend ?? 0}
          className="h-full border-0 rounded-none overflow-hidden"
        />
      ),
    },
  ];
  const dashboardWidgets = Object.fromEntries(
    dashboardPanelRegistry.map(({ id, title, content }) => [id, { title, content }])
  );

  const commanderPanelProps: CommanderPanelProps = {
    player,
    onMintAvatar: handleMintAvatar,
    onDeployDrone: handleDeployDrone,
    onDeploySatellite: handleDeploySatellite,
    onSwitchCommander: handleSwitchCommander,
    onClaimCommanderNft: handleClaimCommanderNft,
    onDeliverPlotNft: handleDeliverPlotNft,
    isDeliveringPlotNftId,
    onClaimAllPlotNfts: handleClaimAllPlotNfts,
    isClaimingAllPlotNfts,
    onAttack: handleAttackConfirm,
    isMinting: mintAvatarMutation.isPending || isSigningBusy,
    isDeployingDrone: deployDroneMutation.isPending,
    isDeployingSatellite: deploySatelliteMutation.isPending,
    isClaimingCommanderNft,
    isAttacking: attackMutation.isPending,
    openBattlefrontSignal: attackIntent,
    selectedParcel,
    ownedParcels: plots.own,
    allParcels: gameState?.parcels ?? [],
    battles: gameState?.battles ?? [],
    onSelectTarget: setSelectedParcelId,
    onOpenMap: () => { leavingRef.current = "map"; setActiveTab("map"); },
    wallet: { isConnected: wallet.isConnected, address: wallet.address },
  };

  /** What a place shows on a desktop. Anything without a layout of its own falls back to the shared panel. */
  const renderPlace = (): React.ReactNode => {
    const show = (id: string) => { leavingRef.current = "elsewhere"; setSelectedParcelId(id); handleViewOnGlobe(id); setActiveTab("map"); };
    if (place?.current.tab === "commander" && player) {
      return (
        <CommanderHeadquarters
          section={hqSection} onSection={setHqSection} player={player}
          personal={personalCommanderQuery.data?.commander}
          personalFailed={personalCommanderQuery.isError} signedOut={personalCommanderQuery.error?.message.startsWith("401")} onRetryPersonal={() => void personalCommanderQuery.refetch()}
          facts={guideFacts} leaderboard={gameState?.leaderboard ?? []} panel={commanderPanelProps}
          onGo={goToGoal} onOpenBase={(id) => territoryUi.openBase(id)}
          onArmory={() => setActiveTab("armory")}
          onLeadAttack={(id) => { setWarLeader(id); setWatchingBattleId(null); setWarSection("table"); setActiveTab("battles"); }}
        />
      );
    }
    if (place?.current.tab === "armory" && player) return <ArmoryPanel wide playerId={player.id} ascend={player.ascend} />;
    if (place?.current.tab === "university") {
      const c = personalCommanderQuery.data?.commander;
      return <UniversityPanel wide playerId={player?.id} instructor={c ? <CommanderPortrait commander={{ id: c.id, name: c.name, tier: "sentinel" }} archetype={c.archetype} featured /> : undefined} />;
    }
    if (place?.current.war === "table" && gameState && player) {
      return (
        <WarTable
          key={player.id} player={player} parcels={gameState.parcels} ownerName={(id) => gameState.players.find((p) => p.id === id)?.name}
          target={selectedParcel} battles={gameState.battles} onTarget={setSelectedParcelId} onAttack={handleAttackConfirm} isAttacking={attackMutation.isPending}
          leaderId={warLeader} onFindLand={() => { leavingRef.current = "elsewhere"; requestCamera("planet"); setActiveTab("map"); }}
        />
      );
    }
    if (place?.current.war === "front" && gameState && player) {
      return (
        <Operations
          key={player.id} player={player} players={gameState.players} parcels={gameState.parcels} battles={gameState.battles}
          status={(now) => commandStatus({ player, personal: personalCommanderQuery.data?.commander, battles: gameState.battles, now })}
          watching={watchingBattleId} onWatch={setWatchingBattleId} onPlan={handleRequestAttack} onDefences={(id) => territoryUi.openBase(id)} onShowPlot={show}
        />
      );
    }
    if (place?.current.tab === "battles" && gameState) {
      return (
        <WarRoomHall
          battles={gameState.battles} events={gameState.events} players={gameState.players} parcels={gameState.parcels} player={player}
          status={(now) => (player ? commandStatus({ player, personal: personalCommanderQuery.data?.commander, battles: gameState.battles, now }) : null)}
          onWatch={watchBattle}
          onShowPlot={show}
          onAttack={handleRequestAttack}
          onBattlefront={() => { setWatchingBattleId(null); setWarSection("front"); }}
          onDefences={(id) => territoryUi.openBase(id)}
          recon={<CommanderPanel {...commanderPanelProps} parts={["special", "recon"]} className="h-auto border-0" />}
        />
      );
    }
    if (place?.current.tab === "inventory" && player) {
      return (
        <LandHall
          overview={stores.data ?? null} failed={stores.isError && !stores.data} onRetry={() => void stores.refetch()}
          stores={renderRailPanel("inventory")} claims={<CommanderPanel {...commanderPanelProps} parts={["claims"]} className="h-auto border-0" />}
          onOpenBase={(id) => territoryUi.openBase(id)} onShow={show} onFindLand={() => { leavingRef.current = "elsewhere"; requestCamera("planet"); setActiveTab("map"); }}
        />
      );
    }
    if (place?.id === "market" && place.current.tab !== "economics") {
      return (
        <MarketHall stores={stores.data?.inventory ?? null} ascend={player?.ascend} note={place.current.tab === "trade"
          ? "An offer swaps one thing for another. It stays open until somebody accepts it or you cancel it. Trading is never needed to play."
          : "A bet is paid in ASCEND, and you can lose it. Nothing in the game needs one."}>
          {renderRailPanel(place.current.tab)}
        </MarketHall>
      );
    }
    return place ? renderRailPanel(place.current.tab) : null;
  };

  /** One builder for every panel: a place and its small floating window render the same thing. */
  const renderRailPanel = (tab: RailTab): React.ReactNode => (
    tab === "armory" ? (
          <div className="flex-1 overflow-y-auto">
            {player ? (
              <ArmoryPanel playerId={player.id} ascend={player.ascend ?? undefined} />
            ) : (
              <div className="p-8 text-center text-muted-foreground">
                Connect your wallet to access the Armory.
              </div>
            )}
          </div>
        ) : tab === "university" ? (
          <div className="flex-1 overflow-y-auto">
            <UniversityPanel playerId={player?.id} />
          </div>
        ) : tab === "trade" ? (
          <TradeStationPanel
            currentPlayerId={player?.id ?? ""}
            currentPlayerName={player?.name ?? ""}
            className="flex-1 border-0 rounded-none overflow-hidden"
          />
        ) : tab === "factions" ? (
          <FactionPanel
            player={player}
            className="flex-1 border-0 rounded-none overflow-hidden"
          />
        ) : tab === "markets" ? (
          <PredictionMarketsPanel
            currentPlayerId={player?.id ?? ""}
            currentPlayerAscend={player?.ascend ?? 0}
            className="flex-1 border-0 rounded-none overflow-hidden"
          />
        ) : tab === "commander" ? (
          <CommanderPanel {...commanderPanelProps} className="flex-1 border-0 rounded-none overflow-auto" />
        ) : tab === "inventory" && gameState ? (
          <InventoryPanel
              stores={stores.data?.inventory ?? null}
            player={player}
            parcels={gameState.parcels}
            onCollectAll={handleCollectAll}
            onSelectParcel={handleParcelSelectFromInventory}
            onOpenBase={handleOpenBaseFor}
            isCollecting={collectMutation.isPending}
            onOpenLootBox={handleOpenLootBox}
            openingLootBoxId={openingLootBoxId}
          />
        ) : tab === "economics" ? (
          <Suspense fallback={<p className="p-4 text-[13px] text-white/75">Loading the economy…</p>}><EconomicsPanel className="flex-1 border-0 rounded-none overflow-auto" /></Suspense>
        ) : tab === "intel" ? (
          <div className="flex-1 overflow-y-auto">
            <WorldIntelPanel className="h-full" onReplayStateChange={handleReplayStateChange} />
          </div>
        ) : gameState ? (
          tab === "battles" ? (
            <WarRoomPanel
              battles={gameState.battles}
              parcels={gameState.parcels}
              events={gameState.events}
              players={gameState.players}
              equippedCommander={player?.commander ?? null}
              playerId={player?.id}
              onWatchBattle={setWatchingBattleId}
              onViewOnGlobe={handleViewOnGlobe}
              onPlotSelect={setSelectedParcelId}
              onAttackTarget={handleRequestAttack}
              className="flex-1 border-0 rounded-none overflow-auto"
            />
          ) : (
            <LeaderboardPanel
              entries={gameState.leaderboard}
              currentPlayerId={player?.id || null}
              className="flex-1 border-0 rounded-none overflow-auto"
            />
          )
        ) : null
  );

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-black" data-testid="game-layout">
      {gameState ? (
        <>
          <div className="absolute inset-0 w-full h-full">
            <PlanetGuard>
            <PlanetGlobe
              parcels={gameState.parcels}
              players={gameState.players}
              currentPlayerId={player?.id || null}
              selectedParcelId={selectedParcelId}
              onParcelSelect={handleParcelSelect}
              onAttack={() => handleRequestAttack()}
              onOpenBase={handleOpenBase}
              // The plot card's "Develop" button: open plot management (it did nothing before).
              onBuild={() => { territoryUi.closeBase(); setShowFullLandSheet(true); }}
              onPurchase={handlePurchase}
              purchaseMode={purchaseMode}
              className="absolute inset-0 w-full h-full"
              hudClassName={dashboardOn ? "" : cn("md:top-[var(--top-h)]", placeOpen && "md:invisible", territoryWindows.base || territoryWindows.terminal ? "md:left-[27rem]" : panels.left && "md:left-60 lg:left-72", "md:right-[4.75rem]")}
              battles={gameState.battles}
              livePulses={livePulses}
              orbitalEvents={orbitalEvents}
              replayEvents={replayEvents}
              replayTime={replayTime}
              replayVisibleTypes={replayVisibleTypes}
              streamMode={streamMode}
              flyRequestId={flyRequestId}
              nftInfo={null}
              onDeliverNft={undefined}
              isDeliveringNft={false}
              hideMobileParcelCard={showSelectedPlotPanel}
              plannerOriginParcel={plannerOriginParcel}
              plannerTargetParcel={plannerTargetParcel}
            />
            </PlanetGuard>
          </div>

          {/* Brief overlay when transitioning from a panel to the map */}
          {mapTransitioning && (
            <div
              className="absolute inset-0 z-20 bg-black/80 flex items-center justify-center pointer-events-none transition-opacity duration-500"
              style={{ animation: "fadeOut 600ms ease-out forwards" }}
            >
              <p className="text-muted-foreground font-display text-sm uppercase tracking-wide">Locating plot...</p>
            </div>
          )}
        </>
      ) : null}

      <div className="absolute top-0 left-0 right-0 z-40">
        <TopBar
          isConnected={isConnected}
          mobileMenuContent={mobileMenuContent}
          playerFactionId={player?.playerFactionId ?? null}
          resources={player ? (
            <ResourceBar
              overview={stores.data} ascend={player.ascend ?? 0} ascendUnclaimed={totalClaimableAscend}
              ascendPerDay={plots.own.reduce((n, p) => n + ascendRatePerDay(p), 0)}
            />
          ) : null}
          dashboardOn={dashboardOn}
          onToggleDashboard={toggleDashboard}
          claimableAscend={totalClaimableAscend}
          onClaimAscend={handleClaimAscend}
          isClaimingAscend={claimAscendMutation.isPending}
        />
        {/* Season countdown badge — shown when a season is active */}
        {seasonCountdown && (
          <div
            className="absolute top-full left-1/2 -translate-x-1/2 mt-1 pointer-events-none select-none flex items-center gap-2 px-3 py-1 rounded-full z-50"
            style={{
              background: "rgba(4,8,20,0.85)",
              border: "1px solid rgba(0,229,255,0.25)",
              backdropFilter: "blur(8px)",
              fontFamily: "monospace",
              fontSize: 12,
              letterSpacing: "0.2em",
              color: "rgba(0,229,255,0.8)",
            }}
          >
            <span style={{ width: 6, height: 6, borderRadius: "50%", background: "#00e5ff", display: "inline-block", boxShadow: "0 0 6px #00e5ff" }} />
            {seasonName ? `${seasonName.toUpperCase()} · ` : "SEASON · "}
            {seasonCountdown}
          </div>
        )}
      </div>

      {/* Not during the guide: it has not explained impacts yet, and the notice lay over the first settlement. */}
      {impactEvents.length > 0 && !guideActive && (
        <OrbitalEventToast events={impactEvents} className={dashboardOn ? "" : "md:top-44 md:right-[5.5rem]"} />
      )}


      {/* Inside a place the mark on War Room, and War Room itself, say it. */}
      {gameState && !placeOpen && <IncomingRaidBanner state={gameState} playerId={player?.id} onOpen={watchBattle} />}

      {/* Morale debuff warning badge */}
      {player?.moraleDebuffUntil && player.moraleDebuffUntil > serverNow() && (
        <div
          // Beside the menu on the right edge.
          className={cn("absolute top-[var(--top-h)] right-4 mt-1 z-40 flex items-center gap-1.5 px-3 py-1 rounded-full pointer-events-none select-none", "md:right-[5.5rem]")}
          style={{
            background: "rgba(20,4,4,0.88)",
            border: "1px solid rgba(255,60,60,0.4)",
            backdropFilter: "blur(8px)",
            fontFamily: "monospace",
            fontSize: 12,
            letterSpacing: "0.15em",
            color: "rgba(255,100,100,0.9)",
          }}
          data-testid="morale-debuff-badge"
        >
          <AlertTriangle style={{ width: 10, height: 10 }} />
          MORALE LOW · {Math.ceil((player.moraleDebuffUntil - serverNow()) / 60000)}m
          {(player.consecutiveLosses ?? 0) > 1 && (
            <span style={{ color: "rgba(255,60,60,0.7)", marginLeft: 4 }}>
              ×{player.consecutiveLosses} LOSSES
            </span>
          )}
        </div>
      )}

      {/* Attack cooldown warning badge */}
      {player?.attackCooldownUntil && player.attackCooldownUntil > serverNow() && (
        <div
          className="absolute top-[var(--top-h)] right-4 mt-8 z-40 md:right-[5.5rem] flex items-center gap-1.5 px-3 py-1 rounded-full pointer-events-none select-none"
          style={{
            background: "rgba(8,8,20,0.88)",
            border: "1px solid rgba(255,165,0,0.4)",
            backdropFilter: "blur(8px)",
            fontFamily: "monospace",
            fontSize: 12,
            letterSpacing: "0.15em",
            color: "rgba(255,180,80,0.9)",
          }}
          data-testid="attack-cooldown-badge"
        >
          <Clock style={{ width: 10, height: 10 }} />
          ATK COOLDOWN · {Math.ceil((player.attackCooldownUntil - serverNow()) / 60000)}m
        </div>
      )}

      {/* Not while the guide runs: a wallet request is not a new player's first job, and it sat over the map. */}
      {isConnected && ascendAsaId && isOptedInToAscend === false && !placeOpen && !guideActive && !firstEntryOverlayOpen() && !ceremonyOpen && (
        /* On a desktop it stands above the map's distance buttons: at the top the campaign card covered it. */
        <div className={cn("pointer-events-none absolute inset-x-0 top-[calc(var(--top-h)+0.5rem)] z-30 flex justify-center md:bottom-[7.25rem] md:top-auto", !dashboardOn && [territoryWindows.base || territoryWindows.terminal ? "md:left-[27rem]" : panels.left && "md:left-60 lg:left-72", "md:right-[4.75rem]"])} data-testid="opt-in-banner">
          <Button
            onClick={signOptInToAscend}
            variant="outline"
            size="sm"
            className="pointer-events-auto gap-2 whitespace-nowrap border-primary/50 bg-background/95 text-xs text-foreground"
            title={`Your wallet has to accept the ASCEND token (ASA #${ascendAsaId}) once before it can receive any`}
            data-testid="button-opt-in-frontier"
          >
            <Coins className="w-4 h-4 text-primary" />
            Let your wallet hold ASCEND
          </Button>
        </div>
      )}

      {!dashboardOn && !leftWindowOpen && !placeOpen && (
        <button
          onClick={toggleLeftPanel}
          className={cn(
            "hidden md:flex absolute top-1/2 -translate-y-1/2 z-30 h-14 w-5 items-center justify-center rounded-r-md border border-l-0 border-border bg-background/80 text-muted-foreground backdrop-blur-md hover:text-primary",
            panels.left ? "left-60 lg:left-72" : "left-0",
          )}
          aria-expanded={panels.left}
          aria-label={`${panels.left ? "Hide" : "Show"} command center`}
          data-testid="toggle-panel-left"
        >
          {panels.left ? "‹" : "›"}
        </button>
      )}

      {!dashboardOn && leftPanelShown && (
      <aside className="hidden md:flex flex-col w-60 lg:w-72 absolute top-16 left-0 bottom-0 z-30 backdrop-blur-md bg-background/70 border-r border-border overflow-hidden">
        {isLoading ? (
          <div className="p-4 space-y-3">
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-48 w-full" />
          </div>
        ) : floating.isDetached(COMMAND_CENTER_ID) ? (
          <DetachedPlaceholder title="Your territories" onShow={() => floating.focus(COMMAND_CENTER_ID)} onDock={() => floating.dock(COMMAND_CENTER_ID)} />
        ) : (
          <div className="relative h-full flex flex-col">
            <button
              type="button"
              onClick={() => floating.detach(COMMAND_CENTER_ID)}
              className="absolute top-1.5 right-1.5 z-10 p-1 rounded text-muted-foreground hover:text-primary hover:bg-primary/10"
              title="Open your territories in their own window"
              aria-label="Open your territories in their own window"
              data-testid="detach-command-center"
            >
              <PictureInPicture2 className="w-3.5 h-3.5" />
            </button>
            <CommandCenterPanel {...commandCenterProps} className="h-full" />
          </div>
        )}
      </aside>
      )}

      {!dashboardOn && !streamMode && (
        <NavDock
          openId={place?.id ?? null}
          onPick={openGroup}
          alerts={incomingRaids(gameState?.battles ?? [], player?.id, serverNow()).length ? { battle: "You are under attack." } : undefined}
        />
      )}
      {place && (
        <DestinationWindow
          key={place.id}
          place={place}
          accent={inHeadquarters && place.theme === "command" && guideFacts?.doctrine ? DOCTRINES[guideFacts.doctrine].accent : undefined}
          emblem={inHeadquarters && guideFacts?.doctrine ? <DoctrineEmblem id={guideFacts.doctrine} className="hq-emblem h-10 w-10" /> : undefined}
          onReturn={() => setActiveTab("map")}
          onSection={(s) => { if (s.hq) setHqSection(s.hq); if (s.war) { setWarSection(s.war); setWatchingBattleId(null); } setActiveTab(s.tab); }}
          onDetach={() => { floating.detach(place.current.tab); setActiveTab("map"); }}
          guideSlot={setGuideSlot}
        >
          {isLoading ? <div className="grid gap-4 p-6" aria-label="Loading"><Skeleton className="h-12 w-1/2" /><Skeleton className="h-64 w-full" /></div>
            : <ErrorBoundary key={place.current.id}>{renderPlace()}</ErrorBoundary>}
        </DestinationWindow>
      )}

      {!dashboardOn && !isMobile && !isLoading && floating.windows.map((win) => (
        <FloatingPanel key={win.id} win={win} title={panelTitle(win.id)} controller={floating}>
          {win.id === COMMAND_CENTER_ID
            ? <CommandCenterPanel {...commandCenterProps} className="h-full" />
            : isRailTab(win.id as NavTab) ? renderRailPanel(win.id as RailTab) : null}
        </FloatingPanel>
      ))}
      {!dashboardOn && !placeOpen && layoutCustomized && (
        <button
          type="button"
          onClick={restoreDefaultLayout}
          className="hidden md:flex items-center gap-1.5 absolute bottom-4 left-4 z-30 rounded-md border border-border bg-background/80 px-2.5 py-1.5 text-[10px] font-display uppercase tracking-wider text-muted-foreground backdrop-blur-md hover:text-primary"
          style={panels.left ? { left: "calc(18rem + 1rem)" } : undefined}
          data-testid="restore-default-layout"
        >
          <LayoutDashboard className="w-3.5 h-3.5" /> Restore layout
        </button>
      )}

      {/* Draggable snap-grid dashboard — desktop, flag-gated. Hosts the same
          panels as the rails, but movable. Default off → rails render as before. */}
      {dashboardOn && !isLoading && (
        <div className="hidden md:block absolute top-16 left-0 right-0 bottom-0 z-30" data-testid="dashboard-canvas-region">
          <DashboardCanvas
            controller={dashboard}
            className="relative w-full h-full"
            widgets={dashboardWidgets}
          />
        </div>
      )}

      {/* ── Plot Action Surface ─────────────────────────────────────────────────
           Shown for ANY selected plot (mobile + desktop). Real parcel data + the
           live claim CTA (no mock/demo values). SelectedPlotPanel portals to body
           with its own stacking context and clamps clear of the right rail, so it
           can never sit behind a menu.
           Mobile → MobilePlotSheet (above BottomNav). Desktop → floating card.
           The full LandSheet opens separately when the player taps "Manage Plot".
      ────────────────────────────────────────────────────────────────────────── */}
      {/* Was mobile-gated on the theory that the globe's PLOT #N popup
          (ParcelHUD) would be the mobile entry point instead — but ParcelHUD's
          "Develop" action was never wired up (a no-op), so mobile had NO
          working plot-action surface at all. SelectedPlotPanel already
          delegates to MobilePlotSheet internally on mobile (see its own
          isMobile switch), so enabling it here is what actually makes the
          mobile terminal-readout and LandSheet fixes (above) reachable. */}
      {plotWindowOpen && selectedParcel && (
        <SelectedPlotPanel
          parcel={selectedParcel}
          player={player}
          isOpen={showSelectedPlotPanel}
          onClaim={handlePurchase}
          isClaiming={purchaseMutation.isPending || isSigningBusy || isBuyingAtomically}
          purchaseMode={purchaseMode}
          isWalletConnected={isWalletConnected}
          onOpenFullSheet={() => {
            // The Base window would cover half of the plot sheet.
            territoryUi.closeBase();
            setShowFullLandSheet(true);
          }}
          onClose={handleSelectedPlotPanelClose}
          onSheetClose={handleMobileSheetClose}
        />
      )}

      {/* ── Full LandSheet — plot management (base/upgrade/build/attack) ─────
          Was desktop-only ("!isMobile" gate) — the layout itself is already
          responsive (fixed bottom-0 left-0 right-0 on mobile, same pattern
          as MobilePlotSheet), it was just never enabled on mobile. Owner:
          "there's like a whole secondary menu that doesn't exist on mobile."

          FIX (mobile overlay state): onClose only dismisses the full sheet
          (showFullLandSheet = false). The selected parcel state is preserved
          so the user returns to the plot details view (SelectedPlotPanel /
          MobilePlotSheet). Previously, closing the full sheet also cleared
          the selected parcel, which caused a double-close effect: one tap
          on the X closed both the full sheet AND the underlying plot card. */}
      {showsPlotSurface(activeTab, isMobile) && selectedParcel && showFullLandSheet && (
        <LandSheet
          parcel={selectedParcel}
          player={player}
          onOpenBase={handleOpenBase}
          onUpgrade={handleUpgrade}
          onAttack={() => handleRequestAttack()}
          onBuild={handleBuild}
          onPurchase={handlePurchase}
          onSpecialAttack={handleSpecialAttack}
          focusUpgrades={landSheetFocusUpgrades}
          onClose={() => {
            setShowFullLandSheet(false);
            setLandSheetFocusUpgrades(false);
            // Intentionally do NOT clear selectedParcelId here — the
            // user should return to the plot details view, not the
            // globe. The X on the plot details card is the explicit
            // "back to globe" action.
          }}
          onNavigateToPlot={selectedParcel ? () => flyToParcelOnMap(selectedParcel.id) : undefined}
          isUpgrading={upgradeMutation.isPending}
          isBuilding={buildMutation.isPending}
          isPurchasing={purchaseMutation.isPending || isSigningBusy || isBuyingAtomically}
          purchaseMode={purchaseMode}
          isWalletConnected={isWalletConnected}
          isSpecialAttacking={specialAttackMutation.isPending}
        />
      )}

      {!streamMode && player && (
        <PurchaseRecoveryNotice
          playerId={player.id}
          busy={purchaseMutation.isPending || isSigningBusy || isBuyingAtomically}
          onGranted={() => queryClient.invalidateQueries({ queryKey: ["/api/game/state"] })}
        />
      )}

      {!streamMode && (
        <ErrorBoundary>
          <TerritoryHud
            playerId={player?.id}
            selected={selectedParcel}
            onShowOnMap={flyToParcelOnMap}
            onPlanAttack={(parcelId) => handleRequestAttack(parcelId)}
            quiet={placeOpen}
          />
        </ErrorBoundary>
      )}

      {!streamMode && player && !player.isAI && (
        <ErrorBoundary>
          <FirstCampaignGuide
            playerId={player.id}
            commander={personalCommanderQuery.data?.commander ?? null}
            commanderKnown={personalCommanderQuery.data !== undefined}
            battles={guideBattles}
            plotSelected={!!selectedParcelId}
            busy={
              showGamerTag || ceremonyOpen || launchOpen || !!watchingBattleId || firstEntryOverlayOpen() ||
              // The Commander's introduction is about to open by itself.
              (personalCommanderQuery.data?.status === "none" && !isCeremonyDeferred(player.id) && !guideActive)
            }
            onGo={guideGo}
            dock={placeOpen ? guideSlot : null}
            placeOpen={placeOpen}
            onStep={handleGuideStep}
            lessons={lessonsPassed.data?.passed.length ?? 0}
            officers={player.commanders?.length ?? 0}
            insetClassName={dashboardOn ? undefined : cn(
              leftWindowOpen ? cn("md:left-[27.5rem]", territoryWindows.base && guideActive && "md:justify-end")
                // The plot window takes the right side of the map, so the guide moves to the left of it.
                : plotWindowOpen ? cn("md:left-2 md:justify-start", panels.left && "min-[1366px]:left-[18.5rem]") : panels.left ? "md:left-60 lg:left-72" : "md:left-2 lg:justify-end",
              "md:right-[5.25rem]",
            )}
          />
        </ErrorBoundary>
      )}

      {player && gameState && (
        <ErrorBoundary>
          <BattleLaunchDialog
            open={launchOpen}
            onOpenChange={setLaunchOpen}
            player={player}
            allParcels={gameState.parcels}
            ownerName={(id) => gameState.players.find((p) => p.id === id)?.name}
            ownedParcels={plots.own}
            selectedParcel={selectedParcel}
            battles={gameState.battles}
            onSelectTarget={setSelectedParcelId}
            onAttack={handleAttackConfirm}
            isAttacking={attackMutation.isPending}
            onOpenMap={() => { setLaunchOpen(false); setActiveTab("map"); }}
          />
        </ErrorBoundary>
      )}

      <ErrorBoundary>
        <BattleWatchModal
          // On a desktop the Battlefront shows it.
          open={!!watchingBattleId && place?.current.war !== "front"}
          onOpenChange={(o) => { if (!o) setWatchingBattleId(null); }}
          battle={watchingBattleId ? (gameState?.battles.find((b) => b.id === watchingBattleId) ?? null) : null}
          players={gameState?.players ?? []}
          targetParcel={
            watchingBattleId && gameState
              ? plots.get(gameState.battles.find((b) => b.id === watchingBattleId)?.targetParcelId)
              : null
          }
          sourceParcel={
            watchingBattleId && gameState
              ? plots.get(gameState.battles.find((b) => b.id === watchingBattleId)?.sourceParcelId)
              : null
          }
        />
      </ErrorBoundary>

      {player && (
        <PersonalCommanderCeremony
          playerId={player.id}
          open={ceremonyOpen}
          mode={ceremonyMode}
          facts={{ faction: player.playerFactionId ?? null, plots: player.ownedParcels?.length ?? 0 }}
          onClose={(named) => {
            setCeremonyOpen(false);
            if (!named) deferCeremony(player.id);
          }}
        />
      )}

      {/* Comm Terminal — purchasable whisper widget; self-hides for non-owners */}
      <CommTerminal playerId={player?.id} />

      {/* Stream overlay — rendered only when ?stream=1 is in the URL */}
      {streamMode && (
        <StreamOverlay
          gameState={gameState ?? null}
          seasonCountdown={seasonCountdown}
          seasonName={seasonName ?? null}
        />
      )}

      {/* Live Activity Feed overlay — streams world events in real-time */}
      <ActivityFeed feed={feed} onGo={goToEvent} />

      <ConnectionNotice />

      {/* NFT claim notifications — floating cards for minted/failed NFTs */}
      {player && (
        <NftClaimNotification
          commanders={player.commanders ?? []}
          ownedParcels={plots.own}
          walletAddress={wallet?.address ?? null}
          walletConnected={wallet?.isConnected ?? false}
          playerId={player.id}
          onClaimCommander={handleClaimCommanderNft}
          onRetryCommanderMint={handleRetryCommanderMint}
          onDeliverPlotNft={handleDeliverPlotNft}
          onRetryPlotMint={handleRetryPlotMint}
          isClaimingCommander={isClaimingCommanderNft}
          isRetryingCommanderMint={isRetryingCommanderMintId}
          isDeliveringPlotId={isDeliveringPlotNftId}
          isRetryingPlotMint={isRetryingPlotMintId}
        />
      )}
    </div>
  );
}
