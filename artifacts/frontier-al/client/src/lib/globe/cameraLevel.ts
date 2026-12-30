/** The three heights the planet is seen from, and a way for any part of the screen to ask for one. */
import { useSyncExternalStore } from "react";
import { GLOBE_RADIUS } from "./globeConstants";

export type CameraLevel = "planet" | "region" | "settlement";
export const CAMERA_LEVELS: readonly { id: CameraLevel; label: string; help: string }[] = [
  { id: "planet", label: "Planet", help: "The whole world: factions and who holds what." },
  { id: "region", label: "Region", help: "Your territory and the plots around it." },
  { id: "settlement", label: "Settlement", help: "Your buildings, what is going up and what is being produced." },
];

export const levelAt = (distance: number): CameraLevel =>
  distance < GLOBE_RADIUS * 1.2 ? "settlement" : distance < GLOBE_RADIUS * 2.1 ? "region" : "planet";

export interface CameraRequest { level: CameraLevel; at: { lat: number; lng: number } | null }
export const CAMERA_EVENT = "frontier:camera-level";

/** Fly there. `at` null keeps looking at the same place. */
export function requestCamera(level: CameraLevel, at: CameraRequest["at"] = null): void {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent<CameraRequest>(CAMERA_EVENT, { detail: { level, at } }));
}

/**
 * While a place such as the Command Headquarters is open, the camera steps back to the whole planet.
 * Leaving it puts the view back exactly, unless the player went to look at something else meanwhile.
 */
export const CAMERA_HOLD_EVENT = "frontier:camera-hold";
export type CameraHold = "hold" | "restore" | "drop";
export function holdCamera(action: CameraHold): void {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent<CameraHold>(CAMERA_HOLD_EVENT, { detail: action }));
}

/** Someone else moves the camera for now: the usual one leaves it alone. */
let taken = false;
export const takeCamera = (on: boolean): void => { taken = on; };
export const cameraTaken = (): boolean => taken;

// What the camera shows now, published by the camera itself, so the buttons are right after a manual zoom too.
let current: CameraLevel = "planet";
const listeners = new Set<() => void>();
export function publishLevel(level: CameraLevel): void {
  if (level === current) return;
  current = level;
  listeners.forEach((l) => l());
}
export function useCameraLevel(): CameraLevel {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => current, () => current);
}

/** How far, in pixels, to move the close view so a settlement lands in the clear part of the screen. */
let shift = { x: 0, y: 0 };
export function setViewShift(x: number, y: number): void { shift = { x, y }; }
export const viewShift = (): { x: number; y: number } => shift;

/** The middle of what is left between the windows, as an offset from the middle of the screen. */
export const clearShift = (width: number, left: number, right: number): number => (left + right < width ? (left - right) / 2 : 0);
