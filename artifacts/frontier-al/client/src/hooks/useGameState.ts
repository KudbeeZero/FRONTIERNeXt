import { useQuery, useMutation, keepPreviousData } from "@tanstack/react-query";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { safeUuid } from "@/lib/safeUuid";
import { fetchGameState } from "@/lib/stateSync";
import type { GameState, UpgradeAction, AttackAction, BuildAction, PurchaseAction, MintAvatarAction, SpecialAttackAction, DeployDroneAction, DeploySatelliteAction } from "@shared/schema";
import { COMMANDER_INFO } from "@shared/schema";

export function useGameState() {
  return useQuery<GameState>({
    queryKey: ["/api/game/state"],
    queryFn: fetchGameState,  // one snapshot, then only what changed
    refetchInterval: 30_000,  // fallback poll — WS push handles real-time updates
    placeholderData: keepPreviousData,  // keep stale data during refetch so the globe never unmounts
  });
}

export function useSelectedParcel(parcelId: string | null) {
  const { data: gameState } = useGameState();
  if (!parcelId || !gameState) return null;
  return gameState.parcels.find((p) => p.id === parcelId) || null;
}

export function usePlayer(playerId: string | null) {
  const { data: gameState } = useGameState();
  if (!playerId || !gameState) return null;
  return gameState.players.find((p) => p.id === playerId) || null;
}

export function useCurrentPlayer(walletAddress?: string | null) {
  const { data: gameState } = useGameState();
  if (!gameState || !walletAddress) return null;
  const lower = walletAddress.toLowerCase();
  return gameState.players.find((p) => p.address.toLowerCase() === lower) ?? null;
}

export function useOpenLootBox() {
  return useMutation({
    meta: { sound: "collect" },
    mutationFn: async (vars: { playerId: string; lootBoxId: string }) => {
      // Idempotency nonce keyed (server-side) on lootBoxId — a double-submit
      // replays the original reward rather than re-crediting the vault.
      const response = await apiRequest("POST", "/api/actions/open-loot-box", {
        ...vars,
        idempotencyKey: safeUuid(),
      });
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/game/state"] });
    },
  });
}

export function useUpgrade() {
  return useMutation({
    meta: { sound: "built" },
    mutationFn: async (action: UpgradeAction) => {
      // Idempotency nonce — reuse the key the caller generated for THIS logical
      // action (stable across retries), or fall back to a fresh one. The server
      // dedups a double-submit/replay and replays the original result.
      const response = await apiRequest("POST", "/api/actions/upgrade", {
        ...action,
        idempotencyKey: action.idempotencyKey ?? safeUuid(),
      });
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/game/state"] });
    },
  });
}

export function useAttack() {
  return useMutation({
    meta: { sound: "launch" },
    mutationFn: async (action: AttackAction) => {
      // Idempotency nonce — dedups a double-submit/replay of the same attack on
      // the server (nonce-optional guard); a fresh key per logical attack.
      const response = await apiRequest("POST", "/api/actions/attack", {
        ...action,
        idempotencyKey: action.idempotencyKey ?? safeUuid(),
      });
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/game/state"] });
      // A free player's Commander now carries the deployment lock (the key root covers every player's entry).
      queryClient.invalidateQueries({ queryKey: ["/api/personal-commander"] });
    },
  });
}

export function useBuild() {
  return useMutation({
    meta: { sound: "built" },
    mutationFn: async (action: BuildAction) => {
      // Idempotency nonce — reuse the key the caller generated for THIS logical
      // action (stable across retries), or fall back to a fresh one. The server
      // dedups a double-submit/replay and replays the original result.
      const response = await apiRequest("POST", "/api/actions/build", {
        ...action,
        idempotencyKey: action.idempotencyKey ?? safeUuid(),
      });
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/game/state"] });
    },
  });
}

