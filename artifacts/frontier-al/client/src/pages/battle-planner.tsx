import { useState, useEffect, useMemo, useRef } from "react";
import { Link } from "wouter";
import { navigate } from "wouter/use-browser-location";
import { CommandTable } from "@/components/game/battlefront/CommandTable";
import { BattleTheatre } from "@/components/game/battlefront/BattleTheatre";
import { battleAddress, battleFromSearch } from "@/lib/battlefront/address";
import { useMediaQuery } from "@/lib/battlefront/useMediaQuery";
import { markRaidsSeen } from "@/components/game/IncomingRaidBanner";
import { BattlePlanner } from "@/components/game/BattlePlanner";
import { useGameState, useAttack, useCurrentPlayer } from "@/hooks/useGameState";
import { useWallet } from "@/hooks/useWallet";
import { useGameSocket } from "@/hooks/useGameSocket";
import { useToast } from "@/hooks/use-toast";
import { readDraft, writeDraft, clearDraft } from "@/hooks/usePlannerDraft";
import { serverNow } from "@/lib/serverClock";
import { safeUuid } from "@/lib/safeUuid";
import { resolveInitialSource, resolveTarget, buildAttackPayload } from "@/lib/plannerPageState";
import type { Player, LandParcel, Battle } from "@shared/schema";

