/**
 * Gameplay audit C1 (2026-12-25): the Commander ceremony (a modal dialog) opened while the faction picker was
 * on screen, so the faction cards could not be clicked. The ceremony now waits for the first-entry overlays.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  FIRST_ENTRY_EVENT,
  ceremonyMayAutoOpen,
  firstEntryOverlayOpen,
  resetFirstEntryForTests,
  setFirstEntryOverlay,
} from "./firstEntry";

const ready = { hasPlayer: true, showGamerTag: false, ceremonyOpen: false, commanderStatus: "none", deferred: false, firstEntryOverlayOpen: false, guideStatus: "none" };

describe("ceremonyMayAutoOpen", () => {
  it("opens for a player with no Commander once no first-entry overlay is showing", () => {
    expect(ceremonyMayAutoOpen(ready)).toBe(true);
  });
  it("waits while the intro or the faction picker is showing", () => {
    expect(ceremonyMayAutoOpen({ ...ready, firstEntryOverlayOpen: true })).toBe(false);
  });
  it("never interrupts a guide already under way, and waits until that is known", () => {
    expect(ceremonyMayAutoOpen({ ...ready, guideStatus: "active" })).toBe(false);
    expect(ceremonyMayAutoOpen({ ...ready, guideStatus: undefined })).toBe(false);
    expect(ceremonyMayAutoOpen({ ...ready, guideStatus: "paused" })).toBe(true);
  });
  it("keeps the earlier conditions", () => {
    expect(ceremonyMayAutoOpen({ ...ready, hasPlayer: false })).toBe(false);
    expect(ceremonyMayAutoOpen({ ...ready, showGamerTag: true })).toBe(false);
    expect(ceremonyMayAutoOpen({ ...ready, ceremonyOpen: true })).toBe(false);
    expect(ceremonyMayAutoOpen({ ...ready, commanderStatus: "named" })).toBe(false);
    expect(ceremonyMayAutoOpen({ ...ready, commanderStatus: undefined })).toBe(false);
    expect(ceremonyMayAutoOpen({ ...ready, deferred: true })).toBe(false);
  });
});

describe("first-entry overlay registry", () => {
  let events = 0;
  const count = () => { events++; };
  beforeEach(() => {
    resetFirstEntryForTests();
    events = 0;
    (globalThis as { window?: EventTarget }).window = new EventTarget();
    window.addEventListener(FIRST_ENTRY_EVENT, count);
  });
  afterEach(() => {
    delete (globalThis as { window?: EventTarget }).window;
  });

  it("is open while any overlay is visible and clear when all are gone", () => {
    setFirstEntryOverlay("intro", true);
    setFirstEntryOverlay("faction", true);
    setFirstEntryOverlay("intro", false);
    expect(firstEntryOverlayOpen()).toBe(true);
    setFirstEntryOverlay("faction", false);
    expect(firstEntryOverlayOpen()).toBe(false);
  });

  it("notifies only when an overlay's visibility changes", () => {
    setFirstEntryOverlay("faction", true);
    setFirstEntryOverlay("faction", true);
    setFirstEntryOverlay("faction", false);
    setFirstEntryOverlay("faction", false);
    expect(events).toBe(2);
  });
});

describe("first-entry wiring", () => {
  const src = (rel: string) => readFileSync(path.resolve(__dirname, "..", rel), "utf8");

  it("the intro cinematic and the faction picker register their visibility", () => {
    expect(src("components/game/IntroCinematic.tsx")).toMatch(/setFirstEntryOverlay\("intro", visible\)/);
    expect(src("components/game/FactionSelectGate.tsx")).toMatch(/setFirstEntryOverlay\("faction", visible\)/);
  });

  it("GameLayout opens the ceremony only through ceremonyMayAutoOpen and re-checks when the timer fires", () => {
    const layout = src("components/game/GameLayout.tsx");
    expect(layout).toMatch(/ceremonyMayAutoOpen\(/);
    expect(layout).toMatch(/FIRST_ENTRY_EVENT/);
    expect(layout).toMatch(/firstEntryOverlayOpen: firstEntryOverlayOpen\(\),/);
    expect(layout).toMatch(/setTimeout\(\(\) => \{ if \(!firstEntryOverlayOpen\(\)\) setCeremonyOpen\(true\); \}/);
  });
});
