/** When production happened, at which rate, what was lost, and which events changed things. All numbers come from the server. */
import { useState } from "react";
import { TERRITORY_RESOURCES, type TerritoryResource } from "@shared/territory";
import type { ShadowStep, ShadowView } from "@shared/continuumShadow";
import { cn } from "@/lib/utils";
import { elapsed } from "./elapsed";

const isInstant = (s: ShadowStep) => s.interval!.fromMs === s.interval!.toMs;
/** For drawing only. */
const approx = (q: { num: string; den: string }) => Number(q.num) / Number(q.den);

export function Timeline({ view }: { view: ShadowView }) {
  const [r, setResource] = useState<TerritoryResource>("iron");
  const at = (ms: string) => elapsed(Number(ms) - Number(view.startedAtMs));
  const steps = view.steps.filter((s) => s.interval);
  return (
    <section data-testid="timeline" className="rounded-md border border-border/60 bg-card/60 p-3 text-xs">
      <p className="uppercase tracking-wide text-muted-foreground">Timeline, oldest first</p>
      <div className="my-1 flex flex-wrap gap-1">
        {TERRITORY_RESOURCES.map((x) => <button key={x} type="button" aria-pressed={x === r} onClick={() => setResource(x)} className={cn("rounded border px-2 py-0.5", x === r ? "border-emerald-400 text-emerald-200" : "border-border/60 text-muted-foreground")}>{x}</button>)}
      </div>
      {!steps.length && <p className="text-muted-foreground">Nothing has happened yet. Jump ahead in time to see production.</p>}
      <ol className="max-h-96 space-y-1 overflow-y-auto">
        {steps.map((s, i) => {
          const iv = s.interval!, g = iv.gained.find((x) => x.name === r), e = iv.engine?.[r];
          const before = iv.ratesPerMinute[r], after = (steps[i + 1]?.interval?.ratesPerMinute ?? view.territory.ratesPerMinute)[r];
          const change = before !== after && <p className="text-amber-300">From here the rate is {after.toFixed(1)}/min (was {before.toFixed(1)}/min).</p>;
          if (isInstant(s)) return (
            <li key={s.seq} className="border-l-2 border-amber-400 pl-2">
              <p><span className="font-mono text-muted-foreground">{at(iv.toMs)}</span> <strong>{s.label}</strong> <span className="text-muted-foreground">· no time passed</span></p>
              {g && g.difference && g.difference.num !== "0" && <p className="text-red-300">{r} moved anyway: Frontier {g.frontier.num.startsWith("-") ? "" : "+"}{g.frontier.text}, engine {g.continuum?.text ?? "—"}.</p>}
              {change}
            </li>
          );
          const made = e ? approx(e.produced) : 0, lost = e ? approx(e.overflow) : 0;
          return (
            <li key={s.seq} className="border-l-2 border-emerald-500/50 pl-2">
              <p><span className="font-mono text-muted-foreground">{at(iv.fromMs)} → {at(iv.toMs)}</span> {s.label}</p>
              <p className="font-mono">{before.toFixed(1)}/min · {e ? <>made {e.produced.text}{e.overflow.num !== "0" && <span className="text-amber-300"> · {e.overflow.text} lost, store limit {iv.capacity} reached</span>}</> : "no engine ledger"}{g && <> · Frontier gained {g.frontier.text}</>}</p>
              {made > 0 && <div className="mt-0.5 flex h-1.5 overflow-hidden rounded bg-border/60" title="green: kept, amber: lost"><div className="bg-emerald-400" style={{ width: `${Math.max(0, ((made - lost) / made) * 100)}%` }} /><div className="bg-amber-400" style={{ width: `${Math.min(100, (lost / made) * 100)}%` }} /></div>}
              {change}
            </li>
          );
        })}
      </ol>
      <p className="pt-1 text-[10px] text-muted-foreground">Made and lost are the engine's ledger; gained is Frontier's own result. {r} now: {view.stored.find((x) => x.name === r)?.frontier.text ?? "—"} stored.</p>
    </section>
  );
}
