/**
 * Data for territories and the commander. The server owns every number; the
 * client only asks and re-reads.
 */
import { useMutation, useQuery } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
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
  const onSuccess = () => refreshTerritory();
  return {
    claimStarter: useMutation({
      mutationFn: (parcelId: string | null) =>
        post<{ parcelId: string; plotId: number }>("/api/actions/territory/starter", { playerId, parcelId }),
      onSuccess,
    }),
    build: useMutation({
      mutationFn: (input: { parcelId: string; building: BuildingType; targetLevel: number }) =>
        post("/api/actions/territory/build", { playerId, ...input }),
      onSuccess,
    }),
    collect: useMutation({
      mutationFn: (parcelId: string) =>
        post<{ moved: Record<string, number> }>("/api/actions/territory/collect", { playerId, parcelId }),
      onSuccess,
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

/** Late-refresh timers of the last timed-out ask; a new ask cancels them so they cannot pile up. */
let cancelLateRefresh: () => void = () => {};

export function useAskCommander(playerId: string | undefined) {
  return useMutation({
    onMutate: () => cancelLateRefresh(),
    mutationFn: (input: { text: string; parcelId: string | null }) =>
      requestCommanderAnswer((signal) =>
        post<{ message: CommanderMessage; status: CommanderSession["status"] }>("/api/actions/commander/ask", { playerId, ...input }, signal),
      ),
    // A timed-out or failed ask may still have been stored by the server: refetch the history either way,
    // and again later after a timeout, in case the answer was stored after the first refetch.
    onError: (error) => {
      if (error instanceof CommanderAskTimeout) {
        cancelLateRefresh = refreshAfterTimeout(() => void queryClient.invalidateQueries({ queryKey: ["commander"] }));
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
