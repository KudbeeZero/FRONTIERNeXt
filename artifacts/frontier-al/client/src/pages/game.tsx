import { GameLayout } from "@/components/game/GameLayout";
import { IntroCinematic } from "@/components/game/IntroCinematic";
import { FactionSelectGate } from "@/components/game/FactionSelectGate";
import { usePageSound } from "@/hooks/useGameSound";
import { DevSessionGuard } from "@/components/game/DevSessionGuard";

export default function GamePage() {
  usePageSound();
  return (
    <>
      {/* Entry cinematic (replaces the old launch counter) → faction-select gate →
          game. All three are page-level overlays; none touch the globe/combat
          canvas. The cinematic and gate each show once and remember. */}
      <DevSessionGuard />
      <IntroCinematic />
      <FactionSelectGate />
      <GameLayout />
      {/* The "AI Battle Test" banner (ObjectiveHud) was retired 2026-12-23: its goal,
          clearing every rival outpost, cannot be reached while AI factions expand,
          and it polled /api/factions every 30 s. The rivalry math stays in
          shared/battleObjective.ts for War Room campaigns (docs/OBJECTIVE_BANNER_RETIREMENT.md). */}
    </>
  );
}
