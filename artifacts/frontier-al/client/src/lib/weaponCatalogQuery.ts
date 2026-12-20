/**
 * The cache settings for the weapon catalog, shared by the Armory and the strike
 * window. Kills and badges change when a missile lands, which can be long after
 * the last request, so each opening asks the server again.
 */
export function weaponCatalogQuery(playerId: string | null) {
  return { queryKey: ["weapons-catalog", playerId], refetchOnMount: "always" as const };
}
