import { useState, useEffect, useMemo, useRef } from "react";
import { BattlePlanner } from "@/components/game/BattlePlanner";
import { useGameState, useAttack, useCurrentPlayer } from "@/hooks/useGameState";
import { useWallet } from "@/hooks/useWallet";
import { useToast } from "@/hooks/use-toast";
import { readDraft, writeDraft, clearDraft } from "@/hooks/usePlannerDraft";
import { serverNow } from "@/lib/serverClock";
import { safeUuid } from "@/lib/safeUuid";
import { resolveInitialSource, resolveTarget, buildAttackPayload } from "@/lib/plannerPageState";
import type { Player, LandParcel, Battle } from "@shared/schema";

export default function BattlePlannerPage() {
  const { data: gameState, isLoading: gameLoading } = useGameState();
  const { isConnected, address } = useWallet();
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

  const allParcels: LandParcel[] = gameState?.parcels ?? [];
  const ownedParcels: LandParcel[] = useMemo(
    () => allParcels.filter((p) => p.ownerId === player?.id),
    [allParcels, player?.id],
  );
  const battles: Battle[] = gameState?.battles ?? [];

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
        onSuccess: () => {
          toast({ title: "Attack Deployed", description: "Battle will resolve in 10 minutes." });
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

  if (gameLoading || !player) {
    return (
      <div className="flex items-center justify-center min-h-[400px] text-slate-400 text-xs">
        {gameLoading ? "Loading battle planner…" : "Connect your wallet to access the battle planner."}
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
        onSelectTarget={(id) => {
          if (!resolveTarget(allParcels, id, player.id)) return;
          setTargetParcelId(id);
          persist({ target: id });
        }}
        sourceParcelId={sourceParcelId}
        onSourceParcelChange={(id) => {
          setSourceParcelId(id);
          persist({ source: id });
        }}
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
