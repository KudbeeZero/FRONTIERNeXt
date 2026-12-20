/**
 * Whether the desktop side panels are open. They start closed on narrow screens,
 * where they would leave little room for the planet, and the choice is remembered.
 */
export type Side = "left" | "right";

const KEY = "frontier.sidePanels";
export const WIDE_ENOUGH = 1024;

export function initialPanels(width: number, stored: string | null): Record<Side, boolean> {
  const open = width >= WIDE_ENOUGH;
  try {
    const saved = JSON.parse(stored ?? "null");
    return {
      left: typeof saved?.left === "boolean" ? saved.left : open,
      right: typeof saved?.right === "boolean" ? saved.right : open,
    };
  } catch {
    return { left: open, right: open };
  }
}

/** The browser may be absent (server rendering) or refuse storage (private mode). */
export function readPanels(): Record<Side, boolean> {
  if (typeof window === "undefined") return { left: true, right: true };
  try {
    return initialPanels(window.innerWidth, localStorage.getItem(KEY));
  } catch {
    return initialPanels(window.innerWidth, null);
  }
}

export function savePanels(panels: Record<Side, boolean>): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(panels));
  } catch {
    /* the choice simply is not remembered */
  }
}
