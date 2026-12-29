/** The server's battlefront/2 reads. Signed out or unavailable simply means there is no briefing. */
import { useQuery } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { getAuthToken } from "@/lib/authToken";
import type { BattleBriefing, Readiness, TargetBriefing } from "@shared/battlefront";

function useRead<T>(path: string | null, everyMs: number) {
  return useQuery<T>({
    // Answers are per viewer, so the viewer is part of the key: another session never reads this entry, even for one frame.
    queryKey: ["battlefront", getAuthToken(), path],
    enabled: !!path,
    retry: false,
    staleTime: 3_000,
    refetchInterval: everyMs,
    queryFn: async () => (await apiRequest("GET", path!)).json(),
  });
}

export const useReadiness = () => useRead<{ readiness: Readiness }>("/api/battlefront", 15_000).data?.readiness ?? null;
export const useTargetBriefing = (parcelId: string | null) => useRead<TargetBriefing>(parcelId && `/api/battlefront/targets/${parcelId}`, 15_000).data ?? null;
export function useBattleBriefing(battleId: string | null, live: boolean) {
  const { data, isError } = useRead<BattleBriefing>(battleId && `/api/battlefront/battles/${battleId}`, live ? 4_000 : 30_000);
  return { data: data ?? null, isError };
}
export const refreshBriefings = () => queryClient.invalidateQueries({ queryKey: ["battlefront"] });
