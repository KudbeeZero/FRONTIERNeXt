/**
 * Escape / back for the game's panels. One rule for which panel closes first, so
 * the player can always step back toward the globe one layer at a time.
 */
export interface OpenPanels {
  /** The full plot sheet (LandSheet) with upgrades, terraform and subplots. */
  plotSheet: boolean;
  /** The territory base window. */
  base: boolean;
  /** The Commander tactical terminal. */
  terminal: boolean;
  /** A full-screen tab on mobile (anything other than the map). */
  fullscreenTab: boolean;
}

export type PanelKey = keyof OpenPanels;

const ORDER: PanelKey[] = ["plotSheet", "base", "terminal", "fullscreenTab"];

export function panelToClose(open: OpenPanels): PanelKey | null {
  return ORDER.find((k) => open[k]) ?? null;
}

interface EscapeLike {
  key: string;
  defaultPrevented: boolean;
  target: { tagName?: string; isContentEditable?: boolean } | null;
}

export function shouldHandleEscape(e: EscapeLike): boolean {
  if (e.key !== "Escape" || e.defaultPrevented) return false;
  const tag = e.target?.tagName?.toUpperCase();
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || e.target?.isContentEditable) return false;
  return true;
}
