/** The end of the first campaign: what was really built, and the first objective of what comes next. No rewards. */
import type { ReactNode } from "react";
import { ArrowRight, Check, ChevronLeft } from "lucide-react";
import { accomplishments, campaign, currentObjective, nextGoals, GUIDE_STEPS, type GoalAction, type GuideFacts } from "@shared/onboarding";
import { cn } from "@/lib/utils";

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-200";

export function GuideComplete({ facts, commander, portrait, onBack, onContinue, onPick }: {
  facts: GuideFacts; commander: string | null; portrait: ReactNode;
  onBack: () => void; onContinue: () => void; onPick: (action: GoalAction) => void;
}) {
  const done = accomplishments(facts);
  const established = facts.overview.territories.some((t) => (t.base.buildings.headquarters ?? 0) > 0);
  const next = currentObjective(campaign(facts));
  const others = nextGoals(facts).filter((g) => g.id !== "advice").slice(0, 3);
  return (
    <div className="fixed inset-0 z-[60] grid place-items-center overflow-y-auto bg-[radial-gradient(ellipse_at_center,rgba(2,6,23,0.55),rgba(2,6,23,0.88))] p-3">
      <section
        role="dialog" aria-modal="true" aria-labelledby="guide-complete-title" data-testid="guide-card" data-step="next"
        className="guide-pop w-full max-w-xl rounded-2xl border border-amber-300/50 bg-slate-950/95 p-5 text-white shadow-[0_0_80px_rgba(251,191,36,0.18)] sm:p-7"
      >
        <div className="flex items-center gap-4">
          <span className="h-20 w-20 shrink-0 overflow-hidden rounded-xl border-2 border-amber-200/60 bg-slate-900">{portrait}</span>
          <div className="min-w-0">
            <p className="text-xs font-medium text-emerald-200" data-testid="guide-finished">Guide complete: all {GUIDE_STEPS.length} steps</p>
            <h2 id="guide-complete-title" className="font-display text-xl font-bold uppercase leading-tight tracking-[0.08em] text-amber-100 sm:text-2xl">
              {established ? "Settlement established" : "Your campaign begins"}
            </h2>
            <p className="mt-1 text-sm text-white/80">
              {established ? "Your first foothold is secure." : "You know your way around. The rest is up to you."}
              {commander && <span className="block text-white/60">Commander {commander}</span>}
            </p>
          </div>
        </div>
        {done.length > 0 && (
          <ul className="mt-5 grid gap-2 text-sm sm:grid-cols-2">
            {done.map((line, i) => (
              <li key={line} className="flex items-start gap-2" data-testid="guide-accomplishment">
                <span className="guide-tick mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-emerald-300 text-slate-950" style={{ animationDelay: `${0.3 + i * 0.2}s` }}><Check className="h-3.5 w-3.5" aria-hidden /></span>
                {line}
              </li>
            ))}
          </ul>
        )}
        {next && (
          <div className="mt-5 rounded-xl border border-cyan-300/30 bg-cyan-300/10 p-4">
            <p className="text-xs text-cyan-100/80">Your next strategic objective · {next.chapter.title}</p>
            <p className="mt-0.5 text-lg font-bold">{next.objective.title}</p>
            <p className="text-sm text-white/75">{next.objective.state.kind === "blocked" ? next.objective.state.reason : next.objective.detail}</p>
          </div>
        )}
        <div className="mt-4 flex flex-wrap items-center gap-2 text-xs text-white/65" data-testid="guide-goals">
          Or first:
          {others.map((g) => (
            <button key={g.id} type="button" title={g.detail} onClick={() => onPick(g.action)} data-testid={`guide-goal-${g.id}`} className={cn("min-h-8 rounded-full border border-white/20 px-3 text-white/85 hover:border-amber-200/60", FOCUS)}>{g.title}</button>
          ))}
        </div>
        <div className="mt-5 flex items-center justify-between gap-2">
          <button type="button" onClick={onBack} aria-label="Previous step" data-testid="guide-back" className={cn("min-h-11 rounded-lg border border-white/20 px-3 hover:bg-white/10", FOCUS)}><ChevronLeft className="h-4 w-4" /></button>
          <button type="button" autoFocus onClick={onContinue} data-testid="guide-next" className={cn("flex min-h-11 items-center gap-2 rounded-lg bg-amber-200 px-5 text-sm font-bold text-slate-950 hover:bg-amber-100", FOCUS)}>
            Continue campaign <ArrowRight className="h-4 w-4" aria-hidden />
          </button>
        </div>
        <p className="mt-4 text-sm text-white/75" data-testid="guide-ascend">Your land earns ASCEND by itself. Collect it with the Claim button at the top. A first officer costs 10 ASCEND, about five hours of one plot.</p>
        <p className="mt-3 text-xs text-white/55">You can read this guide again any time from Help.</p>
      </section>
    </div>
  );
}
