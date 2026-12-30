/**
 * How the camera moves between orbit and a territory. The orbit controls always
 * circle the planet's centre; near a selected plot the view tilts to look at it,
 * so buildings are seen from the side rather than straight down.
 */
import * as THREE from "three";
import { GLOBE_RADIUS } from "./globeConstants";
import { latLngToVec3 } from "./globeUtils";
import type { CameraLevel } from "./cameraLevel";
import { ramp } from "./lod";

/** Close enough to stand over one settlement, far enough to stay out of its tallest building. */
export const MIN_DISTANCE = GLOBE_RADIUS * 1.07;
export const MAX_DISTANCE = GLOBE_RADIUS * 6;
/** Where a flight to a territory ends. */
export const TERRITORY_DISTANCE = GLOBE_RADIUS * 1.3;
export const FLIGHT_SECONDS = 1.8;

/** How far south of what it looks at the camera stands, in degrees. Less when lower, so the view stays about 45 degrees down. */
export const leanAt = (distance: number): number => 4.2 + 4.8 * ramp(1.08, 1.3, distance / GLOBE_RADIUS);

/** The camera position for looking at a plot; never pulls back a camera that is already closer. */
export function territoryView(lat: number, lng: number, currentDistance: number): THREE.Vector3 {
  const distance = Math.max(MIN_DISTANCE, Math.min(currentDistance, TERRITORY_DISTANCE));
  return latLngToVec3(Math.max(-89, lat - leanAt(distance)), lng, distance);
}

/** Where each camera level puts the camera. With no place given, it keeps looking the same way. */
export function levelView(level: CameraLevel, at: { lat: number; lng: number } | null, current: THREE.Vector3): THREE.Vector3 {
  const distance = GLOBE_RADIUS * (level === "planet" ? 3.2 : level === "region" ? 1.42 : 1.078);
  if (!at) return current.clone().setLength(distance);
  return latLngToVec3(Math.max(-89, at.lat - (level === "planet" ? 0 : leanAt(distance))), at.lng, distance);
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

const POLE = new THREE.Vector3(0, 1, 0);

/**
 * Where a low camera looks, and which way is up on the screen. Null from orbit, where it looks at the centre.
 *
 * Up is the camera's own north, never the planet's axis: seen from a tilt in the south the axis points out of the
 * bottom of the screen, which hung settlements upside down. The view always leans north, so buildings stand upright
 * wherever the player drags to; it is held on the selected plot while that plot lies ahead.
 */
export function closeView(camera: THREE.Vector3, focus: THREE.Vector3): { aim: THREE.Vector3; up: THREE.Vector3 } | null {
  const tilt = 1 - ramp(1.35, 2.1, camera.length() / GLOBE_RADIUS);
  if (tilt <= 0) return null;
  const below = camera.clone().normalize();
  const north = POLE.clone().addScaledVector(below, -below.y);
  if (north.lengthSq() < 1e-6) north.set(0, 0, below.y > 0 ? -1 : 1);
  north.normalize();
  const lean = THREE.MathUtils.degToRad(leanAt(camera.length()));
  const aim = below.clone().multiplyScalar(Math.cos(lean)).addScaledVector(north, Math.sin(lean)).multiplyScalar(GLOBE_RADIUS);
  const target = focus.clone().normalize();
  const hold = ramp(0.01, 0.06, target.dot(north)) * (1 - ramp(0.25, 0.6, below.angleTo(target)));
  return { aim: aim.lerp(target.multiplyScalar(GLOBE_RADIUS), hold).multiplyScalar(tilt), up: north };
}
