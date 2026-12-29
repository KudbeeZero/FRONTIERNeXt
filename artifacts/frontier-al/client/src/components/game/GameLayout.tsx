import { useNetworkName } from "@/hooks/useNetworkName";
import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { TopBar } from "./TopBar";
import PlanetGlobe from "./PlanetGlobe";
import { readPanels, savePanels, type Side } from "@/lib/sidePanels";
import { territoryUi, useTerritoryUi } from "@/lib/territoryUi";
import { panelToClose, shouldHandleEscape } from "@/lib/panelStack";
import { claimedAscendAmount, pendingAscendTotal } from "@/lib/ascendPending";
import type { LivePulse } from "@/components/game/PlanetGlobe";
import { BattleWatchModal } from "./BattleWatchModal";
import { BattleLaunchDialog } from "./BattleLaunchDialog";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { CommTerminal } from "./CommTerminal";
import { type NavTab } from "@/lib/panelNav";
import { HudShell } from "./hud/HudShell";
import { LandSheet } from "./LandSheet";
import { InventoryPanel } from "./InventoryPanel";
import { BattlesPanel } from "./BattlesPanel";
import { LeaderboardPanel } from "./LeaderboardPanel";
import { TradeStationPanel } from "./TradeStation";
import { CommanderPanel } from "./CommanderPanel";
import { EconomicsPanel } from "./EconomicsPanel";
import { GamerTagModal } from "./GamerTagModal";
import { PersonalCommanderCeremony } from "./commander/PersonalCommanderCeremony";
import { createAccountCacheGuard } from "@/lib/accountCache";
import { NAME_COMMANDER_EVENT, deferCeremony, isCeremonyDeferred, usePersonalCommander } from "@/lib/personalCommander";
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
import { cn } from "@/lib/utils";
import { safeUuid } from "@/lib/safeUuid";
import { serverNow } from "@/lib/serverClock";
import { shouldRecoverGamerTag } from "@/lib/gamertag";
import type { ImprovementType, CommanderTier, SpecialAttackType, LandParcel } from "@shared/schema";
import { startSpaceAmbience, stopSpaceAmbience } from "@/audio/spaceAmbience";
import { StreamOverlay } from "./StreamOverlay";
import { NftClaimNotification } from "./NftClaimNotification";
import { SelectedPlotPanel } from "./SelectedPlotPanel";
import { TerritoryHud } from "./territory/TerritoryHud";
import { buyPlotAtomically } from "@/lib/atomicPurchase";
import { purchaseButtonLabel } from "@/lib/purchaseMode";
import { errorText, refreshTerritory } from "@/hooks/useTerritory";
import { sendPaymentTransaction, batchOptInToASAs } from "@/lib/algorand";
import algosdk from "algosdk";
import { ActivityFeed } from "./ActivityFeed";
import { RAIL_TABS } from "@/lib/railTabs";
import { isRailTab, resolveRailTab, type RailTab } from "@/lib/panelNav";

/** Panels that can be detached into floating desktop windows: the Command Center and every right-rail tab. */
const COMMAND_CENTER_ID = "command-center";
const FLOATABLE_IDS: readonly string[] = [COMMAND_CENTER_ID, ...RAIL_TABS.map((t) => t.id)];
const panelTitle = (id: string) => (id === COMMAND_CENTER_ID ? "Command Center" : RAIL_TABS.find((t) => t.id === id)?.label ?? id);

