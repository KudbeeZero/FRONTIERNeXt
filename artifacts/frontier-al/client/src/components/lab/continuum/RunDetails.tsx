import type { RunView, Tone } from "@/lib/continuumLab/viewModel";
import { LAB_AXIS_CORRECTNESS, LAB_AXIS_PERFORMANCE, LAB_DENSITY_TEXT, LAB_GUIDE, LAB_NOT_MEASURED, LAB_PENDING_EVIDENCE, LAB_PENDING_STATUS } from "@/lib/continuumLab/strings";

export const TONE_CLASS: Record<Tone, string> = {
  green: "border-emerald-500/50 bg-emerald-500/10 text-emerald-300",
  red: "border-red-500/50 bg-red-500/10 text-red-300",
  amber: "border-amber-500/50 bg-amber-500/10 text-amber-300",
  test: "border-sky-500/50 bg-sky-500/10 text-sky-200",
};

const MARKER_CLASS: Record<string, string> = {
  none: "",
  numeric: "bg-red-500/10",
  semantic: "bg-red-500/10",
  unsupported: "bg-amber-500/10",
  unreported: "bg-red-500/20",
};

// A value with spaces (an instant, a construction line) wraps between words; only an unbroken decimal may split.
const wrapClass = (text: string) => (text.length > 24 && !text.includes(" ") ? "break-all" : "break-words");

// The millisecond value of an instant stays whole, in smaller type so it fits a narrow column.
function Value({ text }: { text: string }) {
  const m = /^(.*) (\(\d+\))$/.exec(text);
  return m ? <>{m[1]} <span className="whitespace-nowrap text-[10px] sm:text-[11px]">{m[2]}</span></> : <>{text}</>;
}

const MARKER_TEXT: Record<string, string> = {
  numeric: "differs",
  semantic: "meaning differs",
  unsupported: "unsupported",
  unreported: "differs, not reported",
};

function Section({ title, children, testId }: { title: string; children: React.ReactNode; testId: string }) {
  return (
    <section data-testid={testId} className="rounded-md border border-border/60 bg-card/60 p-3 sm:p-4">
      <h2 className="mb-2 font-display text-xs uppercase tracking-widest text-muted-foreground">{title}</h2>
      {children}
    </section>
  );
}

