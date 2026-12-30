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
import { advanceFlight, flightPosition, closeView, flightStartElapsed, levelView, territoryView, viewForReturn, type FlightClock } from "@/lib/globe/flight";
import { CAMERA_EVENT, CAMERA_HOLD_EVENT, cameraTaken, type CameraHold, levelAt, publishLevel, viewShift, type CameraRequest } from "@/lib/globe/cameraLevel";
import { usePrefersReducedMotion } from "@/hooks/usePrefersReducedMotion";
import { ramp, rotateSpeedAt } from "@/lib/globe/lod";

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
  const { camera, gl, size } = useThree();
  const shifted = useRef({ x: 0, y: 0, w: 0, h: 0 });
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
  /** Where Return goes: the view before the first territory flight. */
  const savedView  = useRef<THREE.Vector3 | null>(null);
  const lastReturn = useRef(returnRequestId);
  /** True while a Return flight is under way. */
  const returning  = useRef(false);
  /** Where an interrupted Return flight was going: the next selection remembers it. */
  const interruptedReturn = useRef<{ to: THREE.Vector3; atMs: number } | null>(null);
  /** The view set aside while a place such as the Headquarters is open. */
  const held = useRef<{ at: THREE.Vector3; focus: THREE.Vector3 | null; saved: THREE.Vector3 | null } | null>(null);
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
    held.current = null; // the player is going somewhere new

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

  // A camera level asked for by a button, the Base window or the guide.
  useEffect(() => {
    const go = (event: Event) => {
      const { level, at } = (event as CustomEvent<CameraRequest>).detail;
      held.current = null;
      if (level === "planet") {
        focus.current = null;
        savedView.current = null;
      } else {
        savedView.current = viewForReturn({ saved: savedView.current, current: camera.position, returningTo: null, interrupted: null, nowMs: performance.now() });
        if (at) focus.current = latLngToVec3(at.lat, at.lng, GLOBE_RADIUS);
      }
      returning.current = false;
      interruptedReturn.current = null;
      onReturnAvailable?.(savedView.current !== null);
      flight.current = {
        from: camera.position.clone(),
        to: levelView(level, at, camera.position),
        clock: { elapsed: flightStartElapsed(reducedRef.current), lastMs: null },
      };
    };
    window.addEventListener(CAMERA_EVENT, go);
    return () => window.removeEventListener(CAMERA_EVENT, go);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camera]);

  // Step back for a place that opens over the planet, and return to the same view after it.
  useEffect(() => {
    const flyTo = (to: THREE.Vector3) => {
      flight.current = { from: camera.position.clone(), to, clock: { elapsed: flightStartElapsed(reducedRef.current), lastMs: null } };
    };
    const onHold = (event: Event) => {
      const action = (event as CustomEvent<CameraHold>).detail;
      if (action === "hold") {
        if (held.current) return;
        // A flight under way counts as arrived: that is the view the player chose.
        held.current = { at: (flight.current?.to ?? camera.position).clone(), focus: focus.current, saved: savedView.current };
        focus.current = null;
        returning.current = false;
        flyTo(levelView("planet", null, camera.position));
        return;
      }
      const before = held.current;
      held.current = null;
      if (action === "drop" || !before) return;
      focus.current = before.focus;
      savedView.current = before.saved;
      onReturnAvailable?.(before.saved !== null);
      flyTo(before.at);
    };
    window.addEventListener(CAMERA_HOLD_EVENT, onHold);
    return () => window.removeEventListener(CAMERA_HOLD_EVENT, onHold);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camera]);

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
    // Walking round a settlement has a camera of its own (globe/InspectCamera.tsx).
    if (cameraTaken()) return;
    const controls = controlsRef.current;
    if (controls) controls.rotateSpeed = rotateSpeedAt(camera.position.length());
    if (!flight.current) publishLevel(levelAt(camera.position.length()));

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
      const close = closeView(camera.position, focus.current);
      if (close) {
        if (controls) controls.autoRotate = false;
        // Only for this look: the controls keep turning the planet around its own axis.
        camera.up.copy(close.up);
        camera.lookAt(close.aim);
        camera.up.set(0, 1, 0);
        camera.updateMatrixWorld();
      } else {
        camera.lookAt(0, 0, 0);
      }
    }

    // Close to the ground, slide the picture so the settlement is beside the open windows, not under them.
    if (camera instanceof THREE.PerspectiveCamera) {
      const near = streamMode ? 0 : 1 - ramp(1.2, 1.6, camera.position.length() / GLOBE_RADIUS);
      const wanted = viewShift();
      const s = shifted.current;
      const ease = reducedRef.current ? 1 : 0.12;
      const x = s.x + (wanted.x * near - s.x) * ease;
      const y = s.y + (wanted.y * near - s.y) * ease;
      if (Math.abs(x) + Math.abs(y) < 0.5) {
        if (camera.view?.enabled) camera.clearViewOffset();
        shifted.current = { x: near ? x : 0, y: near ? y : 0, w: 0, h: 0 };
      } else if (Math.abs(x - s.x) + Math.abs(y - s.y) > 0.05 || s.w !== size.width || s.h !== size.height) {
        camera.setViewOffset(size.width, size.height, -x, -y, size.width, size.height);
        shifted.current = { x, y, w: size.width, h: size.height };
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
