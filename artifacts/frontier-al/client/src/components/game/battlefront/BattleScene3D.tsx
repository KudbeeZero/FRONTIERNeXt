/**
 * The battle in 3D: the target's terrain, the works the plot really has, and the strike following the recorded beats.
 * It shows nothing the server did not report: craft are never shot down, because the rules have no losses.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { BASE_X, STAGING_X, blastAt, craftPosition, shotFor } from "@/lib/battlefront/shots";
import { BIOME_RGB } from "@/lib/battlefront/terrain";
import { useGraphics } from "@/lib/globe/graphics";
import type { BattleStageProps } from "./BattleStage";

const seeded = (n: number) => { const v = Math.sin(n * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); };
const rgb = (c: readonly number[], k = 1) => new THREE.Color().setRGB((c[0] * k) / 255, (c[1] * k) / 255, (c[2] * k) / 255, THREE.SRGBColorSpace);
const AFTER_IMPACT = ["impact", "clash", "swing", "resolve", "aftermath"];
const AMPLITUDE: Record<string, number> = { mountain: 13, volcanic: 10, tundra: 5, desert: 4, forest: 4, swamp: 1.2, plains: 2.2, water: 0 };

/** Everything that changes during playback, read each frame without re-rendering the tree. */
type Live = React.MutableRefObject<BattleStageProps & { lost: boolean; held: boolean }>;

function heightAt(x: number, z: number, biome: string) {
  // Flat where the two bases stand, rising with distance.
  const clear = Math.min(1, Math.max(0, (Math.min(Math.hypot(x - BASE_X, z), Math.hypot(x - STAGING_X, z), Math.abs(z) + 6) - 13) / 26));
  const n = Math.sin(x * 0.09 + 1.7) * Math.cos(z * 0.11) + 0.55 * Math.sin(x * 0.23 + z * 0.19) + 0.3 * Math.sin(z * 0.47 - x * 0.31);
  const ridge = biome === "mountain" || biome === "volcanic" ? Math.abs(n) * 1.3 : biome === "desert" ? Math.sin(x * 0.16 + Math.sin(z * 0.1) * 2) : n;
  return ridge * (AMPLITUDE[biome] ?? 2.2) * clear;
}

function Terrain({ biome }: { biome: string }) {
  const geometry = useMemo(() => {
    const g = new THREE.PlaneGeometry(220, 180, 150, 120);
    g.rotateX(-Math.PI / 2);
    const pos = g.attributes.position, colors = new Float32Array(pos.count * 3), base = BIOME_RGB[biome] ?? BIOME_RGB.plains;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i), y = heightAt(x, z, biome);
      pos.setY(i, y);
      let c = rgb(base, (biome === "water" ? 2 : 0.82) + seeded(i) * 0.3 + y * 0.015);
      if ((biome === "mountain" || biome === "tundra") && y > 8) c = rgb([214, 222, 232]);
      if (biome === "volcanic" && y < 1.2 && seeded(i + 7) > 0.86) c = rgb([255, 120, 30]);
      c.toArray(colors, i * 3);
    }
    g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    g.computeVertexNormals();
    return g;
  }, [biome]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <mesh geometry={geometry} receiveShadow>
      <meshStandardMaterial vertexColors flatShading roughness={biome === "water" ? 0.25 : 0.95} metalness={biome === "water" ? 0.5 : 0} />
    </mesh>
  );
}

