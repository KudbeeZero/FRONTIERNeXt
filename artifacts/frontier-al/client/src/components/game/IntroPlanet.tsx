/** The turning planet and stars behind the opening text. Its own small scene, gone when the intro is. */
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useLoader } from "@react-three/fiber";
import * as THREE from "three";
import { GLOBE_RADIUS } from "@/lib/globe/globeConstants";
import { useGraphics } from "@/lib/globe/graphics";
import { GlobeAtmosphere } from "./globe/GlobeAtmosphere";

const CLOUDS = "/textures/planets/ascendancy/planet_clouds.png";

function Planet({ still, onReady }: { still: boolean; onReady: () => void }) {
  const [ground, clouds] = useLoader(THREE.TextureLoader, [useGraphics().planet, CLOUDS]);
  const land = useRef<THREE.Mesh>(null);
  const sky = useRef<THREE.Mesh>(null);
  useEffect(onReady, [onReady]);
  useMemo(() => { ground.colorSpace = THREE.SRGBColorSpace; ground.anisotropy = 8; }, [ground]);
  useFrame((_, delta) => {
    if (still) return;
    const step = Math.min(delta, 0.1);
    if (land.current) land.current.rotation.y += step * 0.035;
    if (sky.current) sky.current.rotation.y += step * 0.045;
  });
  return (
    <group rotation={[0.28, 0, -0.2]}>
      <mesh ref={land}>
        <sphereGeometry args={[GLOBE_RADIUS, 96, 64]} />
        <meshStandardMaterial map={ground} roughness={0.9} metalness={0} />
      </mesh>
      <mesh ref={sky}>
        <sphereGeometry args={[GLOBE_RADIUS * 1.012, 64, 48]} />
        <meshStandardMaterial alphaMap={clouds} color="#ffffff" transparent opacity={0.55} depthWrite={false} />
      </mesh>
    </group>
  );
}

function Stars({ still }: { still: boolean }) {
  const ref = useRef<THREE.Points>(null);
  const positions = useMemo(() => {
    // Evenly spread over a far sphere, jittered with fixed arithmetic so every visit looks the same.
    const out = new Float32Array(900 * 3);
    for (let i = 0; i < 900; i++) {
      const y = 1 - (2 * (i + 0.5)) / 900;
      const angle = i * 2.399963 + Math.sin(i * 12.9898) * 1.7;
      const r = Math.sqrt(1 - y * y);
      out.set([Math.cos(angle) * r * 40, y * 40, Math.sin(angle) * r * 40], i * 3);
    }
    return out;
  }, []);
  useFrame((_, delta) => { if (!still && ref.current) ref.current.rotation.y += Math.min(delta, 0.1) * 0.004; });
  return (
    <points ref={ref}>
      <bufferGeometry><bufferAttribute attach="attributes-position" args={[positions, 3]} /></bufferGeometry>
      <pointsMaterial size={1.5} sizeAttenuation={false} color="#cfe3ff" transparent opacity={0.75} depthWrite={false} />
    </points>
  );
}

export default function IntroPlanet({ still }: { still: boolean }) {
  // The glow alone is a bare blue disc, so the scene fades in once the ground has its picture.
  const [ready, setReady] = useState(false);
  const show = useMemo(() => () => setReady(true), []);
  return (
    <Canvas className={`transition-opacity duration-1000 motion-reduce:transition-none ${ready ? "opacity-100" : "opacity-0"}`} dpr={[1, 1.5]} frameloop={still ? "demand" : "always"} camera={{ position: [0, -0.75, 6.4], fov: 45 }} gl={{ antialias: true, powerPreference: "high-performance" }}>
      <ambientLight intensity={0.18} />
      <directionalLight position={[-6, 4, 5]} intensity={3} color="#fff3dd" />
      <Stars still={still} />
      <GlobeAtmosphere />
      <Suspense fallback={null}><Planet still={still} onReady={show} /></Suspense>
    </Canvas>
  );
}
