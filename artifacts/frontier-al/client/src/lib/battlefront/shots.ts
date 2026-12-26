/** Where the strike flies and where the camera stands, in scene units. Pure: the playback clock drives it. */
import type { BattleBeatKind } from "@shared/battle-sequence";

export type Vec = [number, number, number];
export const STAGING_X = -34, BASE_X = 24;

/** A climbing approach that dives at the end; lanes spread the craft side by side. */
export function craftPosition(k: number, lane: number): Vec {
  const t = Math.min(1, Math.max(0, k));
  const x = STAGING_X + (BASE_X - 8 - STAGING_X) * t;
  const y = 3 + Math.sin(Math.PI * Math.min(1, t * 0.9)) * 15 - Math.max(0, t - 0.85) * 12;
  const z = lane * 2.6 * (1 + Math.sin(Math.PI * t) * 0.6);
  return [x, Math.max(2.5, y), z];
}

export interface Shot { position: Vec; look: Vec }

export function shotFor(beat: BattleBeatKind | null, beatAgeMs: number, travel: number): Shot {
  const age = beatAgeMs / 1000, lead = craftPosition(travel, 0);
  switch (beat) {
    case "muster":
    case "lock":
    case "launch": // from behind the craft, over the staging ground
      return { position: [STAGING_X - 12, 8 + age, 9], look: [lead[0] + 8, lead[1], 0] };
    case "transit": // chase
      return { position: [lead[0] - 11, lead[1] + 3.5, lead[2] + 9], look: [lead[0] + 7, lead[1] - 1.5, 0] };
    case "brace":
      return { position: [BASE_X - 24, 9, 22], look: [BASE_X - 3, 5, 0] };
    case "impact": // low, looking up at the base
      return { position: [BASE_X - 17, 2.2, 13], look: [BASE_X - 2, 6, 0] };
    case "clash":
    case "swing":
      return { position: [BASE_X - 6 + Math.sin(age) * 3, 11, 30], look: [BASE_X - 4, 4, 0] };
    case "resolve":
    case "aftermath": { // slow orbit
      const a = 2.4 + age * 0.12;
      return { position: [BASE_X + Math.cos(a) * 27, 13, Math.sin(a) * 27], look: [BASE_X, 4, 0] };
    }
    default: // the battle is still running: the whole approach
      return { position: [-6, 24, 52], look: [-2, 5, 0] };
  }
}

/** How far through its blast the fireball is, or null. Only the recorded impact explodes: an exchange of fire has no record of its own. */
export function blastAt(beat: BattleBeatKind | null, beatAgeMs: number): number | null {
  return beat === "impact" && beatAgeMs < 1_100 ? Math.max(0, beatAgeMs / 1_100) : null;
}
