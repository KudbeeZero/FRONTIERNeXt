/** The panel's content, without state. Frontier's figures are the server's; nothing here is computed for the engine. */
import { BUILDING_INFO, TERRITORY_RESOURCES, type TerritoryView } from "@shared/territory";
import type { Entry, Segment } from "@/lib/inspector/journal";
import { ObserverSection, type ObserverState } from "./ObserverSection";

export interface InspectorPanelProps {
  territory: TerritoryView | null;
  serverNow: number | null;
  receivedAgoMs: number | null;
  entries: Entry[];
  segments: Segment[];
  onClose: () => void;
  /** Absent until the observer has been asked. */
  observer?: ObserverState | null;
  /** The plot selected in the game is not the player's, so this is another one. */
  selectedElsewhere?: boolean;
}

/** The selected territory; failing that the player's first, and whether that is a substitute. */
export function inspected(territories: TerritoryView[], selectedParcelId: string | null) {
  const selected = territories.find((t) => t.parcelId === selectedParcelId);
  const territory = selected ?? territories[0] ?? null;
  return { territory, selectedElsewhere: !!territory && !!selectedParcelId && !selected };
}
const STALE_MS = 15_000;
const time = (ms: number) => new Date(ms).toLocaleTimeString();
const lasted = (ms: number) => (ms < 90_000 ? `${Math.round(ms / 1000)}s` : ms < 5_400_000 ? `${Math.round(ms / 60_000)} min` : `${(ms / 3_600_000).toFixed(1)} h`);
const num = (x: number) => (Number.isInteger(x) ? String(x) : x.toFixed(2));

export function InspectorPanel({ territory: t, serverNow, receivedAgoMs, entries, segments, onClose, observer, selectedElsewhere }: InspectorPanelProps) {
  const c = t?.base.construction;
  const shown = TERRITORY_RESOURCES.filter((r) => t && (t.rates[r] || t.base.stock[r]));
  return (
    <aside data-testid="inspector" aria-label="Continuum Inspector" className="fixed inset-x-0 bottom-0 z-[60] max-h-[70vh] space-y-3 overflow-y-auto border border-border bg-card/95 p-3 text-xs shadow-2xl md:inset-x-auto md:bottom-4 md:left-4 md:top-16 md:max-h-none md:w-96 md:rounded-lg">
      <div className="flex items-center justify-between gap-2">
        <p className="font-display uppercase tracking-wider">Continuum Inspector{t && <span className="block text-primary">Plot #{t.plotId}</span>}</p>
        <button type="button" data-testid="inspector-close" onClick={onClose} className="rounded border border-border px-2 py-0.5">Close</button>
      </div>
      <p className="text-muted-foreground">Local development only. Evidence: live local game, as seen by this browser. It sends nothing and changes nothing.</p>
      {t && selectedElsewhere && <p className="text-amber-300">The selected plot is not one of your territories. This is your Plot #{t.plotId}.</p>}
      {observer ? <ObserverSection state={observer} /> : <p className="rounded border border-amber-500/60 p-2 text-amber-200">Observer not connected: there is no Continuum result, no difference and no stored settlement time. Nothing is being compared.</p>}
      {!t || serverNow === null ? <p className="text-muted-foreground">No territory to show yet.</p> : (
        <>
          <section>
            <p className="font-bold">Plot #{t.plotId}</p>
            <p className="text-muted-foreground">Frontier's answer for {time(serverNow)}, settled when it was read.</p>
            {receivedAgoMs !== null && receivedAgoMs > STALE_MS && <p className="text-amber-300">Stale: no new answer for {lasted(receivedAgoMs)}.</p>}
            <table className="mt-1 w-full font-mono">
              <thead><tr className="text-left text-muted-foreground"><th>resource</th><th>Frontier stored</th>{!observer && <th>Continuum</th>}</tr></thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r} className="border-t border-border/40 align-top">
                    <td>{r}</td>
                    <td>{num(t.base.stock[r])} of {t.capacity}<br /><span className="text-muted-foreground">{t.rates[r].toFixed(1)}/min</span>{t.base.stock[r] >= t.capacity && <span className="block text-amber-300">full: production lost, loss amount not measured</span>}</td>
                    {!observer && <td className="text-muted-foreground">not observed</td>}
                  </tr>
                ))}
              </tbody>
            </table>
            {!shown.length && <p className="text-muted-foreground">Nothing is produced or stored yet.</p>}
            {c && <p className="text-amber-300">{BUILDING_INFO[c.type].name} level {c.level}: {lasted(Math.max(0, c.completesAt - serverNow))} left</p>}
            <p className="text-muted-foreground">Power {t.power.supply} supply / {t.power.demand} demand</p>
          </section>
          <section data-testid="inspector-ledger">
            <p className="uppercase tracking-wide text-muted-foreground">Watched stretches, newest first</p>
            {!segments.length && <p className="text-muted-foreground">None yet.</p>}
            {[...segments].reverse().slice(0, 20).map((s) => (
              <p key={s.fromMs} className="border-b border-border/40 py-1">
                {time(s.fromMs)} to {time(s.toMs)} · {lasted(s.toMs - s.fromMs)}<br />
                <span className="font-mono">iron {num(s.from.iron)} → {num(s.to.iron)} · {s.ratePerMinute ? `${s.ratePerMinute.iron.toFixed(1)}/min` : "rate changed inside"}</span>
              </p>
            ))}
          </section>
          <section data-testid="inspector-history">
            <p className="uppercase tracking-wide text-muted-foreground">What happened, newest first</p>
            {[...entries].reverse().slice(0, 50).map((e) => (
              <p key={e.seq} className="border-b border-border/40 py-1"><span className="font-mono text-muted-foreground">{time(e.atMs)}</span> <span className={e.kind === "refused" || e.kind === "gap" ? "text-amber-300" : undefined}>{e.label}</span></p>
            ))}
          </section>
        </>
      )}
    </aside>
  );
}
