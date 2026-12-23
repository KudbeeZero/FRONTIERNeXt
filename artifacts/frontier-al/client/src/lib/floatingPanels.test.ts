import { describe, it, expect } from "vitest";
import {
  MIN_H, MIN_W, detach, dock, focus, isDetached, moveTo, parseFloating, resizeTo, serializeFloating, toggleMinimized, type Viewport,
} from "./floatingPanels";

const VP: Viewport = { width: 1440, height: 900, top: 64 };

describe("floating panels", () => {
  it("detaching opens one window per panel; detaching again only brings it to the front", () => {
    let s = detach([], "battles", VP);
    s = detach(s, "inventory", VP);
    s = detach(s, "battles", VP);
    expect(s.map((w) => w.id).sort()).toEqual(["battles", "inventory"]);
    expect(isDetached(s, "battles")).toBe(true);
    const top = [...s].sort((a, b) => b.z - a.z)[0];
    expect(top.id).toBe("battles");
  });

  it("new windows cascade instead of stacking exactly on top of each other", () => {
    const s = detach(detach([], "battles", VP), "inventory", VP);
    expect(s[0].x).not.toBe(s[1].x);
    expect(s[0].y).not.toBe(s[1].y);
  });

  it("windows stay on screen and below the top bar when moved or resized", () => {
    let s = detach([], "battles", VP);
    s = moveTo(s, "battles", -500, -500, VP);
    expect(s[0].x).toBeGreaterThanOrEqual(0);
    expect(s[0].y).toBeGreaterThanOrEqual(VP.top);
    s = moveTo(s, "battles", 99999, 99999, VP);
    expect(s[0].x + 48).toBeLessThanOrEqual(VP.width);
    expect(s[0].y + 32).toBeLessThanOrEqual(VP.height);
    s = resizeTo(s, "battles", 10, 10, VP);
    expect(s[0].w).toBe(MIN_W);
    expect(s[0].h).toBe(MIN_H);
  });

  it("docking removes the window; focus raises it; minimize toggles", () => {
    let s = detach(detach([], "battles", VP), "inventory", VP);
    s = focus(s, "inventory");
    expect(Math.max(...s.map((w) => w.z))).toBe(s.find((w) => w.id === "inventory")!.z);
    s = toggleMinimized(s, "inventory");
    expect(s.find((w) => w.id === "inventory")!.minimized).toBe(true);
    s = dock(s, "battles");
    expect(isDetached(s, "battles")).toBe(false);
  });

  it("the layout is remembered and a bad or foreign stored value restores the default (none detached)", () => {
    const s = detach([], "battles", VP);
    const back = parseFloating(serializeFloating(s), ["battles", "inventory"], VP);
    expect(back).toEqual(s);
    expect(parseFloating("not json", ["battles"], VP)).toEqual([]);
    expect(parseFloating(JSON.stringify({ v: 999, windows: s }), ["battles"], VP)).toEqual([]);
    // A panel that no longer exists is dropped.
    expect(parseFloating(serializeFloating(s), ["inventory"], VP)).toEqual([]);
  });

  it("a window remembered on a larger screen is pulled back on screen", () => {
    const big = moveTo(detach([], "battles", { width: 2560, height: 1440, top: 64 }), "battles", 2200, 1200, { width: 2560, height: 1440, top: 64 });
    const back = parseFloating(serializeFloating(big), ["battles"], VP);
    expect(back[0].x + 48).toBeLessThanOrEqual(VP.width);
    expect(back[0].y + 32).toBeLessThanOrEqual(VP.height);
  });
});
