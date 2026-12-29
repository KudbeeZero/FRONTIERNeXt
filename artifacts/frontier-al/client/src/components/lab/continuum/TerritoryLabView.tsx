import { LAB_HORIZONS, type LabHorizon } from "@shared/continuumLab";
import { fixturesOf, type Selection } from "@/lib/continuumLab/catalog";
import { horizonFor, type LabPageState } from "@/lib/continuumLab/pageLoad";
import { LAB_BANNER, LAB_FOOTNOTE, LAB_NO_RUN_TEXT, LAB_OFF_TEXT } from "@/lib/continuumLab/strings";
import { RunDetails } from "./RunDetails";

interface Props {
  state: LabPageState;
  onSelect: (selection: Selection) => void;
}

export function Frame({ children, view = "runs" }: { children: React.ReactNode; view?: "runs" | "performance" | "sandbox" }) {
  const tab = (name: "runs" | "performance" | "sandbox", href: string, label: string) => (
    <a href={href} aria-current={view === name ? "page" : undefined} className={`rounded border px-3 py-1.5 ${view === name ? "border-sky-400 bg-sky-500/20" : "border-border"}`}>{label}</a>
  );
  return (
    <main className="min-h-screen bg-background text-foreground" data-testid="lab-page">
      <div className="sticky top-0 z-10 border-b border-amber-500/60 bg-amber-500/15 px-3 py-2 text-center">
        <p data-testid="lab-banner" className="font-display text-xs font-bold uppercase tracking-[0.2em] text-amber-200 sm:text-sm">{LAB_BANNER}</p>
      </div>
      <div className="mx-auto max-w-5xl space-y-3 p-3 sm:p-6">
        <header>
          <h1 className="font-display text-lg uppercase tracking-wide sm:text-2xl">Continuum Lab · Territory</h1>
          <p className="text-sm text-muted-foreground">Local developer page. {view === "sandbox" ? "The sandbox drives a separate local program." : "It shows recorded comparisons only and starts no computation."}</p>
          <nav aria-label="Lab views" className="mt-2 flex gap-2 text-sm">
            {tab("runs", "/lab/continuum", "Correctness runs")}
            {tab("performance", "/lab/continuum?view=performance", "Performance")}
            {tab("sandbox", "/lab/continuum?view=sandbox", "Sandbox")}
          </nav>
        </header>
        {children}
        <p data-testid="lab-footnote" className="pt-2 text-xs text-muted-foreground">{LAB_FOOTNOTE}</p>
      </div>
    </main>
  );
}

export function TerritoryLabView({ state, onSelect }: Props) {
  if (state.gate === "loading") return <Frame><p role="status">Loading the lab…</p></Frame>;
  if (state.gate === "off") return <Frame><p data-testid="lab-off">{LAB_OFF_TEXT}</p></Frame>;
  if (state.gate === "error") return <Frame><p role="alert" data-testid="lab-error" className="text-red-300 break-words">{state.message}</p></Frame>;

  const fixtures = fixturesOf(state.catalog);
  const experiments = fixtures.filter((f) => f.kind === "experiment");
  const testFixtures = fixtures.filter((f) => f.kind !== "experiment");
  const current = fixtures.find((f) => f.id === state.selection?.fixtureId) ?? null;
  const horizon = state.selection?.horizon ?? null;

  return (
    <Frame>
      <section className="flex flex-col gap-3 rounded-md border border-border/60 bg-card/60 p-3 sm:flex-row sm:items-end sm:p-4" data-testid="lab-controls">
        <label className="flex-1 text-sm">
          <span className="mb-1 block text-xs uppercase tracking-wide text-muted-foreground">Disposable territory fixture</span>
          <select
            data-testid="lab-fixture"
            className="w-full rounded border border-border bg-background p-2 text-sm"
            value={current?.id ?? ""}
            onChange={(e) => {
              const id = e.target.value;
              const next = horizonFor(state.catalog, id, horizon);
              if (id && next) onSelect({ fixtureId: id, horizon: next });
            }}
          >
            <option value="">Choose a fixture…</option>
            {experiments.length > 0 && (
              <optgroup label="Recorded experiments (actual engines)" data-group="experiments">
                {experiments.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
              </optgroup>
            )}
            {testFixtures.length > 0 && (
              <optgroup label="Test fixtures (synthetic, not results)" data-group="test-fixtures">
                {testFixtures.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
              </optgroup>
            )}
          </select>
        </label>
        <div role="group" aria-label="Simulated time" className="flex gap-2">
          {LAB_HORIZONS.map((h: LabHorizon) => {
            const recorded = !!current && current.horizons.includes(h);
            return (
              <button
                key={h}
                type="button"
                data-horizon={h}
                aria-pressed={horizon === h}
                disabled={!recorded}
                title={recorded ? `Show the recorded ${h} run` : LAB_NO_RUN_TEXT}
                onClick={() => current && onSelect({ fixtureId: current.id, horizon: h })}
                className={`min-w-14 rounded border px-3 py-2 text-sm font-semibold ${horizon === h ? "border-sky-400 bg-sky-500/20" : "border-border bg-background"} disabled:cursor-not-allowed disabled:opacity-40`}
              >
                {h}
              </button>
            );
          })}
        </div>
      </section>

      {state.unknownRunParam && <p data-testid="lab-unknown-run" className="text-sm text-amber-300">Unknown run. Choose a fixture and a horizon below.</p>}
      {state.run.kind === "none" && !state.unknownRunParam && <p className="text-sm text-muted-foreground">Choose a fixture and a horizon to show its recorded run.</p>}
      {state.run.kind === "no-run" && <p data-testid="lab-no-run" className="text-sm text-amber-300">{LAB_NO_RUN_TEXT}</p>}
      {state.run.kind === "loading" && <p role="status" className="text-sm">Loading run…</p>}
      {state.run.kind === "unknown" && <p className="text-sm text-amber-300">Run not found: the server no longer has it.</p>}
      {state.run.kind === "error" && <p role="alert" className="text-sm text-red-300 break-words">{state.run.message}</p>}
      {state.run.kind === "ready" && <RunDetails view={state.run.view} />}
    </Frame>
  );
}