/** Trees or rocks, one instanced mesh each. */
function Scatter({ biome }: { biome: string }) {
  const trees = biome === "forest" || biome === "swamp";
  const count = biome === "water" ? 0 : trees ? 420 : 130;
  const mesh = useRef<THREE.InstancedMesh>(null);
  useEffect(() => {
    const m = new THREE.Object3D();
    for (let i = 0; i < count; i++) {
      let x = seeded(i + 11) * 180 - 90, z = seeded(i + 29) * 140 - 70;
      if (Math.abs(z) < 11 && x > STAGING_X - 12 && x < BASE_X + 14) z += z < 0 ? -14 : 14;
      const s = 0.5 + seeded(i + 47) * (trees ? 1 : 1.6);
      m.position.set(x, heightAt(x, z, biome) + (trees ? 1.4 * s : 0.3 * s), z);
      m.scale.setScalar(s); m.rotation.set(trees ? 0 : seeded(i) * 3, seeded(i + 3) * 6, 0); m.updateMatrix();
      mesh.current?.setMatrixAt(i, m.matrix);
    }
    if (mesh.current) mesh.current.instanceMatrix.needsUpdate = true;
  }, [biome, count, trees]);
  if (!count) return null;
  return (
    <instancedMesh key={biome} ref={mesh} args={[undefined, undefined, count]} castShadow receiveShadow>
      {trees ? <coneGeometry args={[0.9, 2.8, 6]} /> : <dodecahedronGeometry args={[0.8, 0]} />}
      <meshStandardMaterial color={rgb(BIOME_RGB[biome] ?? BIOME_RGB.plains, trees ? 0.75 : 0.9)} flatShading roughness={1} />
    </instancedMesh>
  );
}

const Block = ({ at, size, color = "#334155", glow, turn = 0 }: { at: [number, number, number]; size: [number, number, number]; color?: string; glow?: string; turn?: number }) => (
  <mesh position={at} rotation={[0, turn, 0]} castShadow receiveShadow>
    <boxGeometry args={size} />
    <meshStandardMaterial color={color} emissive={glow ?? "#000000"} emissiveIntensity={glow ? 1.4 : 0} roughness={0.7} metalness={0.25} />
  </mesh>
);

function Turret({ at, color }: { at: [number, number, number]; color: string }) {
  return (
    <group position={at} rotation={[0, Math.PI, 0]}>
      <mesh position={[0, 0.6, 0]} castShadow><cylinderGeometry args={[1, 1.3, 1.2, 8]} /><meshStandardMaterial color="#475569" metalness={0.4} roughness={0.5} /></mesh>
      <mesh position={[0, 1.5, 0]} castShadow><sphereGeometry args={[0.8, 10, 8, 0, Math.PI * 2, 0, Math.PI / 2]} /><meshStandardMaterial color="#64748b" metalness={0.5} roughness={0.4} /></mesh>
      <mesh position={[1.1, 2, 0]} rotation={[0, 0, -Math.PI / 2 + 0.45]} castShadow><cylinderGeometry args={[0.18, 0.22, 2.4, 8]} /><meshStandardMaterial color={color} metalness={0.6} roughness={0.3} /></mesh>
    </group>
  );
}

