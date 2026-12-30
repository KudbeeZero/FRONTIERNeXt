/**
 * What the ground round a settlement looks like, from the plot's real terrain. The painted planet is only a picture and
 * does not follow the plots, so a base on plains could stand on painted sea. Seen from close up the plot decides.
 */
import * as THREE from "three";
import type { BiomeType } from "@shared/schema";

export const GROUND: Record<BiomeType, { colour: string; land: number }> = {
  plains: { colour: "#8f9a4e", land: 1 },
  forest: { colour: "#47693a", land: 1 },
  swamp: { colour: "#56663f", land: 1 },
  desert: { colour: "#c49a5f", land: 1 },
  mountain: { colour: "#807b74", land: 1 },
  tundra: { colour: "#b4bfc4", land: 1 },
  volcanic: { colour: "#4a3a35", land: 1 },
  water: { colour: "#1f6f96", land: 0 },
};

export interface GroundSite { id?: string; direction: THREE.Vector3; biome: BiomeType }

/** The site nearest to what the camera stands over, or the one that is being visited. */
export function nearestSite(sites: readonly GroundSite[], camera: THREE.Vector3, visiting?: string): GroundSite | null {
  let best: GroundSite | null = null, closest = -Infinity;
  for (const site of sites) {
    if (visiting && site.id === visiting) return site;
    const d = site.direction.dot(camera);
    if (d > closest) { closest = d; best = site; }
  }
  return best;
}
