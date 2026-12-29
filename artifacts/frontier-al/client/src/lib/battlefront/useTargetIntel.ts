import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import type { StoreIntel } from "./situation";

/** The server's target intel (the War Room reads the same list): rival stores it is willing to tell. */
export function useTargetIntel(): StoreIntel[] {
  return useQuery<{ parcels: StoreIntel[] }>({
    queryKey: ["attackable-parcels", "all"],
    queryFn: async () => (await apiRequest("GET", "/api/parcels/attackable")).json(),
    refetchInterval: 30_000,
    staleTime: 15_000,
  }).data?.parcels ?? [];
}
