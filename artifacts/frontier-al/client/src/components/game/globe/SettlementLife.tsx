/**
 * Signs of life in the player's own settlements, seen up close: working buildings give off motes in the colour of what
 * they make, a finished building is marked with a ring and a beam, and collected goods lift off. Only drawing: every
 * event here comes from the server's own answer. Nothing moves under reduced motion.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { BUILDING_TYPES, type BuildingType, type MapBase } from "@shared/territory";
import { BASE_RENDER_ORDER, GLOBE_RADIUS } from "@/lib/globe/globeConstants";
import { SPOTS } from "@/lib/globe/buildingModels";
import { COLLECTED_EVENT, raisedLevels, type Levels } from "@/lib/globe/settlementLife";
import { usePrefersReducedMotion } from "@/hooks/usePrefersReducedMotion";

const UNIT = GLOBE_RADIUS * 0.013;
const NEAR = GLOBE_RADIUS * 1.45;
const PER_BUILDING = 5;
const MAX_SITES = 40;
const COLOURS: Partial<Record<BuildingType, string>> = { mine: "#fb923c", farm: "#a3e635", power_plant: "#60a5fa", research_facility: "#d8b4fe" };
const BURST_S = 2.2;

export interface LifeSite { base: MapBase; position: THREE.Vector3; quaternion: THREE.Quaternion }
interface Burst { key: string; site: LifeSite; spot: [number, number]; kind: "built" | "collected" }

const world = new THREE.Matrix4();
const local = new THREE.Matrix4();
const still = new THREE.Quaternion();
const at = new THREE.Vector3();
const size = new THREE.Vector3();

export function SettlementLife({ sites, spots = SPOTS }: { sites: readonly LifeSite[]; spots?: typeof SPOTS }) {
  const reduced = usePrefersReducedMotion();
  const [bursts, setBursts] = useState<Burst[]>([]);
  const before = useRef<Levels | null>(null);
  const latest = useRef(sites);
  latest.current = sites;

  // A level that went up since the last answer has just been finished.
  useEffect(() => {
    const now: Levels = new Map(sites.map((s) => [s.base.parcelId, s.base.buildings]));
    const raised = before.current ? raisedLevels(before.current, now) : [];
    before.current = now;
    if (reduced || !raised.length) return;
    setBursts((old) => [...old, ...raised.flatMap(({ parcelId, building, level }) => {
      const site = sites.find((s) => s.base.parcelId === parcelId);
      return site ? [{ key: `${parcelId}-${building}-${level}`, site, spot: spots[building], kind: "built" as const }] : [];
    })]);
  }, [sites, reduced]);

  useEffect(() => {
    if (reduced) return;
    const collected = (event: Event) => {
      const site = latest.current.find((s) => s.base.parcelId === (event as CustomEvent<string>).detail);
      if (site) setBursts((old) => [...old, { key: `c-${site.base.parcelId}-${Date.now()}`, site, spot: [0, 0], kind: "collected" }]);
    };
    window.addEventListener(COLLECTED_EVENT, collected);
    return () => window.removeEventListener(COLLECTED_EVENT, collected);
  }, [reduced]);

  if (reduced) return null;
  return (
    <>
      <Motes sites={sites} spots={spots} />
      {bursts.map((b) => <BurstMark key={b.key} burst={b} onDone={() => setBursts((old) => old.filter((x) => x.key !== b.key))} />)}
    </>
  );
}

function Motes({ sites, spots }: { sites: readonly LifeSite[]; spots: typeof SPOTS }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const geometry = useMemo(() => new THREE.OctahedronGeometry(0.045), []);
  const material = useMemo(() => new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.9, depthWrite: false, toneMapped: false }), []);
  useEffect(() => () => { geometry.dispose(); material.dispose(); }, [geometry, material]);
  const sources = useMemo(() => sites.slice(0, MAX_SITES).flatMap((site) => BUILDING_TYPES
    .filter((b) => COLOURS[b] && (site.base.buildings[b] ?? 0) > 0 && site.base.constructing !== b)
    .map((b) => ({ site, spot: spots[b], colour: new THREE.Color(COLOURS[b]) }))), [sites, spots]);
  const count = sources.length * PER_BUILDING;

  useFrame(({ camera, clock }) => {
    const mesh = ref.current;
    if (!mesh) return;
    mesh.visible = camera.position.length() < NEAR;
    if (!mesh.visible) return;
    sources.forEach((s, i) => {
      world.compose(s.site.position, s.site.quaternion, size.setScalar(UNIT));
      for (let k = 0; k < PER_BUILDING; k++) {
        const t = (clock.elapsedTime * 0.28 + k / PER_BUILDING + i * 0.37) % 1;
        const angle = k * 2.4 + i;
        local.compose(at.set(s.spot[0] + Math.cos(angle) * 0.1, 0.55 + t * 0.9, s.spot[1] + Math.sin(angle) * 0.1), still, size.setScalar(Math.sin(Math.PI * t)));
        mesh.setMatrixAt(i * PER_BUILDING + k, local.premultiply(world));
        mesh.setColorAt(i * PER_BUILDING + k, s.colour);
      }
    });
    mesh.count = count;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  });
  if (!count) return null;
  return <instancedMesh key={count} ref={ref} args={[geometry, material, count]} frustumCulled={false} raycast={() => null} renderOrder={BASE_RENDER_ORDER + 1} />;
}

function BurstMark({ burst, onDone }: { burst: Burst; onDone: () => void }) {
  const ring = useRef<THREE.Mesh>(null);
  const beam = useRef<THREE.Mesh>(null);
  const start = useRef<number | null>(null);
  const colour = burst.kind === "built" ? "#fde68a" : "#5eead4";
  useFrame(({ clock }) => {
    start.current ??= clock.elapsedTime;
    const t = (clock.elapsedTime - start.current) / BURST_S;
    if (t >= 1) { onDone(); return; }
    const out = 1 - (1 - t) ** 3;
    if (ring.current) {
      ring.current.scale.setScalar(0.3 + out * (burst.kind === "built" ? 1.5 : 2));
      (ring.current.material as THREE.MeshBasicMaterial).opacity = 1 - t;
    }
    if (beam.current) {
      beam.current.scale.set(1 - 0.7 * t, burst.kind === "built" ? 1 : 0.4 + out, 1 - 0.7 * t);
      beam.current.position.y = burst.kind === "built" ? 0.95 : 0.4 + out * 1.4;
      (beam.current.material as THREE.MeshBasicMaterial).opacity = 0.22 * (1 - t);
    }
  });
  return (
    <group position={burst.site.position} quaternion={burst.site.quaternion} scale={UNIT}>
      <group position={[burst.spot[0], 0.1, burst.spot[1]]}>
        <mesh ref={ring} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null} renderOrder={BASE_RENDER_ORDER + 1}>
          <ringGeometry args={[0.86, 1, 40]} />
          <meshBasicMaterial color={colour} transparent depthWrite={false} side={THREE.DoubleSide} toneMapped={false} />
        </mesh>
        <mesh ref={beam} raycast={() => null} renderOrder={BASE_RENDER_ORDER + 1}>
          <cylinderGeometry args={[0.16, 0.32, 1.9, 16, 1, true]} />
          <meshBasicMaterial color={colour} transparent depthWrite={false} side={THREE.DoubleSide} blending={THREE.AdditiveBlending} toneMapped={false} />
        </mesh>
      </group>
    </group>
  );
}
