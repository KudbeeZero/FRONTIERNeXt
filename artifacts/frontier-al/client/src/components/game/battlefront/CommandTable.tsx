/** The desktop command table: intelligence on the left, the map in the middle, orders on the right. */
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Crosshair, Minus, Plus, Shield, Swords } from "lucide-react";
import { apiRequest } from "@/lib/queryClient";
import { serverNow } from "@/lib/serverClock";
import { buildForecastRequest, forecastFactors, forecastSummary, serverErrorText, type BattleForecast } from "@/lib/battleForecast";
import { computeAttackCost, evaluateCommanders, formatDistanceLabel, isAffordable, isLaunchEnabled, LAUNCH_STATE_LABEL, maxTroopsFor, resolveLaunchState, sphereDistance } from "@/lib/battlePlanner";
import { attackReadiness, requestCommanderNaming, usePersonalCommander } from "@/lib/personalCommander";
import { commanderRestNotice } from "@/lib/commanderRest";
import { findForce, type Order } from "@/lib/battlefront/presets";
import { consequences, fortLevels, haulText, withIntel } from "@/lib/battlefront/situation";
import { useTargetIntel } from "@/lib/battlefront/useTargetIntel";
import { pendingState } from "@/lib/battlefront/timeline";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { cn } from "@/lib/utils";
import { BATTLE_DURATION_MS, type Battle, type LandParcel, type Player } from "@shared/schema";
import { formatCountdown } from "../commander/shared";
import { TacticalMap } from "./TacticalMap";
import { preloadScene } from "./BattleView";
import { DefendCallout, TargetCallout } from "./MapCallout";
import { ReadinessNotice, StrikeList } from "./Briefing";
import { refreshBriefings, useReadiness, useTargetBriefing } from "@/lib/battlefront/useBriefing";
import { useSpecialAttack } from "@/hooks/useGameState";
import { useToast } from "@/hooks/use-toast";
import type { SpecialAttackAction } from "@shared/schema";
import { LaunchCountdown, useLaunchCountdown } from "./LaunchCountdown";

export interface CommandTableProps {
  player: Player;
  allParcels: LandParcel[];
  ownedParcels: LandParcel[];
  selectedParcel: LandParcel | null;
  battles: Battle[];
  onSelectTarget: (id: string) => void;
  sourceParcelId: string | null;
  onSourceParcelChange: (id: string) => void;
  troops: number;
  onTroopsChange: (n: number) => void;
  extras: { iron: number; fuel: number; crystal: number };
  onExtrasChange: (e: { iron: number; fuel: number; crystal: number }) => void;
  onAttack: (troops: number, iron: number, fuel: number, crystal: number, commanderId?: string, sourceParcelId?: string) => void;
  isAttacking: boolean;
  /** Takes the map's place while a battle is being watched. */
  theatre?: React.ReactNode;
  onOpenBattle: (id: string) => void;
}

const Head = ({ children }: { children: React.ReactNode }) => <h3 className="font-display text-[11px] uppercase tracking-[0.2em] text-cyan-300/80 min-[2200px]:text-sm">{children}</h3>;
/** `stack` puts a long value, a list of resources, on its own line under the label. */
const Fact = ({ label, value, tone, stack }: { label: string; value: React.ReactNode; tone?: string; stack?: boolean }) => (
  <div className={cn("flex border-b border-border/30 py-1", stack ? "flex-col" : "items-baseline justify-between gap-3")}><span className="text-muted-foreground">{label}</span><span className={cn("font-mono", !stack && "text-right", tone)}>{value}</span></div>
);
/** The query key also carries what the target looked like; the request does not. */
const forecastBody = (key: string) => { const { seenDefence: _, ...body } = JSON.parse(key); return body; };
const panel = "min-h-0 overflow-y-auto bg-slate-950/80 p-4 space-y-4 text-xs min-[2200px]:p-6 min-[2200px]:text-base";