/** The base under attack: a keep, plus exactly the fortifications the plot has, sized by their level. */
function Base({ live, color, turrets, shields, walls }: { live: Live; color: string; turrets: number; shields: number; walls: number }) {
  const keep = useRef<THREE.Group>(null), shield = useRef<THREE.Mesh>(null), lights = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    const { lost, beat, beatAge = 0 } = live.current;
    if (keep.current) { keep.current.rotation.z = lost ? -0.07 : 0; keep.current.position.y = lost ? -0.6 : 0; }
    if (lights.current) lights.current.visible = !lost;
    const s = shield.current;
    if (s) {
      s.visible = !lost;
      const struck = beat === "brace" || beat === "impact", ripple = beat === "impact" ? Math.max(0, 1 - beatAge / 900) : 0;
      (s.material as THREE.MeshStandardMaterial).opacity = 0.08 + Math.min(shields, 4) * 0.035 + (struck ? 0.14 : 0) + ripple * 0.25 + Math.sin(clock.elapsedTime * 2) * 0.01;
      s.scale.setScalar(1 + ripple * 0.06 * Math.sin(beatAge / 60));
    }
  });
  const height = 3 + Math.min(walls, 6) * 0.45;
  return (
    <group position={[BASE_X, 0, 0]}>
      <mesh position={[0, 0.15, 0]} receiveShadow><cylinderGeometry args={[11, 12, 0.3, 24]} /><meshStandardMaterial color="#2c3a52" roughness={0.9} /></mesh>
      <group ref={keep}>
        <Block at={[0, 2.3, 0]} size={[6, 4.4, 6]} color="#51627c" />
        <Block at={[0, 5.6, 0]} size={[3.6, 2.4, 3.6]} color="#687a94" />
        <Block at={[3.6, 1.3, 3.4]} size={[3, 2.4, 2.6]} color="#5a6b85" />
        <Block at={[-3.2, 1, -3.8]} size={[2.6, 1.8, 3]} color="#47566e" />
        <mesh position={[0, 8.8, 0]}><cylinderGeometry args={[0.08, 0.12, 4, 6]} /><meshStandardMaterial color="#cbd5e1" /></mesh>
        <Block at={[1, 10, 0]} size={[1.9, 1.1, 0.08]} color={color} glow={color} />
        <group ref={lights}>
          {[-2, -0.7, 0.7, 2].flatMap((z) => [1.6, 3.2].map((y) => <Block key={`${z}:${y}`} at={[-3.05, y, z]} size={[0.12, 0.45, 0.7]} color={color} glow={color} />))}
        </group>
      </group>
      {walls > 0 && Array.from({ length: 16 }, (_, i) => {
        const a = (i / 16) * Math.PI * 2, r = 10.2, tower = i % 4 === 0;
        return <Block key={i} at={[Math.cos(a) * r, (tower ? height + 1.6 : height) / 2, Math.sin(a) * r]} size={[tower ? 2.2 : 4, tower ? height + 1.6 : height, tower ? 2.2 : 1]} turn={-a + Math.PI / 2} color={tower ? "#64748b" : "#475569"} />;
      })}
      {Array.from({ length: Math.min(turrets, 6) }, (_, i) => {
        const a = Math.PI + (i % 2 ? 1 : -1) * (0.35 + Math.floor(i / 2) * 0.55);
        // On the wall when there is one, or it would hide them.
        const r = walls > 0 ? 10.2 : 8;
        return <Turret key={i} at={[Math.cos(a) * r, walls > 0 ? height : 0.3, Math.sin(a) * r]} color={color} />;
      })}
      {shields > 0 && (
        <mesh ref={shield}>
          <sphereGeometry args={[13.5, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2]} />
          <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.8} transparent opacity={0.15} side={THREE.DoubleSide} depthWrite={false} />
        </mesh>
      )}
    </group>
  );
}

function Staging({ color }: { color: string }) {
  return (
    <group position={[STAGING_X, 0, 0]}>
      <mesh position={[0, 0.15, 0]} receiveShadow><cylinderGeometry args={[8, 9, 0.3, 20]} /><meshStandardMaterial color="#1e293b" /></mesh>
      <Block at={[-5, 1.8, -4]} size={[3, 3.4, 3]} />
      <Block at={[-5, 4.2, -4]} size={[1.6, 1.4, 1.6]} color="#475569" />
      <Block at={[-3.4, 4.3, -4]} size={[0.12, 0.4, 1]} color={color} glow={color} />
      {[-4, 0, 4].map((z) => (
        <group key={z} position={[1, 0.36, z]}>
          <Block at={[0, 0, 0]} size={[3, 0.12, 2.4]} color="#334155" />
          {[-1.14, 1.14].map((dz) => <Block key={dz} at={[0, 0.09, dz]} size={[3, 0.06, 0.1]} color={color} glow={color} />)}
          <Block at={[0, 0.09, 0]} size={[0.7, 0.04, 0.7]} color="#64748b" turn={Math.PI / 4} />
        </group>
      ))}
    </group>
  );
}

