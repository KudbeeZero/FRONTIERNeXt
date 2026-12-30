/** The War Room on a desktop: threats and operations, the tactical map with reports, and intelligence. */
import { useMemo, useState, type ReactNode } from "react";
import { Crosshair, Eye, Globe2, ShieldAlert, ShieldCheck, Swords } from "lucide-react";
import type { Battle, GameEvent, LandParcel, Player } from "@shared/schema";
import type { CommandStatus } from "@/lib/headquarters";
import { recentBattles } from "@/lib/recentBattles";
import { useWarNotices } from "@/hooks/useWarNotices";
import { cn } from "@/lib/utils";
import { formatCountdown } from "../commander/shared";
import { Card, Empty, Meter, PRIMARY, SECONDARY } from "../destination/ui";
import { incomingRaids } from "../IncomingRaidBanner";
import { SubplotWarList } from "../SubplotWarList";
import { AIActivityFeed, AttackTargets } from "../WarRoomPanel";
import { useServerSecond } from "../headquarters/CommanderHeadquarters";
import { TacticalMap } from "./TacticalMap";

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80";
const SIDES = [["targets", "Targets"], ["recon", "Recon"], ["subplots", "Subplots"], ["factions", "Factions"]] as const;
type Side = (typeof SIDES)[number][0];

export interface WarRoomHallProps {
  battles: Battle[]; events: GameEvent[]; players: Player[]; parcels: LandParcel[]; player: Player | null;
  status: (now: number) => CommandStatus | null;
  onWatch: (battleId: string) => void;
  onShowPlot: (parcelId: string) => void;
  onAttack: (parcelId?: string) => void;
  onDefences: (parcelId: string) => void;
  onBattlefront: () => void;
  /** Drones, satellites and special attacks: the same controls as on a phone. */
  recon: ReactNode;
}

