/** A breathing double ring around the selected plot. */
import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { latLngToVec3 } from "@/lib/globe/globeUtils";
import { BASE_RENDER_ORDER, GLOBE_RADIUS } from "@/lib/globe/globeConstants";
import { detailAt } from "@/lib/globe/lod";

const SIZE = GLOBE_RADIUS * 0.022;

export function SelectionMarker({ lat, lng }: { lat: number | null; lng: number | null }) {
  const ref = useRef<THREE.Group>(null);
  const placed = useMemo(() => {
    if (lat === null || lng === null) return null;
    const position = latLngToVec3(lat, lng, GLOBE_RADIUS * 1.0115);
    const quaternion = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), position.clone().normalize());
    return { position, quaternion };
  }, [lat, lng]);

  useFrame(({ camera, clock }) => {
    if (!ref.current) return;
    const breathe = 1 + 0.08 * Math.sin(clock.elapsedTime * 3);
    ref.current.scale.setScalar(SIZE * detailAt(camera.position.length()).buildingScale * breathe);
  });

  if (!placed) return null;
  return (
    <group ref={ref} position={placed.position} quaternion={placed.quaternion}>
      {[[1.3, 1.42, 0.95], [1.55, 1.6, 0.45]].map(([inner, outer, opacity]) => (
        <mesh key={inner} renderOrder={BASE_RENDER_ORDER} raycast={() => null}>
          <ringGeometry args={[inner, outer, 48]} />
          <meshBasicMaterial color="#ffffff" transparent opacity={opacity} depthWrite={false} side={THREE.DoubleSide} toneMapped={false} />
        </mesh>
      ))}
    </group>
  );
}
