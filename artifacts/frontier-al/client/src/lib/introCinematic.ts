/**
 * client/src/lib/introCinematic.ts
 *
 * Timing + "seen" state for the opening screen: the planet comes out of the dark, the name
 * appears, then a short mission text stays until the player continues or skips. It never ends
 * by itself, so nobody loses the text halfway through reading it. The phase math is pure
 * (testable); the component just renders the current phase. Shown once per browser.
 */
/** How long the approach takes before everything is on screen. */
export const INTRO_APPROACH_MS = 3400;

/** "reveal" only exists with music: the planet is there, the name waits for the theme. */
export type IntroPhase = "ignition" | "reveal" | "approach" | "briefing";

/** Phase of the intro at a given elapsed time. Reduced motion starts with everything in place. */
export function introPhaseAt(elapsedMs: number, reducedMotion = false): IntroPhase {
  if (reducedMotion || elapsedMs >= INTRO_APPROACH_MS) return "briefing"; // mission text and Continue
  return elapsedMs < 900 ? "ignition" : "approach"; // the dark, then the planet and the name
}

/** Phase of the intro by the position in its music, whose own notes say where the planet, the name and the words belong. */
export function introPhaseWithMusic(seconds: number, cues: Record<string, number> | undefined): IntroPhase {
  const { planet = 3.6, title = 10.9, words = 14.5 } = cues ?? {};
  return seconds >= words ? "briefing" : seconds >= title ? "approach" : seconds >= planet ? "reveal" : "ignition";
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
