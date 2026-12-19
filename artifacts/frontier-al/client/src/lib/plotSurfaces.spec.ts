import { describe, expect, it } from "vitest";
import { canWeaponStrike, showsPlotSurface } from "./plotSurfaces";

describe("showsPlotSurface", () => {
  it("keeps the desktop plot card up whichever right-menu tab is open", () => {
    expect(showsPlotSurface("armory", false)).toBe(true);
    expect(showsPlotSurface("leaderboard", false)).toBe(true);
    expect(showsPlotSurface("map", false)).toBe(true);
  });

  it("limits it to the map tab on mobile, where other tabs cover the screen", () => {
    expect(showsPlotSurface("map", true)).toBe(true);
    expect(showsPlotSurface("armory", true)).toBe(false);
  });
});

describe("canWeaponStrike", () => {
  it("offers a strike on a plot somebody else owns", () => {
    expect(canWeaponStrike("enemy", "me")).toBe(true);
  });

  it("offers none on your own or an unclaimed plot, or with no player", () => {
    expect(canWeaponStrike("me", "me")).toBe(false);
    expect(canWeaponStrike(null, "me")).toBe(false);
    expect(canWeaponStrike("enemy", null)).toBe(false);
  });
});
