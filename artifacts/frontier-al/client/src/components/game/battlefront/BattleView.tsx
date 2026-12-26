/** The 3D scene where it can run; the flat one with motion reduced, without WebGL, or if the 3D one fails. */
import { Component, Suspense, lazy, useEffect, useState } from "react";
import { usePrefersReducedMotion } from "@/hooks/usePrefersReducedMotion";
import { BattleStage, StageLabels, type BattleStageProps } from "./BattleStage";

const BattleScene3D = lazy(() => import("./BattleScene3D"));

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

class Fallback extends Component<{ flat: React.ReactNode; onFail?: () => void; children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch() { this.props.onFail?.(); }
  render() { return this.state.failed ? this.props.flat : this.props.children; }
}

/** `onReady` fires once there is a picture: playback waits for it, so no beat plays over a blank stage. */
export function BattleView({ onReady, ...props }: BattleStageProps & { onReady?: () => void }) {
  const still = usePrefersReducedMotion();
  const [webgl] = useState(webglAvailable);
  const flat = <BattleStage {...props} />;
  const plain = still || !webgl;
  const [drawn, setDrawn] = useState(false);
  useEffect(() => { if (plain) onReady?.(); }, [plain]);
  if (plain) return flat;
  const line = <p className="absolute inset-0 flex items-center justify-center font-display uppercase tracking-[0.2em] text-slate-300 motion-safe:animate-pulse" role="status" data-testid="battle-loading">Loading the battlefield…</p>;
  // While the 3D code arrives: the same loading line, not a flash of the flat scene.
  const waiting = <div className="relative h-full w-full overflow-hidden rounded" data-testid="battle-stage" data-beat={props.beat ?? "underway"}><StageLabels {...props} />{line}</div>;
  return (
    <Fallback flat={flat} onFail={onReady}>
      <Suspense fallback={waiting}>
        <div className="relative h-full w-full overflow-hidden rounded" role="img" aria-label={`${props.attacker.name} against ${props.defender.name}`} data-testid="battle-stage" data-beat={props.beat ?? "underway"}>
          <BattleScene3D {...props} onDrawn={() => { setDrawn(true); onReady?.(); }} />
          <StageLabels {...props} />
          {!drawn && line}
        </div>
      </Suspense>
    </Fallback>
  );
}
