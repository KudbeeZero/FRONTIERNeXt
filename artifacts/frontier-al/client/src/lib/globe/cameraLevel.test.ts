import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { GLOBE_RADIUS as R } from "./globeConstants";
import { latLngToVec3 } from "./globeUtils";
import { clearShift, levelAt } from "./cameraLevel";
import { MIN_DISTANCE, closeView, levelView } from "./flight";
import { raisedLevels } from "./settlementLife";

describe("camera levels", () => {
  const orbit = new THREE.Vector3(0, 0, R * 3.8);
  it("each level lands at a distance that reads back as the same level", () => {
    for (const level of ["planet", "region", "settlement"] as const) {
      expect(levelAt(levelView(level, { lat: 20, lng: 40 }, orbit).length())).toBe(level);
    }
  });
  it("Region pulls back out of a settlement", () => {
    const close = levelView("settlement", { lat: 20, lng: 40 }, orbit);
    expect(levelView("region", { lat: 20, lng: 40 }, close).length()).toBeGreaterThan(close.length());
  });
  it("the settlement view is allowed by the zoom limit, stays above the ground, and looks at the buildings from the side", () => {
    const view = levelView("settlement", { lat: 20, lng: 40 }, orbit);
    const plot = latLngToVec3(20, 40, R);
    expect(view.length()).toBeGreaterThanOrEqual(MIN_DISTANCE);
    expect(MIN_DISTANCE).toBeGreaterThan(R * 1.03);
    expect(closeView(view, plot)!.aim.distanceTo(plot)).toBeLessThan(R * 0.005);
    const fromAbove = THREE.MathUtils.radToDeg(view.clone().sub(plot).angleTo(plot));
    expect(fromAbove).toBeGreaterThan(30);
    expect(fromAbove).toBeLessThan(60);
  });
  it("Planet keeps the direction when no place is given", () => {
    const view = levelView("planet", null, latLngToVec3(10, 10, R * 1.3));
    expect(view.angleTo(latLngToVec3(10, 10, 1))).toBeLessThan(1e-3);
  });
});

describe("finished buildings", () => {
  it("reports only levels that went up in a settlement already known", () => {
    const before = new Map([["a", { headquarters: 1 }]]);
    const now = new Map([["a", { headquarters: 1, mine: 1 }], ["b", { headquarters: 3 }]]);
    expect(raisedLevels(before, now)).toEqual([{ parcelId: "a", building: "mine", level: 1 }]);
    expect(raisedLevels(now, now)).toEqual([]);
  });
});

describe("keeping the settlement in the clear part of the screen", () => {
  it("moves it to the middle of the gap between the windows", () => {
    expect(clearShift(1366, 432, 0)).toBe(216);
    expect(clearShift(1366, 432, 380)).toBe(26);
    expect(clearShift(1366, 0, 0)).toBe(0);
  });
  it("does nothing when there is no gap", () => expect(clearShift(1024, 432, 700)).toBe(0));
});
