/**
 * The Battlefront: this player's own battles from launch to aftermath, who can lead, and how well their land is held.
 * A chosen battle takes the whole room (BattleTheatre). Times are the server's; nothing here predicts a result.
 */
import { plotLookup } from "@/lib/plotIndex";
import { useMemo, useState, type ReactNode } from "react";
import { ArrowRight, Clock, Crosshair, ShieldAlert, ShieldCheck, Swords } from "lucide-react";
import type { Battle, LandParcel, Player } from "@shared/schema";
import type { CommandStatus } from "@/lib/headquarters";
import { OPERATION, defences, operationState, ownBattles, upcoming } from "@/lib/battlefront/operations";
import { pendingState } from "@/lib/battlefront/timeline";
import { haulText } from "@/lib/battlefront/situation";
import { useReadiness } from "@/lib/battlefront/useBriefing";
import { cn } from "@/lib/utils";
import { COMMANDER_IMAGES, formatCountdown } from "../commander/shared";
import { Card, Empty, LINK, Meter, PRIMARY, SECONDARY } from "../destination/ui";
import { useServerSecond } from "../headquarters/CommanderHeadquarters";
import { BattleTheatre } from "../battlefront/BattleTheatre";

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80";

export interface OperationsProps {
  player: Player; players: Player[]; parcels: LandParcel[]; battles: Battle[];
  status: (now: number) => CommandStatus | null;
  /** The battle on the big stage, or null for the overview. */
  watching: string | null;
  onWatch: (battleId: string | null) => void;
  onPlan: (parcelId?: string) => void;
  onDefences: (parcelId: string) => void;
  onShowPlot: (parcelId: string) => void;
}

