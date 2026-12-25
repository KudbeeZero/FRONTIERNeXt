/**
 * client/src/components/game/globe/LiveWeaponLayer.tsx
 *
 * Bridges the server's live weapon engagements (streamed over WS as
 * `weapon_engagement`) onto the globe by mapping each into a WeaponShot and
 * rendering the particle-FX WeaponScene. Self-subscribing so it can be dropped
 * into PlanetGlobe's scene without threading props through the page.
 *
 * Timing is rebased to the client clock on receipt: the server stamps launchTs on
 * its own clock, so comparing it to the client's Date.now() would break the FX
 * under clock skew (missiles starting mid-flight or never rendering). We start the
 * flight "now" locally and preserve tof + the intercept fraction.
 */

import { useEffect, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import { Vector3, MathUtils } from "three";
import { GLOBE_RADIUS } from "@/lib/globe/globeConstants";
import { onWeaponEngagement, type WeaponEngagementEvent } from "@/hooks/useGameSocket";
import { WeaponScene } from "@/components/game/weapons/WeaponScene";
import type { WeaponShot } from "@/components/game/weapons/WeaponProjectile";

/** Keep a shot mounted this long after it resolves so the FX fully plays out. */
const RETAIN_MS = 12_000;

// Choose endpoints on the camera-facing hemisphere. No parcel IDs, game
// actions, socket publications or player data enter this visual simulation.
function drillPoint(v: Vector3) {
  v.normalize();
  return {
    lat: MathUtils.radToDeg(Math.asin(v.y)),
    lng: MathUtils.radToDeg(Math.atan2(-v.z, v.x)),
  };
}

function MissileDrill() {
  const [shot, setShot] = useState<WeaponShot | null>(null);
  const next = useRef(0);
  const turn = useRef(0);

  useEffect(() => {
    const reset = () => {
      next.current = 0;
      setShot(null);
    };
    document.addEventListener("visibilitychange", reset);
    return () => document.removeEventListener("visibilitychange", reset);
  }, []);

  useFrame(({ camera, size, clock }) => {
    if (document.hidden) return;
    const distance = camera.position.length();
    if (distance < GLOBE_RADIUS * 1.55) {
      if (shot) setShot(null);
      return;
    }
    if (clock.elapsedTime < next.current) return;
    const n = turn.current++;
    const normal = camera.position.clone().normalize();
    const right = new Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
    const up = new Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
    const span = Math.min(0.59, (distance / GLOBE_RADIUS - 1) * 0.28
      * Math.min(1, size.width / Math.max(1, size.height)));
    const side = n % 2 ? -span : span;
    const lane = [0.36, -0.55, 0.05, -0.18][n % 4];
    const from = drillPoint(normal.clone().addScaledVector(right, -side).addScaledVector(up, span * lane));
    const to = drillPoint(normal.clone().addScaledVector(right, side).addScaledVector(up, -span * lane));
    const launchTs = Date.now();
    setShot({
      id: "drill-" + n, specId: "msl_ballistic_3", from, to, launchTs,
      tof: 3200 + (n % 3) * 350,
    });
    next.current = clock.elapsedTime + 7;
  });

  return shot ? <WeaponScene shots={[shot]} /> : null;
}

export function LiveWeaponLayer({ drills = false }: { drills?: boolean }) {
  const [shots, setShots] = useState<WeaponShot[]>([]);
  const timers = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());

  useEffect(() => {
    const seen = new Set<string>();
    const receive = (e: WeaponEngagementEvent) => {
      if (!e?.id || !e.from || !e.to || !Number.isFinite(e.tof) || seen.has(e.id)) return;
      seen.add(e.id);
      const recvNow = Date.now();
      const intercept =
        e.status === "intercepted" && e.interceptAt && e.interceptTs != null
          ? { at: e.interceptAt, ts: recvNow + (e.interceptTs - e.launchTs) }
          : undefined;
      const shot: WeaponShot = {
        id: e.id,
        specId: e.weaponSpecId,
        from: e.from,
        to: e.to,
        launchTs: recvNow,
        tof: Math.max(1, e.tof),
        intercept,
      };
      setShots((prev) => [...prev.filter((s) => s.id !== shot.id), shot]);

      const endTs = (shot.intercept?.ts ?? shot.launchTs + shot.tof) + RETAIN_MS;
      const delay = Math.max(0, endTs - Date.now());
      const id = setTimeout(() => {
        setShots((prev) => prev.filter((s) => s.id !== shot.id));
        seen.delete(e.id);
        timers.current.delete(id);
      }, delay);
      timers.current.add(id);
    };
    const unsub = onWeaponEngagement(receive);
    const fallback = (event: Event) => receive((event as CustomEvent<WeaponEngagementEvent>).detail);
    window.addEventListener("frontier:launch-fx", fallback);

    return () => {
      window.removeEventListener("frontier:launch-fx", fallback);
      unsub();
      timers.current.forEach(clearTimeout);
      timers.current.clear();
    };
  }, []);

  return (
    <>
      <WeaponScene shots={shots} />
      {drills && shots.length === 0 && <MissileDrill />}
    </>
  );
}
