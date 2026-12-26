/** The 3D scene where it can run; the flat one with motion reduced, without WebGL, or if the 3D one fails. */
import { Component, Suspense, lazy, useState } from "react";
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

class Fallback extends Component<{ flat: React.ReactNode; children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? this.props.flat : this.props.children; }
}

export function BattleView(props: BattleStageProps) {
  const still = usePrefersReducedMotion();
  const [webgl] = useState(webglAvailable);
  const flat = <BattleStage {...props} />;
  if (still || !webgl) return flat;
  return (
    <Fallback flat={flat}>
      <Suspense fallback={flat}>
        <div className="relative h-full w-full overflow-hidden rounded" role="img" aria-label={`${props.attacker.name} against ${props.defender.name}`} data-testid="battle-stage" data-beat={props.beat ?? "underway"}>
          <BattleScene3D {...props} />
          <StageLabels {...props} />
        </div>
      </Suspense>
    </Fallback>
  );
}
