/** What the player wants to hear. Kept in this browser; every change is audible at once. */
import { useSyncExternalStore } from "react";

/** The lines of the mixer in the sound engine. */
export const CATEGORIES = ["music", "voice", "ambience", "interface", "battle"] as const;
export type Category = (typeof CATEGORIES)[number];
/** Every volume with a switch. "effects" stands over ambience, interface and battle. */
export const CHANNELS = ["music", "effects", "voice", "ambience", "interface", "battle"] as const;
export type Channel = (typeof CHANNELS)[number];
export type Levels = Record<"master" | Channel, number>;
export interface AudioSettings { levels: Levels; off: Record<Channel, boolean>; muted: boolean; muteUnfocused: boolean; /** Show the words of what is spoken. */ subtitles: boolean }

const ON: Record<Channel, boolean> = { music: false, effects: false, voice: false, ambience: false, interface: false, battle: false };
export const DEFAULTS: AudioSettings = { levels: { master: 0.9, music: 0.75, effects: 1, voice: 0.85, ambience: 0.7, interface: 0.65, battle: 0.75 }, off: ON, muted: false, muteUnfocused: true, subtitles: true };

export type PresetId = "cinematic" | "balanced" | "quiet" | "ambient";
export const PRESETS: Record<PresetId, { label: string; help: string; levels: Levels; off: Record<Channel, boolean> }> = {
  cinematic: { label: "Cinematic", help: "Music and battles up front.", levels: { master: 1, music: 0.9, effects: 1, voice: 0.95, ambience: 0.8, interface: 0.6, battle: 0.95 }, off: ON },
  balanced: { label: "Balanced", help: "Everything in its place.", levels: DEFAULTS.levels, off: ON },
  quiet: { label: "Quiet Commander", help: "Soft, for playing next to something else.", levels: { master: 0.7, music: 0.45, effects: 1, voice: 0.6, ambience: 0.45, interface: 0.5, battle: 0.5 }, off: ON },
  ambient: { label: "Ambient Only", help: "The planet and your settlement, no music and no voice.", levels: { master: 0.8, music: 0.6, effects: 1, voice: 0.6, ambience: 0.8, interface: 0.4, battle: 0.5 }, off: { ...ON, music: true, voice: true } },
};

const EVERY = ["master", ...CHANNELS] as const;
export function presetOf(s: AudioSettings): PresetId | null {
  return (Object.keys(PRESETS) as PresetId[]).find((id) => EVERY.every((k) => PRESETS[id].levels[k] === s.levels[k]) && CHANNELS.every((c) => PRESETS[id].off[c] === s.off[c])) ?? null;
}

const level = (v: unknown, or: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : or);
/** Reads what was saved, and replaces anything missing or damaged. */
export function parseSettings(raw: string | null): AudioSettings {
  let o: Partial<AudioSettings> = {};
  try { const p: unknown = JSON.parse(raw ?? "{}"); if (p && typeof p === "object") o = p as Partial<AudioSettings>; } catch { /* damaged: defaults */ }
  return {
    levels: Object.fromEntries(EVERY.map((k) => [k, level(o.levels?.[k], DEFAULTS.levels[k])])) as Levels,
    off: Object.fromEntries(CHANNELS.map((c) => [c, o.off?.[c] === true])) as Record<Channel, boolean>,
    muted: o.muted === true, muteUnfocused: o.muteUnfocused !== false, subtitles: o.subtitles !== false,
  };
}

/** Sliders follow the ear: halfway sounds about half as loud. */
export const gainOf = (v: number): number => v * v;
const own = (s: AudioSettings, c: Channel) => (s.off[c] ? 0 : gainOf(s.levels[c]));
export const categoryGain = (s: AudioSettings, c: Category): number => (c === "music" || c === "voice" ? own(s, c) : own(s, c) * own(s, "effects"));
export const masterGain = (s: AudioSettings): number => (s.muted ? 0 : gainOf(s.levels.master));

const KEY = "frontier:audio";
const stored = () => { try { return window.localStorage.getItem(KEY); } catch { return null; } };
let state: AudioSettings = typeof window === "undefined" ? DEFAULTS : parseSettings(stored());
const listeners = new Set<() => void>();

export const getSettings = (): AudioSettings => state;
export function changeSettings(change: Partial<AudioSettings>): void {
  state = { ...state, ...change };
  try { window.localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* this visit only */ }
  listeners.forEach((l) => l());
}
export const setLevel = (k: "master" | Channel, v: number) => changeSettings({ levels: { ...state.levels, [k]: level(v, state.levels[k]) } });
export const setOff = (c: Channel, off: boolean) => changeSettings({ off: { ...state.off, [c]: off } });
export const applyPreset = (id: PresetId) => changeSettings({ levels: PRESETS[id].levels, off: PRESETS[id].off, muted: false });
export const restoreDefaults = () => changeSettings(DEFAULTS);
export const onSettings = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const useAudioSettings = (): AudioSettings => useSyncExternalStore(onSettings, getSettings, getSettings);
// Another tab changed them: follow, without writing them back.
if (typeof window !== "undefined") window.addEventListener?.("storage", (e) => { if (e.key === KEY) { state = parseSettings(e.newValue); listeners.forEach((l) => l()); } });
