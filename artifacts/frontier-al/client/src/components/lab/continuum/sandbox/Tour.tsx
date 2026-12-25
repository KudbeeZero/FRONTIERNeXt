/** A guided walk through both territories. Each button calls the same local server the free controls call. */
import type { ShadowAction, ShadowScenario } from "@shared/continuumShadow";
import { Button } from "@/components/ui/button";

export type TourRun = { kind: "reset"; scenario: ShadowScenario } | { kind: "act"; action: ShadowAction } | { kind: "replay" } | { kind: "restart" } | { kind: "look" };
const wait = (ms: number): TourRun => ({ kind: "act", action: { kind: "wait", ms } });

export const TOUR: { title: string; button: string; look: string; run: TourRun }[] = [
  { title: "Meet the quiet territory", button: "Start the quiet territory", look: "Buildings, power and the five stores. The history is empty.", run: { kind: "reset", scenario: "quiet" } },
  { title: "Step away for 20 minutes", button: "Wait 20 minutes", look: "The timeline shows one stretch of production and its rate. Compare the two bars in each store.", run: wait(1_200_000) },
  { title: "Upgrade the yield", button: "Upgrade yield", look: "No time passes. Read 'Do Frontier and the engine agree?' to see whether either side changed what was already earned.", run: { kind: "act", action: { kind: "yield-upgrade" } } },
  { title: "Compare the two sides", button: "Show both side by side", look: "'Stored now' lists Frontier's amount beside the engine's for every resource. Open a row for the exact fractions.", run: { kind: "look" } },
  { title: "Replay the history", button: "Replay", look: "The same events on a new territory. The message under the controls says whether it ended identical.", run: { kind: "replay" } },
  { title: "Collect", button: "Collect", look: "The stores empty into the inventory. Check the 'Collected since the start' rows.", run: { kind: "act", action: { kind: "collect" } } },
  { title: "Stay away a week", button: "Wait 7 days", look: "Look for amber in the timeline: production lost because a store was full.", run: wait(7 * 86_400_000) },
  { title: "Restart the engine", button: "Restart engine", look: "The engine process is replaced. The history and the amounts should still be there.", run: { kind: "restart" } },
  { title: "Now the busy hub", button: "Start the busy hub", look: "A developed base with more buildings. Same rules.", run: { kind: "reset", scenario: "hub" } },
  { title: "One hour at the hub", button: "Wait 1 hour", look: "Higher rates fill the stores sooner.", run: wait(3_600_000) },
  { title: "Collect at the hub", button: "Collect", look: "Then read 'Quiet territory and busy hub' at the bottom.", run: { kind: "act", action: { kind: "collect" } } },
];

export function Tour({ index, busy, onIndex, onDo }: { index: number; busy: boolean; onIndex: (i: number) => void; onDo: (run: TourRun) => void }) {
  const step = TOUR[index];
  return (
    <section data-testid="tour" className="rounded-md border border-emerald-500/40 bg-emerald-950/20 p-3 text-xs">
      <p className="uppercase tracking-wide text-muted-foreground">Guided tour · Step {index + 1} of {TOUR.length}</p>
      <p className="text-sm font-bold">{step.title}</p>
      <p className="text-muted-foreground">{step.look}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <Button data-testid="tour-do" size="sm" disabled={busy} onClick={() => onDo(step.run)}>{step.button}</Button>
        <Button data-testid="tour-back" size="sm" variant="ghost" disabled={index === 0} onClick={() => onIndex(index - 1)}>Back</Button>
        <Button data-testid="tour-next" size="sm" variant="outline" disabled={index === TOUR.length - 1} onClick={() => onIndex(index + 1)}>Next step</Button>
      </div>
    </section>
  );
}
