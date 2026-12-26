/** The quiet territory beside the busy hub, from the views this browser tab received. Correctness first; speed apart from it. */
import { SHADOW_SCENARIOS, type ShadowScenario, type ShadowView } from "@shared/continuumShadow";
import { Badge } from "./Badge";
import { elapsed } from "./elapsed";
import { Recorded } from "./Recorded";
import { shownVerdict } from "./verdict";

const NAME: Record<ShadowScenario, string> = { quiet: "Quiet territory", hub: "Busy hub" };

export function Compare({ seen }: { seen: Partial<Record<ShadowScenario, ShadowView>> }) {
  const column = (kind: "correct" | "speed") => (
    <div className="grid grid-cols-2 gap-2">
      {SHADOW_SCENARIOS.map((s) => {
        const v = seen[s], cost = v?.steps[v.steps.length - 1]?.cost;
        return (
          <div key={s} className="rounded border border-border/60 p-2">
            <p className="font-bold">{NAME[s]}</p>
            {!v ? <p className="text-muted-foreground">Not played since this page was loaded.</p> : kind === "correct" ? (
              <>
                <p><Badge verdict={shownVerdict(v)} /></p>
                <p>{v.steps.filter((x) => !x.refused).length} events over {elapsed(Number(v.nowMs) - Number(v.startedAtMs)).slice(1)}</p>
                <p>{v.steps.filter((x) => x.verdict === "different").length} step{v.steps.filter((x) => x.verdict === "different").length === 1 ? "" : "s"} ended different</p>
                <p>iron lost to a full store: {v.ledger.find((l) => l.resource === "iron")?.overflow.text ?? "no ledger"}</p>
              </>
            ) : cost ? (
              <p className="font-mono">Frontier {cost.gameMs.toFixed(1)} ms · {cost.engine ? `engine compute ${cost.engine.computeMs.toFixed(1)} ms for ${cost.engine.events} event${cost.engine.events === 1 ? "" : "s"}` : "engine not measured"}</p>
            ) : <p className="text-muted-foreground">Not measured.</p>}
          </div>
        );
      })}
    </div>
  );
  return (
    <div className="space-y-3">
    <section data-testid="compare" className="space-y-2 rounded-md border border-border/60 bg-card/60 p-3 text-xs">
      <p className="uppercase tracking-wide text-muted-foreground">Quiet territory and busy hub</p>
      <p>Correctness: did both sides end with the same amounts?</p>
      {column("correct")}
      <p>Speed: the last step only, one sample. It says nothing about correctness, and the two sides do different work.</p>
      {column("speed")}
      <p className="text-muted-foreground">Not measured in this tab: repeated timings, many players at once, map loading, browser drawing cost, other hardware, an independent check. This page shows no speed advantage for either side.</p>
    </section>
    <Recorded />
    </div>
  );
}
