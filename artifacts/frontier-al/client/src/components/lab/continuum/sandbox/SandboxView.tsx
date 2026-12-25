/** The sandbox page without state: the territory, its time controls, both sides and the history. */
import { SHADOW_SCHEMA, type ShadowAction, type ShadowReplay, type ShadowRow, type ShadowVerdict, type ShadowView } from "@shared/continuumShadow";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { TerritoryScene } from "./TerritoryScene";

export type SandboxState =
  | { kind: "loading" } | { kind: "off" } | { kind: "error"; message: string }
  | { kind: "ready"; view: ShadowView; busy: boolean; message: string | null; replay: ShadowReplay | null };
interface Props { state: SandboxState; onAct: (a: ShadowAction) => void; onReset: () => void; onReplay: () => void; onRestartEngine: () => void }

const JUMPS = [["1h", 1], ["24h", 24], ["7d", 168], ["30d", 720]] as const;
const WORD: Record<ShadowVerdict, string> = { equal: "Equal", rounding: "Not equal: within 1e-9", different: "Different", missing: "No engine answer" };
const TONE: Record<ShadowVerdict, string> = { equal: "border-emerald-500/60 text-emerald-300", rounding: "border-sky-500/60 text-sky-300", different: "border-red-500/70 text-red-300", missing: "border-border text-muted-foreground" };

export const elapsed = (ms: number) => {
  const s = Math.floor(ms / 1000), d = Math.floor(s / 86_400), h = Math.floor((s % 86_400) / 3600), m = Math.floor((s % 3600) / 60);
  return `+${[d && `${d}d`, h && `${h}h`, m && `${m}m`, `${s % 60}s`].filter(Boolean).join(" ")}`.replace(/ 0s$/, "");
};

export const isFixture = (v: ShadowView) => v.sessionId.startsWith("fixture:");

/** Green needs more than equal numbers: a connected engine and every check passing. */
export const shownVerdict = (v: ShadowView): ShadowVerdict => {
  if (!v.engine.connected || isFixture(v)) return "missing";
  if (v.checks.some((c) => !c.ok) || v.ledger.some((l) => !l.holds)) return "different";
  return v.verdict;
};

const Badge = ({ verdict }: { verdict: ShadowVerdict }) => <span data-verdict={verdict} className={cn("rounded border px-1.5 py-0.5 text-[10px] uppercase", TONE[verdict])}>{WORD[verdict]}</span>;

function Rows({ title, rows, fixture }: { title: string; rows: ShadowRow[]; fixture: boolean }) {
  return (
    <div>
      <p className="mt-2 text-xs uppercase tracking-wide text-muted-foreground">{title}</p>
      {rows.map((r) => (
        <details key={r.name} className="border-b border-border/40 py-1 text-xs">
          <summary className="flex cursor-pointer flex-wrap items-center gap-x-2 font-mono">
            <span className="w-24">{r.name}</span><span>{r.frontier.text}</span><span className="text-muted-foreground">engine {r.continuum?.text ?? "—"}</span>
            <span className="ml-auto"><Badge verdict={fixture ? "missing" : r.verdict} /></span>
          </summary>
          <p className="break-all pt-1 font-mono text-[10px] text-muted-foreground">
            Frontier {r.frontier.num}/{r.frontier.den} · engine {r.continuum ? `${r.continuum.num}/${r.continuum.den}` : "no answer"} · difference {r.difference ? `${r.difference.num}/${r.difference.den}` : "unknown"}
          </p>
        </details>
      ))}
    </div>
  );
}

