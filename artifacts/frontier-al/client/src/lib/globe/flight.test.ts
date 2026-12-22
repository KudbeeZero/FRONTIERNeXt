import { describe, it, expect } from "vitest";
import * as THREE from "three";
import { flightStartElapsed, flightPosition, FLIGHT_SECONDS } from "./flight";

describe("flight start under reduced motion", () => {
  it("starts a territory flight already finished when the player prefers reduced motion", () => {
    expect(flightStartElapsed(true)).toBe(FLIGHT_SECONDS);
  });

  it("starts an ordinary flight from the beginning", () => {
    expect(flightStartElapsed(false)).toBe(0);
  });

  it("lands exactly on the destination when the flight is complete", () => {
    const from = new THREE.Vector3(0, 0, 300);
    const to = new THREE.Vector3(100, 0, 250);
    const end = flightPosition(from, to, 1);
    expect(end.distanceTo(to)).toBeLessThan(1e-6);
  });
});
