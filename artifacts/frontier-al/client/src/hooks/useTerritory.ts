/**
 * Data for territories and the commander. The server owns every number; the
 * client only asks and re-reads.
 */
import { useMutation, useQuery } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { announceCollected } from "@/lib/globe/settlementLife";
import { CommanderAskTimeout, refreshAfterTimeout, requestCommanderAnswer } from "@/lib/commanderAsk";
import type { BuildingType, MapBase, TerritoryOverview } from "@shared/territory";
import type { CommanderMessage, CommanderSession, TerminalPrefs } from "@shared/commander";

/** apiRequest throws "403: {json}"; show the sentence the server wrote. */
export function errorText(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  const body = message.replace(/^\d{3}:\s*/, "");
  try {
    return JSON.parse(body).error ?? body;
  } catch {
    return body;
  }
}

export function refreshTerritory(): void {
  for (const key of ["territory", "territory-map", "commander", "/api/game/state"]) {
    void queryClient.invalidateQueries({ queryKey: [key] });
  }
}

const get = async <T,>(url: string): Promise<T> => (await apiRequest("GET", url)).json();
const post = async <T,>(url: string, body: unknown, signal?: AbortSignal): Promise<T> => (await apiRequest("POST", url, body, { signal })).json();

export function useTerritory(playerId: string | undefined) {
  return useQuery<TerritoryOverview>({
    queryKey: ["territory", playerId],
    queryFn: () => get(`/api/territory/${playerId}`),
    enabled: !!playerId,
    refetchInterval: 4000,
    staleTime: 0,
  });
}

export function useTerritoryMap() {
  return useQuery<{ bases: MapBase[] }>({
    queryKey: ["territory-map"],
    queryFn: () => get("/api/territory-map"),
    refetchInterval: 10_000,
    staleTime: 0,
  });
}

export function useTerritoryActions(playerId: string | undefined) {
  // Pending until the new state is on screen, so a second press cannot repeat an action that already went through.
  const onSuccess = async () => {
    refreshTerritory();
    await queryClient.refetchQueries({ queryKey: ["territory", playerId], type: "active" }, { cancelRefetch: false });
  };
  return {
    claimStarter: useMutation({
      meta: { sound: "confirmed" },
      mutationFn: (parcelId: string | null) =>
        post<{ parcelId: string; plotId: number }>("/api/actions/territory/starter", { playerId, parcelId }),
      onSuccess,
    }),
    build: useMutation({
      meta: { sound: "construction" },
      mutationFn: (input: { parcelId: string; building: BuildingType; targetLevel: number }) =>
        post("/api/actions/territory/build", { playerId, ...input }),
      onSuccess,
    }),
    collect: useMutation({
      meta: { sound: "collect" },
      mutationFn: (parcelId: string) =>
        post<{ moved: Record<string, number>; rewards?: { minerals?: Record<string, number>; lootBoxes?: number } }>("/api/actions/territory/collect", { playerId, parcelId }),
      onSuccess: (_moved, parcelId) => { announceCollected(parcelId); return onSuccess(); },
    }),
  };
}

export function useCommander(playerId: string | undefined, parcelId: string | null) {
  return useQuery<CommanderSession>({
    queryKey: ["commander", playerId],
    queryFn: () => get(`/api/commander/${playerId}${parcelId ? `?parcelId=${encodeURIComponent(parcelId)}` : ""}`),
    enabled: !!playerId,
    refetchInterval: 15_000,
    staleTime: 0,
  });
}

export function useAskCommander(playerId: string | undefined) {
  return useMutation({
    mutationFn: (input: { text: string; parcelId: string | null }) =>
      requestCommanderAnswer((signal) =>
        post<{ message: CommanderMessage; status: CommanderSession["status"] }>("/api/actions/commander/ask", { playerId, ...input }, signal),
      ),
    // A timed-out or failed ask may still have been stored by the server: refetch the history either way,
    // and again later after a timeout, in case the answer was stored after the first refetch.
    onError: (error) => {
      if (error instanceof CommanderAskTimeout) {
        // Two cheap, idempotent refetches; they are not cancelled, so a late answer always appears.
        refreshAfterTimeout(() => void queryClient.invalidateQueries({ queryKey: ["commander"] }));
      }
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["commander"] }),
  });
}

export function useTerminalPrefs(playerId: string | undefined) {
  return useMutation({
    mutationFn: (prefs: TerminalPrefs) => post("/api/actions/commander/prefs", { playerId, ...prefs }),
    onMutate: (prefs: TerminalPrefs) => {
      queryClient.setQueryData<CommanderSession>(["commander", playerId], (old) => (old ? { ...old, prefs } : old));
    },
  });
}

// ── Commander memory and the welcome-back briefing ─────────────────────────────

export interface WelcomeResponse {
  show: boolean;
  lastSeenAt: number | null;
  briefing: import("@shared/commanderMemory").WelcomeBriefing;
}

/** Read once on arrival. Reading does not mark the visit; markWelcomeSeen does. */
export function useWelcomeBriefing(playerId: string | undefined) {
  return useQuery<WelcomeResponse>({
    queryKey: ["commander-welcome", playerId],
    queryFn: () => get(`/api/commander/${playerId}/welcome`),
    enabled: !!playerId,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    retry: 1,
  });
}

/**
 * The same report, on demand, for Quick Command. Always fresh when the sheet opens; a separate key so it never
 * disturbs the once-per-return card. The root key keeps it in the private-cache set cleared on logout.
 */
export function useQuickCommandBriefing(playerId: string | undefined, enabled: boolean) {
  return useQuery<WelcomeResponse>({
    queryKey: ["commander-welcome", "quick", playerId],
    queryFn: () => get(`/api/commander/${playerId}/welcome`),
    enabled: !!playerId && enabled,
    staleTime: 0,
    gcTime: 0,
    refetchOnWindowFocus: false,
    retry: 1,
  });
}

export async function markWelcomeSeen(playerId: string): Promise<void> {
  await post("/api/actions/commander/welcome-seen", { playerId });
}

export function useCommanderMemories(playerId: string | undefined, opts: { enabled?: boolean; staleTime?: number } = {}) {
  return useQuery<{ memories: import("@shared/commanderMemory").CommanderMemory[] }>({
    queryKey: ["commander-memories", playerId],
    queryFn: () => get(`/api/commander/${playerId}/memories`),
    enabled: !!playerId && (opts.enabled ?? true),
    staleTime: opts.staleTime ?? 30_000,
  });
}

export async function fetchCommanderMemoryMarkdown(playerId: string): Promise<string> {
  return (await get<{ markdown: string }>(`/api/commander/${playerId}/memories?format=markdown`)).markdown;
}
