/**
 * useGlobeCamera — CameraController hook.
 * Handles the flight to a territory, the tilted close view and idle auto-rotate.
 * Returns a render-null R3F component to mount inside the Canvas.
 */

import * as THREE from "three";
import { useRef, useEffect, useLayoutEffect } from "react";
import { useThree, useFrame } from "@react-three/fiber";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import { GLOBE_RADIUS, STREAM_DWELL_MS, FLY_DISTANCE, FLY_SPEED, FLY_DONE_SQ } from "@/lib/globe/globeConstants";
import { latLngToVec3 } from "@/lib/globe/globeUtils";
import { advanceFlight, flightPosition, flightStartElapsed, territoryView, tiltWeight, viewForReturn, type FlightClock } from "@/lib/globe/flight";
import { usePrefersReducedMotion } from "@/hooks/usePrefersReducedMotion";
import { rotateSpeedAt } from "@/lib/globe/lod";

interface UseCameraControllerProps {
  targetLat: number | null;
  targetLng: number | null;
  controlsRef: React.RefObject<OrbitControlsImpl>;
  streamMode?: boolean;
  battleHotspots?: { lat: number; lng: number }[];
  /** Increment to force a re-fly even when lat/lng haven't changed. */
  flyRequestId?: number;
  /** Increment to fly back to the view remembered before the last territory flight. */
  returnRequestId?: number;
  /** Told whether there is a remembered view to return to. */
  onReturnAvailable?: (available: boolean) => void;
}

