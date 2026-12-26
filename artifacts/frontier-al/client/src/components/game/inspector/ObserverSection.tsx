/** What the server observer says about the selected territory. */
import { OBSERVE_SCHEMA, type ObserveEvent, type ObserveInterval, type ObserveReason, type ObserveTerms, type ObserveUncertainty, type ObserveVerdict, type ObserveView } from "@shared/continuumObserve";
import { TERRITORY_RESOURCES } from "@shared/territory";
import { cn } from "@/lib/utils";

export type ObserverState =
  | { kind: "loading" } | { kind: "unwatched" } | { kind: "signed-out" } | { kind: "forbidden" } | { kind: "unavailable"; message: string }
  /** `problem` is set when the latest request failed and this is the answer before it. */
  | { kind: "ok"; view: ObserveView; events: ObserveEvent[]; ageMs: number; requestMs: number; requests: number; problem: string | null };
const STALE_MS = 10_000;
const WORD: Record<ObserveVerdict, string> = { equal: "Equal", rounding: "Rounding", timing: "Timing", different: "Different", missing: "No comparison", pending: "Pending" };
const TONE: Record<ObserveVerdict, string> = { equal: "border-emerald-500/60 text-emerald-300", rounding: "border-sky-500/60 text-sky-300", timing: "border-amber-500/70 text-amber-300", different: "border-red-500/70 text-red-300", missing: "border-border text-muted-foreground", pending: "border-border text-muted-foreground" };
const SOURCE: Record<ObserveEvent["atSource"], string> = { game: "instant written by the game", commit: "database commit time", statement: "statement time", observer: "when the observer saw it" };
const REASON: Record<ObserveReason, string> = {
  "overlapping-actions": "the game timed an action before a change that had already been committed",
  "engine-milliseconds": "the commit time is known to a microsecond, the engine takes whole milliseconds",
  "commit-time-unavailable": "the database keeps no commit times, so the statement's time was used",
};
const Badge = ({ verdict }: { verdict: ObserveVerdict }) => <span data-verdict={verdict} className={cn("rounded border px-1.5 py-0.5 text-[10px] uppercase", TONE[verdict])}>{WORD[verdict]}</span>;
const time = (ms: string | number) => new Date(Number(ms)).toLocaleTimeString();
/** Local time with all six decimals the database gave. */
const micro = (us: string) => { const d = new Date(Number(BigInt(us) / 1000n)); return `${[d.getHours(), d.getMinutes(), d.getSeconds()].map((x) => String(x).padStart(2, "0")).join(":")}.${us.padStart(6, "0").slice(-6)}`; };
const ms = (x: number | null | undefined) => (x == null ? "not measured" : `${Number.isInteger(x) ? x : x.toFixed(1)} ms`);
/** A server reason that is about to be followed by the panel's own full stop. */
const clause = (s: string) => s.replace(/\.+$/, "");
const signed = (q: { num: string; text: string }) => `${q.num.startsWith("-") ? "" : "+"}${q.text}`;
const nonZero = (amounts: Record<string, { num: string; text: string }>) => TERRITORY_RESOURCES.filter((r) => amounts[r] && amounts[r].num !== "0");
const lasted = (from: string, to: string) => { const s = Math.max(0, Math.round((Number(to) - Number(from)) / 1000)); return s < 90 ? `${s}s` : s < 5_400 ? `${Math.round(s / 60)} min` : `${(s / 3600).toFixed(1)} h`; };
const moved = (e: ObserveEvent) => (e.jump ? nonZero(e.jump).map((r) => `${r} ${signed(e.jump![r])}`).join(", ") : "");

/** Resources that were produced or lost; the loss figure is only ever the engine's. */
function Ledger({ ledger }: { ledger: ObserveInterval["engine"] }) {
  if (!ledger) return <span>no engine ledger</span>;
  const rows = TERRITORY_RESOURCES.filter((r) => ledger[r].produced.num !== "0" || ledger[r].overflow.num !== "0");
  if (!rows.length) return <span>nothing produced</span>;
  return <>{rows.map((r) => <span key={r} className="mr-2">{r} made {ledger[r].produced.text}{ledger[r].overflow.num !== "0" && <span className="text-amber-300"> · lost {ledger[r].overflow.text} to a full store</span>}</span>)}</>;
}

