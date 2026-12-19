/**
 * Rules for the selected-plot card and the actions on it.
 */

/**
 * On desktop the globe stays on screen whichever right-menu tab is open, so the
 * plot card does too. On mobile every other tab covers the whole screen.
 */
export function showsPlotSurface(activeTab: string, isMobile: boolean): boolean {
  return !isMobile || activeTab === "map";
}

/** Weapon strikes target plots somebody else owns. */
export function canWeaponStrike(ownerId: string | null, playerId: string | null): boolean {
  return !!playerId && !!ownerId && ownerId !== playerId;
}
