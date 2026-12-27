/** The 3D scene where it can run; the flat one with motion reduced, without WebGL, or if the 3D one fails. */
import { Component, Suspense, lazy, useEffect, useState } from "react";
import { usePrefersReducedMotion } from "@/hooks/usePrefersReducedMotion";
import { BattleStage, StageLabels, type BattleStageProps } from "./BattleStage";

const loadScene = () => import("./BattleScene3D");
const BattleScene3D = lazy(loadScene);
/** Fetch the 3D code before it is asked for, so the first battle opens sooner. A failure shows when it is used. */
export const preloadScene = () => { void loadScene().catch(() => {}); };

/** Longer than this without a picture and the flat scene takes over. */
const SLOW_MS = 6_000;

function webglAvailable(): boolean {
  if (typeof document === "undefined") return false;
  try {
    const gl = document.createElement("canvas").getContext("webgl2");
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
    return !!gl;
  } catch {
    return false;
  }
}

class Fallback extends Component<{ onFail: () => void; children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch() { this.props.onFail(); }
  render() { return this.state.failed ? null : this.props.children; }
}

/** `onReady` fires once there is a picture: playback waits for it, so no beat plays over a blank stage. */
export function BattleView({ onReady, ...props }: BattleStageProps & { onReady?: () => void }) {
  const still = usePrefersReducedMotion();
  const [webgl] = useState(webglAvailable);
  const flat = <BattleStage {...props} />;
  const plain = still || !webgl;
  const [drawn, setDrawn] = useState(false);
  const [gaveUp, setGaveUp] = useState<"slow" | "failed" | "lost" | null>(null);
  useEffect(() => { if (plain || gaveUp) onReady?.(); }, [plain, gaveUp]);
  useEffect(() => {
    if (plain || drawn) return;
    const t = setTimeout(() => setGaveUp((g) => g ?? "slow"), SLOW_MS);
    return () => clearTimeout(t);
  }, [plain, drawn]);
  if (plain) return flat;
  const instead = (why: "slow" | "failed" | "lost") => (
    <div className="relative h-full w-full">
      {flat}
      <p className="pointer-events-none absolute inset-x-0 top-1 text-center text-[11px] text-amber-200" role="status" data-testid="battle-flat-note">The 3D view {{ slow: "is slow to load", failed: "could not start", lost: "stopped" }[why]}: showing the flat one.</p>
    </div>
  );
  if (gaveUp) return instead(gaveUp);
  const line = <p className="absolute inset-0 flex items-center justify-center font-display uppercase tracking-[0.2em] text-slate-300 motion-safe:animate-pulse" role="status" data-testid="battle-loading">Loading the battlefield…</p>;
  // While the 3D code arrives: the same loading line, not a flash of the flat scene.
  const waiting = <div className="relative h-full w-full overflow-hidden rounded" data-testid="battle-stage" data-beat={props.beat ?? "underway"}><StageLabels {...props} />{line}</div>;
  return (
    <Fallback onFail={() => setGaveUp("failed")}>
      <Suspense fallback={waiting}>
        <div className="relative h-full w-full overflow-hidden rounded" role="img" aria-label={`${props.attacker.name} against ${props.defender.name}`} data-testid="battle-stage" data-beat={props.beat ?? "underway"} data-ready={drawn || undefined}>
          <BattleScene3D {...props} onLost={() => setGaveUp("lost")} onDrawn={() => { setDrawn(true); onReady?.(); }} />
          <StageLabels {...props} />
          {!drawn && line}
        </div>
      </Suspense>
    </Fallback>
  );
}