/** One craft per committed troop. After the blast they hold the ground, or turn for home. */
function Craft({ live, color, troops }: { live: Live; color: string; troops: number }) {
  const craft = useRef<(THREE.Group | null)[]>([]);
  const count = Math.min(10, Math.max(1, troops));
  const next = useMemo(() => new THREE.Vector3(), []);
  useFrame(({ clock }) => {
    const { travel, beat, beatAge = 0, lost, held } = live.current;
    const hit = !!beat && AFTER_IMPACT.includes(beat), age = beatAge / 1000, t = clock.elapsedTime;
    craft.current.forEach((c, i) => {
      if (!c) return;
      const lane = (i % 5) - (Math.min(count, 5) - 1) / 2, row = Math.floor(i / 5);
      let k = Math.min(1, Math.max(0, travel)) - row * 0.05 - seeded(i) * 0.02;
      if (hit) k = 0.97 - row * 0.05;
      if (held) k = Math.max(0.3, 0.97 - age * 0.16 - row * 0.05);
      const [x, y, z] = craftPosition(k, lane);
      c.position.set(x, y + Math.sin(t * 3 + i) * 0.25, z);
      if (hit && !held && !lost) { const a = t * 0.9 + (i * Math.PI * 2) / count; c.position.set(BASE_X - 9 + Math.cos(a) * 6, 8 + lane * 0.5, Math.sin(a) * 9); }
      if (lost) { const settle = Math.min(1, age / 1.6); c.position.set(BASE_X - 16 - row * 3, y + (1 - y) * settle, lane * 3.4); }
      const [ax, ay, az] = craftPosition(Math.min(1, k + 0.03), lane), [bx, by, bz] = craftPosition(Math.max(0, k - 0.01), lane);
      next.set(ax - bx, ay - by, az - bz).normalize();
      if (held) next.negate();
      if (lost) next.set(1, 0, 0);
      c.lookAt(c.position.x + next.x, c.position.y + next.y, c.position.z + next.z);
      c.rotateZ(Math.sin(t * 1.4 + i * 2) * 0.25 + (held ? 0.5 * Math.max(0, 1 - age) : 0));
    });
  });
  return (
    <>
      {Array.from({ length: count }, (_, i) => (
        <group key={i} ref={(g) => (craft.current[i] = g)}>
          <mesh rotation={[Math.PI / 2, 0, 0]} castShadow><coneGeometry args={[0.45, 2.4, 6]} /><meshStandardMaterial color="#cbd5e1" metalness={0.7} roughness={0.3} /></mesh>
          {[-1, 1].map((side) => (
            <group key={side} position={[side * 0.75, 0, -0.55]} rotation={[0, side * 0.35, 0]}>
              <Block at={[0, 0, 0]} size={[1.25, 0.09, 0.7]} color="#475569" />
              <Block at={[0, 0.01, 0.36]} size={[1.25, 0.07, 0.07]} color={color} glow={color} />
              <Block at={[side * 0.2, 0.06, -0.05]} size={[0.5, 0.03, 0.4]} color="#1e293b" />
              <Block at={[side * 0.66, 0, -0.05]} size={[0.14, 0.2, 0.8]} color="#64748b" />
            </group>
          ))}
          <Block at={[0, 0.35, -0.8]} size={[0.08, 0.55, 0.55]} color="#64748b" />
          <mesh position={[0, 0, -3.4]} rotation={[-Math.PI / 2, 0, 0]}>
            <coneGeometry args={[0.28, 4.4, 8, 1, true]} />
            <meshBasicMaterial color={color} transparent opacity={0.35} blending={THREE.AdditiveBlending} depthWrite={false} />
          </mesh>
        </group>
      ))}
    </>
  );
}

const HIT: [number, number, number] = [BASE_X - 6, 4, 0];
/** Where a fallen base burns: at the keep's foot and on its outbuildings. */
const FIRES: [number, number, number][] = [[-3.4, 0.3, 2.6], [-2.6, 0.3, -3.4], [3.6, 2.5, 3.4], [-3.2, 1.9, -3.8], [1.2, 6.8, -0.8], [-6.5, 0.3, 0.6], [2.4, 0.3, -5.5]];

