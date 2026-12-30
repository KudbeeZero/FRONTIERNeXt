/**
 * The sound of the player's own battles on the planet, on the same clock as the picture. Battles between others are
 * seen but not heard: the planet is never quiet for long otherwise. Which sound a beat has is `beatCue`; how loud, and
 * whether at all, is the player's Battle volume.
 */
import { useEffect, useRef } from "react";
import { onCinematic, type CinematicHandle } from "@/lib/battle/cinematicBus";
import { beatAt } from "@shared/battle-sequence";
import { beatCue, cue } from "@/audio/director";
import { useVisualPrefs } from "@/hooks/useVisualPrefs";

export function BattleSoundLayer() {
  const prefs = useVisualPrefs();
  const enabledRef = useRef(false);
  enabledRef.current = prefs.battleCinematics;

  useEffect(() => {
    let raf = 0;
    let current: { handle: CinematicHandle; lastKind: string | null } | null = null;

    const tick = () => {
      if (current) {
        const elapsed = Date.now() - current.handle.startMs;
        const kind = beatAt(current.handle.seq, elapsed)?.beat.kind ?? null;
        if (kind && kind !== current.lastKind) {
          current.lastKind = kind;
          // The swing only sounds when it actually decided the battle.
          if (enabledRef.current && (kind !== "swing" || current.handle.seq.swingDecided)) {
            const sound = beatCue(kind);
            if (sound) cue(sound);
          }
        }
        if (elapsed >= current.handle.seq.durationMs) current = null;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);

    const unsub = onCinematic((handle) => {
      if (handle.involvesPlayer) current = { handle, lastKind: null };
    });
    return () => {
      cancelAnimationFrame(raf);
      unsub();
    };
  }, []);

  return null;
}
