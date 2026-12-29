/** One step of the history, opened: when it happened, the rates in force until then, and what each side gained. */
import { TERRITORY_RESOURCES } from "@shared/territory";
import type { ShadowStep } from "@shared/continuumShadow";
import { Badge } from "./Badge";
import { elapsed } from "./elapsed";

/** What Frontier's amounts moved by in a step that took no time: only a rate applied to the past can do that. */
export const movedPastTime = ({ interval: i }: ShadowStep) => (i && i.fromMs === i.toMs ? i.gained.filter((g) => g.frontier.num !== "0") : []);

export function StepInspector({ step, startedAtMs, fixture }: { step: ShadowStep; startedAtMs: string; fixture: boolean }) {
  const at = (ms: string) => elapsed(Number(ms) - Number(startedAtMs));
  const i = step.interval;
  const past = movedPastTime(step);
  return (
    <details className="border-b border-border/40 py-1 text-xs">
      <summary className="cursor-pointer">
        <span className="font-mono text-muted-foreground">{at(step.atMs)}</span> {step.label} <Badge verdict={fixture ? "missing" : step.verdict} />
        {step.refused && <span className="text-amber-300"> refused: {step.refused}</span>}
        {step.firstDifference && !fixture && step.verdict === "different" && <span className="text-red-300"> first differs: {step.firstDifference}</span>}
      </summary>
      {i && (
        <div className="space-y-0.5 pt-1 font-mono text-[10px]">
          <p className="text-muted-foreground">From {at(i.fromMs)} to {at(i.toMs)}, lasted {elapsed(Number(i.toMs) - Number(i.fromMs)).slice(1)} · limit {i.capacity}</p>
          {TERRITORY_RESOURCES.map((r) => {
            const e = i.engine?.[r], g = i.gained.find((x) => x.name === r);
            return (
              <p key={r} className="break-words">
                {r}: Rate {i.ratesPerMinute[r].toFixed(1)}/min · {e ? <>made {e.produced.text} · <span className="text-amber-300">lost {e.overflow.text}</span> · collected {e.collected.text}</> : "no engine ledger"}
                {g && <> · gained {g.frontier.text} (engine {g.continuum?.text ?? "—"}), residual {g.difference?.text ?? "unknown"} <Badge verdict={fixture ? "missing" : g.verdict} /></>}
                {g && past.includes(g) && <span className="text-red-300"> · no time passed, yet Frontier's amount moved: Frontier changed past time</span>}
              </p>
            );
          })}
        </div>
      )}
    </details>
  );
}