/** Fireball, shock ring, shards and the light they throw on the ground; fire and smoke over a base that fell. */
function Effects({ live }: { live: Live }) {
  const light = useRef<THREE.PointLight>(null), ball = useRef<THREE.Mesh>(null), core = useRef<THREE.Mesh>(null), ring = useRef<THREE.Mesh>(null), sparks = useRef<THREE.InstancedMesh>(null);
  const ours = useRef<THREE.PointLight>(null), theirs = useRef<THREE.PointLight>(null);
  const flames = useRef<THREE.InstancedMesh>(null), fire = useRef<THREE.PointLight>(null), debris = useRef<THREE.InstancedMesh>(null), smoke = useRef<THREE.InstancedMesh>(null);
  const m = useMemo(() => new THREE.Object3D(), []);
  useFrame(({ clock }) => {
    const { beat, beatAge = 0, lost } = live.current;
    const age = beatAge / 1000, t = clock.elapsedTime;
    const first = beat === "impact", fighting = beat === "clash" || beat === "swing";
    const p = blastAt(beat, beatAge) ?? 1, at = HIT;
    if (light.current) { light.current.position.set(at[0], at[1] + 2, at[2]); light.current.intensity = p < 1 ? 900 * (1 - p) : 0; }
    // While the sides are weighed, each side's colour stands on the field. No shot, hit or loss is shown.
    if (ours.current && theirs.current) {
      const pulse = 0.75 + 0.25 * Math.sin(t * 3);
      ours.current.color.set(live.current.attacker.color); theirs.current.color.set(live.current.defender.color);
      ours.current.intensity = fighting ? 420 * pulse : 0; theirs.current.intensity = fighting ? 420 * (1.5 - pulse) : 0;
    }
    if (ball.current) {
      ball.current.visible = p < 1;
      ball.current.position.set(...at); ball.current.scale.setScalar(6 * (0.25 + p));
      (ball.current.material as THREE.MeshBasicMaterial).opacity = 0.45 * (1 - p);
    }
    if (core.current) {
      core.current.visible = p < 0.6;
      core.current.position.set(...at); core.current.scale.setScalar(3 * (0.4 + p));
      (core.current.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 1 - p / 0.6);
    }
    if (ring.current) {
      ring.current.visible = first && age < 1.2;
      ring.current.position.set(HIT[0], 0.6, HIT[2]); ring.current.scale.setScalar(2 + age * 18);
      (ring.current.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 0.7 * (1 - age / 1.2));
    }
    const k = sparks.current;
    if (k) {
      k.visible = first && age < 1.6;
      for (let i = 0; k.visible && i < k.count; i++) {
        const a = seeded(i + 71) * Math.PI * 2, rise = seeded(i + 73) * 1.2, speed = 9 + seeded(i + 79) * 16;
        m.position.set(HIT[0] + Math.cos(a) * speed * age, Math.max(0.2, HIT[1] + speed * rise * age - 9 * age * age), HIT[2] + Math.sin(a) * speed * age);
        m.lookAt(HIT[0], HIT[1], HIT[2]);
        m.scale.set(0.06, 0.06, 0.9 * (1 - age / 1.6)); m.updateMatrix(); k.setMatrixAt(i, m.matrix);
      }
      k.instanceMatrix.needsUpdate = true;
    }
    if (fire.current) fire.current.intensity = lost ? 260 + Math.sin(t * 11) * 50 + Math.sin(t * 23) * 30 : 0;
    const f = flames.current;
    if (f) {
      f.visible = lost;
      for (let i = 0; f.visible && i < f.count; i++) {
        const [x, y, z] = FIRES[i % FIRES.length], tongue = Math.floor(i / FIRES.length);
        const lick = 0.65 + 0.35 * Math.sin(t * (7 + seeded(i) * 6) + i * 2.3), size = (1.5 - tongue * 0.35) * (0.8 + seeded(i + 31) * 0.5);
        m.position.set(BASE_X + x + (seeded(i + 33) - 0.5) * tongue * 1.4, y + size * lick, z + (seeded(i + 37) - 0.5) * tongue * 1.4);
        m.rotation.set(Math.sin(t * 3 + i) * 0.12, 0, 0.16); m.scale.set(size * 0.7, size * 2 * lick, size * 0.7); m.updateMatrix(); f.setMatrixAt(i, m.matrix);
      }
      f.instanceMatrix.needsUpdate = true;
    }
    const d = debris.current;
    if (d) {
      d.visible = first && age < 2.4;
      for (let i = 0; d.visible && i < d.count; i++) {
        const a = seeded(i) * Math.PI * 2, up = 4 + seeded(i + 5) * 14, out = 4 + seeded(i + 9) * 10;
        m.position.set(HIT[0] + Math.cos(a) * out * age, Math.max(0.2, HIT[1] + up * age - 9 * age * age), HIT[2] + Math.sin(a) * out * age);
        m.rotation.set(age * 6 * seeded(i + 1), age * 5, i);
        // Thin shards of different shapes, shrinking as they fall.
        const bit = (0.2 + seeded(i + 2) * 0.45) * (1 - age / 3);
        m.scale.set(bit * (1 + seeded(i + 15) * 1.6), bit * 0.35, bit); m.updateMatrix(); d.setMatrixAt(i, m.matrix);
      }
      d.instanceMatrix.needsUpdate = true;
    }
    const s = smoke.current;
    if (s) {
      s.visible = lost;
      for (let i = 0; s.visible && i < s.count; i++) {
        const k = (seeded(i + 3) + t * 0.09) % 1;
        m.position.set(BASE_X - 3 + seeded(i + 13) * 7 + k * 7, 3 + k * 24, seeded(i + 23) * 8 - 4);
        m.rotation.set(0, 0, 0); m.scale.setScalar((0.5 + k * 2.6) * (k > 0.85 ? (1 - k) / 0.15 : 1)); m.updateMatrix(); s.setMatrixAt(i, m.matrix);
      }
      s.instanceMatrix.needsUpdate = true;
    }
  });
  return (
    <>
      <pointLight ref={ours} position={[BASE_X - 17, 5, 0]} intensity={0} distance={45} decay={2} />
      <pointLight ref={theirs} position={[BASE_X + 1, 9, 7]} intensity={0} distance={45} decay={2} />
      <pointLight ref={light} color="#ffb04a" intensity={0} distance={70} decay={2} />
      <mesh ref={ball} visible={false}><sphereGeometry args={[1, 20, 16]} /><meshBasicMaterial color="#ffcf6b" transparent blending={THREE.AdditiveBlending} depthWrite={false} /></mesh>
      <instancedMesh ref={debris} args={[undefined, undefined, 110]} visible={false} castShadow frustumCulled={false}><tetrahedronGeometry args={[1, 0]} /><meshStandardMaterial color="#64748b" emissive="#c2410c" emissiveIntensity={0.7} flatShading /></instancedMesh>
      <mesh ref={core} visible={false}><sphereGeometry args={[1, 16, 12]} /><meshBasicMaterial color="#fff6d6" transparent blending={THREE.AdditiveBlending} depthWrite={false} /></mesh>
      <mesh ref={ring} visible={false} rotation={[-Math.PI / 2, 0, 0]}><ringGeometry args={[0.88, 1, 48]} /><meshBasicMaterial color="#ffd9a0" transparent blending={THREE.AdditiveBlending} depthWrite={false} side={THREE.DoubleSide} /></mesh>
      <instancedMesh ref={sparks} args={[undefined, undefined, 90]} visible={false} frustumCulled={false}><boxGeometry args={[1, 1, 1]} /><meshBasicMaterial color="#ffd27a" transparent blending={THREE.AdditiveBlending} depthWrite={false} /></instancedMesh>
      <pointLight ref={fire} position={[BASE_X - 7, 6, 3]} color="#ff7a2f" intensity={0} distance={55} decay={2} />
      <instancedMesh ref={flames} args={[undefined, undefined, FIRES.length * 3]} visible={false} frustumCulled={false}><coneGeometry args={[0.6, 1, 7]} /><meshBasicMaterial color="#ff8a2a" transparent opacity={0.75} blending={THREE.AdditiveBlending} depthWrite={false} /></instancedMesh>
      <instancedMesh ref={smoke} args={[undefined, undefined, 26]} visible={false} frustumCulled={false}><icosahedronGeometry args={[1, 1]} /><meshStandardMaterial color="#3f4654" transparent opacity={0.28} depthWrite={false} flatShading /></instancedMesh>
    </>
  );
}