export function SandboxView({ state, onAct, onReset, onReplay, onRestartEngine }: Props) {
  if (state.kind === "loading") return <p role="status">Loading the sandbox…</p>;
  if (state.kind === "off") return <p data-testid="sandbox-off">The shadow mode is off. It is a separate local program; nothing here runs against the game server.</p>;
  if (state.kind === "error") return <p role="alert" className="break-words text-red-300">{state.message}</p>;
  const { view, busy, message, replay } = state;
  const verdict = shownVerdict(view);
  const last = view.steps[view.steps.length - 1];
  const button = (id: string, label: string, run: () => void, blocked: string | null = null) => (
    <span key={id} className="flex flex-col">
      <Button data-testid={id} size="sm" variant="outline" disabled={busy || !!blocked} onClick={run}>{label}</Button>
      {blocked && <span className="max-w-40 pt-0.5 text-[10px] text-muted-foreground">{blocked}</span>}
    </span>
  );
  return (
    <div className="space-y-3">
      {isFixture(view) && <p data-testid="fixture-banner" className="rounded border border-amber-500 p-2 text-center text-sm font-bold text-amber-200">TEST FIXTURE — written by hand to show the layout. Not a game run and not an engine result.</p>}
      <p className="text-xs text-amber-200">Synthetic territory in a throwaway local database. Frontier decides everything; the engine only watches.</p>
      <div className="flex flex-wrap items-center gap-2">
        <span data-testid="sandbox-clock" className="font-mono text-lg">{elapsed(Number(view.nowMs) - Number(view.startedAtMs))}</span>
        {JUMPS.map(([label, hours]) => button(`jump-${label}`, `+${label}`, () => onAct({ kind: "wait", ms: hours * 3_600_000 })))}
      </div>
      {message && <p role="alert" className="text-sm text-amber-300">{message}</p>}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <div className="space-y-3">
          <TerritoryScene view={view} />
          <div className="flex flex-wrap items-start gap-2">
            {view.actions.filter((a) => a.action.kind !== "wait").map((a) => button(`act-${a.action.kind}${a.action.kind === "build" ? `-${a.action.building}` : ""}`, a.label, () => onAct(a.action), a.blocked))}
          </div>
          <div className="flex flex-wrap gap-2">
            {button("sandbox-reset", "Reset territory", onReset)}
            {button("sandbox-replay", "Replay history", onReplay)}
            {button("sandbox-restart", "Restart engine", onRestartEngine)}
          </div>
          {replay && <p className={cn("text-xs", replay.identical ? "text-muted-foreground" : "text-red-300")}>{replay.identical ? `Replay of ${replay.steps} steps ended identical.` : `Replay does not match: ${replay.original} became ${replay.replayed}.`}</p>}
        </div>
        <div className="space-y-3">
          <section className="rounded-md border border-border/60 bg-card/60 p-3">
            <p data-testid="verdict" className="flex items-center gap-2 text-sm">Frontier and engine now: <Badge verdict={verdict} /></p>
            {!view.engine.connected && <p className="text-xs text-amber-300">Engine not connected: {view.engine.reason ?? "no reason given"}.</p>}
            <p className="break-all text-[10px] text-muted-foreground">Engine {view.engine.sha ?? "unknown"} · {SHADOW_SCHEMA}</p>
            {view.checks.filter((c) => !c.ok).map((c) => <p key={c.name} className="text-xs text-red-300">Check failed, {c.name}: {c.detail}</p>)}
            <Rows title="Stored now" rows={view.stored} fixture={isFixture(view)} />
            <Rows title="Collected since the start" rows={view.collected} fixture={isFixture(view)} />
            <p className="mt-2 text-xs uppercase tracking-wide text-muted-foreground">Engine ledger: produced, lost to full stores</p>
            {view.ledger.map((l) => (
              <p key={l.resource} className="font-mono text-[10px]">{l.resource}: {l.start.text} + {l.produced.text} made = {l.stored.text} stored + {l.collected.text} collected + <span className="text-amber-300">{l.overflow.text} lost</span>{!l.holds && <span className="text-red-300"> · does not balance</span>}</p>
            ))}
          </section>
          <section data-testid="history" className="rounded-md border border-border/60 bg-card/60 p-3">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">What happened, newest first</p>
            <ol className="max-h-72 overflow-y-auto">
              {[...view.steps].reverse().map((s) => (
                <li key={s.seq} className="border-b border-border/40 py-1 text-xs">
                  <span className="font-mono text-muted-foreground">{elapsed(Number(s.atMs) - Number(view.startedAtMs))}</span> {s.label} <Badge verdict={isFixture(view) ? "missing" : s.verdict} />
                  {s.refused && <span className="text-amber-300"> refused: {s.refused}</span>}
                  {s.firstDifference && !isFixture(view) && s.verdict === "different" && <span className="text-red-300"> first differs: {s.firstDifference}</span>}
                </li>
              ))}
            </ol>
          </section>
          <section data-testid="costs" className="rounded-md border border-border/60 bg-card/60 p-3 text-xs">
            <p className="uppercase tracking-wide text-muted-foreground">Cost of the last step (one sample; says nothing about correctness)</p>
            {last?.cost ? (
              <p className="font-mono">Frontier {last.cost.gameMs.toFixed(1)} ms, {last.cost.sqlStatements} SQL statements · {last.cost.engine ? `engine replayed ${last.cost.engine.events} events: compute ${last.cost.engine.computeMs.toFixed(1)} ms, state build ${last.cost.engine.prepareMs.toFixed(1)} ms, round trip ${last.cost.engine.roundTripMs.toFixed(1)} ms` : "no engine timing"}</p>
            ) : <p className="text-muted-foreground">Not measured.</p>}
          </section>
        </div>
      </div>
    </div>
  );
}
