import { useState } from "react";
import { BENCH_METRICS, SERIES, SERIES_LABEL, buildBenchView, parseBenchText, type BenchMetric } from "@/lib/continuumLab/bench/viewModel";

const METRICS = Object.keys(BENCH_METRICS) as BenchMetric[];
// Validated for the dark surface (dataviz validator); every bar also carries its series name.
const COLOR: Record<string, string> = { "map-baseline": "#3987e5", "map-shared-read": "#d95926" };
const TONE: Record<string, string> = {
  held: "border-emerald-500/60 bg-emerald-500/10 text-emerald-300",
  missed: "border-red-500/60 bg-red-500/10 text-red-300",
  undecided: "border-amber-500/60 bg-amber-500/10 text-amber-300",
  example: "border-border bg-card/60 text-foreground",
};

export function PerformanceDashboard({ input }: { input: unknown }) {
  const [metric, setMetric] = useState<BenchMetric>("cpuMsPerRequest");
  const [opened, setOpened] = useState<{ name: string; data: unknown } | null>(null);
  const view = buildBenchView(opened ? opened.data : input, metric);

  const picker = (
    <section className="flex flex-col gap-3 rounded-md border border-border/60 bg-card/60 p-3 text-sm sm:flex-row sm:items-end" data-testid="bench-controls">
      <label className="flex-1">
        <span className="mb-1 block text-xs uppercase tracking-wide text-muted-foreground">Measure</span>
        <select data-testid="bench-metric" className="w-full rounded border border-border bg-background p-2" value={metric} onChange={(e) => setMetric(e.target.value as BenchMetric)}>
          {METRICS.map((m) => <option key={m} value={m}>{BENCH_METRICS[m].label}</option>)}
        </select>
      </label>
      <label className="flex-1">
        <span className="mb-1 block text-xs uppercase tracking-wide text-muted-foreground">Open a recorded run (JSON file)</span>
        <input
          type="file" accept="application/json,.json" data-testid="bench-file" className="w-full text-xs"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void file.text().then((text) => setOpened({ name: file.name, data: parseBenchText(text) }));
          }}
        />
      </label>
    </section>
  );

  if (view.kind === "invalid") {
    return (
      <>
        {picker}
        <div role="alert" data-testid="bench-invalid" className="rounded-md border border-red-500/60 bg-red-500/10 p-3 text-sm text-red-300">
          <p className="font-semibold">This run cannot be trusted, so none of it is shown.</p>
          <ul className="list-disc pl-5">{view.problems.slice(0, 8).map((p) => <li key={p}>{p}</li>)}</ul>
        </div>
      </>
    );
  }

  return (
    <>
      {picker}
      <p data-testid="bench-source" className="rounded-md border border-amber-500/60 bg-amber-500/10 p-2 text-center text-xs font-bold tracking-wide text-amber-200">{view.sourceLabel}</p>
      {opened && <p className="break-words text-xs text-muted-foreground">Opened from the local file {opened.name}. It has not been checked against a recorded manifest.</p>}

      <section data-testid="bench-verdict" data-tone={view.verdict.tone} className={`rounded-md border p-3 sm:p-4 ${TONE[view.verdict.tone]}`}>
        <p className="font-display text-sm uppercase tracking-wide break-words">{view.verdict.headline}</p>
        <p className="mt-1 text-xs text-muted-foreground">Hypothesis, at 50 clients and 2,000 bases: one shared read cuts server CPU per request by at least 50% and full map reads from the database by at least 90%. Each shared answer also makes one small version check, which is not counted here.</p>
        <ul className="mt-2 space-y-1 text-sm text-foreground">{view.verdict.checks.map((c) => <li key={c.text}>{c.text}</li>)}</ul>
      </section>

      <section className="space-y-2">
        <h2 className="font-display text-sm uppercase tracking-wide">{BENCH_METRICS[metric].label} as bases grow</h2>
        <p className="text-xs text-muted-foreground">Speed says nothing about correctness. A cell that did not pass its correctness gates shows no number. All panels share one scale.</p>
        <p className="flex flex-wrap gap-4 text-xs">
          {SERIES.map((s) => <span key={s} className="flex items-center gap-1"><span aria-hidden className="inline-block h-3 w-3 rounded-sm" style={{ background: COLOR[s] }} />{SERIES_LABEL[s]}</span>)}
          {metric === "latencyMs" && <span>│ mark = p95</span>}
        </p>
        <div className="grid gap-3 lg:grid-cols-3">
          {view.panels.map((p) => (
            <div key={p.clients} data-testid="bench-panel" className="rounded-md border border-border/60 bg-card/60 p-3">
              <h3 className="text-xs uppercase tracking-wide text-muted-foreground">{p.clients} {p.clients === 1 ? "client" : "clients"}</h3>
              {p.rows.map((r) => (
                <div key={r.bases} className="mt-2" data-bases={r.bases}>
                  <p className="text-sm font-semibold">{r.bases.toLocaleString("en-US")} bases</p>
                  {r.bars.map((b) => (
                    <div key={b.series} data-series={b.series} className="mt-1" title={`${SERIES_LABEL[b.series]}: ${b.text}`}>
                      <div className="relative h-2">
                        {b.widthPct !== null && <div data-testid="bench-bar" className="h-2 rounded-r" style={{ width: `${b.widthPct}%`, minWidth: b.widthPct > 0 ? 2 : 0, background: COLOR[b.series] }} />}
                        {b.p95Pct !== null && <div aria-hidden className="absolute top-[-2px] h-3 w-0.5 bg-foreground" style={{ left: `calc(${b.p95Pct}% - 2px)` }} />}
                      </div>
                      <p className={`break-words font-mono text-[11px] ${b.text.startsWith("does not count") ? "text-red-300" : "text-muted-foreground"}`}><span className="sr-only">{SERIES_LABEL[b.series]}: </span>{b.text}</p>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          ))}
        </div>
      </section>

      <section data-testid="bench-table" className="rounded-md border border-border/60 bg-card/60 p-3">
        <h2 className="font-display text-sm uppercase tracking-wide">Every cell</h2>
        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Every cell, scrolls sideways">
          <table className="w-full whitespace-nowrap text-left text-xs">
            <thead className="uppercase text-muted-foreground">
              <tr>{["Bases", "Clients", "Correctness", "Series", ...METRICS.map((m) => BENCH_METRICS[m].label)].map((h) => <th key={h} className="px-2 py-1 font-normal">{h}</th>)}</tr>
            </thead>
            <tbody className="font-mono">
              {view.table.map((r) => (
                <tr key={r.key} data-cell={r.key} className="border-t border-border/40">
                  <td className="px-2 py-1">{r.bases}</td><td className="px-2 py-1">{r.clients}</td>
                  <td className={`px-2 py-1 ${r.counts ? "" : "text-red-300"}`}>{r.correctness}</td>
                  <td className="px-2 py-1">{r.series}</td>
                  {r.values.map((v, i) => <td key={METRICS[i]} className="px-2 py-1">{v}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="rounded-md border border-border/60 bg-card/60 p-3">
        <h2 className="font-display text-sm uppercase tracking-wide">Run identifiers</h2>
        <dl className="mt-1 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 text-xs">
          {view.identifiers.map((i) => (
            <div key={i.label} className="contents"><dt className="text-muted-foreground">{i.label}</dt><dd className="break-all font-mono">{i.value}</dd></div>
          ))}
        </dl>
      </section>

      <p className="text-xs text-muted-foreground">Limits: one machine, synthetic bases, no network, and clients that ask again as soon as they are answered. The live local world has 15 bases and already answers in 6 to 20 ms. Players will not feel this today.</p>
    </>
  );
}