export default function BattlePlannerPage() {
  const { data: gameState, isLoading: gameLoading, isError: gameFailed, refetch } = useGameState();
  const { isConnected, address, authVersion, onSessionRejected } = useWallet();
  // Raids, orders and results arrive as they happen, as in /game, not with the next half-minute poll.
  useGameSocket(authVersion, onSessionRejected);
  const player = useCurrentPlayer(address);
  const attackMutation = useAttack();
  const { toast } = useToast();

  const [sourceParcelId, setSourceParcelId] = useState<string | null>(null);
  const [targetParcelId, setTargetParcelId] = useState<string | null>(null);
  const hydrated = useRef(false);
  const [troops, setTroops] = useState(1);
  const [extraIron, setExtraIron] = useState(0);
  const [extraFuel, setExtraFuel] = useState(0);
  const [extraCrystal, setExtraCrystal] = useState(0);
  const [isAttacking, setIsAttacking] = useState(false);
  const [watching, setWatching] = useState<string | null>(() => (typeof window === "undefined" ? null : battleFromSearch(window.location.search)));
  // Replaced, not pushed: Back still leaves the page, as before.
  useEffect(() => { window.history.replaceState(window.history.state, "", battleAddress(watching)); }, [watching]);
  const desktop = useMediaQuery("(min-width: 1024px)");

  const allParcels: LandParcel[] = gameState?.parcels ?? [];
  const ownedParcels: LandParcel[] = useMemo(
    () => allParcels.filter((p) => p.ownerId === player?.id),
    [allParcels, player?.id],
  );
  const battles: Battle[] = gameState?.battles ?? [];

  // A defender who has the battle open needs no second notice that it ended.
  useEffect(() => {
    const ended = battles.find((b) => b.id === watching && b.status === "resolved" && b.defenderId === player?.id);
    if (ended) markRaidsSeen(player!.id, ended.resolveTs);
  }, [battles, watching, player?.id]);

  // Escape steps back: out of a watched battle, then out of the Battlefront. The launch countdown and dialogs keep their own.
  useEffect(() => {
    if (!desktop) return;
    const back = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
      if (watching) setWatching(null);
      else navigate("/game");
    };
    window.addEventListener("keydown", back);
    return () => window.removeEventListener("keydown", back);
  }, [desktop, watching]);

  // Hydrate once from the saved draft (origin + target), then never overwrite user input.
  useEffect(() => {
    if (hydrated.current || !player || ownedParcels.length === 0) return;
    hydrated.current = true;
    const draft = readDraft();
    setSourceParcelId(resolveInitialSource(ownedParcels, draft?.plannerSourceParcelId));
    if (resolveTarget(allParcels, draft?.selectedParcelId, player.id)) {
      setTargetParcelId(draft!.selectedParcelId);
    }
  }, [player, ownedParcels, allParcels]);

  const selectedParcel: LandParcel | null = useMemo(
    () => (player ? resolveTarget(allParcels, targetParcelId, player.id) : null),
    [allParcels, targetParcelId, player],
  );

  const persist = (patch: { target?: string | null; source?: string | null }) => {
    const draft = readDraft();
    writeDraft({
      selectedParcelId: patch.target !== undefined ? patch.target : (draft?.selectedParcelId ?? null),
      plannerSourceParcelId: patch.source !== undefined ? patch.source : (draft?.plannerSourceParcelId ?? null),
      selectedCommanderId: draft?.selectedCommanderId ?? null,
    });
  };

  const handleAttack = async (
    attackTroops: number,
    iron: number,
    fuel: number,
    crystal: number,
    commanderId?: string,
    sourceId?: string,
  ) => {
    if (!isConnected) {
      toast({ title: "Authorization Required", description: "Connect your wallet to perform game actions.", variant: "destructive" });
      return;
    }
    if (!player || !selectedParcel) return;

    setIsAttacking(true);
    const idempotencyKey = safeUuid();

    attackMutation.mutate(
      buildAttackPayload({
        playerId: player.id,
        target: selectedParcel,
        troops: attackTroops,
        iron,
        fuel,
        crystal,
        commanderId,
        sourceParcelId: sourceId,
        idempotencyKey,
      }),
      {
        onSuccess: (data: any) => {
          if (data?.battle?.id) setWatching(data.battle.id);
          // On desktop the running battle opens in place; a toast would only cover the launch button.
          if (!desktop) toast({ title: "Attack Deployed", description: "Battle will resolve in 10 minutes." });
          clearDraft();
        },
        onError: (error: any) => {
          toast({ title: "Attack Failed", description: error?.message ?? "Unknown error", variant: "destructive" });
        },
        onSettled: () => setIsAttacking(false),
      },
    );
  };

  const handleTroopsChange = (n: number) => {
    setTroops(n);
    persist({});
  };

  const clearTarget = () => { setTargetParcelId(null); persist({ target: null }); };

  const chooseTarget = (id: string) => {
    if (!player || !resolveTarget(allParcels, id, player.id)) return;
    setTargetParcelId(id);
    setWatching(null);
    persist({ target: id });
  };
  const chooseSource = (id: string) => {
    setSourceParcelId(id);
    persist({ source: id });
  };

  // A failed load is not a signed-out player. Data already on screen stays.
  if (!gameState && gameFailed) {
    return (
      <div className="flex min-h-[400px] flex-col items-center justify-center gap-3 text-xs text-slate-400" role="alert">
        <p>Could not load the game.</p>
        <button type="button" onClick={() => refetch()} className="rounded border border-border px-4 py-1.5 font-display uppercase tracking-wider hover:border-cyan-400">Retry</button>
      </div>
    );
  }

  if (gameLoading || !player) {
    return (
      <div className="flex items-center justify-center min-h-[400px] text-slate-400 text-xs">
        {gameLoading ? "Loading battle planner…" : <span>Connect your wallet to access the battle planner. <a href="/" className="underline text-cyan-300">Go to sign in</a></span>}
      </div>
    );
  }

  const battle = battles.find((b) => b.id === watching);
  if (desktop) {
    return (
      <div className="flex h-[100dvh] flex-col overflow-hidden bg-slate-950 text-foreground" data-testid="battlefront-desktop">
        <header className="flex items-center justify-between border-b border-red-500/30 bg-gradient-to-r from-red-950/60 via-slate-950 to-slate-950 px-5 py-2">
          <h1 className="font-display text-base uppercase tracking-[0.3em] text-red-300">Battlefront</h1>
          <Link href="/game" className="rounded border border-border px-3 py-1 font-display text-[11px] uppercase tracking-wider hover:border-cyan-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-400" data-testid="battlefront-back">Back to the planet</Link>
        </header>
        <div className="min-h-0 flex-1">
          <CommandTable
            player={player}
            allParcels={allParcels}
            ownedParcels={ownedParcels}
            selectedParcel={selectedParcel}
            battles={battles}
            onSelectTarget={chooseTarget}
            onClearTarget={clearTarget}
            sourceParcelId={sourceParcelId}
            onSourceParcelChange={chooseSource}
            troops={troops}
            onTroopsChange={handleTroopsChange}
            extras={{ iron: extraIron, fuel: extraFuel, crystal: extraCrystal }}
            onExtrasChange={(e) => { setExtraIron(e.iron); setExtraFuel(e.fuel); setExtraCrystal(e.crystal); }}
            onAttack={handleAttack}
            isAttacking={isAttacking}
            onOpenBattle={setWatching}
            theatre={battle && <BattleTheatre key={battle.id} battle={battle} viewer={player} players={gameState!.players} parcels={allParcels} onClose={() => setWatching(null)} onCounter={chooseTarget} />}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-2xl mx-auto">
      <BattlePlanner
        player={player}
        allParcels={allParcels}
        ownedParcels={ownedParcels}
        selectedParcel={selectedParcel}
        onSelectTarget={chooseTarget}
        sourceParcelId={sourceParcelId}
        onSourceParcelChange={chooseSource}
        troops={troops}
        onTroopsChange={handleTroopsChange}
        extraIron={extraIron}
        onExtraIronChange={setExtraIron}
        extraFuel={extraFuel}
        onExtraFuelChange={setExtraFuel}
        extraCrystal={extraCrystal}
        onExtraCrystalChange={setExtraCrystal}
        battles={battles}
        onAttack={handleAttack}
        isAttacking={isAttacking}
      />
    </div>
  );
}