function Terms({ before, after }: { before: ObserveTerms; after: ObserveTerms }) {
  const changes = [
    before.biome !== after.biome && `biome ${before.biome} → ${after.biome}`,
    before.richness !== after.richness && `richness ${before.richness} → ${after.richness}`,
    before.yield !== after.yield && `yield ${before.yield} → ${after.yield}`,
    before.capacity !== after.capacity && `store limit ${before.capacity} → ${after.capacity}`,
    ...TERRITORY_RESOURCES.map((r) => before.ratesPerMinute[r] !== after.ratesPerMinute[r] && `${r}/min ${before.ratesPerMinute[r].toFixed(1)} → ${after.ratesPerMinute[r].toFixed(1)}`),
  ].filter(Boolean);
  return <p>{changes.length ? changes.join(" · ") : "terms unchanged"}</p>;
}

const Uncertainty = ({ entries }: { entries: ObserveUncertainty[] }) => (
  <>{entries.map((u, i) => <p key={`${u.eventId}-${i}`} className="text-amber-300">Instant uncertain by {ms(u.ms)}: {REASON[u.reason] ?? u.reason}. Allows {nonZero(u.bound).map((r) => `${r} ${u.bound[r].text}`).join(", ") || "nothing"}.</p>)}</>
);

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

function Health({ view }: { view: ObserveView }) {
  const { feed, engine, queues, counts } = view.health, lag = view.performance.lagMs;
  const queue = (q: { depth: number; max: number; limit: number }) => `${q.depth} / ${q.max} / ${q.limit}`;
  return (
    <details data-testid="health" className="rounded border border-border/60 p-2">
      <summary className="cursor-pointer uppercase tracking-wide text-muted-foreground">Observer health</summary>
      <p>Commit feed {feed.state}{feed.reason ? ` (${feed.reason})` : ""} · reconnects {feed.reconnects} · {feed.commitTimes ? "commit times" : "no commit times"}</p>
      <p>Engine {engine.state} · timeouts {engine.timeouts} · malformed {engine.malformed} · restarts {engine.restarts}</p>
      <p>Queues now / max / limit: changes {queue(queues.changes)} · comparisons {queue(queues.comparisons)}</p>
      <p>Lag p50 {ms(lag?.median)} · p95 {ms(lag?.p95)}</p>
      <p>lost changes {counts.lostChanges} · dropped comparisons {counts.droppedComparisons} · missing reports {counts.reportsMissing} · duplicates {counts.duplicates}</p>
    </details>
  );
}

