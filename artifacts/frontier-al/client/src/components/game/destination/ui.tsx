/** The few building blocks every place shares, so they look and behave the same. */
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80";
export const PRIMARY = `inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-amber-100 px-4 text-sm font-bold text-slate-950 hover:bg-white disabled:cursor-not-allowed disabled:bg-slate-700 disabled:text-slate-300 ${FOCUS}`;
export const SECONDARY = `inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-white/25 bg-white/5 px-4 text-sm font-semibold text-white hover:border-white/50 hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS}`;
export const LINK = `inline-flex min-h-8 items-center rounded text-[13px] max-md:min-h-11 font-semibold text-[color:var(--dest)] underline-offset-4 hover:underline ${FOCUS}`;

export function Card({ title, aside, children, className, testId, delay = 0 }: { title?: string; aside?: ReactNode; children: ReactNode; className?: string; testId?: string; /** Order of appearance. */ delay?: number }) {
  return (
    <section aria-label={title} data-testid={testId} className={cn("dest-card dest-rise", className)} style={{ animationDelay: `${delay * 60}ms` }}>
      {title && (
        <div className="mb-3 flex items-baseline justify-between gap-3">
          <h3 className="dest-label">{title}</h3>
          {aside}
        </div>
      )}
      {children}
    </section>
  );
}

export function Stat({ label, value, note, tone }: { label: string; value: ReactNode; note?: ReactNode; tone?: "good" | "warn" | "bad" }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-white/65">{label}</dt>
      <dd className={cn("mt-0.5 text-lg font-semibold leading-tight tabular-nums text-white", tone === "good" && "text-emerald-300", tone === "warn" && "text-amber-300", tone === "bad" && "text-rose-300")}>{value}</dd>
      {note && <dd className="mt-0.5 text-xs leading-snug text-white/65">{note}</dd>}
    </div>
  );
}

export function Meter({ value, max, label }: { value: number; max: number; label: string }) {
  return (
    <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={value} className="h-1.5 overflow-hidden rounded-full bg-white/15">
      <div className="h-full rounded-full bg-[color:var(--dest)] motion-safe:transition-[width] motion-safe:duration-500" style={{ width: `${max > 0 ? Math.min(100, (value / max) * 100) : 0}%` }} />
    </div>
  );
}

export function Empty({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return <div className="rounded-lg border border-dashed border-white/20 px-4 py-5 text-center text-[13px] leading-relaxed text-white/75">{children}{action && <div className="mt-3">{action}</div>}</div>;
}

export function Failed({ children, onRetry, busy }: { children: ReactNode; onRetry: () => void; busy?: boolean }) {
  return (
    <div role="alert" className="rounded-lg border border-rose-300/40 bg-rose-500/10 px-4 py-3 text-[13px] text-rose-100">
      {children} <button type="button" onClick={onRetry} disabled={busy} className={cn("font-semibold underline underline-offset-2", FOCUS)}>{busy ? "Trying…" : "Try again"}</button>
    </div>
  );
}
