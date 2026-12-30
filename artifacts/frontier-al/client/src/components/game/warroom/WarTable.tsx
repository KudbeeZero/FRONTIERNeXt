/**
 * The War Table: one attack, planned on one surface. The objective on the left, the ground in the middle, your forces on
 * the right, and a separate confirmation before anything is sent. Every figure about the outcome is the server's.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Check, Eye, EyeOff, Minus, Plus, Swords } from "lucide-react";
import { apiRequest } from "@/lib/queryClient";
import { serverNow } from "@/lib/serverClock";
import { buildForecastRequest, forecastFactors, forecastSummary, serverErrorText, type BattleForecast } from "@/lib/battleForecast";
import { computeAttackCost, evaluateCommanders, isAffordable, isLaunchEnabled, LAUNCH_STATE_LABEL, maxTroopsFor, resolveLaunchState, sphereDistance } from "@/lib/battlePlanner";
import { attackReadiness, requestCommanderNaming, usePersonalCommander } from "@/lib/personalCommander";
import { commanderRestNotice } from "@/lib/commanderRest";
import { findForce, type Order } from "@/lib/battlefront/presets";
import { consequences, fortLevels, haulText, withIntel } from "@/lib/battlefront/situation";
import { useTargetIntel } from "@/lib/battlefront/useTargetIntel";
import { refreshBriefings, useReadiness, useTargetBriefing } from "@/lib/battlefront/useBriefing";
import { readDraft, writeDraft } from "@/hooks/usePlannerDraft";
import { resolveInitialSource } from "@/lib/plannerPageState";
import { useSpecialAttack } from "@/hooks/useGameState";
import { useToast } from "@/hooks/use-toast";
import { Slider } from "@/components/ui/slider";
import { cn } from "@/lib/utils";
import { BATTLE_DURATION_MS, COMMANDER_LOCK_MS, COMMANDER_INFO, type Battle, type LandParcel, type Player, type SpecialAttackAction } from "@shared/schema";
import { classifyRelationship, type EffectiveFaction } from "@shared/factionIdentity";
import type { PlayerFactionId } from "@shared/waitlist";
import { CommanderPortrait } from "../commander/CommanderIdentityMark";
import { COMMANDER_IMAGES, formatCountdown } from "../commander/shared";
import { Card, LINK, PRIMARY, SECONDARY, Stat } from "../destination/ui";
import { ReadinessNotice, StrikeList } from "../battlefront/Briefing";
import { LaunchCountdown, useLaunchCountdown } from "../battlefront/LaunchCountdown";
import { TacticalMap } from "../battlefront/TacticalMap";

export interface WarTableProps {
  player: Player;
  parcels: LandParcel[];
  ownerName: (id: string) => string | undefined;
  target: LandParcel | null;
  battles: Battle[];
  onTarget: (id: string | null) => void;
  onAttack: (troops: number, iron: number, fuel: number, crystal: number, commanderId?: string, sourceParcelId?: string) => void;
  isAttacking: boolean;
  onFindLand: () => void;
  /** Officer to start with, when the player came from the roster. */
  leaderId?: string | null;
}

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80";
const STAGES = ["Objective", "Forces", "Confirm"] as const;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const Line = ({ label, value, tone }: { label: string; value: ReactNode; tone?: string }) => (
  <div className="flex items-baseline justify-between gap-3 py-1 text-[13px]"><dt className="text-white/70">{label}</dt><dd className={cn("text-right font-semibold tabular-nums", tone)}>{value}</dd></div>
);

