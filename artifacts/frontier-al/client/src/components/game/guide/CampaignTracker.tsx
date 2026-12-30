/** The campaign after the guide: one line with the next objective, opening into its chapters. Always optional. */
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, ChevronUp, Circle, Clock, Flag, X } from "lucide-react";
import { campaign, currentObjective, whileWaiting, type GoalAction, type GuideFacts } from "@shared/onboarding";
import { OPEN_CAMPAIGN_EVENT } from "@/lib/guide";
import { cn } from "@/lib/utils";

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-200";
const key = (playerId: string) => `frontier:campaign:${playerId}`;
/** "shown" or "hidden" by this player on this device; null when they never said. */
function readChoice(playerId: string): string | null {
  try { return window.localStorage.getItem(key(playerId)); } catch { return null; }
}

export function CampaignTracker({ playerId, facts, offered, onPick, insetClassName, hidden = false }: {
  playerId: string; facts: GuideFacts;
  /** The player finished the guide, so objectives are expected. Anyone else opens them from Help. */
  offered: boolean;
  onPick: (action: GoalAction) => void; insetClassName?: string;
  /** A place is open over the planet; the card waits until the player is back. */
  hidden?: boolean;
}) {
  const [choice, setChoice] = useState(() => readChoice(playerId));
  const [open, setOpen] = useState(false);
  const choose = (next: "shown" | "hidden") => {
    setChoice(next);
    try { window.localStorage.setItem(key(playerId), next); } catch { /* this visit only */ }
  };
  useEffect(() => {
    const show = () => { choose("shown"); setOpen(true); };
    window.addEventListener(OPEN_CAMPAIGN_EVENT, show);
    return () => window.removeEventListener(OPEN_CAMPAIGN_EVENT, show);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playerId]);

  if (hidden || choice === "hidden" || (!offered && choice !== "shown")) return null;
  const chapters = campaign(facts);
  const now = currentObjective(chapters);
  const meanwhile = whileWaiting(facts, now?.objective ?? null);
  const at = now ? chapters.indexOf(now.chapter) : chapters.length - 1;

  return createPortal(
    <div className={cn("pointer-events-none fixed inset-x-3 bottom-36 z-[48] flex justify-start md:bottom-auto md:top-[4.75rem] md:justify-center", insetClassName)}>
      <section aria-label="Campaign objectives" data-testid="campaign-tracker" className={cn("pointer-events-auto w-full overflow-hidden rounded-xl border border-amber-300/35 bg-slate-950/90 text-white shadow-lg backdrop-blur-md", open ? "max-w-md" : "max-w-sm")}>
        <div className="flex items-center gap-1 pr-1.5">
          <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} data-testid="campaign-toggle" className={cn("flex min-h-11 min-w-0 flex-1 items-center gap-2.5 px-3 py-1.5 text-left", FOCUS)}>
            <Flag className="h-4 w-4 shrink-0 text-amber-200" aria-hidden />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[11px] text-white/65">{now ? `Chapter ${at + 1} · ${now.chapter.title}` : "Campaign"}</span>
              <span className="block truncate text-[13px] font-semibold">{now ? now.objective.title : "Every chapter complete"}</span>
            </span>
            {open ? <ChevronUp className="h-4 w-4 shrink-0" aria-hidden /> : <ChevronDown className="h-4 w-4 shrink-0" aria-hidden />}
          </button>
          <button type="button" onClick={() => choose("hidden")} aria-label="Hide campaign objectives" title="Hide. Help brings it back." data-testid="campaign-hide" className={cn("rounded-md p-1.5 text-white/60 hover:bg-white/10 hover:text-white", FOCUS)}><X className="h-4 w-4" /></button>
        </div>
        {!open && now && now.objective.state.kind !== "ready" && now.objective.state.kind !== "done" && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-white/10 px-3 py-2 text-xs text-white/75" data-testid="campaign-waiting">
            <span className="min-w-0 flex-1">{now.objective.state.reason}</span>
            {meanwhile && <button type="button" title={meanwhile.detail} onClick={() => onPick(meanwhile.action)} data-testid="campaign-meanwhile" className={cn("min-h-8 rounded-full border border-amber-200/40 px-3 font-medium text-amber-100 hover:bg-white/10", FOCUS)}>Meanwhile: {meanwhile.title}</button>}
          </div>
        )}
        {open && (
          <ol className="max-h-[min(26rem,calc(100dvh-14rem))] space-y-1 overflow-y-auto border-t border-white/10 p-3 text-[13px]">
            {chapters.map((ch, i) => (
              <li key={ch.id}>
                <details open={i === at}>
                  <summary className={cn("flex cursor-pointer items-center gap-2 rounded-md px-1 py-1.5 font-semibold", FOCUS, ch.complete ? "text-emerald-200" : "text-white")}>
                    {ch.complete ? <Check className="h-4 w-4 shrink-0" aria-label="Complete" /> : <span className="w-4 shrink-0 text-center font-mono text-xs text-amber-200">{i + 1}</span>}
                    {ch.title}<span className="truncate text-xs font-normal text-white/60">{ch.aim}</span>
                  </summary>
                  <ul className="mb-2 ml-3 space-y-1 border-l border-white/15 pl-3">
                    {ch.objectives.map((o) => (
                      <li key={o.id}>
                        {o.state.kind === "done" ? (
                          <p className="flex items-center gap-2 py-0.5 text-white/60"><Check className="h-3.5 w-3.5 shrink-0 text-emerald-300" aria-label="Done" />{o.title}</p>
                        ) : (
                          <button type="button" onClick={() => { setOpen(false); onPick(o.action); }} data-testid={`campaign-${o.id}`} className={cn("flex w-full items-start gap-2 rounded-md px-1 py-1 text-left hover:bg-white/10", FOCUS)}>
                            {o.state.kind === "waiting" ? <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-cyan-200" aria-hidden /> : <Circle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-white/40" aria-hidden />}
                            <span>
                              <span className="font-medium">{o.title}</span>{o.optional && <span className="text-xs text-white/55"> (optional)</span>}
                              <span className="block text-xs leading-snug text-white/65">{o.state.kind === "blocked" || o.state.kind === "waiting" ? o.state.reason : o.detail}</span>
                            </span>
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                </details>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>,
    document.body,
  );
}
