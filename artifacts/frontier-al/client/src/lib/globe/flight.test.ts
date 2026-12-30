import { describe, expect, it } from "vitest";
import * as THREE from "three";
import {
  FLIGHT_SECONDS, MAX_FRAME_ADVANCE_S, MIN_DISTANCE, TERRITORY_DISTANCE,
  advanceFlight, flightPosition, flightStartElapsed, closeView, territoryView, viewForReturn, RETURN_MIN_DISTANCE, INTERRUPT_GRACE_MS,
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
    expect(closeView(territoryView(20, 40, orbit.length()), focus)!.aim.distanceTo(focus)).toBeLessThan(GLOBE_RADIUS * 0.01);
    expect(closeView(latLngToVec3(20, 40, GLOBE_RADIUS * 3), focus)).toBeNull();
    // Dragged far away, it looks at the ground there and not back across the planet.
    const away = latLngToVec3(20, 140, TERRITORY_DISTANCE);
    expect(closeView(away, focus)!.aim.angleTo(away)).toBeLessThan(0.2);
  });

  it("buildings stand upright on the screen in both hemispheres, at every close height, and when dragged past", () => {
    for (const lat of [-75, -47, -10, 0, 30, 70]) {
      for (const d of [MIN_DISTANCE, GLOBE_RADIUS * 1.078, TERRITORY_DISTANCE]) {
        for (const drag of [0, 3, 8]) { // degrees north of the usual standing point
          const from = territoryView(lat, 40, d);
          const eye = from.clone().applyAxisAngle(from.clone().cross(new THREE.Vector3(0, 1, 0)).normalize(), THREE.MathUtils.degToRad(drag));
          const view = closeView(eye, latLngToVec3(lat, 40, GLOBE_RADIUS))!;
          const camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.01, 100);
          camera.position.copy(eye); camera.up.copy(view.up); camera.lookAt(view.aim); camera.updateMatrixWorld();
          const base = view.aim.clone().project(camera), top = view.aim.clone().multiplyScalar(1.02).project(camera);
          expect(top.y - base.y, `${lat} ${drag}`).toBeGreaterThan(0);
        }
      }
    }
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
  const orbit = new THREE.Vector3(0, 0, 8);
  const close = new THREE.Vector3(0, 1, 3);
  const base = { saved: null as THREE.Vector3 | null, returningTo: null as THREE.Vector3 | null, interrupted: null as { to: THREE.Vector3; atMs: number } | null, nowMs: 10_000 };

  it("remembers an orbital view when a flight starts there", () => {
    const v = viewForReturn({ ...base, current: orbit });
    expect(v?.toArray()).toEqual([0, 0, 8]);
    expect(v).not.toBe(orbit); // a copy: later camera moves must not change it
  });

  it("never remembers a close-up, whatever was selected before", () => {
    expect(viewForReturn({ ...base, current: close })).toBeNull();
    expect(viewForReturn({ ...base, current: new THREE.Vector3(0, 0, RETURN_MIN_DISTANCE * 0.9) })).toBeNull();
  });

  it("keeps the first view across hops between territories", () => {
    const saved = orbit.clone();
    expect(viewForReturn({ ...base, saved, current: close })).toBe(saved);
  });

  it("uses a Return flight's destination when a new target starts during it", () => {
    expect(viewForReturn({ ...base, current: close, returningTo: orbit })?.toArray()).toEqual([0, 0, 8]);
  });

  it("uses an interrupted Return's destination only within the same click", () => {
    const interrupted = { to: orbit, atMs: 10_000 - INTERRUPT_GRACE_MS / 2 };
    expect(viewForReturn({ ...base, current: close, interrupted })?.toArray()).toEqual([0, 0, 8]);
    const stale = { to: orbit, atMs: 10_000 - INTERRUPT_GRACE_MS * 5 };
    expect(viewForReturn({ ...base, current: close, interrupted: stale })).toBeNull();
  });
});