export function WarTable({ player, parcels, ownerName, target: picked, battles, onTarget, onAttack, isAttacking, onFindLand, leaderId }: WarTableProps) {
  const [clock, setClock] = useState(() => serverNow());
  useEffect(() => { const t = setInterval(() => setClock(serverNow()), 1_000); return () => clearInterval(t); }, []);
  const owned = useMemo(() => parcels.filter((p) => p.ownerId === player.id), [parcels, player.id]);
  const target = picked && picked.ownerId !== player.id ? picked : null;

  const [originId, setOriginId] = useState<string | null>(() => resolveInitialSource(owned, readDraft()?.plannerSourceParcelId));
  const origin = owned.find((p) => p.id === originId) ?? owned[0] ?? null;
  const chooseOrigin = (id: string) => { setOriginId(id); writeDraft({ selectedParcelId: target?.id ?? null, plannerSourceParcelId: id }); };
  const [troops, setTroops] = useState(1);
  const [extras, setExtras] = useState({ iron: 0, fuel: 0, crystal: 0 });
  const [reviewing, setReviewing] = useState(false);

  // Nearest rival plots: a shortcut, not a ranking of chances.
  const [find, setFind] = useState("");
  const nearby = useMemo(() => {
    const wanted = find.replace(/\D/g, "");
    return parcels.filter((p) => p.ownerId && p.ownerId !== player.id && (!wanted || String(p.plotId).startsWith(wanted)))
      .map((p) => ({ p, d: origin ? sphereDistance(origin.lat, origin.lng, p.lat, p.lng) : p.plotId }))
      .sort((a, b) => a.d - b.d).slice(0, 12).map((x) => x.p);
  }, [parcels, origin?.id, player.id, find]);

  // Who leads.
  const officers = useMemo(() => evaluateCommanders(player.commanders ?? [], battles, clock), [player.commanders, battles, clock]);
  const personal = usePersonalCommander(player.id).data?.commander;
  const lead = attackReadiness({ officerCount: officers.length, personalCommander: personal, playerId: player.id, battles, now: clock });
  const personalLead = lead.kind === "personal" ? lead.lead : null;
  const [officerId, setOfficerId] = useState<string | null>(() => {
    // Chosen once: a plan must not change its leader by itself later.
    const ready = officers.filter((o) => o.state === "available").map((o) => o.commander.id);
    const usual = player.commander?.id;
    return leaderId ?? (usual && ready.includes(usual) ? usual : ready[0] ?? usual ?? officers[0]?.commander.id ?? null);
  });
  const officer = officers.find((o) => o.commander.id === officerId) ?? officers[0] ?? null;
  const rest = commanderRestNotice(officers, personalLead);
  const leaderName = officer?.commander.name ?? personal?.name ?? "Your commander";

  const cost = computeAttackCost(troops, extras.iron, extras.fuel, extras.crystal);
  const maxTroops = maxTroopsFor(player);
  const affordable = isAffordable(player, cost);
  const state = resolveLaunchState({ target, sourceParcelId: origin?.id ?? null, selectedCommander: officer, personalLead, player, cost, attacking: isAttacking, now: clock });

  // The briefing is the server's word on what this player may know of the target; the intel list covers its absence.
  const briefing = useTargetBriefing(target?.id ?? null);
  const told = briefing && briefing.parcelId === target?.id ? briefing : null;
  const intel = useTargetIntel();
  const readiness = useReadiness();
  const known = !target ? null : withIntel(target, player.id, !told ? intel : told.stores.known ? [{ id: target.id, ironStored: told.stores.iron, fuelStored: told.stores.fuel, crystalStored: told.stores.crystal }] : []);
  const outcome = known ? consequences(known, parcels) : null;

  const request = target && troops >= 1
    ? buildForecastRequest({ attackerId: player.id, targetParcelId: target.id, troops, cost, commanderId: officer?.commander.id, sourceParcelId: origin?.id })
    : null;
  // Asked again when the target changes, once the sliders have settled.
  const key = JSON.stringify(request && { request, seen: told ? [told.defenceLevel, told.improvements] : null, fought: target?.activeBattleId ?? null });
  const [asked, setAsked] = useState(key);
  useEffect(() => { const t = setTimeout(() => setAsked(key), 250); return () => clearTimeout(t); }, [key]);
  const forecast = useQuery<BattleForecast>({
    queryKey: ["/api/battle/forecast", asked],
    enabled: asked !== "null",
    staleTime: 5_000,
    retry: false,
    queryFn: async ({ signal }) => (await apiRequest("POST", "/api/battle/forecast", JSON.parse(asked).request, { signal })).json(),
  });
  const odds = asked === key && request ? forecast.data : undefined;

  // Presets ask the server's forecast, and set only troops and extra stores.
  const [preset, setPreset] = useState({ busy: false, note: "" });
  useEffect(() => { setPreset({ busy: false, note: "" }); setReviewing(false); }, [target?.id]);
  const applyPreset = async (wins: number) => {
    if (!target) return;
    setPreset({ busy: true, note: "Asking the server…" });
    const ask = async (o: Order) => (await apiRequest("POST", "/api/battle/forecast", buildForecastRequest({
      attackerId: player.id, targetParcelId: target.id, troops: o.troops, cost: computeAttackCost(o.troops, o.iron, o.fuel, 0), commanderId: officer?.commander.id, sourceParcelId: origin?.id,
    }))).json() as Promise<BattleForecast>;
    try {
      const base = computeAttackCost(maxTroops, 0, 0, 0);
      const order = await findForce(ask, { maxTroops, spareIron: Math.floor(player.iron - base.iron), spareFuel: Math.floor(player.fuel - base.fuel) }, wins);
      if (order) { setTroops(order.troops); setExtras({ iron: order.iron, fuel: order.fuel, crystal: 0 }); }
      setPreset({ busy: false, note: order ? "Set from the server's forecast." : "What you hold is not enough for that." });
    } catch (error) {
      setPreset({ busy: false, note: serverErrorText(error) });
    }
  };

  const strike = useSpecialAttack();
  const { toast } = useToast();
  const sendStrike = (attackType: string) => strike.mutate({ playerId: player.id, targetParcelId: target!.id, attackType: attackType as SpecialAttackAction["attackType"] }, {
    onSuccess: () => { refreshBriefings(); },
    onError: (err) => toast({ title: "Strike not sent", description: serverErrorText(err), variant: "destructive" }),
  });

  const countdown = useLaunchCountdown(() => {});
  const canLaunch = isLaunchEnabled(state) && !!(officer || personalLead) && !!target && countdown.remaining === null;
  const launch = () => countdown.arm(() => onAttack(troops, cost.iron, cost.fuel, cost.crystal, officer?.commander.id, origin?.id));
  // Something changed while the player was reading: the confirmation no longer describes a possible attack.
  useEffect(() => { if (reviewing && !canLaunch && !isAttacking && countdown.remaining === null) setReviewing(false); }, [reviewing, canLaunch, isAttacking, countdown.remaining]);
  // Escape leaves the confirmation first. Heard early, so the place around it does not close as well.
  useEffect(() => {
    if (!reviewing || countdown.remaining !== null) return;
    const back = (e: KeyboardEvent) => { if (e.key !== "Escape" || e.defaultPrevented) return; e.preventDefault(); if (!isAttacking) setReviewing(false); };
    window.addEventListener("keydown", back, true);
    return () => window.removeEventListener("keydown", back, true);
  }, [reviewing, countdown.remaining, isAttacking]);

  const stage = reviewing ? 2 : target ? 1 : 0;
  const relation = target?.effectiveFaction && player.playerFactionId ? classifyRelationship(player.playerFactionId as PlayerFactionId, target.effectiveFaction as EffectiveFaction) : "neutral";
  const holder = !target ? "" : target.ownerId ? told?.holder?.name ?? ownerName(target.ownerId) ?? "Another commander" : "Nobody";
  const percent = odds && Math.round(odds.winChance * 100);

  const steps = (
    <ol className="flex items-center gap-1 text-xs font-semibold" aria-label="Stages of the attack" data-testid="war-stages">
      {STAGES.map((name, i) => (
        <li key={name} aria-current={i === stage ? "step" : undefined} className={cn("flex flex-1 items-center gap-2 rounded-md px-2 py-1.5", i === stage ? "bg-[color:var(--dest)]/15 text-white" : i < stage ? "text-emerald-200" : "text-white/55")}>
          <span className={cn("grid h-5 w-5 shrink-0 place-items-center rounded-full border text-[11px]", i === stage ? "border-[color:var(--dest)]" : "border-current")}>{i < stage ? <Check className="h-3 w-3" aria-label="done" /> : i + 1}</span>{name}
        </li>
      ))}
    </ol>
  );

  return (
    <div className="dest-cols-3 relative grid min-h-0 flex-1 grid-cols-[15rem_minmax(0,1fr)_18.5rem] text-white xl:grid-cols-[19rem_minmax(0,1fr)_24rem]" data-testid="war-table">
      {/* ── The objective ── */}
      <aside aria-label="Objective" className="space-y-3 overflow-y-auto border-r border-white/10 p-3 xl:p-4">
        {target && outcome ? (
          <>
            <Card testId="war-target">
              <p className={cn("text-xs font-semibold", relation === "enemy" ? "text-rose-200" : relation === "ally" ? "text-emerald-200" : "text-white/70")}>{relation === "enemy" ? "Rival faction" : relation === "ally" ? "Your own faction" : "No faction tie"}</p>
              <h3 className="font-display text-2xl font-bold leading-tight">Plot #{target.plotId}</h3>
              <p className="mt-0.5 text-[13px] text-white/80">Held by {holder}{target.effectiveFaction && target.effectiveFaction !== holder ? `, ${target.effectiveFaction}` : ""}</p>
              {target.activeBattleId && <p className="mt-2 text-[13px] font-semibold text-amber-200">A battle is already being fought here.</p>}
              <button type="button" onClick={() => onTarget(null)} className={`${LINK} mt-3`} data-testid="war-change-target">Choose another</button>
            </Card>
            <Card testId="war-known" delay={1}>
              <h3 className="dest-label mb-1 flex items-center gap-2"><Eye className="h-4 w-4" aria-hidden />What you know</h3>
              <dl className="divide-y divide-white/10">
                <Line label="Defence level" value={target.defenseLevel ?? "Unknown"} />
                <Line label="Ground" value={`${cap(target.biome)}${told ? `, defence ×${told.terrainDefence}` : ""}`} />
                <Line label="Defensive works" value={fortLevels(target) === null ? "Unknown" : fortLevels(target) ? `Level ${fortLevels(target)}` : "None"} />
                <Line label="Influence" value={target.influence ?? "Unknown"} />
                {told && <Line label="Radar" value={told.radar ? "Yes, weakens you 10%" : "None"} tone={told.radar ? "text-amber-200" : undefined} />}
                {known?.ironStored != null && <Line label="In their stores" value={haulText({ iron: Math.floor(known.ironStored), fuel: Math.floor(known.fuelStored), crystal: Math.floor(known.crystalStored) }) || "Nothing"} />}
              </dl>
            </Card>
            <Card testId="war-unknown" delay={2}>
              <h3 className="dest-label mb-2 flex items-center gap-2"><EyeOff className="h-4 w-4" aria-hidden />What you cannot know</h3>
              <ul className="space-y-1.5 text-[13px] leading-snug text-white/80">
                {known?.ironStored == null && <li>What they have in store.</li>}
                <li>The roll: your strength shifts by up to 10% either way.</li>
                <li>What they do before it ends. They can empty their stores or build.</li>
              </ul>
            </Card>
            {told && told.strikes.length > 0 && (
              <details className="dest-card group" data-testid="war-strikes">
                <summary className={cn("cursor-pointer text-[13px] font-semibold", FOCUS)}>Strike first <span className="font-normal text-white/65">(costs ASCEND)</span></summary>
                <div className="mt-3 text-[13px]"><StrikeList strikes={told.strikes} defence={target.defenseLevel} now={clock} busy={strike.isPending} onStrike={sendStrike} /></div>
              </details>
            )}
          </>
        ) : (
          <Card title="Choose an objective" testId="war-targets">
            <p className="text-[13px] leading-relaxed text-white/80">Pick a rival plot on the map, or one of the nearest here. A raid takes stores and influence; the plot stays theirs.</p>
            <label className="mt-3 block text-xs text-white/70">Plot number
              <input value={find} onChange={(e) => setFind(e.target.value)} inputMode="numeric" placeholder="for example 2044" className={cn("mt-1 w-full rounded-lg border border-white/20 bg-black/40 px-3 py-2 text-sm text-white placeholder:text-white/40", FOCUS)} data-testid="war-find" />
            </label>
            <ul className="mt-3 space-y-1.5">
              {nearby.map((p) => (
                <li key={p.id}>
                  <button type="button" onClick={() => onTarget(p.id)} className={cn("flex w-full items-center justify-between gap-2 rounded-lg border border-white/12 bg-white/[.03] px-3 py-2 text-left hover:border-[color:var(--dest)]", FOCUS)} data-testid={`war-pick-${p.plotId}`}>
                    <span className="min-w-0"><span className="block text-sm font-semibold">#{p.plotId}</span><span className="block truncate text-xs text-white/70">{p.ownerId ? ownerName(p.ownerId) ?? p.effectiveFaction ?? "Held" : ""}</span></span>
                    <span className="shrink-0 text-right text-xs text-white/75">Defence {p.defenseLevel ?? "?"}<span className="block capitalize">{p.biome}</span></span>
                  </button>
                </li>
              ))}
              {!nearby.length && <li className="text-[13px] text-white/70">{find ? "No rival plot starts with that number." : "No rival holds land yet."}</li>}
            </ul>
          </Card>
        )}
      </aside>

      {/* ── The ground ── */}
      <div className="relative min-h-0 min-w-0 bg-black/30">
        <TacticalMap parcels={parcels} playerId={player.id} targetId={target?.id ?? null} originId={origin?.id ?? null} battles={battles} now={serverNow} onPick={(p) => (p.ownerId === player.id ? chooseOrigin(p.id) : onTarget(p.id))} />
        {reviewing && target && outcome && (
          <Review
            title={`Attack plot #${target.plotId}`} sub={`${holder} · ${cap(target.biome)} · defence ${target.defenseLevel}`}
            percent={percent ?? null} summary={odds ? forecastSummary(odds) : "Asking the server…"}
            send={[["Leader", leaderName], ["Troops", troops], ["Iron", cost.iron], ["Fuel", cost.fuel], ...(cost.crystal ? [["Crystal", cost.crystal] as [string, ReactNode]] : [])]}
            win={[`You take 30% of their stores${haulText(outcome.haul) ? ` (${haulText(outcome.haul)}${outcome.haul ? " as things stand" : ""})` : outcome.haul ? ", which are empty now" : ""}.`, outcome.defenseAfter === null ? null : outcome.defenseAfter < (target.defenseLevel ?? 0) ? `Their defence drops from ${target.defenseLevel} to ${outcome.defenseAfter}.` : "Their defence is already at its lowest.", outcome.influenceDamage === null ? null : `The plot loses ${outcome.influenceDamage} influence.`, "The plot stays theirs."]}
            lose={["You take nothing.", "Their plot is unchanged."]}
            always={`Win or lose, what you send is spent and ${leaderName} rests for ${COMMANDER_LOCK_MS / 3_600_000} hours. It is decided ${Math.round(BATTLE_DURATION_MS / 60_000)} minutes after launch and cannot be called back.`}
            busy={isAttacking} canLaunch={canLaunch} onBack={() => setReviewing(false)} onLaunch={launch}
          />
        )}
        {countdown.remaining !== null && <LaunchCountdown remaining={countdown.remaining} plotId={target?.plotId} onAbort={countdown.abort} />}
      </div>

      {/* ── Your forces ── */}
      <aside aria-label="Your forces" className="flex min-h-0 flex-col border-l border-white/10" data-testid="war-forces">
        <div className="border-b border-white/10 p-2">{steps}</div>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3 xl:p-4">
          {!owned.length && (
            <Card testId="war-no-land"><p className="text-[13px] leading-relaxed">An attack starts from land you hold, and you hold none yet.</p><button type="button" onClick={onFindLand} className={`${PRIMARY} mt-3`}>Find land</button></Card>
          )}
          <Card title="Who leads" testId="war-leaders">
            {officers.length > 0 ? (
              <div role="radiogroup" aria-label="Who leads" className="space-y-1.5">
                {officers.map((o) => {
                  const on = o.commander.id === officer?.commander.id;
                  return (
                    <button key={o.commander.id} type="button" role="radio" aria-checked={on} onClick={() => setOfficerId(o.commander.id)} data-testid={`war-leader-${o.commander.id}`} className={cn("flex w-full items-center gap-3 rounded-lg border p-1.5 text-left", FOCUS, on ? "border-[color:var(--dest)] bg-white/10" : "border-white/12 hover:border-white/40")}>
                      <img src={COMMANDER_IMAGES[o.commander.tier]} alt="" className={cn("h-12 w-12 shrink-0 rounded-md object-cover object-top", o.state !== "available" && "opacity-50 grayscale")} />
                      <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{o.commander.name}</span><span className="block text-xs text-white/70">{COMMANDER_INFO[o.commander.tier].name} · attack +{o.commander.attackBonus}</span></span>
                      <span className={cn("shrink-0 pr-1 text-right text-xs font-semibold", o.state === "available" ? "text-emerald-200" : "text-amber-200")}>{o.state === "locked" ? <>Resting<span className="block font-normal">{formatCountdown(o.lockRemainingMs)}</span></> : o.state === "maxed" ? "Deployed" : "Ready"}</span>
                    </button>
                  );
                })}
              </div>
            ) : personal ? (
              <div className="flex items-center gap-3">
                <span className="h-16 w-14 shrink-0 overflow-hidden rounded-md"><CommanderPortrait commander={{ id: personal.id, name: personal.name, tier: "sentinel" }} archetype={personal.archetype} /></span>
                <div className="min-w-0"><p className="truncate text-sm font-semibold">{personal.name}</p><p className="text-xs text-white/70">Your commander. No attack bonus.</p><p className={cn("text-xs font-semibold", personalLead?.state === "available" ? "text-emerald-200" : "text-amber-200")}>{personalLead?.state === "available" ? "Ready" : personalLead?.state === "locked" ? `Resting, free in ${formatCountdown(personalLead.lockRemainingMs)}` : "Leading another attack"}</p></div>
              </div>
            ) : personal === undefined ? (
              <p className="text-[13px] leading-relaxed text-white/80" role="status">Reaching your commander…</p>
            ) : (
              <><p className="text-[13px] leading-relaxed text-white/80">Somebody has to lead. Naming your commander is free.</p><button type="button" onClick={requestCommanderNaming} className={`${SECONDARY} mt-3`} data-testid="war-name-commander">Name your commander</button></>
            )}
            {rest && <p className="mt-2 text-[13px] text-amber-200">Nobody can lead for {formatCountdown(rest.readyInMs)}. You can still plan.</p>}
          </Card>

          <Card title="What you send" testId="war-commit" delay={1}>
            <div className="flex items-center justify-between">
              <span className="text-[13px] text-white/80">Troops <span className="text-white/60">of {Math.max(0, maxTroops)}</span></span>
              <span className="flex items-center gap-2">
                <button type="button" aria-label="Fewer troops" disabled={troops <= 1} onClick={() => setTroops(troops - 1)} className={cn(SECONDARY, "w-10 px-0")}><Minus className="h-4 w-4" aria-hidden /></button>
                <output className="w-8 text-center text-2xl font-bold tabular-nums" aria-label="Troops" data-testid="war-troops">{troops}</output>
                <button type="button" aria-label="More troops" disabled={troops >= maxTroops} onClick={() => setTroops(troops + 1)} className={cn(SECONDARY, "w-10 px-0")} data-testid="war-more-troops"><Plus className="h-4 w-4" aria-hidden /></button>
              </span>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <button type="button" className={cn(SECONDARY, "px-2 text-[13px]")} disabled={preset.busy || !target} onClick={() => void applyPreset(21)}>Smallest sure win</button>
              <button type="button" className={cn(SECONDARY, "px-2 text-[13px]")} disabled={preset.busy || !target} onClick={() => void applyPreset(11)}>Better than even</button>
            </div>
            {preset.note && <p className="mt-2 text-xs text-white/75" aria-live="polite">{preset.note}</p>}
            <details className="mt-3 border-t border-white/10 pt-2" data-testid="war-extras">
              <summary className={cn("cursor-pointer rounded text-[13px] font-semibold", FOCUS)}>Add strength <span className="font-normal text-white/65">{extras.iron || extras.fuel || extras.crystal ? `+${extras.iron} iron, +${extras.fuel} fuel, +${extras.crystal} crystal` : "with extra stores"}</span></summary>
              <div className="mt-3 space-y-4">
                {(["iron", "fuel", "crystal"] as const).map((r) => {
                  const max = Math.max(0, Math.floor(player[r] - (cost[r] - extras[r])));
                  return <div key={r}><div className="mb-2 flex justify-between text-[13px]"><span className="text-white/75">Extra {r}</span><span className="font-semibold tabular-nums">{extras[r]}</span></div><Slider aria-label={`Extra ${r}`} value={[extras[r]]} min={0} max={max} step={r === "crystal" ? 1 : 10} disabled={max <= 0} onValueChange={([v]) => setExtras({ ...extras, [r]: v })} /></div>;
                })}
              </div>
            </details>
            {owned.length > 1 && (
              <label className="mt-3 block border-t border-white/10 pt-3 text-xs text-white/70">Launch from
                <select value={origin?.id ?? ""} onChange={(e) => chooseOrigin(e.target.value)} className={cn("mt-1 w-full rounded-lg border border-white/20 bg-slate-950 px-3 py-2 text-sm text-white", FOCUS)} data-testid="war-origin">
                  {owned.map((p) => <option key={p.id} value={p.id}>Plot #{p.plotId}, {p.biome}</option>)}
                </select>
                <span className="mt-1 block">It changes neither the odds nor the time.</span>
              </label>
            )}
          </Card>
        </div>

        <div className="shrink-0 border-t border-white/10 bg-black/30 p-3 xl:p-4">
          <div data-testid="war-forecast" aria-live="polite">
            {!target ? <p className="text-[13px] text-white/75">Choose an objective to see the odds.</p>
              : !request ? <p className="text-[13px] text-white/75">Send at least one troop.</p>
                : forecast.isError && asked === key ? <p className="text-[13px] text-rose-200">{serverErrorText(forecast.error)}</p>
                  : !odds ? <p className="text-[13px] text-white/75">Asking the server…</p> : (
                    <>
                      <div className="flex items-end justify-between gap-3">
                        <p><span className="font-display text-4xl font-bold leading-none" data-testid="war-odds">{percent}%</span> <span className="text-[13px] text-white/75">to win</span></p>
                        <p className="text-right text-xs text-white/75">You {odds.attackerPower.toFixed(0)} · They {odds.defenderPower.toFixed(0)}</p>
                      </div>
                      <Balance you={odds.attackerPower} they={odds.defenderPower} />
                      {forecastFactors(odds).length > 0 && <p className="mt-1.5 text-xs leading-snug text-white/70">{forecastFactors(odds).join(" · ")}</p>}
                    </>
                  )}
          </div>
          <p className={cn("mt-2 text-[13px]", affordable ? "text-white/80" : "text-rose-200")} data-testid="war-cost">Costs {cost.iron} iron and {cost.fuel} fuel{cost.crystal ? `, ${cost.crystal} crystal` : ""}. {affordable ? `Leaves ${Math.floor(player.iron - cost.iron)} and ${Math.floor(player.fuel - cost.fuel)}.` : `You have ${Math.floor(player.iron)} and ${Math.floor(player.fuel)}.`}</p>
          {readiness && <div className="mt-1 text-[13px]"><ReadinessNotice readiness={readiness} now={clock} /></div>}
          <button type="button" className={cn(PRIMARY, "mt-3 w-full")} disabled={!canLaunch || reviewing} onClick={() => setReviewing(true)} data-testid="war-review">
            {canLaunch || reviewing ? "Review the attack" : !target ? "No objective yet" : LAUNCH_STATE_LABEL[state]}
          </button>
        </div>
      </aside>
    </div>
  );
}

export function Balance({ you, they }: { you: number; they: number }) {
  const share = you + they > 0 ? (you / (you + they)) * 100 : 50;
  return (
    <div className="mt-2 flex h-2 overflow-hidden rounded-full bg-rose-400/80" aria-hidden>
      <div className="h-full bg-sky-300 motion-safe:transition-[width] motion-safe:duration-500" style={{ width: `${share}%` }} />
      <div className="h-full w-0.5 bg-slate-950" />
    </div>
  );
}

/** The last look before anything is sent. Focus starts on "Back", so a second press of Enter does not launch. */
function Review({ title, sub, percent, summary, send, win, lose, always, busy, canLaunch, onBack, onLaunch }: {
  title: string; sub: string; percent: number | null; summary: string; send: [string, ReactNode][]; win: (string | null)[]; lose: string[]; always: string;
  busy: boolean; canLaunch: boolean; onBack: () => void; onLaunch: () => void;
}) {
  const back = useRef<HTMLButtonElement>(null);
  useEffect(() => { const from = document.activeElement as HTMLElement | null; back.current?.focus({ preventScroll: true }); return () => { if (from?.isConnected) from.focus({ preventScroll: true }); }; }, []);
  return (
    <div className="absolute inset-0 grid place-items-center overflow-y-auto bg-slate-950/70 p-3 backdrop-blur-[2px] max-lg:fixed max-lg:z-[60]" data-testid="war-confirm">
      <section aria-labelledby="war-confirm-title" className="dest-rise w-full max-w-xl rounded-xl border border-[color:var(--dest)]/60 bg-slate-950/95 p-4 shadow-2xl xl:p-6">
        <div className="flex items-start justify-between gap-4">
          <div><h3 id="war-confirm-title" className="font-display text-xl font-bold xl:text-2xl">{title}</h3><p className="text-[13px] text-white/75">{sub}</p></div>
          <p className="shrink-0 text-right"><span className="font-display text-3xl font-bold">{percent === null ? "…" : `${percent}%`}</span><span className="block text-xs text-white/70">to win</span></p>
        </div>
        <dl className="mt-4 grid grid-cols-[repeat(auto-fit,minmax(5.5rem,1fr))] gap-3 border-y border-white/10 py-3">{send.map(([k, v]) => <Stat key={k} label={k} value={<span className="text-base">{v}</span>} />)}</dl>
        <div className="mt-3 grid gap-4 text-[13px] leading-snug sm:grid-cols-2">
          <div><h4 className="font-semibold text-emerald-200">If you win</h4><ul className="mt-1 space-y-1 text-white/85">{win.filter(Boolean).map((l) => <li key={l}>{l}</li>)}</ul></div>
          <div><h4 className="font-semibold text-rose-200">If you lose</h4><ul className="mt-1 space-y-1 text-white/85">{lose.map((l) => <li key={l}>{l}</li>)}</ul></div>
        </div>
        <p className="mt-3 text-[13px] leading-relaxed text-amber-100">{always}</p>
        <p className="mt-1 text-xs text-white/65">{summary}</p>
        <div className="mt-4 flex gap-2">
          <button ref={back} type="button" onClick={onBack} disabled={busy} className={SECONDARY} data-testid="war-back"><ArrowLeft className="h-4 w-4" aria-hidden />Back</button>
          <button type="button" onClick={onLaunch} disabled={!canLaunch || busy} data-testid="war-launch" className={cn("inline-flex min-h-10 flex-1 items-center justify-center gap-2 rounded-lg bg-rose-600 px-4 text-sm font-bold text-white hover:bg-rose-500 disabled:cursor-not-allowed disabled:bg-slate-700 disabled:text-slate-300", FOCUS)}><Swords className="h-4 w-4" aria-hidden />{busy ? "Sending your orders…" : "Launch the attack"}</button>
        </div>
      </section>
    </div>
  );
}