/** Cuts to a new shot when the beat changes, then follows within it. */
function Director({ live }: { live: Live }) {
  const beat = useRef<string | null | undefined>(undefined);
  const look = useMemo(() => new THREE.Vector3(), []), goal = useMemo(() => new THREE.Vector3(), []), aim = useMemo(() => new THREE.Vector3(), []);
  useFrame(({ camera }, delta) => {
    const now = live.current, shot = shotFor(now.beat, now.beatAge ?? 0, now.travel);
    goal.set(...shot.position); aim.set(...shot.look);
    const cut = beat.current !== now.beat;
    beat.current = now.beat;
    const k = cut ? 1 : 1 - Math.exp(-delta * 5);
    camera.position.lerp(goal, k); look.lerp(aim, k);
    if (now.beat === "impact" && (now.beatAge ?? 0) < 700) camera.position.y += (Math.random() - 0.5) * 0.7 * (1 - (now.beatAge ?? 0) / 700);
    camera.lookAt(look);
  });
  return null;
}

/** Reports once a frame has actually been rendered: the callback of the second frame runs after the first render. */
function Drawn({ onDrawn, onLost }: { onDrawn?: () => void; onLost?: () => void }) {
  const frames = useRef(0);
  // A lost graphics context leaves a blank canvas. Unheard once the scene is put away, which loses it on purpose.
  const canvas = useThree((s) => s.gl.domElement);
  useEffect(() => {
    if (!onLost) return;
    canvas.addEventListener("webglcontextlost", onLost);
    return () => canvas.removeEventListener("webglcontextlost", onLost);
  }, [canvas, onLost]);
  useFrame(() => { if (++frames.current === 2) onDrawn?.(); });
  return null;
}

