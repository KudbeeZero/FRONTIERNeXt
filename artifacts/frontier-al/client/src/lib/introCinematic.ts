/**
 * client/src/lib/introCinematic.ts
 *
 * Timing + "seen" state for the entry cinematic that replaces the old launch
 * counter: a short orbital push-in → title → hand-off to the faction-select gate.
 * The phase math is pure (testable); the component just renders the current phase.
 * Shown once per browser, and skippable.
 */
export const INTRO_DURATION_MS = 4200;

export type IntroPhase = "ignition" | "approach" | "title" | "done";

/** Phase of the intro at a given elapsed time. Pure + total over the timeline. */
export function introPhaseAt(elapsedMs: number): IntroPhase {
  if (elapsedMs < 1200) return "ignition";   // deep space, engines light
  if (elapsedMs < 2600) return "approach";   // planet rushes up
  if (elapsedMs < INTRO_DURATION_MS) return "title"; // title card holds
  return "done";
}

/** 0→1 progress through the whole cinematic (clamped). */
export function introProgress(elapsedMs: number): number {
  if (elapsedMs <= 0) return 0;
  if (elapsedMs >= INTRO_DURATION_MS) return 1;
  return elapsedMs / INTRO_DURATION_MS;
}

const INTRO_KEY = "frontier_intro_seen";

export function introSeen(): boolean {
  if (typeof window === "undefined") return true; // SSR: never block
  return window.localStorage.getItem(INTRO_KEY) === "1";
}

export function markIntroSeen(): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(INTRO_KEY, "1");
}

/**
 * The faction card under a click on the intro overlay, or null. The overlay is opaque to pointer events, so it is
 * made transparent only for this one hit test and restored at once. Only a faction card counts: the click can never
 * reach any other control beneath the intro (the join button, for instance).
 */
export function factionCardBeneath(
  doc: { elementFromPoint(x: number, y: number): unknown } | undefined,
  overlay: { style: { pointerEvents: string } } | null | undefined,
  x: number,
  y: number,
): { click(): void } | null {
  if (!doc || !overlay || !Number.isFinite(x) || !Number.isFinite(y)) return null;
  const previous = overlay.style.pointerEvents;
  overlay.style.pointerEvents = "none";
  try {
    const hit = doc.elementFromPoint(x, y) as { closest?: (selector: string) => unknown } | null;
    const card = hit?.closest?.("button.faction-card") as { click?: () => void } | null | undefined;
    return card && typeof card.click === "function" ? (card as { click(): void }) : null;
  } finally {
    overlay.style.pointerEvents = previous;
  }
}
