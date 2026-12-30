/**
 * Pins the entry-cinematic timing (pure phase/progress) + the "seen once" round
 * trip. The component is a thin renderer over these.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import {
  introPhaseAt,
  introSeen,
  markIntroSeen,
  INTRO_APPROACH_MS,
} from "@/lib/introCinematic";

describe("introPhaseAt", () => {
  it("goes from the dark to the briefing, and then waits for the player", () => {
    expect(introPhaseAt(0)).toBe("ignition");
    expect(introPhaseAt(899)).toBe("ignition");
    expect(introPhaseAt(900)).toBe("approach");
    expect(introPhaseAt(INTRO_APPROACH_MS - 1)).toBe("approach");
    expect(introPhaseAt(INTRO_APPROACH_MS)).toBe("briefing");
    expect(introPhaseAt(600_000)).toBe("briefing");
  });
  it("shows everything at once under reduced motion", () => {
    expect(introPhaseAt(0, true)).toBe("briefing");
  });
});

describe("intro seen state", () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    (globalThis as { window?: unknown }).window = {
      localStorage: {
        getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
        setItem: (k: string, v: string) => void store.set(k, v),
        removeItem: (k: string) => void store.delete(k),
      },
    };
  });
  afterEach(() => {
    delete (globalThis as { window?: unknown }).window;
  });

  it("is false until marked, then true", () => {
    expect(introSeen()).toBe(false);
    markIntroSeen();
    expect(introSeen()).toBe(true);
  });
});