export function usePurchase() {
  return useMutation({
    // Offline, fail now: a purchase must never be queued and sent later unasked.
    networkMode: "always",
    // algoPaymentTxId is part of PurchaseAction (optional for the free-claim path,
    // required for paid plots — verified server-side via verifyAlgoPayment).
    mutationFn: async (action: PurchaseAction & { algoPaymentTxId?: string }) => {
      const response = await apiRequest("POST", "/api/actions/purchase", action);
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/game/state"] });
    },
  });
}

export function useCollectAll() {
  return useMutation({
    meta: { sound: "collect" },
    mutationFn: async (playerId: string) => {
      const response = await apiRequest("POST", "/api/actions/collect", { playerId });
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/game/state"] });
    },
  });
}

export function useClaimAscend() {
  return useMutation({
    meta: { sound: "confirmed" },
    mutationFn: async (playerId: string) => {
      // Idempotency nonce — the server dedups a double-submit/replay and replays
      // the original result. safeUuid never throws in non-secure contexts.
      const response = await apiRequest("POST", "/api/actions/claim-frontier", {
        playerId,
        idempotencyKey: safeUuid(),
      });
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/game/state"] });
    },
  });
}

export function useMintAvatar() {
  return useMutation({
    meta: { sound: "officer" },
    mutationFn: async (action: MintAvatarAction & { algoPaymentTxId?: string }) => {
      const response = await apiRequest("POST", "/api/actions/mint-avatar", action);
      return response.json();
    },
    onMutate: async (action: MintAvatarAction & { algoPaymentTxId?: string }) => {
      await queryClient.cancelQueries({ queryKey: ["/api/game/state"] });
      const previous = queryClient.getQueryData<GameState>(["/api/game/state"]);
      queryClient.setQueryData<GameState>(["/api/game/state"], (old) => {
        if (!old) return old;
        return {
          ...old,
          players: old.players.map(p =>
            p.id === action.playerId
              // Optimistic: deduct the real ASCEND mint cost for the chosen tier
              // (server is authoritative; this just keeps the UI honest in-flight).
              ? { ...p, ascend: Math.max(0, (p.ascend ?? 0) - (COMMANDER_INFO[action.tier]?.mintCostAscend ?? 0)) }
              : p
          ),
        };
      });
      return { previous };
    },
    onSuccess: (data: any) => {
      const newCommander = data?.commander;
      if (newCommander) {
        queryClient.setQueryData<GameState>(["/api/game/state"], (old) => {
          if (!old) return old;
          return {
            ...old,
            players: old.players.map(p =>
              p.commanders ? { ...p, commanders: [...p.commanders, newCommander] } : p
            ),
          };
        });
      }
      queryClient.invalidateQueries({ queryKey: ["/api/game/state"] });
    },
    onError: (_err: unknown, _action: MintAvatarAction & { algoPaymentTxId?: string }, context: any) => {
      if (context?.previous) {
        queryClient.setQueryData(["/api/game/state"], context.previous);
      }
    },
  });
}

export function useSwitchCommander() {
  return useMutation({
    meta: { sound: "select" },
    mutationFn: async (data: { playerId: string; commanderIndex: number }) => {
      const response = await apiRequest("POST", "/api/actions/switch-commander", data);
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/game/state"] });
    },
  });
}

export function useSpecialAttack() {
  return useMutation({
    meta: { sound: "launch" },
    mutationFn: async (action: SpecialAttackAction) => {
      const response = await apiRequest("POST", "/api/actions/special-attack", action);
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/game/state"] });
    },
  });
}

export function useDeployDrone() {
  return useMutation({
    meta: { sound: "confirmed" },
    mutationFn: async (action: DeployDroneAction) => {
      const response = await apiRequest("POST", "/api/actions/deploy-drone", action);
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/game/state"] });
    },
  });
}

export function useDeploySatellite() {
  return useMutation({
    meta: { sound: "confirmed" },
    mutationFn: async (action: DeploySatelliteAction) => {
      const response = await apiRequest("POST", "/api/actions/deploy-satellite", action);
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/game/state"] });
    },
  });
}

export function useBattles() {
  const { data: gameState } = useGameState();
  return gameState?.battles || [];
}

export function useGameEvents() {
  const { data: gameState } = useGameState();
  return gameState?.events || [];
}
