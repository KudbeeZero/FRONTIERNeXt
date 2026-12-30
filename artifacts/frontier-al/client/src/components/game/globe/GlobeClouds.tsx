/**
 * A thin, slowly drifting cloud layer. The pattern is generated once when the
 * globe loads: the shipped cloud image has a transparency checkerboard painted
 * into it and cannot be used.
 */
import * as THREE from "three";
import { useEffect, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import { GLOBE_RADIUS } from "@/lib/globe/globeConstants";
import { detailAt } from "@/lib/globe/lod";
import { CLOUD_HEIGHT, CLOUD_WIDTH, cloudPattern } from "@/lib/globe/cloudPattern";

/** Seconds the layer takes to appear once its pattern is ready. */
const APPEAR_S = 1.5;

function textureOf(data: Uint8Array<ArrayBuffer>): THREE.DataTexture {
  const texture = new THREE.DataTexture(data, CLOUD_WIDTH, CLOUD_HEIGHT);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.wrapS = THREE.RepeatWrapping;
  texture.needsUpdate = true;
  return texture;
}

export function GlobeClouds() {
  const [texture, setTexture] = useState<THREE.DataTexture | null>(null);
  const shown = useRef(0);
  const mesh = useRef<THREE.Mesh>(null);
  const material = useRef<THREE.MeshBasicMaterial>(null);
  useEffect(() => {
    let here = true, made: THREE.DataTexture | null = null;
    void cloudPattern().then((data) => { if (here) setTexture((made = textureOf(data))); });
    return () => { here = false; made?.dispose(); };
  }, []);

  useFrame(({ camera }, delta) => {
    if (!mesh.current || !material.current) return;
    shown.current = Math.min(1, shown.current + delta / APPEAR_S);
    const opacity = detailAt(camera.position.length()).clouds * shown.current;
    mesh.current.visible = opacity > 0.01;
    material.current.opacity = opacity;
    mesh.current.rotation.y += delta * 0.006;
  });

  if (!texture) return null;
  return (
    <mesh ref={mesh} renderOrder={0}>
      <sphereGeometry args={[GLOBE_RADIUS * 1.009, 64, 32]} />
      <meshBasicMaterial ref={material} map={texture} transparent depthWrite={false} />
    </mesh>
  );
}
