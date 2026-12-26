/** Why the two sides differ, in words. It states a cause only when a step in which no time passed shows it. */
import type { ShadowRow, ShadowView } from "@shared/continuumShadow";
import { elapsed } from "./elapsed";
import { movedPastTime } from "./StepInspector";
import { shownVerdict } from "./verdict";

const size = (text: string) => text.replace(/^-/, "");

export function Agreement({ view }: { view: ShadowView }) {
  const verdict = shownVerdict(view);
  const off = [...view.stored.map((r) => ({ r, where: "stored" })), ...view.collected.map((r) => ({ r, where: "collected" }))].filter((x) => x.r.verdict === "different");
  const causes = (name: string) => view.steps.filter((s) => movedPastTime(s).some((g) => g.name === name && g.difference && g.difference.num !== "0"));
  // A step that added to past time, followed by a collection: that amount has since left the store.
  const collectedAfter = (name: string) => causes(name).find((s) => view.steps.some((x) => x.seq > s.seq && !x.refused && x.action.kind === "collect"));
  const moved = (rows: ShadowRow[], name: string) => rows.find((g) => g.name === name)!;
  return (
    <section data-testid="agreement" className="rounded-md border border-border/60 bg-card/60 p-3 text-xs">
      <p className="uppercase tracking-wide text-muted-foreground">Do Frontier and the engine agree?</p>
      {verdict === "missing" && <p>No comparison: there is no engine result to hold against Frontier's.</p>}
      {verdict === "equal" && <p className="text-emerald-300">Yes. Both hold the same amounts, exactly.</p>}
      {verdict === "rounding" && <p className="text-sky-300">Yes, within rounding. The differences are no larger than ordinary computer arithmetic can cause.</p>}
      {verdict === "different" && !off.length && <p className="text-red-300">No. A check or a ledger failed; see the messages above.</p>}
      {verdict === "different" && off.map(({ r, where }) => {
        const earlier = where === "collected" ? collectedAfter(r.name) : undefined;
        return (
        <div key={`${where}-${r.name}`} className="mt-1">
          <p className="text-red-300">{r.name}, {where}: Frontier holds {r.frontier.text}, engine {r.continuum?.text ?? "—"}. Frontier has {size(r.difference!.text)} {r.difference!.num.startsWith("-") ? "less" : "more"}.</p>
          {where === "stored" && causes(r.name).map((s) => (
            <p key={s.seq}>At {elapsed(Number(s.atMs) - Number(view.startedAtMs))}, "{s.label}": no time passed, yet Frontier's {r.name} changed by {moved(s.interval!.gained, r.name).frontier.text}. That is the known defect: the change was applied to time already played.</p>
          ))}
          {earlier && <p>{r.name} was collected after "{earlier.label}" at {elapsed(Number(earlier.atMs) - Number(view.startedAtMs))} had changed time already played (the known defect). This page cannot say whether anything else adds to the difference.</p>}
          {!earlier && !(where === "stored" && causes(r.name).length) && <p className="text-muted-foreground">The cause is not identified from these rows.</p>}
        </div>
        );
      })}
    </section>
  );
}