export function CameraController({ targetLat, targetLng, controlsRef, streamMode, battleHotspots, flyRequestId, returnRequestId, onReturnAvailable }: UseCameraControllerProps) {
  const { camera, gl } = useThree();
  const reduced = usePrefersReducedMotion();
  // Read inside the flight effect without making it a dependency: toggling reduced motion while a
  // territory is selected must not start a new flight. Only a new target or fly request does.
  const reducedRef = useRef(reduced);
  useLayoutEffect(() => { reducedRef.current = reduced; }, [reduced]);

  const flyTarget  = useRef<THREE.Vector3 | null>(null);
  const prevTarget = useRef<string>("");
  /** The flight to a selected territory, while it lasts. */
  const flight     = useRef<{ from: THREE.Vector3; to: THREE.Vector3; clock: FlightClock } | null>(null);
  /** The ground the close view looks at. */
  const focus      = useRef<THREE.Vector3 | null>(null);
  const aim        = useRef(new THREE.Vector3());
  /** Where Return goes: the view before the first territory flight. */
  const savedView  = useRef<THREE.Vector3 | null>(null);
  const lastReturn = useRef(returnRequestId);
  /** True while a Return flight is under way. */
  const returning  = useRef(false);
  /** Where an interrupted Return flight was going: the next selection remembers it. */
  const interruptedReturn = useRef<{ to: THREE.Vector3; atMs: number } | null>(null);
  const idleTimer  = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isIdle     = useRef(false);

  // Stream mode state
  const streamHotspotIdx = useRef(0);
  const streamDwellStart = useRef<number>(0);

  useEffect(() => {
    if (targetLat === null || targetLng === null) {
      flyTarget.current = null;
      focus.current = null;
      prevTarget.current = "";
      // Nothing selected: the remembered view no longer belongs to anything. A Return flight under way
      // still finishes, so the camera is never left mid-air.
      if (!returning.current) flight.current = null;
      savedView.current = null;
      interruptedReturn.current = null;
      onReturnAvailable?.(false);
      return;
    }
    const key = `${targetLat.toFixed(4)},${targetLng.toFixed(4)}`;
    if (key === prevTarget.current && flyRequestId === undefined) return;
    prevTarget.current = key;

    // A target picked during a Return flight remembers where that flight was going, not a mid-air point.
    savedView.current = viewForReturn({
      saved: savedView.current,
      current: camera.position,
      returningTo: returning.current && flight.current ? flight.current.to : null,
      interrupted: interruptedReturn.current,
      nowMs: performance.now(),
    });
    interruptedReturn.current = null;
    returning.current = false;
    onReturnAvailable?.(savedView.current !== null);
    focus.current = latLngToVec3(targetLat, targetLng, GLOBE_RADIUS);
    flight.current = {
      from: camera.position.clone(),
      to: territoryView(targetLat, targetLng, camera.position.length()),
      clock: { elapsed: flightStartElapsed(reducedRef.current), lastMs: null }, // starts at the first rendered frame
    };
    // onReturnAvailable is a notification only; a new callback must not start a flight.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetLat, targetLng, flyRequestId, camera]);

  // Return: fly back out to the remembered view. Declared after the target effect so it wins when both run.
  useEffect(() => {
    if (returnRequestId === undefined || returnRequestId === lastReturn.current) return;
    lastReturn.current = returnRequestId;
    const to = savedView.current;
    if (!to) { onReturnAvailable?.(false); return; }
    savedView.current = null;
    focus.current = null;
    prevTarget.current = "";
    flight.current = {
      from: camera.position.clone(),
      to: to.clone(),
      clock: { elapsed: flightStartElapsed(reducedRef.current), lastMs: null },
    };
    returning.current = true;
    onReturnAvailable?.(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [returnRequestId, camera]);

  // Taking hold of the planet ends a flight.
  useEffect(() => {
    const stop = () => {
      // A click on a plot during a Return flight lands here before the new selection does.
      if (returning.current && flight.current) interruptedReturn.current = { to: flight.current.to.clone(), atMs: performance.now() };
      flight.current = null;
      returning.current = false;
    };
    window.addEventListener("frontier:stop-flight", stop);
    const canvas = gl.domElement;
    canvas.addEventListener("pointerdown", stop);
    canvas.addEventListener("wheel", stop, { passive: true });
    return () => {
      canvas.removeEventListener("pointerdown", stop);
      canvas.removeEventListener("wheel", stop);
      window.removeEventListener("frontier:stop-flight", stop);
    };
  }, [gl]);

  useEffect(() => {
    const resetIdle = () => {
      if (idleTimer.current) clearTimeout(idleTimer.current);
      isIdle.current = false;
      if (controlsRef.current) controlsRef.current.autoRotate = false;
      idleTimer.current = setTimeout(() => {
        isIdle.current = true;
        if (controlsRef.current) controlsRef.current.autoRotate = true;
      }, 8000);
    };

    window.addEventListener("pointerdown", resetIdle);
    window.addEventListener("pointermove", resetIdle);
    window.addEventListener("wheel",       resetIdle);
    resetIdle();

    return () => {
      if (idleTimer.current) clearTimeout(idleTimer.current);
      window.removeEventListener("pointerdown", resetIdle);
      window.removeEventListener("pointermove", resetIdle);
      window.removeEventListener("wheel",       resetIdle);
    };
  }, [controlsRef]);

  useFrame(() => {
    const controls = controlsRef.current;
    if (controls) controls.rotateSpeed = rotateSpeedAt(camera.position.length());

    const current = flight.current;
    if (current) {
      // Timed by the clock: the flight takes FLIGHT_SECONDS however many frames it spans.
      const step = advanceFlight(current.clock, performance.now());
      current.clock = step.clock;
      const t = step.t;
      camera.position.copy(flightPosition(current.from, current.to, t));
      if (controls) { controls.autoRotate = false; controls.update(); }
      if (t === 1) { flight.current = null; returning.current = false; }
    }

    // Orbit controls always face the centre; near a selected plot, face the plot.
    // Only the view turns, the camera stays where the controls put it.
    if (focus.current && !streamMode) {
      const weight = tiltWeight(camera.position, focus.current);
      if (weight > 0) {
        if (controls) controls.autoRotate = false;
        camera.lookAt(aim.current.copy(focus.current).multiplyScalar(weight));
        camera.updateMatrixWorld();
      } else {
        camera.lookAt(0, 0, 0);
      }
    }

    // Stream mode: auto-pilot through battle hotspots
    if (streamMode && battleHotspots && battleHotspots.length > 0) {
      if (controlsRef.current) controlsRef.current.autoRotate = false;
      const now = Date.now();
      if (now - streamDwellStart.current > STREAM_DWELL_MS) {
        streamHotspotIdx.current = (streamHotspotIdx.current + 1) % battleHotspots.length;
        streamDwellStart.current = now;
        const h = battleHotspots[streamHotspotIdx.current];
        const surfaceVec = latLngToVec3(h.lat, h.lng, 1);
        flyTarget.current = surfaceVec.clone().multiplyScalar(FLY_DISTANCE);
      }
    }

    if (!flyTarget.current) return;
    if (controlsRef.current) controlsRef.current.autoRotate = false;

    const target = flyTarget.current;
    const distSq = camera.position.distanceToSquared(target);

    if (distSq < FLY_DONE_SQ) {
      camera.position.copy(target);
      flyTarget.current = null;
      return;
    }

    camera.position.lerp(target, FLY_SPEED);
    camera.lookAt(0, 0, 0);
    if (controlsRef.current) controlsRef.current.update();
  });

  return null;
}