export function Operations({ player, players, parcels, battles, status, watching, onWatch, onPlan, onDefences, onShowPlot }: OperationsProps) {
  const now = useServerSecond();
  const readiness = useReadiness();
  const [side, setSide] = useState<"all" | "raids" | "defences">("all");
  const plots = plotLookup(parcels).byId;
  const names = useMemo(() => new Map(players.map((p) => [p.id, p.name])), [players]);
  const { running, decided } = useMemo(() => ownBattles(battles, player.id), [battles, player.id]);
  const mine = useMemo(() => defences(parcels.filter((p) => p.ownerId === player.id), running), [parcels, running, player.id]);

  const watched = battles.find((b) => b.id === watching);
  if (watched) return <div className="min-h-0 flex-1" data-testid="operations-theatre"><BattleTheatre battle={watched} viewer={player} players={players} parcels={parcels} onClose={() => onWatch(null)} onCounter={(id) => onPlan(id)} onTerritory={() => onShowPlot(watched.targetParcelId)} /></div>;

  const plotNo = (id: string) => plots.get(id)?.plotId;
  const name = (id: string | null) => (id === player.id ? "You" : id ? names.get(id) ?? "Another commander" : "Nobody");
  const state = status(now);
  const next = upcoming({ running, readiness, playerId: player.id, plotOf: plotNo, now });
  const history = decided.filter((b) => side === "all" || (side === "raids") === (b.attackerId === player.id));
  const wins = decided.filter((b) => operationState(b, player.id, now) === "won").length;

  return (
    <div className="dest-cols-3 grid min-h-0 flex-1 grid-cols-[14.5rem_minmax(0,1fr)_16rem] text-white xl:grid-cols-[19rem_minmax(0,1fr)_22rem]" data-testid="operations">
      <aside aria-label="Command" className="space-y-3 overflow-y-auto border-r border-white/10 p-3 xl:p-4">
        {state && (
          <Card testId="ops-status">
            <h3 className="text-base font-bold leading-tight">{state.title}</h3>
            <p className="mt-1 text-[13px] leading-relaxed text-white/80">{state.detail}</p>
            <button type="button" onClick={() => onPlan()} className={`${PRIMARY} mt-3 w-full`} data-testid="ops-plan"><Crosshair className="h-4 w-4" aria-hidden />Plan an attack</button>
          </Card>
        )}
        <Card title="Who can lead" delay={1} testId="ops-leaders" aside={readiness ? <span className="text-xs text-white/70">{readiness.activeAttacks} of {readiness.maxAttacks} running</span> : undefined}>
          {!readiness ? <p className="text-[13px] text-white/75">Asking the server…</p> : readiness.leaders.length === 0 ? <p className="text-[13px] text-white/75">Nobody yet. Name your commander first; it is free.</p> : (
            <ul className="space-y-2">{readiness.leaders.map((l) => {
              const away = !!l.readyAt && l.readyAt > now, art = l.tier && COMMANDER_IMAGES[l.tier as keyof typeof COMMANDER_IMAGES];
              return (
                <li key={l.id} className="flex items-center gap-2.5">
                  {art ? <img src={art} alt="" className={cn("h-10 w-10 shrink-0 rounded-md object-cover object-top", away && "opacity-50 grayscale")} /> : <span className="grid h-10 w-10 shrink-0 place-items-center rounded-md bg-white/10"><Swords className="h-4 w-4" aria-hidden /></span>}
                  <span className="min-w-0 flex-1"><span className="block break-words text-sm leading-tight font-semibold">{l.name}</span><span className="block text-xs text-white/70">{l.kind === "personal" ? "Your commander" : `Attack +${l.attackBonus}`}</span></span>
                  <span className={cn("shrink-0 text-right text-xs font-semibold", away ? "text-amber-200" : "text-emerald-200")}>{away ? formatCountdown(l.readyAt! - now) : "Ready"}</span>
                </li>
              );
            })}</ul>
          )}
        </Card>
        <Card title="What happens next" delay={2} testId="ops-next">
          {next.length === 0 ? <p className="text-[13px] text-white/75">Nothing is running. No clock is ticking for you.</p> : (
            <ol className="space-y-2.5">{next.slice(0, 5).map((e) => <li key={e.id} className="flex gap-2.5 text-[13px] leading-snug"><Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[color:var(--dest)]" aria-hidden /><span><span className="font-semibold tabular-nums">{formatCountdown(e.at - now)}</span> {e.text}.</span></li>)}</ol>
          )}
        </Card>
      </aside>

      <div className="min-w-0 space-y-5 overflow-y-auto p-3 xl:p-5">
        <section aria-label="Active operations" data-testid="ops-active">
          <h3 className="dest-label mb-2">Active operations</h3>
          {running.length === 0 ? <Empty action={<button type="button" onClick={() => onPlan()} className={SECONDARY}>Open the War Table</button>}>No battle of yours is running. Nobody is attacking you.</Empty> : (
            <ul className="space-y-3">{running.map((b) => {
              const s = operationState(b, player.id, now), live = pendingState(b, now), target = plots.get(b.targetParcelId), defending = b.defenderId === player.id;
              return (
                <li key={b.id} className={cn("dest-card dest-rise", defending && "!border-rose-300/60")} data-testid={`ops-battle-${b.id}`} data-state={s}>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div><Badge state={s} /><h4 className="mt-1.5 font-display text-lg font-bold leading-tight">Plot #{target?.plotId ?? "?"}</h4><p className="text-[13px] text-white/80">{name(b.attackerId)} against {name(b.defenderId)}</p></div>
                    <p className="text-right"><span className="font-display text-2xl font-bold tabular-nums">{live.awaiting ? "Deciding…" : formatCountdown(live.remainingMs)}</span><span className="block text-xs text-white/70">until it is decided</span></p>
                  </div>
                  <div className="mt-3"><Meter value={Math.round(live.progress * 100)} max={100} label="Time until this battle is decided" /></div>
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                    <p className="text-[13px] text-white/80">{defending ? "You can still empty the stores and reinforce." : `Sent: ${b.troopsCommitted} ${b.troopsCommitted === 1 ? "troop" : "troops"}, ${b.resourcesBurned.iron} iron, ${b.resourcesBurned.fuel} fuel${b.crystalBurned ? `, ${b.crystalBurned} crystal` : ""}.`}</p>
                    <button type="button" onClick={() => onWatch(b.id)} className={defending ? PRIMARY : SECONDARY} data-testid={`ops-watch-${b.id}`}>{defending ? "Defend" : "Watch"}<ArrowRight className="h-4 w-4" aria-hidden /></button>
                  </div>
                </li>
              );
            })}</ul>
          )}
        </section>

        <section aria-label="Past battles" data-testid="ops-history">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h3 className="dest-label">Past battles{decided.length > 0 && <span className="ml-2 font-sans text-xs font-normal normal-case tracking-normal text-white/70">{wins} won of {decided.length}</span>}</h3>
            <div role="group" aria-label="Which battles" className="flex gap-1">{([["all", "All"], ["raids", "Your raids"], ["defences", "Your defences"]] as const).map(([id, label]) => <button key={id} type="button" aria-pressed={side === id} onClick={() => setSide(id)} className={cn("min-h-8 rounded-md px-2.5 text-xs font-semibold", FOCUS, side === id ? "bg-white/15" : "text-white/75 hover:text-white")}>{label}</button>)}</div>
          </div>
          {history.length === 0 ? <Empty>{decided.length ? "None of this kind yet." : "You have not fought yet. Every battle of yours is kept here with its record."}</Empty> : (
            <ul className="divide-y divide-white/10">{history.slice(0, 20).map((b) => {
              const s = operationState(b, player.id, now), won = s === "won";
              return (
                <li key={b.id} className="flex items-center gap-3 py-2.5">
                  {won ? <ShieldCheck className="h-5 w-5 shrink-0 text-emerald-300" aria-hidden /> : <ShieldAlert className="h-5 w-5 shrink-0 text-rose-300" aria-hidden />}
                  <div className="min-w-0 flex-1"><p className="text-sm font-semibold">{b.attackerId === player.id ? "Raid on" : "Defence of"} plot #{plotNo(b.targetParcelId) ?? "?"} <span className={won ? "text-emerald-200" : "text-rose-200"}>{OPERATION[s].label.toLowerCase()}</span></p><p className="text-xs text-white/70">{b.attackerId === player.id ? `Held by ${name(b.defenderId)}` : `Attacked by ${name(b.attackerId)}`} · {new Date(b.resolveTs).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}</p></div>
                  <button type="button" onClick={() => onWatch(b.id)} className={cn(LINK, "min-h-8")} data-testid={`ops-report-${b.id}`}>Report</button>
                </li>
              );
            })}</ul>
          )}
        </section>
      </div>

      <aside aria-label="Your defences" className="overflow-y-auto border-l border-white/10 p-3 xl:p-4" data-testid="ops-defences">
        <h3 className="dest-label">Your defences</h3>
        <p className="mb-3 mt-1 text-xs leading-relaxed text-white/70">Weakest first. A lost defence never costs you the plot.</p>
        {mine.length === 0 ? <Empty>You hold no land yet, so there is nothing to defend.</Empty> : (
          <ul className="space-y-2.5">{mine.slice(0, 12).map((d) => (
            <li key={d.parcel.id} className={cn("dest-card", d.underAttack && "!border-rose-300/60")}>
              <div className="flex items-baseline justify-between gap-2"><span className="font-display text-base font-bold">Plot #{d.parcel.plotId}</span>{d.underAttack && <span className="text-xs font-semibold text-rose-200">Under attack</span>}</div>
              <dl className="mt-1.5 space-y-0.5 text-[13px]">
                <Row label="Defence level" value={d.level} /><Row label="Defensive works" value={d.works ? `Level ${d.works}` : "None"} />
                <Row label="A raid would take" value={haulText(d.atRisk) || "Nothing now"} /><Row label="and cost" value={`${d.influenceAtRisk} influence`} />
              </dl>
              <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1"><button type="button" onClick={() => onDefences(d.parcel.id)} className={cn(LINK, "min-h-7")}>Open base</button><button type="button" onClick={() => onShowPlot(d.parcel.id)} className={cn(LINK, "min-h-7")}>Show on planet</button></div>
            </li>
          ))}</ul>
        )}
      </aside>
    </div>
  );
}

const Row = ({ label, value }: { label: string; value: ReactNode }) => <div className="flex justify-between gap-3"><dt className="text-white/70">{label}</dt><dd className="text-right font-semibold tabular-nums">{value}</dd></div>;
function Badge({ state }: { state: keyof typeof OPERATION }) {
  return <span className={cn("inline-block rounded-full border px-2.5 py-0.5 text-xs font-semibold", OPERATION[state].tone)}>{OPERATION[state].label}</span>;
}
