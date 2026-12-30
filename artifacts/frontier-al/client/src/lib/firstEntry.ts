/**
 * client/src/lib/firstEntry.ts
 *
 * Order of the first-entry screens: intro cinematic → faction picker → Commander ceremony.
 *
 * The intro and the faction picker are page-level overlays (pages/game.tsx); the Commander ceremony is a
 * modal dialog opened by GameLayout. A modal dialog blocks pointer events everywhere outside it, and it sits
 * below the picker (z-50 against the picker's 200), so when it opened during the picker a new player saw
 * the faction cards but could not click them (gameplay audit C1, 2026-12-25). The overlays register here
 * while they are visible, and the ceremony only opens on its own once none is.
 */

/** Fired on window whenever a first-entry overlay appears or goes away. */
export const FIRST_ENTRY_EVENT = "frontier:first-entry-changed";

export type FirstEntryOverlay = "intro" | "faction";

const openOverlays = new Set<FirstEntryOverlay>();

/** Called by each overlay with its visibility; notifies listeners only when that visibility changes. */
export function setFirstEntryOverlay(name: FirstEntryOverlay, visible: boolean): void {
  const was = openOverlays.has(name);
  if (visible) openOverlays.add(name);
  else openOverlays.delete(name);
  if (was !== visible && typeof window !== "undefined") window.dispatchEvent(new Event(FIRST_ENTRY_EVENT));
}

/** True while the intro or the faction picker is on screen. */
export function firstEntryOverlayOpen(): boolean {
  return openOverlays.size > 0;
}

/** Whether the Commander ceremony may open by itself now (a player's explicit request is not limited by this). */
export function ceremonyMayAutoOpen(o: {
  hasPlayer: boolean;
  showGamerTag: boolean;
  ceremonyOpen: boolean;
  commanderStatus: string | undefined;
  deferred: boolean;
  firstEntryOverlayOpen: boolean;
  /** Saved guide progress; undefined while loading. The guide has its own naming step, so it is never interrupted. */
  guideStatus: string | undefined;
}): boolean {
  if (!o.hasPlayer || o.showGamerTag || o.ceremonyOpen) return false;
  if (o.commanderStatus !== "none" || o.deferred) return false;
  if (o.guideStatus === undefined || o.guideStatus === "active") return false;
  return !o.firstEntryOverlayOpen;
}

/** Test helper: forget every registered overlay. */
export function resetFirstEntryForTests(): void {
  openOverlays.clear();
}
