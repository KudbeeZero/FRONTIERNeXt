/**
 * client/src/components/game/IntroCinematic.tsx
 *
 * The opening screen: a slowly turning planet, the name, a short mission text, then Continue. It hands off to the
 * faction-select gate beneath it. Page-level overlay (highest z-index) with its own small scene; it never touches the
 * game's globe. Shown once per browser, skippable at any moment, still under reduced motion.
 */
import { Suspense, useEffect, useState } from "react";
import { INTRO_APPROACH_MS, introPhaseAt, introPhaseWithMusic, introSeen, markIntroSeen, factionCardBeneath } from "@/lib/introCinematic";
import { setFirstEntryOverlay } from "@/lib/firstEntry";
import { usePrefersReducedMotion } from "@/hooks/usePrefersReducedMotion";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { lazyPart } from "@/lib/missingPart";
import { Volume2 } from "lucide-react";
import { audio } from "@/audio/engine";
import { hear } from "@/audio/director";
import { commanderVoice } from "@/audio/voice";
import { useAudioSettings } from "@/audio/settings";

const IntroPlanet = lazyPart(() => import("./IntroPlanet"));

export function IntroCinematic() {
  const reduced = usePrefersReducedMotion();
  const [visible, setVisible] = useState(() => !introSeen());
  const [elapsed, setElapsed] = useState(0);

  /** The player asked for the opening with its music; the pictures then follow the bars of that piece. */
  const [scored, setScored] = useState(false);
  const [bar, setBar] = useState<number | null>(null);
  const silent = useAudioSettings();
  const canPlay = !scored && !silent.muted && !silent.off.music;

  const playWithMusic = () => {
    // The clock starts again with the press: without music the pictures still play from the beginning.
    hear({ opening: true }); setScored(true); setBar(0); setElapsed(0);
    void audio.unlock().then(() => commanderVoice.passage(["intro.welcome.001", "intro.planet-reveal.001", "intro.world.001", "intro.mission.001"]));
  };
  // The music leads. Without it (no file, no sound device) the screen goes on by the clock, so nobody waits in the dark.
  useEffect(() => {
    if (!visible || !scored) return;
    const began = Date.now(), timer = setInterval(() => {
      const s = audio.status();
      if (s.music === "a-world-awakens" && s.at > 0) setBar(s.at);
      else if (Date.now() - began > 2500 && !(s.music === "a-world-awakens" && s.at > 0)) { setBar(null); clearInterval(timer); }
    }, 100);
    return () => clearInterval(timer);
  }, [visible, scored]);

  const finish = () => {
    // The piece goes on under the faction picker: leaving the opening never cuts it off.
    hear({ opening: false }); commanderVoice.stop();
    markIntroSeen();
    setVisible(false);
  };

  // Two moments matter: the name, then the mission text. No per-frame work here.
  useEffect(() => {
    if (!visible) return;
    const timers = [900, INTRO_APPROACH_MS].map((ms) => setTimeout(() => setElapsed(ms), ms));
    return () => timers.forEach(clearTimeout);
  }, [visible, scored]);

  // While the intro plays, the Commander ceremony waits (lib/firstEntry).
  useEffect(() => {
    setFirstEntryOverlay("intro", visible);
    return () => setFirstEntryOverlay("intro", false);
  }, [visible]);

  if (!visible) return null;

  const phase = bar === null || reduced ? introPhaseAt(elapsed, reduced) : introPhaseWithMusic(bar, audio.entry("a-world-awakens")?.cues);

  // A click anywhere on the intro ends it, and a click over a faction card also picks that card, so one click both
  // dismisses the intro and selects the faction (audit C1; owner 2026-12-25). The intro is opaque and covers the
  // faction picker for its whole run; before this, a player's click on a card was swallowed.
  const onLayerClick = (e: { clientX?: number; clientY?: number; currentTarget?: unknown }) => {
    const card = factionCardBeneath(
      typeof document === "undefined" ? undefined : document,
      e.currentTarget as { style: { pointerEvents: string } } | undefined,
      Number(e.clientX),
      Number(e.clientY),
    );
    finish();
    card?.click();
  };

  return (
    <div
      onClick={onLayerClick}
      role="dialog" aria-label="Frontier" data-testid="intro" data-phase={phase}
      className="fixed inset-0 z-[300] cursor-pointer overflow-hidden bg-[radial-gradient(circle_at_50%_120%,#0a1230_0%,#050818_55%,#01030a_100%)] text-slate-100"
    >
      {/* The planet is decoration: without 3D the screen still works. */}
      <div aria-hidden className={`absolute inset-0 transition-opacity duration-[2000ms] ${phase === "ignition" ? "opacity-0" : "opacity-100"}`}>
        <ErrorBoundary fallback={<span />}><Suspense fallback={null}><IntroPlanet still={reduced} /></Suspense></ErrorBoundary>
      </div>
      <div aria-hidden className="absolute inset-0 bg-[linear-gradient(to_top,rgba(1,3,10,0.94)_8%,rgba(1,3,10,0.55)_38%,transparent_68%)]" />

      <div className="absolute inset-x-0 bottom-0 flex flex-col items-center px-6 pb-[max(2.5rem,7vh)] text-center">
        {(phase === "approach" || phase === "briefing") && (
          <h1 className="intro-logo pl-[0.22em] font-display text-[clamp(2.4rem,8vw,5.5rem)] font-bold leading-none text-white drop-shadow-[0_0_30px_rgba(80,130,255,0.6)]">FRONTIER</h1>
        )}
        <div className={`mt-4 transition-opacity duration-1000 ${phase === "briefing" ? "opacity-100" : "opacity-0"}`}>
          <p className="text-base text-sky-100 sm:text-xl">A living planet. Rival powers. Your civilization.</p>
          <p className="mx-auto mt-3 max-w-xl text-sm leading-relaxed text-slate-300 sm:text-base">
            Establish your territory. Command your forces. Shape the future of a world that never stops evolving.
          </p>
        </div>
        <div className="mt-6 flex min-h-12 items-center gap-3">
          {phase === "briefing" ? (
            <button
              type="button" autoFocus data-testid="intro-continue"
              onClick={(e) => { e.stopPropagation(); finish(); }}
              className="min-h-12 rounded-lg bg-amber-100 px-8 text-base font-bold text-slate-950 hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-200"
            >
              Continue
            </button>
          ) : (
            <button
              type="button" data-testid="intro-skip"
              onClick={(e) => { e.stopPropagation(); finish(); }}
              className="min-h-11 rounded-lg border border-white/25 px-5 text-sm text-white/75 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-200"
            >
              Skip ▶
            </button>
          )}
          {canPlay && (
            <button
              type="button" data-testid="intro-sound"
              onClick={(e) => { e.stopPropagation(); playWithMusic(); }}
              className="flex min-h-11 items-center gap-2 rounded-lg border border-white/25 px-5 text-sm text-white/85 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-200"
            >
              <Volume2 className="h-4 w-4" aria-hidden /> Play with music
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
