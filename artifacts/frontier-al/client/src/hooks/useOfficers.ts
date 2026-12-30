/** Officer careers. The server owns every figure; a proposal is worked out here with the same rules (shared/officers.ts). */
import { useMutation, useQuery } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { refreshTerritory } from "@/hooks/useTerritory";
import type { OfficerLogEntry, OfficerRoster } from "@shared/officers";

const KEY = "officers";
export function useOfficers(playerId: string | undefined, active = true) {
  return useQuery<OfficerRoster>({
    queryKey: [KEY, playerId],
    queryFn: async () => (await apiRequest("GET", `/api/officers/${playerId}`)).json(),
    enabled: !!playerId && active,
    // Where the feature is off, it is asked once and never again.
    staleTime: (q) => (q.state.data && !q.state.data.enabled ? Infinity : 10_000),
    refetchInterval: (q) => (q.state.data?.enabled ? 30_000 : false),
  });
}

/** Asked for one officer, only while their service record is open. */
export function useOfficerLog(playerId: string, officerId: string, version: number) {
  return useQuery<OfficerLogEntry[]>({
    queryKey: [KEY, playerId, "log", officerId, version],
    queryFn: async () => (await apiRequest("GET", `/api/officers/${playerId}/log?officerId=${encodeURIComponent(officerId)}`)).json(),
  });
}

export type OfficerAction = "develop" | "promote" | "award" | "assign" | "relieve" | "train" | "equip";
export function useOfficerActions(playerId: string) {
  return useMutation({
    meta: { sound: "confirmed" },
    mutationFn: async ({ action, ...body }: { action: OfficerAction; officerId: string } & Record<string, unknown>): Promise<OfficerRoster> =>
      (await apiRequest("POST", `/api/actions/officers/${action}`, { playerId, ...body })).json(),
    onSuccess: (roster, { action }) => {
      queryClient.setQueryData([KEY, playerId], roster);
      if (action !== "equip" && action !== "promote") refreshTerritory();
    },
    // Whatever was refused, the screen may have been out of date.
    onError: () => void queryClient.invalidateQueries({ queryKey: [KEY, playerId] }),
  });
}
