/**
 * What has been built, drawn on the planet: one small structure per building
 * (taller with each level), an amber ring while something is under construction,
 * and a beacon over the player's own bases so they can be found from orbit.
 */
import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { BUILDING_TYPES, type BuildingType, type MapBase } from "@shared/territory";
import { latLngToVec3 } from "@/lib/globe/globeUtils";
import { BASE_RENDER_ORDER, GLOBE_RADIUS } from "@/lib/globe/globeConstants";

const UNIT = GLOBE_RADIUS * 0.006;

const COLORS: Record<BuildingType, string> = {
  headquarters: "#f8fafc",
  mine: "#fb923c",
  farm: "#a3e635",
  power_plant: "#60a5fa",
  warehouse: "#d6b88a",
  research_facility: "#c084fc",
};

/** Where each building stands on the plot, in units of UNIT (x, z). */
const SPOTS: Record<BuildingType, [number, number]> = {
  headquarters: [0, 0],
  mine: [1.6, 0.9],
  farm: [-1.6, 0.9],
  power_plant: [1.6, -0.9],
  warehouse: [-1.6, -0.9],
  research_facility: [0, 1.9],
};

const UP = new THREE.Vector3(0, 1, 0);

function ConstructionRing() {
  const ref = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    if (ref.current) ref.current.scale.setScalar(1 + 0.18 * Math.sin(clock.elapsedTime * 4));
  });
  return (
    <mesh ref={ref} rotation={[-Math.PI / 2, 0, 0]} position={[0, UNIT * 0.1, 0]} renderOrder={BASE_RENDER_ORDER}>
      <ringGeometry args={[UNIT * 2.6, UNIT * 3.1, 32]} />
      <meshBasicMaterial color="#fbbf24" side={THREE.DoubleSide} toneMapped={false} transparent />
    </mesh>
  );
}

function Base({ base, mine, onSelect }: { base: MapBase; mine: boolean; onSelect: (parcelId: string) => void }) {
  const { position, quaternion } = useMemo(() => {
    const position = latLngToVec3(base.lat, base.lng, GLOBE_RADIUS * 1.012);
    const quaternion = new THREE.Quaternion().setFromUnitVectors(UP, position.clone().normalize());
    return { position, quaternion };
  }, [base.lat, base.lng]);

  return (
    <group
      position={position}
      quaternion={quaternion}
      onClick={(e) => {
        e.stopPropagation();
        onSelect(base.parcelId);
      }}
    >
      {BUILDING_TYPES.map((type) => {
        const level = base.buildings[type] ?? 0;
        if (!level) return null;
        const [x, z] = SPOTS[type];
        const height = UNIT * (type === "headquarters" ? 1.6 : 0.9) * (1 + 0.6 * (level - 1));
        return (
          <mesh key={type} position={[x * UNIT, height / 2, z * UNIT]} renderOrder={BASE_RENDER_ORDER}>
            {type === "mine" ? (
              <coneGeometry args={[UNIT * 0.7, height, 4]} />
            ) : type === "power_plant" || type === "research_facility" ? (
              <cylinderGeometry args={[UNIT * 0.45, UNIT * 0.6, height, 10]} />
            ) : (
              <boxGeometry args={[UNIT * 1.1, height, UNIT * 1.1]} />
            )}
            <meshStandardMaterial color={COLORS[type]} emissive={COLORS[type]} emissiveIntensity={0.35} transparent />
          </mesh>
        );
      })}
      {base.constructing && <ConstructionRing />}
      {mine && (
        <>
          <mesh position={[0, UNIT * 9, 0]} renderOrder={BASE_RENDER_ORDER}>
            <cylinderGeometry args={[UNIT * 0.2, UNIT * 0.2, UNIT * 14, 6]} />
            <meshBasicMaterial color="#22d3ee" transparent opacity={0.65} toneMapped={false} />
          </mesh>
          <mesh position={[0, UNIT * 16.5, 0]} renderOrder={BASE_RENDER_ORDER}>
            <octahedronGeometry args={[UNIT * 1.3]} />
            <meshBasicMaterial color="#22d3ee" toneMapped={false} transparent />
          </mesh>
        </>
      )}
    </group>
  );
}

export function GlobeBases({
  bases,
  currentPlayerId,
  onSelect,
}: {
  bases: MapBase[];
  currentPlayerId: string | null;
  onSelect: (parcelId: string) => void;
}) {
  return (
    <group>
      {bases.map((b) => (
        <Base key={b.parcelId} base={b} mine={b.ownerId === currentPlayerId} onSelect={onSelect} />
      ))}
    </group>
  );
}
