/**
 * Subplot war notices for the signed-in player. The server's durable records are the source of truth:
 * - on mount and on every socket (re)connect the list is re-read, so an offline defender catches up;
 * - a live notice is merged by battle id, so a replay after a reconnect can never show twice or toast twice.
 * Records are private to this player (the server only ever returns the caller's own), and the query key is in
 * the private-cache set, so switching account clears them.
 */
import { useCallback, useEffect, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { onSocketOpen, onSubplotWarNotice } from "@/hooks/useGameSocket";
import { claimLiveToast, mergeSubplotNotices, viewSubplotWar, type SubplotWarRecord, type SubplotWarView } from "@shared/subplotWar";

interface Response { records: SubplotWarRecord[] }

// Module-level so a remounted hook (or a second instance) can never toast the same battle twice.
const toasted = new Set<string>();

export const warNoticesKey = (playerId: string | undefined) => ["war-notices", playerId] as const;

export async function acknowledgeWarNotices(playerId: string, ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  await apiRequest("POST", `/api/players/${playerId}/war-notices/ack`, { ids });
}

export function useWarNotices(playerId: string | undefined, onLive?: (view: SubplotWarView) => void) {
  const qc = useQueryClient();
  const query = useQuery<Response>({
    queryKey: warNoticesKey(playerId),
    queryFn: async () => (await apiRequest("GET", `/api/players/${playerId}/war-notices`)).json(),
    enabled: !!playerId,
    staleTime: 30_000,
    refetchOnWindowFocus: true,
  });
  const liveRef = useRef(onLive);
  liveRef.current = onLive;

  useEffect(() => {
    if (!playerId) return;
    const offNotice = onSubplotWarNotice((record) => {
      const view = viewSubplotWar(record, playerId);
      if (!view) return; // not ours: ignore, whatever the socket delivered
      qc.setQueryData<Response>(warNoticesKey(playerId), (old) => ({ records: mergeSubplotNotices(old?.records ?? [], [record]) }));
      if (claimLiveToast(toasted, record.id, !!liveRef.current)) liveRef.current?.(view);
    });
    const offOpen = onSocketOpen(() => {
      // The mount fetch already ran moments ago on the very first open; only reconnects need a re-read.
      const updated = qc.getQueryState(warNoticesKey(playerId))?.dataUpdatedAt ?? 0;
      if (Date.now() - updated < 3_000) return;
      void qc.invalidateQueries({ queryKey: warNoticesKey(playerId) });
    });
    return () => { offNotice(); offOpen(); };
  }, [playerId, qc]);

  const views = (query.data?.records ?? [])
    .map((r) => viewSubplotWar(r, playerId ?? null))
    .filter((v): v is SubplotWarView => v !== null);

  const acknowledge = useCallback(async (ids: string[]) => {
    if (!playerId || ids.length === 0) return;
    const now = Date.now();
    qc.setQueryData<Response>(warNoticesKey(playerId), (old) => old && ({
      records: old.records.map((r) => !ids.includes(r.id) ? r
        : r.attackerId === playerId ? { ...r, attackerSeenAt: r.attackerSeenAt ?? now } : { ...r, defenderSeenAt: r.defenderSeenAt ?? now }),
    }));
    try { await acknowledgeWarNotices(playerId, ids); } catch { void qc.invalidateQueries({ queryKey: warNoticesKey(playerId) }); }
  }, [playerId, qc]);

  return { views, unseen: views.filter((v) => v.unseen), acknowledge, isLoading: query.isLoading };
}
