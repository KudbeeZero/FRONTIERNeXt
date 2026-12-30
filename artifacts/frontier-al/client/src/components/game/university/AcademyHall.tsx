/** The Academy as a room: the lessons by subject on the left, what the chosen one teaches on the right. */
import { useState, type ReactNode } from "react";
import { Check, Clock3, HelpCircle, ListChecks } from "lucide-react";
import { CURRICULUM, type GameSystem, type TutorialModule } from "@shared/university";
import { cn } from "@/lib/utils";
import { Card, Failed, Meter, PRIMARY } from "../destination/ui";
import { SYSTEM_COLOR, type Phase } from "./UniversityPanel";

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80";
/** Some lessons number their own steps; the list already does. */
const plainTitle = (title: string) => title.replace(/^\d+\.\s*/, "");
export const TRACKS: readonly { title: string; systems: readonly GameSystem[] }[] = [
  { title: "First steps", systems: ["basics", "globe"] },
  { title: "Economy", systems: ["economy", "trade", "markets", "terraform"] },
  { title: "Combat", systems: ["combat", "builds", "commanders", "orbital"] },
  { title: "The world", systems: ["factions", "seasons"] },
  { title: "Wallet and ownership", systems: ["wallet", "nft"] },
];

export function AcademyHall({ onOpen, passedSet, progressFailed, onRetry, instructor }: { onOpen: (id: string) => void; passedSet: Set<string>; progressFailed: boolean; onRetry: () => void; instructor?: ReactNode }) {
  const next = CURRICULUM.find((m) => m.system === "basics" && !passedSet.has(m.id)) ?? CURRICULUM.find((m) => !passedSet.has(m.id));
  const [picked, setPicked] = useState<string | null>(null);
  const chosen = CURRICULUM.find((m) => m.id === picked) ?? next ?? CURRICULUM[0];
  const passed = CURRICULUM.filter((m) => passedSet.has(m.id)).length;
  const done = passedSet.has(chosen.id);
  return (
    <div className="dest-cols grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] text-white" data-testid="academy-hall">
      <div className="overflow-y-auto border-r border-white/10 p-3 lg:p-4">
        {progressFailed ? <Failed onRetry={onRetry}>Your progress could not be loaded. You can still take any lesson.</Failed> : (
          <div className="mb-4"><p className="mb-1.5 text-[13px] text-white/85"><strong className="text-lg text-white">{passed}</strong> of {CURRICULUM.length} passed</p><Meter value={passed} max={CURRICULUM.length} label="Lessons passed" /></div>
        )}
        {TRACKS.map((track) => {
          const lessons = CURRICULUM.filter((m) => track.systems.includes(m.system));
          return (
            <section key={track.title} aria-label={track.title} className="mb-4">
              <h3 className="dest-label mb-1.5 flex justify-between">{track.title}{!progressFailed && <span className="font-sans font-normal normal-case tracking-normal text-white/65">{lessons.filter((m) => passedSet.has(m.id)).length} of {lessons.length}</span>}</h3>
              <ul className="space-y-1">
                {lessons.map((m) => {
                  const on = m.id === chosen.id;
                  const ok = passedSet.has(m.id);
                  return (
                    <li key={m.id}>
                      <button type="button" onClick={() => setPicked(m.id)} onDoubleClick={() => onOpen(m.id)} aria-pressed={on} data-testid={`lesson-${m.id}`} className={cn("flex w-full items-center gap-3 rounded-lg border px-3 py-2 text-left", FOCUS, on ? "border-[color:var(--dest)] bg-[color:var(--dest)]/10" : "border-transparent bg-white/[.03] hover:border-white/30")}>
                        <span className={cn("grid h-6 w-6 shrink-0 place-items-center rounded-full border", ok ? "border-emerald-300 bg-emerald-300 text-slate-950" : "border-white/30")}>{ok ? <Check className="h-4 w-4" aria-label="Passed" /> : <span className="h-2 w-2 rounded-full" style={{ background: SYSTEM_COLOR[m.system] }} aria-hidden />}</span>
                        <span className="min-w-0 flex-1 text-sm font-semibold leading-snug">{m.title}</span>
                        <span className="shrink-0 text-xs text-white/65">{m.id === next?.id && !ok && !progressFailed ? <span className="font-semibold text-[color:var(--dest)]">Next</span> : `${m.estMinutes} min`}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>
      <div className="relative overflow-y-auto p-4 lg:p-6" key={chosen.id}>
        {instructor && <div aria-hidden className="pointer-events-none absolute right-0 top-0 h-72 w-1/2 opacity-70 [mask-image:linear-gradient(100deg,transparent_12%,#000_60%),linear-gradient(#000_45%,transparent)] [mask-composite:intersect]">{instructor}</div>}
        <div className="dest-rise relative">
          <h3 className="max-w-[60%] font-display text-2xl font-bold leading-tight xl:text-3xl">{chosen.title}</h3>
          <p className="mt-3 max-w-[60%] text-[15px] leading-relaxed text-white/85">{chosen.summary}</p>
          <ul className="mt-4 space-y-1.5 text-[13px] text-white/80">
            <li className="flex items-center gap-2"><Clock3 className="h-4 w-4" aria-hidden />About {chosen.estMinutes} minutes</li>
            <li className="flex items-center gap-2"><HelpCircle className="h-4 w-4" aria-hidden />{chosen.quiz.length} questions at the end</li>
          </ul>
          <button type="button" onClick={() => onOpen(chosen.id)} className={`${PRIMARY} mt-5`} data-testid="lesson-next">{done ? "Take it again" : passed === 0 && chosen.id === next?.id ? "Start with this lesson" : "Start this lesson"}</button>
          <Card title="What you will learn" className="mt-6" delay={1}>
            <ol className="space-y-2.5">
              {chosen.steps.map((s, i) => <li key={i} className="flex gap-3 text-sm"><span className="w-5 shrink-0 text-right tabular-nums text-white/55">{i + 1}</span>{plainTitle(s.title)}</li>)}
            </ol>
          </Card>
          <p className="mt-4 max-w-prose text-[13px] leading-relaxed text-white/70">Every lesson is free and none is locked. They teach you, the player: nothing in the game waits for them, and they do not change your commander or officers.</p>
        </div>
      </div>
    </div>
  );
}

/** A lesson being taken: its steps stay in view on the left, the page itself has room to be read. */
export function LessonFrame({ module, phase, stepIndex = 0, children }: { module?: TutorialModule; phase?: Phase; stepIndex?: number; children: ReactNode }) {
  const at = phase === "walkthrough" ? stepIndex : phase === "quiz" ? module!.steps.length : module!.steps.length + 1;
  const stops = [...module!.steps.map((s) => plainTitle(s.title)), "Questions"];
  return (
    <div className="dest-cols grid min-h-0 flex-1 grid-cols-[17rem_minmax(0,1fr)] text-white xl:grid-cols-[21rem_minmax(0,1fr)]" data-testid="academy-lesson">
      <nav aria-label="Lesson progress" className="overflow-y-auto border-r border-white/10 p-4 lg:p-5">
        <h3 className="dest-label mb-3 flex items-center gap-2"><ListChecks className="h-4 w-4" aria-hidden />This lesson</h3>
        <ol className="space-y-1">
          {stops.map((title, i) => (
            <li key={i} aria-current={i === at ? "step" : undefined} className={cn("flex items-center gap-3 rounded-lg px-2 py-2 text-[13px]", i === at ? "bg-[color:var(--dest)]/15 font-semibold" : i < at ? "text-white/85" : "text-white/60")}>
              <span className={cn("grid h-6 w-6 shrink-0 place-items-center rounded-full border text-xs", i < at ? "border-emerald-300 text-emerald-300" : i === at ? "border-[color:var(--dest)]" : "border-white/25")}>{i < at ? <Check className="h-3.5 w-3.5" aria-label="Done" /> : i + 1}</span>{title}
            </li>
          ))}
        </ol>
      </nav>
      <div className="overflow-y-auto p-5 lg:p-8 [&_p]:!text-[15px]"><div className="mx-auto max-w-3xl">{children}</div></div>
    </div>
  );
}
