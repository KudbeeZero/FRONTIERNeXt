/**
 * How the camera moves between orbit and a territory. The orbit controls always
 * circle the planet's centre; near a selected plot the view tilts to look at it,
 * so buildings are seen from the side rather than straight down.
 */
import * as THREE from "three";
import { GLOBE_RADIUS } from "./globeConstants";
import { latLngToVec3 } from "./globeUtils";
import { ramp } from "./lod";

export const MIN_DISTANCE = GLOBE_RADIUS * 1.2;
export const MAX_DISTANCE = GLOBE_RADIUS * 6;
/** Where a flight to a territory ends. */
export const TERRITORY_DISTANCE = GLOBE_RADIUS * 1.3;
export const FLIGHT_SECONDS = 1.8;

/** The camera stands this far south of the plot, which gives the tilt. */
const LEAN = THREE.MathUtils.degToRad(9);

/** The camera position for looking at a plot; never pulls back a camera that is already closer. */
export function territoryView(lat: number, lng: number, currentDistance: number): THREE.Vector3 {
  const south = THREE.MathUtils.radToDeg(LEAN);
  return latLngToVec3(Math.max(-89, lat - south), lng, Math.max(MIN_DISTANCE, Math.min(currentDistance, TERRITORY_DISTANCE)));
}

/** Position `t` (0..1) of the way along an arc from one view to another, pulling out on long hops. */
export function flightPosition(from: THREE.Vector3, to: THREE.Vector3, t: number): THREE.Vector3 {
  const eased = ramp(0, 1, t);
  const start = from.clone().normalize();
  const turn = new THREE.Quaternion().setFromUnitVectors(start, to.clone().normalize());
  const direction = start.applyQuaternion(new THREE.Quaternion().slerp(turn, eased));
  const pullOut = Math.sin(Math.PI * eased) * Math.min(1, from.angleTo(to) / Math.PI) * GLOBE_RADIUS;
  return direction.multiplyScalar(THREE.MathUtils.lerp(from.length(), to.length(), eased) + pullOut);
}

/**
 * The most flight time one rendered frame may add. A stall or a hidden tab moves the camera at most this
 * far in one frame (about half of a territory flight) instead of finishing it. A lower cap would make
 * flights slower again below 1 / MAX_FRAME_ADVANCE_S frames per second.
 */
export const MAX_FRAME_ADVANCE_S = 1;

export interface FlightClock {
  /** Seconds of flight completed. */
  elapsed: number;
  /** Clock reading at the previous frame; null until the first rendered frame. */
  lastMs: number | null;
}

/**
 * Advance a flight by one rendered frame, using the clock rather than the frame count: a flight takes
 * FLIGHT_SECONDS at 60 fps or at 1 fps. The clock starts at the first rendered frame, and one frame
 * adds at most MAX_FRAME_ADVANCE_S.
 */
export function advanceFlight(clock: FlightClock, nowMs: number): { clock: FlightClock; t: number } {
  const dt = clock.lastMs === null ? 0 : Math.min(MAX_FRAME_ADVANCE_S, Math.max(0, (nowMs - clock.lastMs) / 1000));
  const elapsed = clock.elapsed + dt;
  return { clock: { elapsed, lastMs: Math.max(nowMs, clock.lastMs ?? nowMs) }, t: Math.min(1, elapsed / FLIGHT_SECONDS) };
}

/** Views at least this far from the planet's centre count as orbital, so Return can go back to them. */
export const RETURN_MIN_DISTANCE = GLOBE_RADIUS * 2;

/** An interrupted Return counts as the start of a new flight only within this time (the same click). */
export const INTERRUPT_GRACE_MS = 1000;

/**
 * The view Return goes back to when a territory flight starts. One decision, in order:
 * 1. a view already remembered stays (hops between territories keep the first one);
 * 2. a Return flight under way, or interrupted by this same click, gives its destination;
 * 3. otherwise the current view, but only if it is orbital: a close-up is never remembered.
 */
export function viewForReturn<T extends { clone(): T; length(): number }>(o: {
  saved: T | null;
  current: T;
  returningTo: T | null;
  interrupted: { to: T; atMs: number } | null;
  nowMs: number;
}): T | null {
  if (o.saved) return o.saved;
  const fresh = o.interrupted && o.nowMs - o.interrupted.atMs <= INTERRUPT_GRACE_MS ? o.interrupted.to : null;
  const fromReturn = o.returningTo ?? fresh;
  if (fromReturn) return fromReturn.clone();
  return o.current.length() >= RETURN_MIN_DISTANCE ? o.current.clone() : null;
}

/** Where a flight starts. Under reduced motion it begins already finished, so the view jumps with no sweep. */
export function flightStartElapsed(reduced: boolean): number {
  return reduced ? FLIGHT_SECONDS : 0;
}

/** 0 = look at the planet's centre, 1 = look at the selected plot's ground. */
export function tiltWeight(camera: THREE.Vector3, focus: THREE.Vector3): number {
  return (1 - ramp(1.35, 2.1, camera.length() / GLOBE_RADIUS)) * (1 - ramp(0.25, 0.6, camera.angleTo(focus)));
}