const RAIL_ICONS: Record<RailTab, React.ElementType> = {
  battles: Swords, armory: Crosshair, university: GraduationCap, commander: Shield,
  inventory: Package, leaderboard: Trophy, trade: ArrowLeftRight, factions: Flag,
  markets: Coins, economics: BarChart3, intel: Radar,
};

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
  const { data: gameState, isLoading, error } = useGameState();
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
  const ambienceStartedRef = useRef(false);

  useEffect(() => {
    if (isConnected && !ambienceStartedRef.current) {
      ambienceStartedRef.current = true;
      startSpaceAmbience();
    }
    return () => {
      if (ambienceStartedRef.current) {
        stopSpaceAmbience();
        ambienceStartedRef.current = false;
      }
    };
  }, [isConnected]);

  const [selectedParcelId, setSelectedParcelId] = useState<string | null>(null);
  /** Planner origin parcel ID — flows from CommanderPanel to globe for attack path preview */
  const [plannerSourceParcelId, setPlannerSourceParcelId] = useState<string | null>(null);

  // Compute planner parcels for globe attack path preview
  const plannerOriginParcel = useMemo(() => {
    if (!plannerSourceParcelId || !gameState?.parcels) return null;
    return gameState.parcels.find(p => p.id === plannerSourceParcelId) ?? null;
  }, [plannerSourceParcelId, gameState?.parcels]);

  const plannerTargetParcel = useMemo(() => {
    if (!selectedParcelId || !gameState?.parcels) return null;
    return gameState.parcels.find(p => p.id === selectedParcelId) ?? null;
  }, [selectedParcelId, gameState?.parcels]);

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
  const [panels, setPanels] = useState(readPanels);
  const floating = useFloatingPanels(FLOATABLE_IDS);
  const layoutCustomized = floating.windows.length > 0 || !panels.left || !panels.right;
  const restoreDefaultLayout = () => {
    floating.reset();
    const next = { left: true, right: true };
    savePanels(next);
    setPanels(next);
  };
  const togglePanel = (side: Side) =>
    setPanels((current) => {
      const next = { ...current, [side]: !current[side] };
      savePanels(next);
      return next;
    });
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
  const [activeTab, setActiveTab] = useState<NavTab>("map");
  // Single source of truth for "what panel is showing" — shared by mobile's
  // fullscreen panel and the desktop rail. The rail has no "map" equivalent
  // (it's always visible), so it derives its own tab via resolveRailTab()
  // below instead of keeping a second, independent piece of state.
  const lastRailTabRef = useRef<RailTab>("battles");
  useEffect(() => {
    if (isRailTab(activeTab)) lastRailTabRef.current = activeTab;
  }, [activeTab]);
  const desktopRightTab = resolveRailTab(activeTab, lastRailTabRef.current);
  // Draggable snap-grid dashboard. Lives in state so the TopBar toggle can flip
  // it live; seeded from the flag (?dashboard=1 / persisted). When on, the fixed
  // desktop rails are replaced by a movable widget canvas.
  const [dashboardOn, setDashboardOn] = useState(() => isDashboardEnabled());
  const toggleDashboard = useCallback(() => {
    setDashboardOn((on) => {
      const next = !on;
      setDashboardEnabled(next);
      return next;
    });
  }, []);
  const dashboard = useWidgetLayout(DEFAULT_DASHBOARD);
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
    })) return;
    const timer = setTimeout(() => { if (!firstEntryOverlayOpen()) setCeremonyOpen(true); }, 2500);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [player?.id, showGamerTag, personalCommanderQuery.data?.status, firstEntryTick]);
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

  const selectedParcel = gameState?.parcels.find((p) => p.id === selectedParcelId) || null;
  const activeBattleCount = gameState?.battles.filter(b => b.status === "pending").length || 0;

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
    setLaunchOpen(true);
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
          const battleId = data?.id as string | undefined;
          toast({ title: "Attack Deployed", description: "Battle will resolve in 10 minutes." });
          setLaunchOpen(false);
          if (battleId) setWatchingBattleId(battleId);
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
        toast({ title: "Territory Acquired", description: `Plot #${bought.plotId} is yours, and NFT ${bought.assetId} is in your wallet.` });
        refreshTerritory();
      } catch (error) {
        refreshTerritory();
        toast({ title: "Purchase Failed", description: errorText(error), variant: "destructive" });
      } finally {
        setIsBuyingAtomically(false);
        void wallet.refreshBalance();
      }
      return;
    }

    // FREE_PURCHASES (TestNet testing toggle): skip the wallet ALGO payment
    // entirely and let the server claim the plot for free. Otherwise sign + pay.
    let algoPaymentTxId: string | undefined;
    if (!freePurchases) {
      const result = await signPurchaseAction(selectedParcel.plotId, algoAmount);
      if (result === "cancelled") return;
      if (typeof result !== "string") {
        toast({ title: "Payment Required", description: "ALGO payment must be confirmed to purchase territory.", variant: "destructive" });
        return;
      }
      algoPaymentTxId = result;
    }

    const purchasedPlotId = selectedParcel.plotId;
    purchaseMutation.mutate(
      { playerId: player.id, parcelId: selectedParcelId, algoPaymentTxId },
      {
        onSuccess: () => {
          toast({ title: "Territory Acquired", description: "New land is now yours — delivering your Plot NFT..." });
          setSelectedParcelId(null);
          void pollAndAutoClaimPlotNft(purchasedPlotId);
        },
        onError: (error) => {
          // 401 means the backend session is missing or expired — re-auth once
          // and retry the purchase exactly once. Never auto-retry on other errors.
          const msg = error?.message ?? String(error);
          if (/^401:/.test(msg) && !isAuthenticating) {
            wallet.authenticate()
              .then(() => {
                purchaseMutation.mutate(
                  { playerId: player!.id, parcelId: selectedParcelId!, algoPaymentTxId },
                  {
                    onSuccess: () => {
                      toast({ title: "Territory Acquired", description: "New land is now yours — delivering your Plot NFT..." });
                      setSelectedParcelId(null);
                      void pollAndAutoClaimPlotNft(purchasedPlotId);
                    },
                    onError: (retryErr) => toast({ title: "Purchase Failed", description: (retryErr as Error)?.message ?? "Purchase failed.", variant: "destructive" }),
                  },
                );
              })
              .catch(() => {
                toast({ title: "Session Expired", description: "Reconnect your wallet to continue.", variant: "destructive" });
              });
            return;
          }
          toast({ title: "Purchase Failed", description: msg, variant: "destructive" });
        },
      }
    );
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
  const totalClaimableAscend = Math.floor(pendingAscendTotal(gameState?.parcels ?? [], player?.id));

  // Claim accumulated ASCEND from owned land (server-authoritative, idempotent).
  const handleClaimAscend = () => {
    if (!isConnected) {
      toast({ title: "Authorization Required", description: "Connect your wallet to claim ASCEND.", variant: "destructive" });
      return;
    }
    if (!player) return;
    claimAscendMutation.mutate(player.id, {
      onSuccess: (data: any) => {
        const amt = claimedAscendAmount(data, totalClaimableAscend);
        toast({ title: "ASCEND Claimed", description: `+${Math.floor(amt)} ASCEND added to your balance.` });
      },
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
    try {
      const priceRes = await fetch(resolveApiUrl(`/api/nft/commander-price/${tier}`));
      if (!priceRes.ok) throw new Error("Could not fetch commander price");
      const priceData: { ascendCost: number; algoNetworkFee: number; note: string; economyMode: string } = await priceRes.json();
      ascendCost = priceData.ascendCost;

      toast({
        title: "Minting Commander",
        description: `Cost: ${ascendCost} ASCEND${priceData.economyMode === "testing" ? " (testing price)" : ""}. The Algorand network fee (~${priceData.algoNetworkFee} ALGO) is handled by your wallet automatically.`,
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
    // FREE_PURCHASES (TestNet testing toggle): skip the wallet ALGO payment for
    // the commander mint; the server skips the ALGO + ASCEND charge to match.
    let algoPaymentTxId: string | undefined;
    if (!freePurchases) {
      const txResult = await signCommanderMintAction(tier, ascendCost);
      if (!txResult || txResult === "cancelled") return; // wallet rejected or closed
      if (typeof txResult === "string") algoPaymentTxId = txResult;
    }

    // Step 2: Server creates avatar + fires async NFT mint (ASCEND deducted via clawback).
    mintAvatarMutation.mutate(
      { playerId: player.id, tier, algoPaymentTxId },
      {
        onSuccess: (data: any) => {
          const nft = data.nft;
          if (nft?.assetId) {
            toast({
              title: "Officer Minted + NFT Created!",
              description: `${data.avatar?.name || tier} Commander is ready. ${ascendCost} ASCEND spent. NFT ASA ${nft.assetId} held in custody — open Commander Panel to claim.`,
            });
          } else {
            toast({
              title: "Officer Minted!",
              description: `${data.avatar?.name || tier} — NFT claim coming to bottom-left panel.`,
            });
          }
          // Invalidate the NFT status query so CommanderNftStatus begins polling
          // for the on-chain confirmation (fire-and-forget mint in progress).
          if (data.avatar?.id) {
            queryClient.invalidateQueries({ queryKey: ["/api/nft/commander", data.avatar.id] });
          }
        },
        onError: (error: unknown) => {
          // Convert raw backend JSON (e.g. a 401 or validation error) into a
          // clean user-facing status instead of leaking the raw payload.
          const raw = error instanceof Error ? error.message : "Unexpected error";
          const clean = raw.includes("401")
            ? "Authentication required — reconnect your wallet and try again."
            : raw.includes("Insufficient ASCEND")
              ? raw
              : "Officer mint could not start. The badge will keep polling, or use Retry Mint.";
          toast({ title: "Mint Failed", description: clean, variant: "destructive" });
        },
      }
    );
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
      const target = panelToClose({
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
      else setActiveTab("map");
    };
    // Capture phase so an open panel closes before the globe leaves planet view.
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [showFullLandSheet, territoryWindows.base, territoryWindows.terminal, isMobile, activeTab]);

  /** Navigate to a parcel on the globe, forcing a camera fly-to and showing a brief transition overlay. */
  const flyToParcelOnMap = (parcelId: string) => {
    setSelectedParcelId(parcelId);
    setFlyRequestId(prev => prev + 1);
    if (activeTab !== "map") {
      setMapTransitioning(true);
      setTimeout(() => setMapTransitioning(false), 600);
    }
    setActiveTab("map");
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

  const playerHasOwnedPlots = player && gameState ? gameState.parcels.some(p => p.ownerId === player.id) : false;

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
          <p className="text-muted-foreground mt-2">Failed to connect to game server</p>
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

  const showFullscreenPanel = activeTab !== "map";

  // ── Panel registry ──────────────────────────────────────────────────────────
  // Single source of truth for "what panels exist and what they render." Only
  // the flag-gated (off-by-default) dashboard-canvas widget map is built from
  // this today — the desktop rail and mobile fullscreen panel below still have
  // their own hand-written blocks. Migrating those is tracked as a follow-up;
  // this proves the registry shape before touching the two live-by-default
  // rendering paths every player actually uses.
  const dashboardPanelRegistry: { id: string; title: string; content: React.ReactNode }[] = [
    { id: "commandcenter", title: "Command Center", content: <CommandCenterPanel {...commandCenterProps} className="h-full" /> },
    {
      id: "warroom",
      title: "War Room",
      content: gameState ? (
        <WarRoomPanel
          battles={gameState.battles}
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
        <ArmoryPanel playerId={player.id} />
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
          ownedParcels={gameState?.parcels.filter(p => p.ownerId === player?.id) ?? []}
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

  /** One builder for every right-rail panel: the docked rail and its floating window render the same thing. */
  const renderRailPanel = (tab: RailTab): React.ReactNode => (
    tab === "armory" ? (
          <div className="flex-1 overflow-y-auto">
            {player ? (
              <ArmoryPanel playerId={player.id} />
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
            ownedParcels={gameState?.parcels.filter(p => p.ownerId === player?.id) ?? []}
            allParcels={gameState?.parcels ?? []}
              battles={gameState?.battles ?? []}
              onSelectTarget={setSelectedParcelId}
              onOpenMap={() => setActiveTab("map")}
              wallet={{ isConnected: wallet.isConnected, address: wallet.address }}
              className="flex-1 border-0 rounded-none overflow-auto"
          />
        ) : tab === "inventory" && gameState ? (
          <InventoryPanel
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
          <EconomicsPanel className="flex-1 border-0 rounded-none overflow-auto" />
        ) : tab === "intel" ? (
          <div className="flex-1 overflow-y-auto">
            <WorldIntelPanel className="h-full" onReplayStateChange={handleReplayStateChange} />
          </div>
        ) : gameState ? (
          tab === "battles" ? (
            <WarRoomPanel
              battles={gameState.battles}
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
              hudClassName={dashboardOn ? "" : cn("md:top-16", panels.left && "md:left-60 lg:left-72", panels.right && "md:right-60 lg:right-72")}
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
          mobileResources={player ? {
            iron: Math.floor(player.iron), fuel: Math.floor(player.fuel),
            crystal: Math.floor(player.crystal), ascend: player.ascend ?? 0,
          } : null}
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
              fontSize: 10,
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

      {impactEvents.length > 0 && (
        <OrbitalEventToast events={impactEvents} className={dashboardOn ? "" : "md:top-44 md:right-[15.75rem] lg:right-[18.75rem]"} />
      )}


      {gameState && <IncomingRaidBanner state={gameState} playerId={player?.id} />}

      {/* Morale debuff warning badge */}
      {player?.moraleDebuffUntil && player.moraleDebuffUntil > serverNow() && (
        <div
          // Beside the right menu when it is open, so its tabs stay readable.
          className={cn("absolute top-16 right-4 mt-1 z-40 flex items-center gap-1.5 px-3 py-1 rounded-full pointer-events-none select-none", panels.right && "md:right-[15.75rem] lg:right-[18.75rem]")}
          style={{
            background: "rgba(20,4,4,0.88)",
            border: "1px solid rgba(255,60,60,0.4)",
            backdropFilter: "blur(8px)",
            fontFamily: "monospace",
            fontSize: 10,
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
          className="absolute top-16 right-4 mt-8 z-40 flex items-center gap-1.5 px-3 py-1 rounded-full pointer-events-none select-none"
          style={{
            background: "rgba(8,8,20,0.88)",
            border: "1px solid rgba(255,165,0,0.4)",
            backdropFilter: "blur(8px)",
            fontFamily: "monospace",
            fontSize: 10,
            letterSpacing: "0.15em",
            color: "rgba(255,180,80,0.9)",
          }}
          data-testid="attack-cooldown-badge"
        >
          <Clock style={{ width: 10, height: 10 }} />
          ATK COOLDOWN · {Math.ceil((player.attackCooldownUntil - serverNow()) / 60000)}m
        </div>
      )}

      {isConnected && ascendAsaId && isOptedInToAscend === false && (
        <div className="absolute top-16 left-1/2 -translate-x-1/2 z-30" data-testid="opt-in-banner">
          <Button
            onClick={signOptInToAscend}
            className="gap-2 font-display uppercase tracking-wide text-xs animate-pulse"
            data-testid="button-opt-in-frontier"
          >
            <Coins className="w-4 h-4" />
            Opt-In to ASCEND Token (ASA #{ascendAsaId})
          </Button>
        </div>
      )}


      {!dashboardOn && (["left", "right"] as const).map((side) => (
        <button
          key={side}
          onClick={() => togglePanel(side)}
          className={cn(
            "hidden md:flex absolute top-1/2 -translate-y-1/2 z-30 h-14 w-5 items-center justify-center border border-border bg-background/80 text-muted-foreground backdrop-blur-md hover:text-primary",
            side === "left" ? "rounded-r-md border-l-0" : "rounded-l-md border-r-0",
            side === "left" ? (panels.left ? "left-60 lg:left-72" : "left-0") : (panels.right ? "right-60 lg:right-72" : "right-0"),
          )}
          aria-expanded={panels[side]}
          aria-label={`${panels[side] ? "Hide" : "Show"} ${side === "left" ? "command center" : "war room"}`}
          data-testid={`toggle-panel-${side}`}
        >
          {(side === "left") === panels[side] ? "‹" : "›"}
        </button>
      ))}

      {!dashboardOn && panels.left && (
      <aside className="hidden md:flex flex-col w-60 lg:w-72 absolute top-16 left-0 bottom-0 z-30 backdrop-blur-md bg-background/70 border-r border-border overflow-hidden">
        {isLoading ? (
          <div className="p-4 space-y-3">
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-48 w-full" />
          </div>
        ) : floating.isDetached(COMMAND_CENTER_ID) ? (
          <DetachedPlaceholder title="Command Center" onShow={() => floating.focus(COMMAND_CENTER_ID)} onDock={() => floating.dock(COMMAND_CENTER_ID)} />
        ) : (
          <div className="relative h-full flex flex-col">
            <button
              type="button"
              onClick={() => floating.detach(COMMAND_CENTER_ID)}
              className="absolute top-1.5 right-1.5 z-10 p-1 rounded text-muted-foreground hover:text-primary hover:bg-primary/10"
              title="Open the Command Center in its own window"
              aria-label="Open the Command Center in its own window"
              data-testid="detach-command-center"
            >
              <PictureInPicture2 className="w-3.5 h-3.5" />
            </button>
            <CommandCenterPanel {...commandCenterProps} className="h-full" />
          </div>
        )}
      </aside>
      )}

      {!dashboardOn && panels.right && (
      <aside
        className="hidden md:flex flex-col w-60 lg:w-72 absolute top-16 right-0 bottom-0 z-30 backdrop-blur-md bg-background/70 border-l border-border overflow-hidden"
        style={{ "--right-menu-width": "18rem" } as React.CSSProperties}
      >
        <div
          className="grid border-b border-border shrink-0"
          style={{ gridTemplateColumns: "repeat(4, 1fr)", gap: 1 }}
        >
          {RAIL_TABS.map(({ id, label }) => {
            const Icon = RAIL_ICONS[id];
            return (
            <button
              key={id}
              onClick={() => setActiveTab(id)}
              title={label}
              aria-label={label}
              className={cn(
                "flex flex-col items-center justify-center gap-0.5 py-2 px-0.5 min-w-0 transition-colors border-b-2",
                desktopRightTab === id
                  ? "border-primary text-primary bg-primary/5"
                  : "border-transparent text-muted-foreground hover:text-foreground hover:bg-white/[0.03]"
              )}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span className="text-[8px] font-display uppercase tracking-wide leading-none truncate max-w-full">{label}</span>
            </button>
            );
          })}
          <button
            type="button"
            onClick={() => floating.detach(desktopRightTab)}
            disabled={floating.isDetached(desktopRightTab)}
            title={`Open ${panelTitle(desktopRightTab)} in its own window`}
            aria-label={`Open ${panelTitle(desktopRightTab)} in its own window`}
            className="flex flex-col items-center justify-center gap-0.5 py-2 px-0.5 min-w-0 border-b-2 border-transparent text-muted-foreground hover:text-primary hover:bg-white/[0.03] disabled:opacity-40"
            data-testid="detach-rail-panel"
          >
            <PictureInPicture2 className="w-4 h-4 shrink-0" />
            <span className="text-[8px] font-display uppercase tracking-wide leading-none">Pop out</span>
          </button>
        </div>
        {isLoading ? (
          <div className="p-4 space-y-4">
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-48 w-full" />
          </div>
        ) : floating.isDetached(desktopRightTab) ? (
          <DetachedPlaceholder title={panelTitle(desktopRightTab)} onShow={() => floating.focus(desktopRightTab)} onDock={() => floating.dock(desktopRightTab)} />
        ) : (
          renderRailPanel(desktopRightTab)
        )}
      </aside>
      )}

      {!dashboardOn && !isLoading && floating.windows.map((win) => (
        <FloatingPanel key={win.id} win={win} title={panelTitle(win.id)} controller={floating}>
          {win.id === COMMAND_CENTER_ID
            ? <CommandCenterPanel {...commandCenterProps} className="h-full" />
            : isRailTab(win.id as NavTab) ? renderRailPanel(win.id as RailTab) : null}
        </FloatingPanel>
      ))}
      {!dashboardOn && layoutCustomized && (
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

      {showFullscreenPanel && (
        <div className="md:hidden absolute inset-0 z-30 bg-background pt-16 pb-16 overflow-hidden" data-testid="fullscreen-panel">
          {activeTab === "inventory" && gameState && (
            <InventoryPanel
              player={player}
              parcels={gameState.parcels}
              onCollectAll={handleCollectAll}
              onSelectParcel={handleParcelSelectFromInventory}
              onOpenBase={handleOpenBaseFor}
              isCollecting={collectMutation.isPending}
              onOpenLootBox={handleOpenLootBox}
              openingLootBoxId={openingLootBoxId}
            />
          )}
          {activeTab === "battles" && gameState && (
            <BattlesPanel
              battles={gameState.battles}
              events={gameState.events}
              players={gameState.players}
              onWatchBattle={setWatchingBattleId}
              onViewOnGlobe={handleViewOnGlobe}
              playerId={player?.id}
            />
          )}
          {activeTab === "armory" && (
            <div className="h-full overflow-y-auto">
              {player ? (
                <ArmoryPanel playerId={player.id} />
              ) : (
                <div className="p-8 text-center text-muted-foreground">
                  Connect your wallet to access the Armory.
                </div>
              )}
            </div>
          )}
          {activeTab === "commander" && gameState && (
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
              ownedParcels={gameState.parcels.filter(p => p.ownerId === player?.id)}
              allParcels={gameState.parcels}
              battles={gameState?.battles ?? []}
              onSelectTarget={setSelectedParcelId}
              onOpenMap={() => setActiveTab("map")}
              wallet={{ isConnected: wallet.isConnected, address: wallet.address }}
            />
          )}
          {activeTab === "leaderboard" && gameState && (
            <LeaderboardPanel
              entries={gameState.leaderboard}
              currentPlayerId={player?.id || null}
            />
          )}
          {activeTab === "university" && (
            <div className="h-full overflow-y-auto">
              <UniversityPanel playerId={player?.id} />
            </div>
          )}
          {activeTab === "economics" && (
            <EconomicsPanel className="h-full" />
          )}
          {activeTab === "trade" && (
            <TradeStationPanel
              currentPlayerId={player?.id ?? ""}
              currentPlayerName={player?.name ?? ""}
              className="h-full"
            />
          )}
          {activeTab === "factions" && (
            <FactionPanel
              player={player}
              className="h-full"
            />
          )}
          {activeTab === "markets" && (
            <PredictionMarketsPanel
              currentPlayerId={player?.id ?? ""}
              currentPlayerAscend={player?.ascend ?? 0}
              className="h-full"
            />
          )}
          <div
            className={activeTab === "intel" ? "h-full" : "hidden"}
            style={{ display: activeTab === "intel" ? undefined : "none" }}
          >
            <WorldIntelPanel
              className="h-full"
              onReplayStateChange={handleReplayStateChange}
            />
          </div>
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
      {showsPlotSurface(activeTab, isMobile) && selectedParcel && showSelectedPlotPanel && !launchOpen && (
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

      <HudShell activeTab={activeTab} onTabChange={handleTabChange} battleCount={activeBattleCount} />

      {!streamMode && (
        <ErrorBoundary>
          <TerritoryHud
            playerId={player?.id}
            selected={selectedParcel}
            onShowOnMap={flyToParcelOnMap}
            onPlanAttack={(parcelId) => handleRequestAttack(parcelId)}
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
            ownedParcels={gameState.parcels.filter((p) => p.ownerId === player.id)}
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
          open={!!watchingBattleId}
          onOpenChange={(o) => { if (!o) setWatchingBattleId(null); }}
          battle={watchingBattleId ? (gameState?.battles.find((b) => b.id === watchingBattleId) ?? null) : null}
          players={gameState?.players ?? []}
          targetParcel={
            watchingBattleId && gameState
              ? (gameState.parcels.find(
                  (p) => p.id === gameState.battles.find((b) => b.id === watchingBattleId)?.targetParcelId
                ) ?? null)
              : null
          }
          sourceParcel={
            watchingBattleId && gameState
              ? (gameState.parcels.find(
                  (p) => p.id === gameState.battles.find((b) => b.id === watchingBattleId)?.sourceParcelId
                ) ?? null)
              : null
          }
        />
      </ErrorBoundary>

      {player && (
        <PersonalCommanderCeremony
          playerId={player.id}
          open={ceremonyOpen}
          mode={ceremonyMode}
          onClose={(named) => {
            setCeremonyOpen(false);
            if (!named) deferCeremony(player.id);
          }}
          onChooseDoctrine={() => setActiveTab("commander")}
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
      <ActivityFeed />

      {/* NFT claim notifications — floating cards for minted/failed NFTs */}
      {player && (
        <NftClaimNotification
          commanders={player.commanders ?? []}
          ownedParcels={(gameState?.parcels ?? []).filter(p => player.ownedParcels?.includes(p.id))}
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
