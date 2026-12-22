import { describe, expect, it } from "vitest";
import * as THREE from "three";
import {
  FLIGHT_SECONDS, MAX_FRAME_ADVANCE_S, MIN_DISTANCE, TERRITORY_DISTANCE,
  advanceFlight, flightPosition, flightStartElapsed, territoryView, tiltWeight, viewToRemember, RETURN_MIN_DISTANCE,
} from "./flight";
import { GLOBE_RADIUS } from "./globeConstants";
import { latLngToVec3 } from "./globeUtils";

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

describe("flight clock", () => {
  const start = () => ({ elapsed: flightStartElapsed(false), lastMs: null as number | null });

  it("starts at the first rendered frame, so a stall before it does not shorten the flight", () => {
    const first = advanceFlight(start(), 50_000);
    expect(first.t).toBe(0);
    expect(first.clock.lastMs).toBe(50_000);
  });

  it("advances with elapsed time, not with frames: 60 fps and 1.33 fps both take about FLIGHT_SECONDS", () => {
    const run = (stepMs: number) => {
      let clock = start();
      let now = 1_000;
      let frames = 0;
      for (;;) {
        const step = advanceFlight(clock, now);
        clock = step.clock;
        frames++;
        if (step.t >= 1) return { seconds: (now - 1_000) / 1000, frames };
        now += stepMs;
      }
    };
    const fast = run(1000 / 60);
    const slow = run(750);
    expect(fast.seconds).toBeGreaterThan(FLIGHT_SECONDS - 1e-6); // float rounding, not a real shortfall
    expect(fast.seconds).toBeLessThan(FLIGHT_SECONDS + 0.05);
    expect(slow.seconds).toBeGreaterThan(FLIGHT_SECONDS - 1e-6);
    expect(slow.seconds).toBeLessThan(FLIGHT_SECONDS + 0.75 + 0.01);
    expect(slow.frames).toBeLessThan(fast.frames / 10);
  });

  it("does not teleport after a stall or a hidden tab: one frame advances at most MAX_FRAME_ADVANCE_S", () => {
    const first = advanceFlight(start(), 1_000);
    const afterStall = advanceFlight(first.clock, 1_000 + 30_000); // 30 s with no frame
    expect(afterStall.t).toBeCloseTo(MAX_FRAME_ADVANCE_S / FLIGHT_SECONDS, 6);
    expect(afterStall.t).toBeLessThan(1);
  });

  it("never runs backwards if the clock reads earlier than the last frame", () => {
    const first = advanceFlight(start(), 5_000);
    const back = advanceFlight(first.clock, 4_000);
    expect(back.clock.elapsed).toBe(first.clock.elapsed);
  });

  it("arrives on the first frame under reduced motion", () => {
    expect(advanceFlight({ elapsed: flightStartElapsed(true), lastMs: null }, 7_000).t).toBe(1);
  });
});

describe("the view Return goes back to", () => {
  const orbitView = new THREE.Vector3(0, 0, 8);
  const closeView = new THREE.Vector3(0, 1, 3);

  it("remembers the orbital view when a flight starts from orbit", () => {
    const saved = viewToRemember(null, false, orbitView);
    expect(saved?.toArray()).toEqual([0, 0, 8]);
    expect(saved).not.toBe(orbitView); // a copy: later camera moves must not change it
  });

  it("keeps the first view across hops from territory to territory", () => {
    const first = viewToRemember(null, false, orbitView);
    expect(viewToRemember(first, true, closeView)).toBe(first);
  });

  it("does not remember a close-up view, so Return always goes back out to orbit", () => {
    const closeUnfocused = new THREE.Vector3(0, 0, RETURN_MIN_DISTANCE * 0.9);
    expect(viewToRemember(null, false, closeUnfocused)).toBeNull();
    expect(viewToRemember(null, false, new THREE.Vector3(0, 0, RETURN_MIN_DISTANCE))?.length()).toBeCloseTo(RETURN_MIN_DISTANCE, 6);
  });

  it("has nothing to return to when a flight starts while already focused and nothing was saved", () => {
    expect(viewToRemember(null, true, closeView)).toBeNull();
  });
});
