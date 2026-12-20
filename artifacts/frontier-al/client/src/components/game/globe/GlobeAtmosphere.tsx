import * as THREE from "three";
import { useMemo } from "react";
import { GLOBE_RADIUS } from "@/lib/globe/globeConstants";

// How far the line of sight passes outside the planet's edge decides the
// brightness, so the glow is strongest at the limb and fades to space. No bloom.
const vertex = `
  varying vec3 vWorld;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const fragment = `
  uniform float planet;
  uniform float shell;
  varying vec3 vWorld;
  void main() {
    vec3 ray = normalize(vWorld - cameraPosition);
    float miss = length(cross(cameraPosition, ray));
    float outward = clamp((miss - planet) / (shell - planet), 0.0, 1.0);
    float glow = pow(1.0 - outward, 2.6);
    vec3 colour = mix(vec3(0.08, 0.2, 0.75), vec3(0.3, 0.72, 1.0), glow);
    gl_FragColor = vec4(colour, glow * 0.8);
  }
`;

/** A soft rim of air around the planet. */
export function GlobeAtmosphere() {
  const uniforms = useMemo(() => ({
    planet: { value: GLOBE_RADIUS },
    shell: { value: GLOBE_RADIUS * 1.13 },
  }), []);

  return (
    <mesh renderOrder={-1}>
      <sphereGeometry args={[GLOBE_RADIUS * 1.13, 64, 32]} />
      <shaderMaterial
        uniforms={uniforms}
        vertexShader={vertex}
        fragmentShader={fragment}
        transparent
        depthWrite={false}
        side={THREE.BackSide}
        blending={THREE.AdditiveBlending}
      />
    </mesh>
  );
}
