/** What the soundtrack page plays: the pieces in the order of the story, and one player for them. */
import { useEffect, useRef, useState } from "react";
import { audio, type Entry } from "@/audio/engine";
import { gainOf, getSettings, onSettings } from "@/audio/settings";

export const ACTS: readonly { title: string; about: string; tracks: readonly string[] }[] = [
  { title: "Arrival", about: "The first sight of the planet, and the promise of it.", tracks: ["a-world-awakens", "the-last-frontier", "beneath-alien-skies", "the-quiet-distance"] },
  { title: "A place of your own", about: "The base, the command, the people you train and the things you trade.", tracks: ["first-settlement", "the-commanders-oath", "architects-of-tomorrow", "forged-in-steel", "the-living-economy"] },
  { title: "War", about: "It gathers, it breaks, and you hold or you do not.", tracks: ["gathering-storm", "worlds-at-war", "hold-the-line", "against-all-odds"] },
  { title: "What is left", about: "Each of these is heard once, when something is decided.", tracks: ["rise-of-a-civilization", "what-remains", "beyond-the-horizon"] },
];
export const ORDER: readonly string[] = ACTS.flatMap((a) => a.tracks);
export const nextOf = (id: string, step: 1 | -1): string | null => ORDER[ORDER.indexOf(id) + step] ?? null;
export const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

export interface Album {
  id: string | null; paused: boolean; at: number; failed: ReadonlySet<string>;
  play(id: string): void; pause(): void; stop(): void; seek(seconds: number): void;
}

/** One piece at a time. Starting one silences the game's own sound, so two never play together. */
export function useAlbum(entries: readonly Entry[] | null, onStart: () => void): Album {
  const el = useRef<HTMLAudioElement | null>(null), list = useRef(entries); list.current = entries;
  const [now, setNow] = useState<{ id: string; paused: boolean } | null>(null);
  const [at, setAt] = useState(0);
  const [failed, setFailed] = useState<ReadonlySet<string>>(new Set());
  const volume = () => { const s = getSettings(); return s.muted || s.off.music ? 0 : gainOf(s.levels.master) * gainOf(s.levels.music); };
  const let_go = () => { const a = el.current; el.current = null; if (a) { a.ontimeupdate = a.onended = a.onerror = null; a.pause(); a.removeAttribute("src"); a.load(); } };
  useEffect(() => { const off = onSettings(() => { if (el.current) el.current.volume = volume(); }); return () => { off(); let_go(); }; }, []);

  const stop = () => { let_go(); setNow(null); setAt(0); };
  const play = (id: string): void => {
    if (now?.id === id && el.current) { void el.current.play().catch(() => {}); setNow({ id, paused: false }); return; }
    const e = list.current?.find((x) => x.id === id); if (!e) return;
    let_go(); audio.silence(); onStart(); setAt(0);
    const a = new Audio(`/audio/${e.file}`); a.volume = volume(); el.current = a;
    a.ontimeupdate = () => setAt(a.currentTime);
    a.onended = () => { const next = nextOf(id, 1); if (next) start.current(next); else stop(); };
    a.onerror = () => { setFailed((f) => new Set(f).add(id)); stop(); };
    void a.play().catch(() => {}); setNow({ id, paused: false });
  };
  // The end of a piece starts the next with what is true then, not when the first was started.
  const start = useRef(play); start.current = play;
  return {
    id: now?.id ?? null, paused: now?.paused ?? false, at, failed, play, stop,
    pause: () => { el.current?.pause(); setNow((n) => n && { ...n, paused: true }); },
    seek: (s) => { if (el.current) { el.current.currentTime = s; setAt(s); } },
  };
}
