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

/** Seconds into a flight, read from the clock. A slow frame rate does not stretch the flight. */
export function flightElapsedSeconds(offset: number, startedAtMs: number, nowMs: number): number {
  return offset + Math.max(0, nowMs - startedAtMs) / 1000;
}

/**
 * Flight progress for one frame. The clock starts at the first rendered frame (startedAtMs null), so a
 * stall between the request and that frame does not eat into the flight.
 */
export function flightProgress(offset: number, startedAtMs: number | null, nowMs: number): { startedAtMs: number; t: number } {
  const start = startedAtMs ?? nowMs;
  return { startedAtMs: start, t: Math.min(1, flightElapsedSeconds(offset, start, nowMs) / FLIGHT_SECONDS) };
}

/** Where a flight starts. Under reduced motion it begins already finished, so the view jumps with no sweep. */
export function flightStartElapsed(reduced: boolean): number {
  return reduced ? FLIGHT_SECONDS : 0;
}

/** 0 = look at the planet's centre, 1 = look at the selected plot's ground. */
export function tiltWeight(camera: THREE.Vector3, focus: THREE.Vector3): number {
  return (1 - ramp(1.35, 2.1, camera.length() / GLOBE_RADIUS)) * (1 - ramp(0.25, 0.6, camera.angleTo(focus)));
}
