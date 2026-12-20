/**
 * A thin, slowly drifting cloud layer. The pattern is generated once when the
 * globe loads: the shipped cloud image has a transparency checkerboard painted
 * into it and cannot be used.
 */
import * as THREE from "three";
import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { GLOBE_RADIUS } from "@/lib/globe/globeConstants";
import { detailAt, ramp } from "@/lib/globe/lod";

const WIDTH = 512;
const HEIGHT = 256;

const hash = (x: number, y: number, z: number) => {
  const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
  return s - Math.floor(s);
};

function noise(x: number, y: number, z: number): number {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const ease = (t: number) => t * t * (3 - 2 * t);
  const fx = ease(x - ix), fy = ease(y - iy), fz = ease(z - iz);
  const mix = (a: number, b: number, t: number) => a + (b - a) * t;
  const plane = (dz: number) => mix(
    mix(hash(ix, iy, iz + dz), hash(ix + 1, iy, iz + dz), fx),
    mix(hash(ix, iy + 1, iz + dz), hash(ix + 1, iy + 1, iz + dz), fx),
    fy,
  );
  return mix(plane(0), plane(1), fz);
}

/** Sampled on the sphere itself, so there is no seam or pinching at the poles. */
function cloudTexture(): THREE.DataTexture {
  const data = new Uint8Array(WIDTH * HEIGHT * 4);
  for (let j = 0; j < HEIGHT; j++) {
    const phi = (j / HEIGHT) * Math.PI;
    for (let i = 0; i < WIDTH; i++) {
      const theta = (i / WIDTH) * Math.PI * 2;
      const x = Math.sin(phi) * Math.cos(theta), y = Math.cos(phi), z = Math.sin(phi) * Math.sin(theta);
      let v = 0, amplitude = 0.55, frequency = 3;
      for (let o = 0; o < 4; o++) {
        v += amplitude * noise(x * frequency, y * frequency * 1.8, z * frequency);
        amplitude *= 0.5;
        frequency *= 2.1;
      }
      data.set([255, 255, 255, Math.round(255 * ramp(0.52, 0.78, v))], (j * WIDTH + i) * 4);
    }
  }
  const texture = new THREE.DataTexture(data, WIDTH, HEIGHT);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.wrapS = THREE.RepeatWrapping;
  texture.needsUpdate = true;
  return texture;
}

export function GlobeClouds() {
  const texture = useMemo(cloudTexture, []);
  const mesh = useRef<THREE.Mesh>(null);
  const material = useRef<THREE.MeshBasicMaterial>(null);
  useEffect(() => () => texture.dispose(), [texture]);

  useFrame(({ camera }, delta) => {
    if (!mesh.current || !material.current) return;
    const opacity = detailAt(camera.position.length()).clouds;
    mesh.current.visible = opacity > 0.01;
    material.current.opacity = opacity;
    mesh.current.rotation.y += delta * 0.006;
  });

  return (
    <mesh ref={mesh} renderOrder={0}>
      <sphereGeometry args={[GLOBE_RADIUS * 1.009, 64, 32]} />
      <meshBasicMaterial ref={material} map={texture} transparent depthWrite={false} />
    </mesh>
  );
}
