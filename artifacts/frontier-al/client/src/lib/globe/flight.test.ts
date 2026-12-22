import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { FLIGHT_SECONDS, flightElapsedSeconds, flightStartElapsed } from "./flight";
import { GLOBE_RADIUS } from "./globeConstants";
import { latLngToVec3 } from "./globeUtils";
import { MIN_DISTANCE, TERRITORY_DISTANCE, flightPosition, territoryView, tiltWeight } from "./flight";

describe("territory flight", () => {
  const orbit = latLngToVec3(0, 0, GLOBE_RADIUS * 3.8);

  it("starts where the camera is and ends at the territory view", () => {
    const to = territoryView(30, 120, orbit.length());
    expect(flightPosition(orbit, to, 0).distanceTo(orbit)).toBeLessThan(1e-6);
    expect(flightPosition(orbit, to, 1).distanceTo(to)).toBeLessThan(1e-6);
    expect(to.length()).toBeCloseTo(TERRITORY_DISTANCE);
  });

  it("never dips below the closest allowed height on the way", () => {
    const to = territoryView(-40, 170, orbit.length());
    for (let t = 0; t <= 1; t += 0.05) expect(flightPosition(orbit, to, t).length()).toBeGreaterThanOrEqual(MIN_DISTANCE);
  });

  it("keeps a camera that is already closer at its height", () => {
    expect(territoryView(10, 10, MIN_DISTANCE).length()).toBeCloseTo(MIN_DISTANCE);
  });

  it("tilts toward the plot only when near it", () => {
    const focus = latLngToVec3(20, 40, GLOBE_RADIUS);
    expect(tiltWeight(territoryView(20, 40, orbit.length()), focus)).toBeGreaterThan(0.95);
    expect(tiltWeight(latLngToVec3(20, 40, GLOBE_RADIUS * 3), focus)).toBe(0);
    expect(tiltWeight(latLngToVec3(20, 140, TERRITORY_DISTANCE), focus)).toBe(0);
  });
});

describe("flight start under reduced motion", () => {
  it("starts a territory flight already finished when the player prefers reduced motion", () => {
    expect(flightStartElapsed(true)).toBe(FLIGHT_SECONDS);
  });

  it("starts an ordinary flight from the beginning", () => {
    expect(flightStartElapsed(false)).toBe(0);
  });

});

describe("flight landing", () => {
  it("lands exactly on the destination when the flight is complete", () => {
    const from = new THREE.Vector3(0, 0, 300);
    const to = new THREE.Vector3(100, 0, 250);
    const end = flightPosition(from, to, 1);
    expect(end.distanceTo(to)).toBeLessThan(1e-6);
  });
});

describe("flight timing from the clock", () => {
  it("advances with elapsed time, not with frames", () => {
    expect(flightElapsedSeconds(0, 1000, 1900)).toBeCloseTo(0.9, 6);
  });

  it("is not held back by a slow frame rate: one long frame can complete the flight", () => {
    // A single frame 2 s after the start, at 1 fps, must already be past the end.
    expect(flightElapsedSeconds(0, 1000, 3000) / FLIGHT_SECONDS).toBeGreaterThanOrEqual(1);
  });

  it("starts at the offset for a reduced-motion flight, and never goes negative", () => {
    expect(flightElapsedSeconds(FLIGHT_SECONDS, 1000, 1000)).toBeCloseTo(FLIGHT_SECONDS, 6);
    expect(flightElapsedSeconds(0, 5000, 1000)).toBe(0);
  });
});