export function ObserverSection({ state }: { state: ObserverState }) {
  if (state.kind !== "ok") {
    const words = {
      loading: "Asking the observer…", unwatched: "The observer is not watching this territory yet. It starts when the game changes it.",
      "signed-out": "Sign in to the game to see the observer.", forbidden: "This territory is not yours, so the observer does not show it.",
    };
    return <p data-testid="observer" className="rounded border border-amber-500/60 p-2 text-amber-200">{state.kind === "unavailable" ? `Observer unavailable: ${clause(state.message)}. The game is unaffected; nothing is being compared.` : words[state.kind]}</p>;
  }
  const { view, events, ageMs, requestMs, requests, problem } = state;
  const stale = view.stale || ageMs > STALE_MS || !!problem;
  // A verdict is only as good as its evidence: no fixture, lost engine, old answer or unfinished comparison may look like agreement.
  const usable = view.source === "live-local-game" && view.engine.connected && !stale;
  const shown = (v: ObserveVerdict): ObserveVerdict => (usable || v === "pending" ? v : "missing");
  const waiting = events.some((e) => e.verdict === "pending");
  // Totals that agreed before say nothing about a change still being compared.
  const current = (v: ObserveVerdict): ObserveVerdict => (waiting && (v === "equal" || v === "rounding") ? "pending" : v);
  const unexplained = events.filter((e) => e.kind === "unexplained");
  return (
    <section data-testid="observer" className="space-y-2">
      {view.source === "synthetic-fixture" && <p className="rounded border border-amber-500 p-2 font-bold text-amber-200">SYNTHETIC FIXTURE: not a game run and not an engine result.</p>}
      <p className="flex flex-wrap items-center gap-2">Frontier and Continuum: <Badge verdict={shown(current(view.verdict))} /><span className="text-muted-foreground">evidence: {view.source === "live-local-game" ? "live local game" : "synthetic"} · version {view.version}</span></p>
      {!!unexplained.length && <p data-testid="unexplained" className="rounded border-2 border-red-500 p-2 font-bold text-red-300">UNEXPLAINED CHANGE: {unexplained.slice(-3).map((e) => `${e.label} (${time(e.atMs)})`).join("; ")}. Neither the game's rule nor a reported action accounts for it.</p>}
      {stale && <p className="text-amber-300">Stale: {clause(problem ?? view.missingReason ?? (view.stale ? "the server reports its comparison is old" : `no answer for ${Math.round(ageMs / 1000)} s`))}. Showing the last finished comparison.</p>}
      {!stale && view.missingReason && <p className="text-amber-300">No answer: {view.missingReason}</p>}
      {!view.engine.connected && <p className="text-amber-300">Engine not connected: {clause(view.engine.reason ?? "no reason given")}.</p>}
      {view.verdict === "timing" && <p className="text-amber-300">Timing: further apart than rounding, but within what the uncertainty listed below can explain.</p>}
      {usable && (view.verdict === "different" || view.verdict === "timing") && <Why events={events} />}
      {view.gap && <p className="text-amber-300">The comparison started again: {view.gap}</p>}
      <p className="text-muted-foreground">Watching since {time(view.watchingSinceMs)} · totals as of {time(view.observedAtMs)} · last settled (game's stored clock) {time(view.lastSettledAtMs)}</p>
      {view.total.map((r) => (
        <div key={r.name} className="border-t border-border/40 py-1">
          <p className="flex flex-wrap items-center gap-x-2 font-mono"><span>{r.name}</span><span className="ml-auto"><Badge verdict={shown(current(r.verdict))} /></span></p>
          <p className="break-all font-mono text-muted-foreground">Frontier {r.frontier.text} · Continuum {r.continuum?.text ?? "no answer"} · difference {r.difference?.text ?? "unknown"}</p>
          <p className="break-all font-mono text-[10px] text-muted-foreground">rounding allows {r.roundingBound.text} · timing allows {r.timingBound.text}</p>
        </div>
      ))}
      <p className="text-muted-foreground">Totals are stored plus collected since watching began.</p>
      <Uncertainty entries={view.uncertainty} />
      <p className="font-mono">Since watching began, engine's ledger (the game records no losses): <Ledger ledger={view.ledger} /></p>
      <p className="uppercase tracking-wide text-muted-foreground">Observed events, newest first</p>
      {!events.length && <p className="text-muted-foreground">None yet.</p>}
      {[...events].reverse().slice(0, 40).map((e) => (
        <div key={e.seq} className={cn("border-b border-border/40 py-1", e.kind === "unexplained" && "border-l-4 border-l-red-500 pl-2")}>
          <p>{e.label} <Badge verdict={shown(e.verdict)} />{e.firstDifference && <span className="text-red-300"> first difference</span>}</p>
          <p className="font-mono text-[10px] text-muted-foreground">{e.committedAtUs ? `committed ${micro(e.committedAtUs)}` : `at ${time(e.atMs)}, no commit`} · compared at {time(e.atMs)}, {SOURCE[e.atSource]} · version {e.version} · id {e.id}</p>
          {moved(e) && <p className="rounded border border-red-500/60 p-1 text-red-300">Changed past time (no time passed): {moved(e)}</p>}
          {e.missingReason && <p className="text-amber-300">No answer: {e.missingReason}</p>}
          <Uncertainty entries={e.uncertainty} />
          <div className="font-mono text-[10px]">
            <Terms {...e.terms} />
            {e.interval && <p>{e.kind === "clock-moved" ? "Developer tool: game time was skipped," : lasted(e.interval.fromMs, e.atMs)} at {e.interval.ratesPerMinute.iron.toFixed(1)}/min iron, {e.interval.ratesPerMinute.crystal.toFixed(1)}/min crystal · limit {e.interval.capacity} · engine's ledger: <Ledger ledger={e.interval.engine} /></p>}
            <p className="text-muted-foreground">
              {e.verdict === "pending" ? "gained: not compared yet" : !e.missingReason && e.gained.some((g) => !g.continuum) ? "gained: this step cannot be compared: the event before had no answer" : `gained ${e.gained.filter((g) => g.frontier.num !== "0").map((g) => `${g.name} ${g.frontier.text} (engine ${g.continuum?.text ?? "none"})`).join(", ") || "nothing"}`}
              {e.cost.gameMs !== null && ` · game ${ms(e.cost.gameMs)} · observer added ${ms(e.cost.hookMs)}`}
            </p>
          </div>
        </div>
      ))}
      <Health view={view} />
      <p className="text-[10px] text-muted-foreground">Overhead: this panel's request {ms(requestMs)}, {requests} requests while open. Server medians: game action {ms(view.performance.gameMs?.median)}, observer hook {ms(view.performance.hookMs?.median)}, engine round trip {ms(view.performance.engineRoundTripMs?.median)}. Engine {view.engine.sha?.slice(0, 7) ?? "unknown"} · {OBSERVE_SCHEMA}</p>
    </section>
  );
}
