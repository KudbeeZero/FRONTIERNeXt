import type { QueryClient, QueryKey } from "@tanstack/react-query";

/** The grid keys on the URL; the Commander panel keys on ["/api/plots", id, "sub-parcels"]. */
function isSubParcelQuery(key: QueryKey): boolean {
  const [head] = key;
  if (head === "/api/sub-parcels/listings") return true;
  if (head === "/api/plots") return key[2] === "sub-parcels";
  return typeof head === "string" && /^\/api\/plots\/[^/]+\/sub-parcels$/.test(head);
}

/**
 * Re-reads who owns which sub-parcel and what is for sale. It only marks cached
 * data stale, so nothing crosses accounts. `balances` is for this player's own
 * trade; other players' trades reach balances through the state delta push.
 */
export function refreshSubParcelData(client: QueryClient, { balances = false } = {}): Promise<unknown> {
  return Promise.all([
    client.invalidateQueries({ predicate: (q) => isSubParcelQuery(q.queryKey) }),
    balances ? client.invalidateQueries({ queryKey: ["/api/game/state"] }) : undefined,
  ]);
}