export function RunDetails({ view }: { view: RunView }) {
  return (
    <div className="space-y-3" data-testid="lab-run">
      <p data-testid="lab-guide" className="rounded-md border border-border/60 bg-card/40 p-3 text-sm text-muted-foreground">{LAB_GUIDE}</p>
      <p data-testid="lab-axis-correctness" className="pt-1 font-display text-xs font-bold uppercase tracking-widest text-foreground/90">{LAB_AXIS_CORRECTNESS}</p>
      <div data-testid="lab-verdict" data-tone={view.tone} data-verdict={view.verdict} className={`rounded-md border p-3 sm:p-4 ${TONE_CLASS[view.tone]}`}>
        <p className="font-display text-sm uppercase tracking-wide break-words">{view.headline}</p>
        {view.originLabel && (
          <p data-testid="lab-origin" data-origin={view.origin} className="mt-1 text-xs font-semibold tracking-wide break-words">
            {view.testFixtureLabel ? <span data-testid="lab-test-fixture">{view.testFixtureLabel}</span> : view.originLabel}
          </p>
        )}
        {view.simulatedTime && <p data-testid="lab-simulated-time" className="mt-1 break-words text-xs text-foreground/80">{view.simulatedTime}</p>}
        {view.reason && (
          <p data-testid="lab-reason" className="mt-2 break-words text-sm">
            <span className="font-semibold">{view.reasonLabel}: </span>
            {view.reason}
          </p>
        )}
        {view.unavailable.reference && <p className="mt-1 text-sm break-words">Frontier reference unavailable: {view.unavailable.reference}</p>}
        {view.unavailable.continuum && <p className="mt-1 text-sm break-words">Continuum unavailable: {view.unavailable.continuum}</p>}
        {view.problems.length > 0 && (
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm" data-testid="lab-problems">
            {view.problems.map((p) => <li key={p} className="break-words">{p}</li>)}
          </ul>
        )}
        {view.parity && <p className="mt-2 text-xs text-foreground/80">{view.parity}</p>}
        {view.representationSummary && <p data-testid="lab-same-float64-summary" className="mt-1 break-words text-xs text-amber-300">{view.representationSummary}</p>}
      </div>

      {view.rows.length > 0 && (
        <Section title="Frontier reference beside Continuum" testId="lab-compare">
          <div className="grid grid-cols-[minmax(6.25rem,0.9fr)_minmax(0,1.1fr)_minmax(0,1.1fr)] gap-x-2 text-sm sm:grid-cols-[minmax(7.75rem,0.9fr)_minmax(0,1.1fr)_minmax(0,1.1fr)]">
            <div className="py-1 text-xs uppercase tracking-wide text-muted-foreground">Field</div>
            <div className="py-1 text-xs uppercase tracking-wide text-muted-foreground">Frontier reference</div>
            <div className="py-1 text-xs uppercase tracking-wide text-muted-foreground">Continuum</div>
            {view.rows.map((r) => (
              <div key={r.path} data-row={r.path} data-marker={r.marker} className={`col-span-3 grid grid-cols-subgrid border-t border-border/40 py-1.5 ${MARKER_CLASS[r.marker]}`}>
                <div data-testid="lab-row-label" className="break-normal text-muted-foreground [hyphens:none]">{r.label}</div>
                <div className={`${wrapClass(r.reference)} font-mono text-xs sm:text-sm`}><Value text={r.reference} /></div>
                <div className={`${wrapClass(r.continuum)} font-mono text-xs sm:text-sm`}>
                  <Value text={r.continuum} />
                  {r.marker !== "none" && !(r.marker === "unsupported" && r.continuum === "UNSUPPORTED") && <span className="mt-0.5 block text-[11px] uppercase tracking-wide text-red-300">{MARKER_TEXT[r.marker]}</span>}
                  {r.residual !== null && <span className="mt-0.5 block break-all text-[11px] text-muted-foreground">residual {r.residual}</span>}
                  {r.representation && <span data-testid="lab-same-float64" className="mt-0.5 block text-[11px] text-amber-300">{r.representation}</span>}
                </div>
              </div>
            ))}
          </div>
        </Section>
      )}

      {view.diffs.length > 0 && (
        <Section title="Differences" testId="lab-diffs">
          <ul className="space-y-2 text-sm">
            {view.diffs.map((d, i) => (
              <li key={`${d.path}-${i}`} data-diff={d.path} data-kind={d.kind} className="rounded border border-border/40 p-2">
                <p className="font-semibold break-words">{d.label} <span className="font-mono text-xs text-muted-foreground">{d.path}</span> · <span className="uppercase text-xs">{d.kind}</span></p>
                <p className="break-words font-mono text-xs">reference: {d.reference}</p>
                <p className="break-words font-mono text-xs">continuum: {d.continuum}</p>
                {d.residual !== null && <p className="break-all font-mono text-xs">raw residual: {d.residual}</p>}
                {d.representation && <p className="text-xs text-amber-300">{d.representation}</p>}
                {d.reason && <p className="mt-1 break-words text-sm">{d.reason}</p>}
              </li>
            ))}
          </ul>
        </Section>
      )}

      {view.unsupported.length > 0 && (
        <Section title="Unsupported" testId="lab-unsupported">
          <ul className="list-disc pl-5 text-sm">{view.unsupported.map((u) => <li key={u} className="font-mono break-words">{u}</li>)}</ul>
        </Section>
      )}

      {view.versions.length > 0 && (
        <Section title="Pinned versions and provenance" testId="lab-versions">
          <div className="grid grid-cols-[minmax(6rem,0.9fr)_minmax(0,1.2fr)_minmax(0,1.2fr)] gap-x-2 text-sm">
            <div />
            <div className="text-xs uppercase tracking-wide text-muted-foreground">Frontier reference</div>
            <div className="text-xs uppercase tracking-wide text-muted-foreground">Continuum</div>
            {view.versions.map((v) => (
              <div key={v.label} className="col-span-3 grid grid-cols-subgrid border-t border-border/40 py-1">
                <div className="text-muted-foreground">{v.label}</div>
                <div className="break-all font-mono text-xs">{v.reference}</div>
                <div className="break-all font-mono text-xs">{v.continuum}</div>
              </div>
            ))}
          </div>
          <dl className="mt-3 grid grid-cols-[minmax(6rem,0.9fr)_minmax(0,2.4fr)] gap-x-2 gap-y-1 text-sm">
            {view.meta.map((m) => (
              <div key={m.label} className="col-span-2 grid grid-cols-subgrid">
                <dt className="text-muted-foreground">{m.label}</dt>
                <dd className="break-all font-mono text-xs">{m.value}</dd>
              </div>
            ))}
          </dl>
        </Section>
      )}

      {view.timing.length > 0 && (
        <Section title={LAB_AXIS_PERFORMANCE} testId="lab-timing">
          <div className="grid grid-cols-4 gap-x-2 text-sm">
            <div />
            <div className="text-xs uppercase tracking-wide text-muted-foreground">Compute</div>
            <div className="text-xs uppercase tracking-wide text-muted-foreground">Adapter</div>
            <div className="text-xs uppercase tracking-wide text-muted-foreground">Total</div>
            {view.timing.map((t) => (
              <div key={t.side} className="col-span-4 grid grid-cols-subgrid border-t border-border/40 py-1">
                <div className="text-muted-foreground">{t.side}</div>
                {[t.compute, t.adapter, t.total].map((x, i) => (
                  <div key={i} data-timing={x === LAB_NOT_MEASURED ? "missing" : "measured"} className={x === LAB_NOT_MEASURED ? "text-xs italic text-muted-foreground" : "font-mono text-xs"}>{x}</div>
                ))}
              </div>
            ))}
          </div>
          <p className="mt-2 text-xs text-muted-foreground">{view.timingNote}</p>
        </Section>
      )}

      <Section title="Performance at scale and replay — not measured yet" testId="lab-density">
        <p className="text-sm text-muted-foreground">{LAB_DENSITY_TEXT}</p>
        <ul className="mt-2 grid gap-1 text-sm sm:grid-cols-2">
          {LAB_PENDING_EVIDENCE.map((k) => (
            <li key={k} data-pending={k} className="flex flex-col gap-0.5 rounded border border-border/40 px-2 py-1 sm:flex-row sm:justify-between sm:gap-x-3">
              <span>{k}</span>
              <span className="text-xs italic text-muted-foreground">{LAB_PENDING_STATUS}</span>
            </li>
          ))}
        </ul>
      </Section>
    </div>
  );
}