export function WarRoomHall({ battles, events, players, parcels, player, status, onWatch, onShowPlot, onAttack, onDefences, onBattlefront, recon }: WarRoomHallProps) {
  const now = useServerSecond();
  const [picked, setPicked] = useState<string | null>(null);
  const [whose, setWhose] = useState<"mine" | "all">("all");
  const [side, setSide] = useState<Side>("targets");
  const notices = useWarNotices(player?.id);
  const names = useMemo(() => new Map(players.map((p) => [p.id, p.name])), [players]);
  const aiKey = players.filter((p) => p.isAI).map((p) => p.id).join();
  const aiIds = useMemo(() => new Set(aiKey.split(",").filter(Boolean)), [aiKey]);
  const plots = useMemo(() => new Map(parcels.map((p) => [p.id, p.plotId])), [parcels]);
  const pending = battles.filter((b) => b.status === "pending");
  const threats = incomingRaids(battles, player?.id, now);
  const mine = pending.filter((b) => b.attackerId === player?.id);
  const others = pending.filter((b) => b.attackerId !== player?.id && b.defenderId !== player?.id);
  const involved = (b: Battle) => !!player && (b.attackerId === player.id || b.defenderId === player.id);
  const reports = recentBattles(whose === "mine" ? battles.filter(involved) : battles, 12);
  const state = status(now);
  const place = (id: string) => `Plot #${plots.get(id) ?? "?"}`;
  const name = (id: string | null) => (id === player?.id ? "You" : id ? names.get(id) ?? "Unknown" : "Nobody");

  const operation = (b: Battle, tone: string) => (
    <li key={b.id} className={cn("rounded-lg border p-3", picked === b.id ? "border-white/60" : "border-white/12", tone)} data-testid={`war-operation-${b.id}`}>
      <div className="flex items-baseline justify-between gap-2"><span className="text-sm font-semibold">{place(b.targetParcelId)}</span><span className="text-[13px] font-semibold tabular-nums">{b.resolveTs > now ? formatCountdown(b.resolveTs - now) : "Deciding…"}</span></div>
      <p className="mb-2 mt-0.5 text-xs text-white/75">{name(b.attackerId)} against {name(b.defenderId)}</p>
      <Meter value={Math.min(b.resolveTs - b.startTs, Math.max(0, now - b.startTs))} max={b.resolveTs - b.startTs} label="Time until this battle is decided" />
      <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-[13px] font-semibold text-white/90">
        <button type="button" onClick={() => onWatch(b.id)} className={cn("flex items-center gap-1.5 rounded hover:underline", FOCUS)}><Eye className="h-3.5 w-3.5" aria-hidden />Watch</button>
        <button type="button" onClick={() => onShowPlot(b.targetParcelId)} className={cn("flex items-center gap-1.5 rounded hover:underline", FOCUS)}><Globe2 className="h-3.5 w-3.5" aria-hidden />Show on planet</button>
        {b.defenderId === player?.id && <button type="button" onClick={() => onDefences(b.targetParcelId)} className={cn("flex items-center gap-1.5 rounded hover:underline", FOCUS)}><ShieldCheck className="h-3.5 w-3.5" aria-hidden />Open base</button>}
      </div>
    </li>
  );

  return (
    <div className="dest-cols-3 grid min-h-0 flex-1 grid-cols-[15.5rem_minmax(0,1fr)_16.5rem] text-white xl:grid-cols-[19rem_minmax(0,1fr)_21rem]" data-testid="war-room">
      <div className="space-y-3 overflow-y-auto border-r border-white/10 p-3 xl:p-4">
        {state && (
          <Card testId="war-status">
            <h3 className="text-base font-bold leading-tight">{state.title}</h3>
            <p className="mt-1 text-[13px] leading-relaxed text-white/80">{state.detail}</p>
            <div className="mt-3 grid gap-2">
              <button type="button" className={PRIMARY} onClick={() => onAttack()} data-testid="war-plan-attack"><Crosshair className="h-4 w-4" aria-hidden />Plan an attack</button>
              <button type="button" data-testid="warroom-open-battlefront" className={SECONDARY} onClick={onBattlefront}><Swords className="h-4 w-4" aria-hidden />Your battles</button>
            </div>
          </Card>
        )}
        <Card title="Incoming" delay={1} testId="war-threats" className={threats.length ? "border-rose-300/50" : undefined}>
          {threats.length ? <ul className="space-y-2">{threats.map((b) => operation(b, "bg-rose-500/10"))}</ul>
            : <p className="flex items-center gap-2 text-[13px] text-white/80"><ShieldCheck className="h-4 w-4 text-emerald-300" aria-hidden />Nobody is attacking you.</p>}
        </Card>
        <Card title="Your operations" delay={2}>
          {mine.length ? <ul className="space-y-2">{mine.map((b) => operation(b, "bg-sky-400/10"))}</ul> : <p className="text-[13px] text-white/75">No attack under way.</p>}
        </Card>
        {others.length > 0 && <Card title="Elsewhere" delay={3}><ul className="space-y-2">{others.slice(0, 6).map((b) => operation(b, ""))}</ul></Card>}
      </div>

      <div className="min-w-0 overflow-y-auto p-3 xl:p-4">
        <TacticalMap parcels={parcels} aiIds={aiIds} playerId={player?.id} battles={pending} picked={picked} onPick={setPicked} />
        <section aria-label="Battle reports" className="mt-4" data-testid="war-reports">
          <div className="mb-2 flex items-center justify-between gap-3">
            <h3 className="dest-label">Battle reports</h3>
            <div role="group" aria-label="Whose battles" className="flex gap-1">
              {([["all", "Everyone"], ["mine", "Yours"]] as const).map(([id, label]) => <button key={id} type="button" aria-pressed={whose === id} onClick={() => setWhose(id)} className={cn("min-h-8 rounded-md px-2.5 text-xs font-semibold", FOCUS, whose === id ? "bg-white/15" : "text-white/65 hover:text-white")}>{label}</button>)}
            </div>
          </div>
          {reports.length === 0 ? <Empty>{whose === "mine" ? "You have not fought yet." : "No battle has been decided recently."}</Empty> : (
            <ul className="divide-y divide-white/10">
              {reports.map((b) => {
                const won = b.outcome === "attacker_wins";
                const good = involved(b) ? (b.attackerId === player!.id) === won : null;
                return (
                  <li key={b.id} className="flex items-center gap-3 py-2.5">
                    {good === null ? <Swords className="h-5 w-5 shrink-0 text-white/55" aria-hidden /> : good ? <ShieldCheck className="h-5 w-5 shrink-0 text-emerald-300" aria-hidden /> : <ShieldAlert className="h-5 w-5 shrink-0 text-rose-300" aria-hidden />}
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold leading-snug">{place(b.targetParcelId)}: {won ? `${name(b.attackerId)} broke through` : `${name(b.defenderId)} held`}</p>
                      <p className="text-xs text-white/70">{name(b.attackerId)} attacked with {Math.round(b.attackerPower)} against {Math.round(b.defenderPower)} · {new Date(b.resolveTs).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}</p>
                    </div>
                    <button type="button" onClick={() => onWatch(b.id)} className={cn("shrink-0 rounded text-[13px] font-semibold text-[color:var(--dest)] hover:underline", FOCUS)}>Report</button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      <div className="flex min-h-0 flex-col border-l border-white/10">
        <div role="tablist" aria-label="Intelligence" className="flex shrink-0 border-b border-white/10">
          {SIDES.map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={side === id} onClick={() => setSide(id)} data-testid={`war-side-${id}`} className={cn("relative flex-1 px-1 py-3 text-xs font-semibold", FOCUS, side === id ? "bg-white/[.07] text-white shadow-[inset_0_-2px_var(--dest)]" : "text-white/65 hover:text-white")}>
              {label}{id === "subplots" && notices.unseen.length > 0 && <span className="ml-1 rounded-full bg-rose-400 px-1.5 text-slate-950">{notices.unseen.length}</span>}
            </button>
          ))}
        </div>
        <div role="tabpanel" className="min-h-0 flex-1 overflow-y-auto">
          {side === "targets" && <AttackTargets players={players} playerId={player?.id} onViewOnGlobe={onShowPlot} onAttack={onAttack} />}
          {side === "recon" && recon}
          {side === "subplots" && <div className="p-3"><SubplotWarList views={notices.views} onShow={(v) => { void notices.acknowledge([v.id]); onShowPlot(v.parcelId); }} onSeen={(ids) => void notices.acknowledge(ids)} /></div>}
          {side === "factions" && <div className="p-3 [&>div>div:first-child]:grid-cols-1"><AIActivityFeed players={players} events={events} /></div>}
        </div>
      </div>
    </div>
  );
}
