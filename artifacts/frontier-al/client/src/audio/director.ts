/** Gathers what the player is looking at from the different parts of the game and tells the player of sounds. */
import { audio, type Cue } from "./engine";
import { sceneOf, type Scene, type SoundFacts } from "./scenes";

let facts: SoundFacts = {};
let last = "";
const key = (s: Scene) => `${s.id}|${s.bed}|${s.bedLevel}|${s.music}`;

export function hear(change: Partial<SoundFacts>): void {
  facts = { ...facts, ...change };
  const s = sceneOf(facts), k = key(s);
  if (k === last) return;
  last = k; audio.enterScene(s);
}
/** Forgets the last scene, so a page that is opened again starts its sound again. */
export function hearAgain(): void { last = ""; hear({}); }
export const cue = (name: Cue, o?: { level?: number; patient?: boolean }): void => audio.cue(name, o);

/** Said once per browser, however often the page is loaded again. */
const SAID = "frontier:audio-said";
export function onceFor(id: string): boolean {
  let said: string[] = [];
  try { said = JSON.parse(window.localStorage.getItem(SAID) ?? "[]") as string[]; } catch { /* start again */ }
  if (!Array.isArray(said)) said = [];
  if (said.includes(id)) return false;
  try { window.localStorage.setItem(SAID, JSON.stringify([...said, id].slice(-80))); } catch { /* this visit only */ }
  return true;
}
export function resetDirectorForTests(): void { facts = {}; last = ""; }

/** The sound of one beat of a battle; the quiet beats have none. */
export function beatCue(kind: string): Cue | null {
  return kind === "launch" || kind === "impact" || kind === "swing" || kind === "resolve" ? kind : null;
}
