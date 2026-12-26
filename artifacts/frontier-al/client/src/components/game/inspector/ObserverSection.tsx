/** What the server observer says about the selected territory. */
import { OBSERVE_SCHEMA, type ObserveEvent, type ObserveInterval, type ObserveVerdict, type ObserveView } from "@shared/continuumObserve";
import { TERRITORY_RESOURCES } from "@shared/territory";
import { cn } from "@/lib/utils";

export type ObserverState =
  | { kind: "loading" } | { kind: "unwatched" } | { kind: "unavailable"; message: string }
  /** `problem` is set when the latest request failed and this is the answer before it. */
  | { kind: "ok"; view: ObserveView; events: ObserveEvent[]; ageMs: number; requestMs: number; requests: number; problem: string | null };
const STALE_MS = 10_000;
const WORD: Record<ObserveVerdict, string> = { equal: "Equal", rounding: "Rounding", timing: "Timing", different: "Different", missing: "No comparison" };
const TONE: Record<ObserveVerdict, string> = { equal: "border-emerald-500/60 text-emerald-300", rounding: "border-sky-500/60 text-sky-300", timing: "border-amber-500/70 text-amber-300", different: "border-red-500/70 text-red-300", missing: "border-border text-muted-foreground" };
const Badge = ({ verdict }: { verdict: ObserveVerdict }) => <span data-verdict={verdict} className={cn("rounded border px-1.5 py-0.5 text-[10px] uppercase", TONE[verdict])}>{WORD[verdict]}</span>;
const time = (ms: string) => new Date(Number(ms)).toLocaleTimeString();
const ms = (x: number | null | undefined) => (x == null ? "not measured" : `${x.toFixed(1)} ms`);

/** Resources that were produced or lost; the loss figure is only ever the engine's. */
function Ledger({ ledger }: { ledger: ObserveInterval["engine"] }) {
  if (!ledger) return <span>no engine ledger</span>;
  const rows = TERRITORY_RESOURCES.filter((r) => ledger[r].produced.num !== "0" || ledger[r].overflow.num !== "0");
  if (!rows.length) return <span>nothing produced</span>;
  return <>{rows.map((r) => <span key={r} className="mr-2">{r} made {ledger[r].produced.text}{ledger[r].overflow.num !== "0" && <span className="text-amber-300"> · lost {ledger[r].overflow.text} to a full store</span>}</span>)}</>;
}
const lasted = (from: string, to: string) => { const s = Math.max(0, Math.round((Number(to) - Number(from)) / 1000)); return s < 90 ? `${s}s` : s < 5_400 ? `${Math.round(s / 60)} min` : `${(s / 3600).toFixed(1)} h`; };

const moved = (e: ObserveEvent) => (e.jump ? TERRITORY_RESOURCES.filter((r) => e.jump![r].num !== "0").map((r) => `${r} ${e.jump![r].num.startsWith("-") ? "" : "+"}${e.jump![r].text}`).join(", ") : "");

/** The cause, only as far as the events show one. */
function Why({ events }: { events: ObserveEvent[] }) {
  const first = events.find((e) => e.firstDifference), shifted = first && moved(first) ? first : events.find((e) => moved(e));
  return (
    <div data-testid="why" className="rounded border border-red-500/60 p-2">
      {first ? <p>First difference: {time(first.atMs)}, "{first.label}".</p> : <p>The first difference is older than the events kept here.</p>}
      {shifted ? <p className="text-red-300">At "{shifted.label}" the game applied the change to time already played: {moved(shifted)} with no time passing.</p> : <p className="text-muted-foreground">The cause is not identified from these events.</p>}
    </div>
  );
}