export function CommandTable({ player, allParcels, ownedParcels, selectedParcel, battles, onSelectTarget, sourceParcelId, onSourceParcelChange, troops, onTroopsChange, extras, onExtrasChange, onAttack, isAttacking, theatre, onOpenBattle }: CommandTableProps) {
  const [clock, setClock] = useState(() => serverNow());
  useEffect(() => { const t = setInterval(() => setClock(serverNow()), 1_000); return () => clearInterval(t); }, []);

  useEffect(() => { const t = setTimeout(preloadScene, 2_000); return () => clearTimeout(t); }, []);

  const target = selectedParcel && selectedParcel.ownerId !== player.id ? selectedParcel : null;
  const origin = ownedParcels.find((p) => p.id === sourceParcelId) ?? null;
  const byId = useMemo(() => new Map(allParcels.map((p) => [p.id, p])), [allParcels]);
  const pending = battles.filter((b) => b.status === "pending");
  // The latest finished battles of this player, for their debriefs.
  const finished = battles.filter((b) => b.status === "resolved" && (b.attackerId === player.id || b.defenderId === player.id)).sort((a, b) => b.resolveTs - a.resolveTs).slice(0, 8);
  const incoming = pending.filter((b) => b.defenderId === player.id), outgoing = pending.filter((b) => b.attackerId === player.id);

  // Nearest enemy plots from the launch plot: a shortcut, not a ranking of chances.
  const nearby = useMemo(() => {
    const from = origin ?? ownedParcels[0];
    if (!from) return [];
    return allParcels.filter((p) => p.ownerId && p.ownerId !== player.id)
      .map((p) => ({ p, d: sphereDistance(from.lat, from.lng, p.lat, p.lng) }))
      .sort((a, b) => a.d - b.d).slice(0, 8);
  }, [allParcels, origin?.id, player.id]);

  const officers = useMemo(() => evaluateCommanders(player.commanders ?? [], battles, clock), [player.commanders, battles, clock]);
  const personal = usePersonalCommander(player.id).data?.commander ?? null;
  const readiness = attackReadiness({ officerCount: officers.length, personalCommander: personal, playerId: player.id, battles, now: clock });
  const personalLead = readiness.kind === "personal" ? readiness.lead : null;
  const [officerId, setOfficerId] = useState<string | null>(player.commander?.id ?? player.commanders?.[0]?.id ?? null);
  const officer = officers.find((o) => o.commander.id === officerId) ?? officers[0] ?? null;
  const rest = commanderRestNotice(officers, personalLead);

  const cost = computeAttackCost(troops, extras.iron, extras.fuel, extras.crystal);
  const maxTroops = maxTroopsFor(player);
  const state = resolveLaunchState({ target, sourceParcelId, selectedCommander: officer, personalLead, player, cost, attacking: isAttacking, now: clock });

  const briefing = useTargetBriefing(target?.id ?? null);
  // The briefing is the server's word on what this player may know of the stores; the intel list covers its absence.
  const told = briefing && briefing.parcelId === target?.id ? briefing : null;
  const body = target && troops >= 1
    ? buildForecastRequest({ attackerId: player.id, targetParcelId: target.id, troops, cost, commanderId: officer?.commander.id, sourceParcelId: sourceParcelId ?? undefined })
    : null;
  // Wait for the sliders to settle before asking.
  const key = JSON.stringify(body && { ...body, seenDefence: told ? [told.defenceLevel, told.improvements] : null });
  const [asked, setAsked] = useState(key);
  useEffect(() => { const t = setTimeout(() => setAsked(key), 250); return () => clearTimeout(t); }, [key]);
  const forecast = useQuery<BattleForecast>({
    queryKey: ["/api/battle/forecast", asked],
    enabled: asked !== "null",
    staleTime: 5_000,
    retry: false,
    queryFn: async ({ signal }) => (await apiRequest("POST", "/api/battle/forecast", forecastBody(asked), { signal })).json(),
  });
  const current = asked === key && body ? forecast.data : undefined;
  const intel = useTargetIntel();
  const readinessNow = useReadiness();
  const strike = useSpecialAttack();
  const { toast } = useToast();
  const known = !target ? null : !told ? withIntel(target, player.id, intel)
    : withIntel(target, player.id, told.stores.known ? [{ id: target.id, ironStored: told.stores.iron, fuelStored: told.stores.fuel, crystalStored: told.stores.crystal }] : []);
  const sendStrike = (attackType: string) => strike.mutate({ playerId: player.id, targetParcelId: target!.id, attackType: attackType as SpecialAttackAction["attackType"] }, {
    onSuccess: () => { refreshBriefings(); },
    onError: (err) => toast({ title: "Strike not sent", description: serverErrorText(err), variant: "destructive" }),
  });
  const outcome = known ? consequences(known, allParcels) : null;

  // Presets ask the server's forecast and set only troops and extra stores.
  const [preset, setPreset] = useState<{ busy: boolean; note: string }>({ busy: false, note: "" });
  useEffect(() => setPreset({ busy: false, note: "" }), [target?.id]);
  const applyPreset = async (wins: number) => {
    if (!target) return;
    setPreset({ busy: true, note: "Asking the server…" });
    const ask = async (o: Order) => (await apiRequest("POST", "/api/battle/forecast", buildForecastRequest({
      attackerId: player.id, targetParcelId: target.id, troops: o.troops, cost: computeAttackCost(o.troops, o.iron, o.fuel, 0), commanderId: officer?.commander.id, sourceParcelId: sourceParcelId ?? undefined,
    }))).json() as Promise<BattleForecast>;
    try {
      const base = computeAttackCost(maxTroops, 0, 0, 0);
      const order = await findForce(ask, { maxTroops, spareIron: Math.floor(player.iron - base.iron), spareFuel: Math.floor(player.fuel - base.fuel) }, wins);
      if (order) { onTroopsChange(order.troops); onExtrasChange({ iron: order.iron, fuel: order.fuel, crystal: 0 }); }
      setPreset({ busy: false, note: order ? "Order set from the server's forecast." : "What you hold is not enough for that." });
    } catch (error) {
      setPreset({ busy: false, note: serverErrorText(error) });
    }
  };

  const [fine, setFine] = useState(false);
  const pick = (p: LandParcel) => (p.ownerId === player.id ? onSourceParcelChange(p.id) : onSelectTarget(p.id));
  const countdown = useLaunchCountdown(() => {});
  const canLaunch = isLaunchEnabled(state) && !!(officer || personalLead) && !!target && countdown.remaining === null;
  const launch = () => countdown.arm(() => onAttack(troops, cost.iron, cost.fuel, cost.crystal, officer?.commander.id, sourceParcelId ?? undefined));
  const costLine = `${cost.iron} iron · ${cost.fuel} fuel${cost.crystal ? ` · ${cost.crystal} crystal` : ""}`;
  // What the map offers beside a plot: the attack being planned, else the defence that is waiting.
  const attacked = incoming[0] && byId.get(incoming[0].targetParcelId);
  const callout = target ? {
    parcelId: target.id,
    node: <TargetCallout plotId={target.plotId} holder={target.effectiveFaction ?? "a commander"} chance={current ? current.winChance : null} cost={costLine} ready={canLaunch} reason={LAUNCH_STATE_LABEL[state]} onLaunch={launch} />,
  } : attacked ? {
    parcelId: attacked.id,
    node: <DefendCallout plotId={attacked.plotId} left={formatCountdown(pendingState(incoming[0], clock).remainingMs)} onOpen={() => onOpenBattle(incoming[0].id)} />,
  } : null;
  const extraSlider = (name: "iron" | "fuel" | "crystal", max: number, step: number) => (
    <div className="space-y-2 pb-1">
      <div className="flex justify-between"><span className="capitalize text-muted-foreground">Extra {name}</span><span className="font-mono">{extras[name]}</span></div>
      <Slider aria-label={`Extra ${name}`} value={[extras[name]]} min={0} max={Math.max(0, max)} step={step} disabled={max <= 0} onValueChange={([v]) => onExtrasChange({ ...extras, [name]: v })} />
    </div>
  );

  return (
    <div className={cn("relative grid h-full min-h-0 grid-rows-[minmax(0,1fr)_auto] gap-px bg-border/40", theatre ? "grid-cols-[18rem_minmax(0,1fr)] min-[2200px]:grid-cols-[26rem_minmax(0,1fr)]" : "grid-cols-[18rem_minmax(0,1fr)_22rem] min-[2200px]:grid-cols-[26rem_minmax(0,1fr)_32rem]")} data-testid="command-table">
      <aside className={panel} aria-label="Intelligence">
        {incoming.length > 0 && (
          <section className="space-y-1 rounded border border-red-500/60 bg-red-500/10 p-2" data-testid="command-incoming">
            <Head>Under attack</Head>
            {incoming.map((b) => (
              <button key={b.id} type="button" className="flex w-full justify-between font-mono hover:text-red-200" onClick={() => onOpenBattle(b.id)}>
                <span>#{byId.get(b.targetParcelId)?.plotId}</span><span>{formatCountdown(pendingState(b, clock).remainingMs)}</span>
              </button>
            ))}
          </section>
        )}
        <section>
          <Head>Objective</Head>
          {!target || !outcome ? <p className="mt-2 text-muted-foreground">Select an enemy plot on the map or from the list below.</p> : (
            <div className="mt-2" data-testid="command-intel">
              <p className="font-display text-xl text-red-300">Plot #{target.plotId}</p>
              <Fact label="Held by" value={target.effectiveFaction ?? (target.ownerType === "ai" ? "AI faction" : target.ownerId ? "a commander" : "nobody")} />
              <Fact label="Terrain" value={<span className="capitalize">{target.biome}</span>} />
              <Fact label="Defence level" value={target.defenseLevel ?? "unknown"} />
              <Fact label="Fortification levels" value={fortLevels(target) ?? "unknown"} />
              <Fact label="Influence" value={target.influence ?? "unknown"} />
              <Fact stack label="Stored there now" value={haulText(known?.ironStored == null ? null : { iron: Math.floor(known.ironStored), fuel: Math.floor(known.fuelStored), crystal: Math.floor(known.crystalStored) }) || "nothing"} />
              {told && <Fact label="Terrain defence" value={`×${told.terrainDefence}`} />}
              {told?.radar && <Fact label="Radar" value="present" tone="text-amber-300" />}
              {origin && <Fact label="Distance" value={formatDistanceLabel(sphereDistance(origin.lat, origin.lng, target.lat, target.lng))} />}
              {target.activeBattleId && <p className="mt-2 text-amber-300">A battle is already being fought here.</p>}
            </div>
          )}
        </section>
        <section>
          <Head>Nearest enemy plots</Head>
          <ul className="mt-2 space-y-1">
            {nearby.map(({ p, d }) => (
              <li key={p.id}>
                <button type="button" onClick={() => onSelectTarget(p.id)} className={cn("flex w-full justify-between gap-2 rounded border px-2 py-1 font-mono hover:border-red-400", p.id === target?.id ? "border-red-400 bg-red-500/10" : "border-border/50")}>
                  <span>#{p.plotId} <span className="capitalize text-muted-foreground">{p.biome}</span></span><span className="text-muted-foreground">{formatDistanceLabel(d)}</span>
                </button>
              </li>
            ))}
            {!nearby.length && <li className="text-muted-foreground">None known.</li>}
          </ul>
        </section>
      </aside>

      <div className="min-h-0 min-w-0">
        {theatre ?? <TacticalMap parcels={allParcels} playerId={player.id} targetId={target?.id ?? null} originId={origin?.id ?? null} battles={battles} now={serverNow} onPick={pick} callout={callout} />}
      </div>

      {!theatre && <aside className="flex min-h-0 flex-col bg-slate-950/80" aria-label="Orders">
        <div className={cn(panel, "flex-1 bg-transparent")}>
          <section className="space-y-2">
            <Head>Force</Head>
            <Fact label="Launch from" value={origin ? `#${origin.plotId}` : "choose one of your plots"} />
            {officers.length > 0 ? officers.map((o) => (
              <button key={o.commander.id} type="button" onClick={() => setOfficerId(o.commander.id)} aria-pressed={o.commander.id === officer?.commander.id} className={cn("flex w-full justify-between rounded border px-2 py-1.5", o.commander.id === officer?.commander.id ? "border-cyan-400 bg-cyan-500/10" : "border-border/50")}>
                <span>{o.commander.name} <span className="text-muted-foreground">+{o.commander.attackBonus} attack</span></span>
                <span className={o.state === "available" ? "text-emerald-300" : "text-amber-300"}>{o.state === "locked" ? formatCountdown(o.lockRemainingMs) : o.state}</span>
              </button>
            )) : personal ? (
              <Fact label={personal.name} value={personalLead?.state === "available" ? "ready · no attack bonus" : personalLead?.state === "locked" ? `back in ${formatCountdown(personalLead.lockRemainingMs)}` : "already deployed"} />
            ) : <button type="button" className="underline text-amber-300" onClick={requestCommanderNaming}>Name your Commander to attack (free)</button>}
            {rest && <p className="text-amber-300">No commander can lead for {formatCountdown(rest.readyInMs)}.</p>}
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Troops</span>
              <span className="flex items-center gap-2">
                <Button size="icon" variant="outline" className="h-7 w-7" aria-label="Fewer troops" disabled={troops <= 1} onClick={() => onTroopsChange(troops - 1)}><Minus className="h-3 w-3" /></Button>
                <span className="w-6 text-center font-mono text-lg" data-testid="command-troops">{troops}</span>
                <Button size="icon" variant="outline" className="h-7 w-7" aria-label="More troops" disabled={troops >= maxTroops} onClick={() => onTroopsChange(troops + 1)}><Plus className="h-3 w-3" /></Button>
              </span>
            </div>
            <div className="space-y-1" data-testid="command-presets">
              <span className="text-muted-foreground">Approach</span>
              <div className="grid grid-cols-2 gap-1">
                <Button size="sm" variant="outline" className="h-auto whitespace-normal py-1" disabled={!target || preset.busy} onClick={() => applyPreset(21)}>Smallest sure win</Button>
                <Button size="sm" variant="outline" className="h-auto whitespace-normal py-1" disabled={!target || preset.busy} onClick={() => applyPreset(11)}>Better than even</Button>
              </div>
              {preset.note && <p className="text-muted-foreground" aria-live="polite">{preset.note}</p>}
            </div>
            <button type="button" className="flex w-full justify-between rounded border border-border/50 px-2 py-1 hover:border-cyan-400" aria-expanded={fine} onClick={() => setFine((f) => !f)} data-testid="command-finetune">
              <span>Fine-tune</span><span className="font-mono text-muted-foreground">{extras.iron || extras.fuel || extras.crystal ? `+${extras.iron} iron · +${extras.fuel} fuel · +${extras.crystal} crystal` : "no extras"}</span>
            </button>
            {fine && <>
              {extraSlider("iron", player.iron - (cost.iron - extras.iron), 10)}
              {extraSlider("fuel", player.fuel - (cost.fuel - extras.fuel), 10)}
              {extraSlider("crystal", Math.floor(player.crystal), 1)}
            </>}
            <Fact label="Spent at launch" value={costLine} tone={isAffordable(player, cost) ? undefined : "text-red-300"} />
            <Fact stack label="You hold" value={`${Math.floor(player.iron)} iron · ${Math.floor(player.fuel)} fuel · ${Math.floor(player.crystal)} crystal`} />
          </section>

          <section data-testid="command-forecast">
            <Head>Server forecast</Head>
            {!body ? <p className="mt-2 text-muted-foreground">Choose an objective.</p>
              : forecast.isError && asked === key ? <p className="mt-2 text-red-300">{serverErrorText(forecast.error)}</p>
              : !current ? <p className="mt-2 text-muted-foreground">Calculating…</p> : (
              <div className="mt-2 space-y-1">
                <p className="font-display text-4xl text-cyan-200">{Math.round(current.winChance * 100)}%</p>
                <p className="font-mono text-muted-foreground">{forecastSummary(current)}</p>
                <Fact label="Your power" value={current.attackerPower.toFixed(1)} />
                <Fact label="Their power" value={current.defenderPower.toFixed(1)} />
                {forecastFactors(current).map((f) => <p key={f} className="font-mono text-muted-foreground">{f}</p>)}
              </div>
            )}
          </section>

          {outcome && (
            <section data-testid="command-consequences">
              <Head>If the raid succeeds</Head>
              <Fact stack label="You take (30% of stores)" value={haulText(outcome.haul) || "nothing as stored now"} tone="text-emerald-300" />
              <Fact label="Their defence" value={outcome.defenseAfter === null ? "unknown" : `${target!.defenseLevel} → ${outcome.defenseAfter}`} />
              <Fact label="Their influence" value={outcome.influenceAfter === null ? "unknown" : `${target!.influence} → ${outcome.influenceAfter}`} />
              {outcome.neighboursHit.length > 0 && <Fact label="Nearby plots, defence −1" value={outcome.neighboursHit.map((n) => `#${n}`).join(" ")} />}
              <p className="mt-1 text-muted-foreground">The plot stays theirs. Stores are counted when the battle ends.</p>
            </section>
          )}
          {told && ([["Soften first", told.strikes.filter((o) => o.type !== "sabotage")], ["Disrupt", told.strikes.filter((o) => o.type === "sabotage")]] as const).map(([title, list]) => list.length > 0 && (
            <section key={title} data-testid={title === "Disrupt" ? "command-disrupt" : "command-strikes"}>
              <Head>{title}</Head>
              {title === "Soften first" && <p className="my-1 text-muted-foreground">Special strikes cost ASCEND and are separate from the raid.</p>}
              <StrikeList strikes={list} defence={target!.defenseLevel} now={clock} busy={strike.isPending} onStrike={sendStrike} />
            </section>
          ))}

        </div>
        <div className="border-t border-border p-3">
          {readinessNow && <div className="mb-2 text-xs"><ReadinessNotice readiness={readinessNow} now={clock} /></div>}
          <Button
            className="h-14 w-full whitespace-normal px-2 font-display text-sm uppercase leading-tight tracking-[0.15em]" variant="destructive" data-testid="command-launch"
            disabled={!canLaunch}
            onClick={launch}
          >
            <Swords className="mr-2 h-5 w-5" />{!target ? "Choose an objective" : LAUNCH_STATE_LABEL[state]}
          </Button>
          <p className="mt-1 text-center text-[11px] text-amber-300 min-[2200px]:text-sm">Win or lose, what you commit is spent and your commander is away for 12 hours.</p>
          <p className="text-center text-[11px] text-muted-foreground min-[2200px]:text-sm">Resolves in {Math.round(BATTLE_DURATION_MS / 60_000)} minutes. The result is fixed at launch.</p>
        </div>
      </aside>}

      {countdown.remaining !== null && <LaunchCountdown remaining={countdown.remaining} plotId={target?.plotId} onAbort={countdown.abort} />}

      <div className={cn(theatre ? "col-span-2" : "col-span-3", "flex gap-2 overflow-x-auto bg-slate-950 p-2")} data-testid="command-fronts">
        {[...incoming, ...outgoing].map((b) => {
          const p = byId.get(b.targetParcelId), s = pendingState(b, clock), defending = b.defenderId === player.id;
          return (
            <button key={b.id} type="button" onClick={() => onOpenBattle(b.id)} className={cn("w-56 shrink-0 rounded border px-2 py-1.5 text-left text-xs", defending ? "border-red-500/60" : "border-cyan-500/40")}>
              <span className="flex justify-between">{defending ? <Shield className="h-3.5 w-3.5 text-red-300" /> : <Crosshair className="h-3.5 w-3.5 text-cyan-300" />}<span className="font-mono">#{p?.plotId}</span><span className="font-mono">{s.awaiting ? "resolving" : formatCountdown(s.remainingMs)}</span></span>
              <span className="mt-1 block h-1 overflow-hidden rounded bg-muted"><span className={cn("block h-full", defending ? "bg-red-400" : "bg-cyan-400")} style={{ width: `${s.progress * 100}%` }} /></span>
            </button>
          );
        })}
        {!incoming.length && !outgoing.length && <p className="shrink-0 self-center text-xs text-muted-foreground">No battles of yours are running.</p>}
        {finished.map((b) => (
          <button key={b.id} type="button" onClick={() => onOpenBattle(b.id)} className="w-44 shrink-0 rounded border border-border/50 px-2 py-1.5 text-left text-xs text-muted-foreground hover:border-cyan-400">
            <span className="flex justify-between font-mono"><span>#{byId.get(b.targetParcelId)?.plotId}</span><span className={(b.outcome === "attacker_wins") === (b.attackerId === player.id) ? "text-emerald-300" : "text-red-300"}>{(b.outcome === "attacker_wins") === (b.attackerId === player.id) ? "won" : "lost"}</span></span>
            <span>Debrief</span>
          </button>
        ))}
      </div>
    </div>
  );
}
