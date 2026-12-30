/** The camera of a walk round a settlement. It starts from wherever the camera is, and puts it back exactly there at the end. */
import { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import type { MapBase } from "@shared/territory";
import { changeInspect, inspecting, leaveInspect, useInspect } from "@/lib/globe/inspect";
import { takeCamera } from "@/lib/globe/cameraLevel";
import { bend, type Land } from "@/lib/living/land";
import { along, atGate, clampPose, descent, eyeOf, EYES, nearFor, poseAt, poseFor, stepOn, type Foot, type Pose } from "@/lib/living/view";
import { PER_UNIT, planOf, standing } from "@/lib/living/settlement";
import { usePrefersReducedMotion } from "@/hooks/usePrefersReducedMotion";

const GO_S = 2.2, DOWN_S = 7.5, NEAR = 0.05;
/** Keys that walk, held down. */
const WALK: Record<string, [number, number]> = { w: [1, 0], arrowup: [1, 0], s: [-1, 0], arrowdown: [-1, 0], a: [0, -1], d: [0, 1] };
export const FOOT_EVENT = "frontier:foot";

export function InspectCamera({ bases, land, lots }: { bases: readonly MapBase[]; land: () => Land | null; /** Subplots with something on them. */ lots: readonly number[] | null }) {
  const at = useInspect(), reduced = usePrefersReducedMotion();
  const { camera, gl, size } = useThree(), controls = useThree((s) => s.controls) as { enabled: boolean } | null;
  const base = bases.find((b) => b.parcelId === at?.parcelId);
  const site = useMemo(() => {
    if (!base) return null;
    const s = standing(base.lat, base.lng), m = new THREE.Matrix4().compose(s.position, s.quaternion, new THREE.Vector3().setScalar(PER_UNIT));
    return { m, inverse: m.clone().invert(), up: new THREE.Vector3(0, 1, 0).applyQuaternion(s.quaternion) };
  }, [base?.lat, base?.lng]); // eslint-disable-line react-hooks/exhaustive-deps
  const before = useRef<{ position: THREE.Vector3; quaternion: THREE.Quaternion } | null>(null);
  const move = useRef<{ poses: Pose[]; t: number; s: number } | null>(null), foot = useRef<Foot | null>(null), held = useRef(new Set<string>()), pressed = useRef(0);
  const now = useRef<Pose | null>(null), touched = useRef(0);
  /** The way out: the picture slides back to the view the walk began from. */
  const leaving = useRef<{ position: THREE.Vector3; quaternion: THREE.Quaternion; near: number; t: number } | null>(null);

  // A settlement that is gone from the map cannot be looked at.
  useEffect(() => { if (at && bases.length && !base) leaveInspect(); }, [at, base, bases.length]);
  useEffect(() => () => { takeCamera(false); }, []);

  useEffect(() => {
    if (!at || !site) return;
    if (!before.current) before.current = { position: camera.position.clone(), quaternion: camera.quaternion.clone() };
    leaving.current = null;
    takeCamera(true); if (controls) controls.enabled = false;
    if (camera instanceof THREE.PerspectiveCamera && camera.view?.enabled) camera.clearViewOffset();
    const to = poseFor(at.building, base ? planOf(base).built : [], size.width / size.height, at.lot, !!lots);
    const from = now.current ?? poseAt(camera.position.clone().applyMatrix4(site.inverse), { x: 0, y: 0, z: 0 });
    if (reduced) { now.current = to; move.current = null; } else { now.current = from; move.current = from.dist > 260 ? { poses: descent(from, to), t: 0, s: DOWN_S } : { poses: [from, to], t: 0, s: GO_S }; }
    // Only a new place starts a flight; new facts about the same settlement do not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [at?.parcelId, at?.building, at?.lot, site]);

  useEffect(() => {
    if (at || !before.current) return;
    leaving.current = { position: camera.position.clone(), quaternion: camera.quaternion.clone(), near: (camera as THREE.PerspectiveCamera).near, t: reduced ? 1 : 0 };
    now.current = null; move.current = null;
  }, [at, camera, reduced]);

  // Stepping down to the ground and back up: the picture moves from one to the other.
  const onFoot = !!at?.foot;
  useEffect(() => {
    if (!onFoot || !site) return;
    foot.current = atGate(); move.current = null; held.current.clear();
    const press = (e: Event) => { pressed.current = (e as CustomEvent<number>).detail; };
    window.addEventListener(FOOT_EVENT, press);
    return () => {
      window.removeEventListener(FOOT_EVENT, press); pressed.current = 0; foot.current = null; held.current.clear();
      if (!inspecting()) return;
      const from = poseAt(camera.position.clone().applyMatrix4(site.inverse), { x: 0, y: 2, z: 0 }), to = poseFor(inspecting()!.building, base ? planOf(base).built : [], size.width / size.height, null, !!lots);
      now.current = to; if (!reduced) { now.current = from; move.current = { poses: [from, to], t: 0, s: GO_S }; }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onFoot, site]);

  const active = !!at;
  useEffect(() => {
    if (!active) return;
    const el = gl.domElement, fingers = new Map<number, [number, number]>(); let pinch = 0;
    // A touch during the long way down hurries it along; afterwards the view is the player's.
    const hold = () => { touched.current = performance.now(); if (move.current && move.current.poses.length > 2) { move.current.s = Math.min(move.current.s, 1.6); return false; } move.current = null; return true; };
    const zoom = (k: number) => { if (foot.current || !now.current || !hold()) return; now.current = clampPose({ ...now.current, dist: now.current.dist * k }); };
    const turn = (dx: number, dy: number) => { if (foot.current) { foot.current = { ...foot.current, yaw: foot.current.yaw + dx, pitch: Math.min(1.1, Math.max(-0.8, foot.current.pitch + dy)) }; return; } if (!now.current || !hold()) return; now.current = clampPose({ ...now.current, yaw: now.current.yaw - dx, pitch: now.current.pitch + dy }); };
    const down = (e: PointerEvent) => { fingers.set(e.pointerId, [e.clientX, e.clientY]); };
    const drag = (e: PointerEvent) => {
      const was = fingers.get(e.pointerId); if (!was) return;
      fingers.set(e.pointerId, [e.clientX, e.clientY]);
      if (fingers.size === 2) { const [a, b] = [...fingers.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) zoom(pinch / d); pinch = d; return; }
      const dx = e.clientX - was[0], dy = e.clientY - was[1]; if (dx || dy) turn(dx * 0.005, dy * 0.004);
    };
    const up = (e: PointerEvent) => { fingers.delete(e.pointerId); pinch = 0; };
    const wheel = (e: WheelEvent) => { e.preventDefault(); zoom(Math.exp(e.deltaY * 0.0011)); };
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null; if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
      const step = 0.09;
      if (e.key === "Escape") { if (inspecting()?.quiet) changeInspect({ quiet: false }); else if (inspecting()?.foot) changeInspect({ foot: false }); else leaveInspect(); }
      else if (foot.current && e.key.toLowerCase() in WALK) held.current.add(e.key.toLowerCase());
      else if (e.key === "ArrowLeft") turn(step, 0); else if (e.key === "ArrowRight") turn(-step, 0);
      else if (e.key === "ArrowUp") turn(0, step); else if (e.key === "ArrowDown") turn(0, -step);
      else if (e.key === "+" || e.key === "=") zoom(0.88); else if (e.key === "-") zoom(1.14);
      else return;
      e.preventDefault();
    };
    const rise = (e: KeyboardEvent) => { held.current.delete(e.key.toLowerCase()); }, still = () => held.current.clear();
    window.addEventListener("keyup", rise); window.addEventListener("blur", still);
    el.addEventListener("pointerdown", down); window.addEventListener("pointermove", drag); window.addEventListener("pointerup", up); window.addEventListener("pointercancel", up);
    el.addEventListener("wheel", wheel, { passive: false }); window.addEventListener("keydown", key);
    return () => { window.removeEventListener("keyup", rise); window.removeEventListener("blur", still); el.removeEventListener("pointerdown", down); window.removeEventListener("pointermove", drag); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", up); el.removeEventListener("wheel", wheel); window.removeEventListener("keydown", key); };
  }, [active, gl]);

  const setNear = (near: number) => { const c = camera as THREE.PerspectiveCamera; if (Math.abs(c.near - near) > near * 0.05) { c.near = near; c.updateProjectionMatrix(); } };
  useFrame((_, delta) => {
    const dt = Math.min(0.1, delta), out = leaving.current;
    if (out && before.current) {
      out.t = Math.min(1, out.t + dt / 1.4);
      const s = out.t * out.t * (3 - 2 * out.t), to = before.current;
      camera.position.lerpVectors(out.position, to.position, s); camera.quaternion.slerpQuaternions(out.quaternion, to.quaternion, s); camera.updateMatrixWorld();
      setNear(THREE.MathUtils.lerp(out.near, NEAR, s));
      if (out.t === 1) { setNear(NEAR); before.current = null; leaving.current = null; takeCamera(false); if (controls) controls.enabled = true; }
      return;
    }
    if (!site || !now.current || !inspecting()) return;
    if (foot.current) {
      let f = 0, s = 0; for (const k of held.current) { f += WALK[k][0]; s += WALK[k][1]; } f += pressed.current;
      const n = Math.hypot(f, s), go = n ? (3.4 * dt) / n : 0, standing_ = base ? [...planOf(base).built.map((b) => b.type), ...(base.constructing ? [base.constructing] : [])] : [];
      if (n) foot.current = stepOn(foot.current, f * go, s * go, standing_, lots ?? []);
      const p = foot.current, r = Math.hypot(p.x, p.z), ground = r < 25 ? 0.24 : bend(r) + (land()?.height(p.x, p.z) ?? 0) + 0.12, bob = n && !reduced ? Math.sin(performance.now() * 0.009) * 0.012 : 0, eye = new THREE.Vector3(p.x, ground + EYES + bob, p.z);
      const aim = eye.clone().add(new THREE.Vector3(-Math.sin(p.yaw) * Math.cos(p.pitch), Math.sin(p.pitch), -Math.cos(p.yaw) * Math.cos(p.pitch)));
      camera.position.copy(eye.applyMatrix4(site.m)); camera.up.copy(site.up); camera.lookAt(aim.applyMatrix4(site.m)); camera.up.set(0, 1, 0); camera.updateMatrixWorld(); setNear(0.1 * PER_UNIT);
      return;
    }
    const m = move.current;
    if (m) { m.t = Math.min(1, m.t + dt / m.s); now.current = along(m.poses, m.t); if (m.t === 1) move.current = null; }
    else if (!reduced && inspecting()!.drift && performance.now() - touched.current > 2_500) now.current = { ...now.current, yaw: now.current.yaw + dt * 0.05 };
    const p = now.current, eye = eyeOf(p); if (p.dist < 200) eye.y = Math.max(eye.y, bend(Math.min(400, Math.hypot(eye.x, eye.z))) + (land()?.height(eye.x, eye.z) ?? 0) + 1.6);
    camera.position.copy(eye.applyMatrix4(site.m));
    camera.up.copy(site.up); camera.lookAt(new THREE.Vector3(p.x, p.y, p.z).applyMatrix4(site.m)); camera.up.set(0, 1, 0); camera.updateMatrixWorld();
    setNear(Math.min(NEAR, nearFor(p.dist)));
  }, -1);
  return null;
}