export function ObserverSection({ state }: { state: ObserverState }) {
  if (state.kind !== "ok") {
    return (
      <p data-testid="observer" className="rounded border border-amber-500/60 p-2 text-amber-200">
        {state.kind === "loading" ? "Asking the observer…" : state.kind === "unwatched" ? "The observer is not watching this territory yet. It starts when the game changes it." : `Observer unavailable: ${state.message}. The game is unaffected; nothing is being compared.`}
      </p>
    );
  }
  const { view, events, ageMs, requestMs, requests, problem } = state;
  const stale = ageMs > STALE_MS || !!problem;
  // A verdict is only as good as its evidence: no fixture, lost engine or old answer may look like agreement.
  const usable = view.source === "live-local-game" && view.engine.connected && !stale;
  const shown = (v: ObserveVerdict): ObserveVerdict => (usable ? v : "missing");
  return (
    <section data-testid="observer" className="space-y-2">
      {view.source === "synthetic-fixture" && <p className="rounded border border-amber-500 p-2 font-bold text-amber-200">SYNTHETIC FIXTURE: not a game run and not an engine result.</p>}
      <p className="flex flex-wrap items-center gap-2">Frontier and Continuum: <Badge verdict={shown(view.verdict)} /><span className="text-muted-foreground">evidence: {view.source === "live-local-game" ? "live local game" : "synthetic"}</span></p>
      {stale && <p className="text-amber-300">Stale: {problem ?? `no answer for ${Math.round(ageMs / 1000)} s`}. Showing the last answer.</p>}
      {!view.engine.connected && <p className="text-amber-300">Engine not connected: {view.engine.reason ?? "no reason given"}.</p>}
      {view.verdict === "timing" && <p className="text-amber-300">Timing: the two differ by no more than can be explained because the instant of a change is not known.</p>}
      {usable && (view.verdict === "different" || view.verdict === "timing") && <Why events={events} />}
      {view.gap && <p className="text-amber-300">The comparison started again: {view.gap}</p>}
      <p className="text-muted-foreground">Watching since {time(view.watchingSinceMs)} · game last settled {time(view.lastSettledAtMs)} · observed {time(view.observedAtMs)}</p>
      {view.total.map((r) => (
        <div key={r.name} className="border-t border-border/40 py-1">
          <p className="flex flex-wrap items-center gap-x-2 font-mono"><span>{r.name}</span><span className="ml-auto"><Badge verdict={shown(r.verdict)} /></span></p>
          <p className="break-all font-mono text-muted-foreground">Frontier {r.frontier.text} · Continuum {r.continuum?.text ?? "no answer"} · difference {r.difference?.text ?? "unknown"}</p>
        </div>
      ))}
      <p className="text-muted-foreground">Totals are stored plus collected since watching began.</p>
      <p className="font-mono">Since watching began, engine's ledger (the game records no losses): <Ledger ledger={view.ledger} /></p>
      <p className="uppercase tracking-wide text-muted-foreground">Observed events, newest first</p>
      {!events.length && <p className="text-muted-foreground">None yet.</p>}
      {[...events].reverse().slice(0, 40).map((e) => (
        <div key={e.seq} className="border-b border-border/40 py-1">
          <p><span className="font-mono text-muted-foreground">{time(e.atMs)}</span> {e.label} <Badge verdict={shown(e.verdict)} />{e.firstDifference && <span className="text-red-300"> first difference</span>}</p>
          {moved(e) && <p className="rounded border border-red-500/60 p-1 text-red-300">Changed past time (no time passed): {moved(e)}</p>}
          {e.interval && (
            <p className="font-mono text-[10px]">{e.kind === "clock-moved" ? "Developer tool: game time was skipped," : lasted(e.interval.fromMs, e.atMs)} at {e.interval.ratesPerMinute.iron.toFixed(1)}/min iron, {e.interval.ratesPerMinute.crystal.toFixed(1)}/min crystal · limit {e.interval.capacity} · engine's ledger: <Ledger ledger={e.interval.engine} /></p>
          )}
          <p className="font-mono text-[10px] text-muted-foreground">gained {e.gained.filter((g) => g.frontier.num !== "0").map((g) => `${g.name} ${g.frontier.text} (engine ${g.continuum?.text ?? "none"})`).join(", ") || "nothing"}{e.cost.gameMs !== null && ` · game ${ms(e.cost.gameMs)} · observer added ${ms(e.cost.hookMs)}`}</p>
        </div>
      ))}
      <p className="text-[10px] text-muted-foreground">Overhead: this panel's request {ms(requestMs)}, {requests} requests while open. Server medians: game action {ms(view.performance.gameMs?.median)}, observer hook {ms(view.performance.hookMs?.median)}, engine round trip {ms(view.performance.engineRoundTripMs?.median)}. Engine {view.engine.sha?.slice(0, 7) ?? "unknown"} · {OBSERVE_SCHEMA}</p>
    </section>
  );
}
