/** Tells the sound of the game where the player is. Everything else about it lives in client/src/audio. */
import { useEffect, useRef } from "react";
import { audio } from "@/audio/engine";
import { cue, hear, hearAgain } from "@/audio/director";
import type { SoundFacts } from "@/audio/scenes";

/** For a page of the game: sound starts with the first click, and ends when the page is left. */
export function usePageSound(): void {
  useEffect(() => {
    const disarm = audio.arm();
    hearAgain();
    return () => { disarm(); audio.silence(); };
  }, []);
}

export function useGameSound(facts: Required<Pick<SoundFacts, "place" | "base" | "threat" | "level" | "biome">> & { room: string | null; selected: string | null }): void {
  const { place, base, threat, level, biome, room, selected } = facts;
  useEffect(() => { hear({ place, base, threat, level, biome }); }, [place, base, threat, level, biome]);

  // Entering and leaving a place, and moving between its sections, each have one soft sound.
  const before = useRef({ room, place });
  useEffect(() => {
    const b = before.current; before.current = { room, place };
    if (b.room === room) { if (b.place !== place) cue("select"); return; }
    cue(room ? "open" : "close");
  }, [room, place]);
  const chosen = useRef(selected);
  useEffect(() => { if (chosen.current !== selected) { chosen.current = selected; if (selected) cue("territory"); } }, [selected]);
}
