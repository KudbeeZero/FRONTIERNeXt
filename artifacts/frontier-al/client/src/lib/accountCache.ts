import type { QueryClient, QueryKey } from "@tanstack/react-query";

/**
 * Query roots that hold one player's private data: their personal Commander, its memories and Genesis profile,
 * the welcome-back briefing, the Commander context, their territory and their Battlefront briefings. Everything else (the world map, game state)
 * is public and may stay cached across a sign-in.
 */
const PRIVATE_ROOTS = new Set([
  "/api/personal-commander",
  "commander",
  "commander-memories",
  "commander-welcome",
  "war-notices",
  "commander-genesis",
  "commander-service-record-nft",
  "territory",
  "guide",
  // The battle log tells what a raid took to its two sides only.
  "/api/battles/history",
  // Battlefront briefings are answered for the signed-in viewer (own stores, orders) but keyed by plot or battle.
  "battlefront",
]);

export function isPrivateQuery(queryKey: QueryKey): boolean {
  const root = queryKey[0];
  return typeof root === "string" && PRIVATE_ROOTS.has(root);
}

/** Drop every private query so the next signed-in player starts from the server, never from someone else's cache. */
export function clearPrivateQueries(queryClient: QueryClient): void {
  queryClient.removeQueries({ predicate: (query) => isPrivateQuery(query.queryKey) });
}

/**
 * Returns a function to call with the signed-in player id on every render. It clears private queries whenever the
 * player differs from the last one seen, including after a signed-out gap, and never on the first sign-in or when
 * the same player is seen again.
 */
export function createAccountCacheGuard(queryClient: QueryClient): (playerId: string | null | undefined) => void {
  let last: string | null = null;
  return (playerId) => {
    if (!playerId) return;
    if (last !== null && last !== playerId) clearPrivateQueries(queryClient);
    last = playerId;
  };
}
