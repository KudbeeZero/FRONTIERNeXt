import type * as THREE from "three";

type Program = { isReady(): boolean };
export interface Renderer {
  compile(scene: THREE.Object3D, camera: THREE.Camera, targetScene?: THREE.Scene | null): unknown;
  properties: { get(object: unknown): unknown };
}
/**
 * Prepares every material of a scene in the graphics driver's own threads. Without this the first frame asks for each
 * one in turn and the page stands still meanwhile. Never rejects, and never holds the first frame longer than `limit`.
 *
 * Not three's own compileAsync: when a material is replaced while its program is still being made, as happens when the
 * game's state arrives in between, that one throws outside its promise and never ends.
 */
export function warmShaders(gl: Renderer, scene: THREE.Object3D, camera: THREE.Camera, limit = 6_000, target: THREE.Scene | null = null): Promise<void> {
  return new Promise((resolve) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const done = () => { clearTimeout(late); clearTimeout(timer); resolve(); }, late = setTimeout(done, limit);
    try {
      const waiting = new Set(gl.compile(scene, camera, target) as Iterable<THREE.Material>);
      const look = () => {
        try {
          for (const material of waiting) {
            const program = (gl.properties.get(material) as { currentProgram?: Program }).currentProgram;
            if (!program || program.isReady()) waiting.delete(material); // no program: the material is gone, nothing to wait for
          }
        } catch { return done(); }
        if (waiting.size) timer = setTimeout(look, 10); else done();
      };
      look();
    } catch { done(); }
  });
}
