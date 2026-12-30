/**
 * Which music and which surroundings belong to what the player is looking at. Pure: facts in, one scene out.
 * Only facts the player can already see on screen come in here, so the sound never gives anything away.
 */
import type { Archetype } from "@shared/commanderGenesisCatalog";

export type MapLevel = "planet" | "region" | "settlement";
export interface SoundFacts {
  /** The opening screen, once the player has asked for it with sound. */
  opening?: boolean;
  /** The faction picker. */
  choosing?: boolean;
  /** The introduction of the commander, and the doctrine being looked at. */
  ceremony?: "meeting" | "doctrine" | null;
  doctrine?: Archetype | null;
  /** The section of a place that is open; null is the planet. */
  place?: string | null;
  /** The player's own base window. */
  base?: boolean;
  /** An attack on this player that the game is showing them. */
  threat?: boolean;
  /** The battle on screen, if it is the player's own. */
  battle?: { side: "attack" | "defend"; over: boolean } | null;
  level?: MapLevel;
  biome?: string | null;
}

export interface Scene {
  id: string;
  /** Played one after another. If the piece that is playing belongs to the new scene too, it simply goes on. */
  tracks: readonly string[];
  /** Silence between two pieces, in seconds. */
  pause: number;
  /** 0..1 on top of the player's own volume. */
  music: number;
  bed: string | null;
  bedLevel: number;
  /** Pieces in the same key and tempo change places in the middle of the phrase. */
  aligned?: boolean;
  /** A long stay: pieces are drawn by these weights without early repeats, with a longer quiet now and then. */
  weights?: Readonly<Record<string, number>>;
  /** Louder recordings are turned down to this loudness (LUFS), so a change of piece is not a change of volume. */
  loudness?: number;
}

const scene = (id: string, tracks: readonly string[], bed: string | null, o: Partial<Scene> = {}): Scene => ({ id, tracks, bed, pause: 6, music: 1, bedLevel: 1, ...o });

/** How alert things are, from peace to a battle on screen. */
export type WarLevel = 0 | 1 | 2 | 3 | 4;
export function warLevel(f: SoundFacts): WarLevel {
  if (f.battle) return f.battle.over ? 4 : 3;
  if (f.threat) return 2;
  return f.place && WAR_ROOMS.has(f.place) ? 1 : 0;
}
const WAR_ROOMS = new Set(["war-room", "war-table", "battlefront"]);

export const PLANET = ["beneath-alien-skies", "the-quiet-distance"] as const;
const PLACES: Record<string, Scene> = {
  academy: scene("academy", ["architects-of-tomorrow"], "headquarters", { bedLevel: 0.6 }),
  armory: scene("armory", ["forged-in-steel"], "workshop"),
  market: scene("market", ["the-living-economy"], "settlement", { bedLevel: 0.35, pause: 10 }),
  headquarters: scene("headquarters", ["the-commanders-oath"], "headquarters"),
  // Where a player stays longest, so it has the most music: its own piece first, then the calm ones.
  settlement: scene("settlement", ["first-settlement", "the-living-economy", "architects-of-tomorrow", "the-quiet-distance", "beneath-alien-skies"], "settlement", {
    pause: 14, loudness: -21, weights: { "first-settlement": 3, "the-living-economy": 2, "architects-of-tomorrow": 2, "the-quiet-distance": 2, "beneath-alien-skies": 1 },
  }),
};
/** Sections that share one room, and so one piece of music. */
const ROOM: Record<string, keyof typeof PLACES> = { overview: "headquarters", officers: "headquarters", doctrine: "headquarters", academy: "academy", armory: "armory", trade: "market", markets: "market", economics: "market", inventory: "settlement" };

export function bedFor(level: MapLevel | undefined, biome: string | null | undefined): string {
  if (!level || level === "planet") return "space";
  if (biome === "tundra") return "tundra";
  if (biome === "water" || biome === "swamp") return "water";
  if (biome === "desert" || biome === "volcanic") return "heat";
  return biome ? "plains" : "space";
}

export function sceneOf(f: SoundFacts): Scene {
  if (f.opening) return scene("opening", ["a-world-awakens", "the-last-frontier"], null, { pause: 2 });
  if (f.ceremony === "doctrine" && f.doctrine) return scene(`oath-${f.doctrine}`, [`oath-${f.doctrine}`], "headquarters", { aligned: true, pause: 0, bedLevel: 0.5 });
  if (f.ceremony) return scene("meeting", ["the-commanders-oath"], "headquarters", { music: 0.7, bedLevel: 0.6 });
  if (f.choosing) return scene("choosing", ["the-last-frontier", "a-world-awakens"], "space");
  const war = warLevel(f);
  if (war === 3) return f.battle!.side === "defend" ? scene("defence", ["hold-the-line", "against-all-odds"], "front", { pause: 0 }) : scene("battle", ["worlds-at-war", "against-all-odds"], "front", { pause: 0 });
  // The battle is over: the result has its own piece, then it is quiet until the player goes somewhere else.
  if (war === 4) return scene("aftermath", [], "front", { bedLevel: 0.5 });
  if (war === 2) return scene("threat", ["gathering-storm"], f.place ? "front" : bedFor(f.level, f.biome), { pause: 8 });
  if (war === 1) return scene("war-room", ["gathering-storm"], "headquarters", { music: 0.85, bedLevel: 0.7 });
  const room = f.place ? ROOM[f.place] : f.base ? "settlement" : undefined;
  if (room) return PLACES[room];
  if (f.level === "settlement") return scene("ground", PLANET, bedFor(f.level, f.biome), { pause: 30 });
  return scene("planet", PLANET, bedFor(f.level, f.biome), { pause: 30, bedLevel: f.level === "region" ? 0.8 : 0.7 });
}

/** The one sound for a group of events that arrive together: the most pressing of them. */
export function cueFor(items: readonly { id: string }[]): { cue: "threat" | "chapter" | "built" | "notice"; id: string } | null {
  for (const [start, cue] of [["raid:", "threat"], ["chapter:", "chapter"], ["built:", "built"], ["end:", "notice"], ["trade:", "notice"], ["officer:", "notice"], ["regroup:", "notice"], ["full:", "notice"]] as const) {
    const hit = items.find((i) => i.id.startsWith(start)); if (hit) return { cue, id: hit.id };
  }
  return null;
}