export default function BattleScene3D(props: BattleStageProps & { onDrawn?: () => void; onLost?: () => void }) {
  const { attacker, defender, biome = "plains", improvements, troops = 1, outcome, beat } = props;
  const done = beat === "resolve" || beat === "aftermath";
  const live = useRef({ ...props, lost: false, held: false });
  live.current = { ...props, lost: done && outcome === "attacker_wins", held: done && outcome === "defender_wins" };
  const levelOf = (type: string) => (improvements ?? []).filter((i) => i.type === type).reduce((n, i) => n + (i.level ?? 1), 0);
  const [hidden, setHidden] = useState(false);
  const { shadows, dpr } = useGraphics();
  useEffect(() => {
    const see = () => setHidden(document.visibilityState === "hidden");
    document.addEventListener("visibilitychange", see);
    return () => document.removeEventListener("visibilitychange", see);
  }, []);
  const ground = BIOME_RGB[biome] ?? BIOME_RGB.plains;
  const haze = `#${rgb(ground, 0.55).lerp(new THREE.Color("#1b2340"), 0.65).getHexString()}`;
  return (
    <Canvas shadows={shadows} dpr={[Math.min(1, dpr[0]), Math.min(1.5, dpr[1])]} frameloop={hidden ? "never" : "always"} camera={{ fov: 48, near: 0.5, far: 320, position: [-6, 24, 52] }} gl={{ antialias: true, powerPreference: "high-performance" }} data-testid="battle-scene-3d">
      <color attach="background" args={[haze]} />
      <fog attach="fog" args={[haze, 55, 190]} />
      <hemisphereLight args={["#9db4ff", `#${rgb(ground, 0.5).getHexString()}`, 0.9]} />
      <directionalLight position={[-40, 22, 30]} color="#ffd29a" intensity={2.4} castShadow shadow-mapSize={[2048, 2048]} shadow-camera-left={-55} shadow-camera-right={55} shadow-camera-top={40} shadow-camera-bottom={-40} shadow-camera-far={140} shadow-bias={-0.0004} />
      <directionalLight position={[30, 18, 40]} color="#8fb0ff" intensity={1.1} />
      <directionalLight position={[50, 30, -35]} color="#ff9d6e" intensity={1.8} />
      <Terrain biome={biome} />
      <Scatter biome={biome} />
      <Staging color={attacker.color} />
      <Base live={live} color={defender.color} turrets={levelOf("turret")} shields={levelOf("shield_gen")} walls={levelOf("fortress")} />
      <Craft live={live} color={attacker.color} troops={troops} />
      <Effects live={live} />
      <Director live={live} />
      <Drawn onDrawn={props.onDrawn} onLost={props.onLost} />
    </Canvas>
  );
}
