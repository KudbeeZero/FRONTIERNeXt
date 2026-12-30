/**
 * The selected plot's tactical target marker: its own double ring, four corner brackets that lock on
 * when a territory is targeted, and a scanning arc once locked. Reduced motion: locked at once, still.
 */
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { latLngToVec3 } from "@/lib/globe/globeUtils";
import { BASE_RENDER_ORDER, GLOBE_RADIUS } from "@/lib/globe/globeConstants";
import { levelAt } from "@/lib/globe/cameraLevel";
import { detailAt } from "@/lib/globe/lod";
import { lockOn } from "@/lib/globe/targeting";
import { usePrefersReducedMotion } from "@/hooks/usePrefersReducedMotion";

const SIZE = GLOBE_RADIUS * 0.022;
const TARGET_COLOUR = "#00e5ff";
/** Four bracket arcs, one per corner, each 40 degrees wide. */
const BRACKET_STARTS = [0, 1, 2, 3].map((k) => (k * Math.PI) / 2 + Math.PI / 4 - Math.PI / 9);
const BRACKET_LENGTH = (2 * Math.PI) / 9;

export function SelectionMarker({ lat, lng, requestId }: { lat: number | null; lng: number | null; requestId?: number }) {
  const ref = useRef<THREE.Group>(null);
  const rings = useRef<THREE.Group>(null);
  const brackets = useRef<THREE.Group>(null);
  const sweep = useRef<THREE.Mesh>(null);
  const reduced = usePrefersReducedMotion();
  /** Clock time when the current target was first drawn; null restarts the lock-on. */
  const targetedAt = useRef<number | null>(null);

  const bracketMaterial = useMemo(
    () => new THREE.MeshBasicMaterial({
      color: TARGET_COLOUR, transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
    }),
    [],
  );
  useEffect(() => () => bracketMaterial.dispose(), [bracketMaterial]);

  const placed = useMemo(() => {
    if (lat === null || lng === null) return null;
    const position = latLngToVec3(lat, lng, GLOBE_RADIUS * 1.0115);
    const quaternion = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), position.clone().normalize());
    return { position, quaternion };
  }, [lat, lng]);

  // A new target restarts the lock-on before the next frame is drawn, so the old locked state never flashes.
  // A new fly request to the same plot (Show on Globe again) also replays it.
  useLayoutEffect(() => { targetedAt.current = null; }, [lat, lng, requestId]);

  useFrame(({ camera, clock }) => {
    if (!ref.current) return;
    // Standing over the settlement itself, the target rings would only cover the buildings.
    ref.current.visible = levelAt(camera.position.length()) !== "settlement";
    if (targetedAt.current === null) targetedAt.current = clock.elapsedTime;
    const state = lockOn(clock.elapsedTime - targetedAt.current, reduced);
    ref.current.scale.setScalar(SIZE * detailAt(camera.position.length()).buildingScale);
    rings.current?.scale.setScalar(state.breathe);
    brackets.current?.scale.setScalar(state.bracketScale);
    bracketMaterial.opacity = state.bracketOpacity;
    if (sweep.current) {
      sweep.current.rotation.z = state.sweepAngle;
      sweep.current.visible = state.locked && !reduced;
    }
  });

  if (!placed) return null;
  return (
    <group ref={ref} position={placed.position} quaternion={placed.quaternion}>
      <group ref={rings}>
        {[[1.3, 1.42, 0.95], [1.55, 1.6, 0.45]].map(([inner, outer, opacity]) => (
          <mesh key={inner} renderOrder={BASE_RENDER_ORDER} raycast={() => null}>
            <ringGeometry args={[inner, outer, 48]} />
            <meshBasicMaterial color="#ffffff" transparent opacity={opacity} depthWrite={false} side={THREE.DoubleSide} toneMapped={false} />
          </mesh>
        ))}
      </group>
      <group ref={brackets}>
        {BRACKET_STARTS.map((start) => (
          <mesh key={start} renderOrder={BASE_RENDER_ORDER + 1} raycast={() => null} material={bracketMaterial}>
            <ringGeometry args={[1.85, 2.0, 12, 1, start, BRACKET_LENGTH]} />
          </mesh>
        ))}
      </group>
      <mesh ref={sweep} renderOrder={BASE_RENDER_ORDER + 1} raycast={() => null} visible={false}>
        <ringGeometry args={[1.66, 1.76, 24, 1, 0, Math.PI / 3]} />
        <meshBasicMaterial color={TARGET_COLOUR} transparent opacity={0.8} depthWrite={false} side={THREE.DoubleSide} toneMapped={false} />
      </mesh>
    </group>
  );
}
