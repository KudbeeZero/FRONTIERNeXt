/** The officers' own rooms in the Headquarters: who they are, what they become, where they serve. Only where careers are switched on. */
import { useEffect, useState } from "react";
import { UserPlus } from "lucide-react";
import type { Player } from "@shared/schema";
import { ATTRIBUTES, ATTRIBUTE_INFO, DUTIES, MASTERY, QUALIFICATIONS, leadEffect, promotionOf, rankOf, specialisationOf, type Duty, type OfficerCareer, type OfficerRoster } from "@shared/officers";
import { WEAPON_BY_ID } from "@shared/weapons";
import { useOfficerActions, useOfficerLog, type OfficerAction } from "@/hooks/useOfficers";
import { errorText, useTerritory } from "@/hooks/useTerritory";
import { useToast } from "@/hooks/use-toast";
import { availabilityOf } from "@/lib/officerCareer";
import { officerViews } from "@/lib/headquarters";
import { cn } from "@/lib/utils";
import { BUILDING_INFO } from "@shared/territory";
import { visit } from "@/lib/globe/inspect";
import { LIVING } from "@/lib/living/flag";
import { postBuilding } from "@/lib/officerCareer";
import { CommanderGenesisProfile } from "../CommanderGenesisProfile";
import type { CommanderPanelProps } from "../CommanderPanel";
import { CommanderNftStatus } from "../commander/CommanderNftStatus";
import { COMMANDER_IMAGES, formatCountdown } from "../commander/shared";
import { Card, Failed, Meter, PRIMARY, SECONDARY, Stat } from "../destination/ui";
import { OfficerAcademy, Promotion } from "./OfficerAcademy";
import { OfficerArmory } from "./OfficerArmory";
import { OfficerBuilder } from "./OfficerBuilder";
import { Gain, Portrait, PostBoard } from "./OfficerPosts";
import { QualEmblem, RankInsignia } from "./RankInsignia";

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80";
export type Act = (request: { action: OfficerAction; officerId: string } & Record<string, unknown>, done: string, after?: () => void) => void;
export interface DeskProps { officer: OfficerCareer; roster: OfficerRoster; act: Act; busy: boolean; now: number }
const TABS = [["profile", "Profile"], ["build", "Build"], ["posts", "Assignments"], ["armory", "Armory"], ["academy", "Academy"], ["record", "Service record"]] as const;
type Tab = (typeof TABS)[number][0];

/** One way to send a change and say what came of it; also used by the territory window. */
export function useOfficerAct(playerId: string): { act: Act; busy: boolean } {
  const m = useOfficerActions(playerId), { toast } = useToast();
  return { busy: m.isPending, act: (request, done, after) => { if (!m.isPending) m.mutate(request, { onSuccess: () => { toast({ title: done }); after?.(); }, onError: (e) => toast({ title: "Not done", description: errorText(e), variant: "destructive" }) }); } };
}

export function OfficerDesk({ player, roster, panel, now, onLeadAttack, onRecruit, onArmory }: { player: Player; roster: OfficerRoster; panel: CommanderPanelProps; now: number; onLeadAttack: (id: string) => void; onRecruit: () => void; onArmory: () => void }) {
  const [picked, setPicked] = useState<string | null>(null), [tab, setTab] = useState<Tab>("profile"), [raised, setRaised] = useState<{ name: string; from: number; to: number } | null>(null);
  const { act: send, busy } = useOfficerAct(player.id), stores = useTerritory(player.id).data?.inventory ?? null;
  const [show, setShow] = useState<"all" | "free" | "posted" | "away">("all");
  const officer = roster.officers.find((o) => o.id === picked) ?? roster.officers[0];
  const listed = roster.officers.filter((o) => { const s = availabilityOf(o, now).state; return show === "all" || o.id === officer.id || (show === "away" ? s === "resting" || s === "training" : s === show); });
  const act: Act = (request, done, after) => { const o = roster.officers.find((x) => x.id === request.officerId); send(request, done, () => { after?.(); if (request.action === "promote" && o) setRaised({ name: o.name, from: o.rank, to: request.rank as number }); }); };
  const props: DeskProps = { officer, roster, act, busy, now };
  return (
    <div data-testid="officer-desk" className="lg:grid lg:grid-cols-[16.5rem_minmax(0,1fr)] lg:gap-4">
      <div className="lg:sticky lg:top-0 lg:max-h-[calc(100dvh-var(--top-h)-11rem)] lg:self-start lg:overflow-y-auto">
      {roster.officers.length > 6 && <label className="mb-2 flex items-center justify-between gap-2 px-1 text-[13px] text-white/80">{roster.officers.length} officers<select value={show} onChange={(e) => setShow(e.target.value as typeof show)} data-testid="officer-show" className={cn("min-h-9 rounded-lg border border-white/25 bg-slate-950 px-2 text-[13px] text-white max-md:min-h-11", FOCUS)}><option value="all">Everyone</option><option value="free">Free</option><option value="posted">On a post</option><option value="away">Resting or training</option></select></label>}
      <ul className="mb-3 flex gap-2 overflow-x-auto p-1 lg:mb-0 lg:block lg:space-y-2 lg:overflow-visible" aria-label="Your officers">
        {listed.map((o) => { const a = availabilityOf(o, now), on = o.id === officer.id; return (
          <li key={o.id} className="shrink-0"><button type="button" aria-pressed={on} onClick={() => setPicked(o.id)} data-testid={`officer-pick-${o.id}`} className={cn("flex h-full w-60 items-center gap-2.5 lg:h-auto lg:w-full rounded-xl border p-2 text-left", FOCUS, on ? "border-[color:var(--dest)] bg-[color:var(--dest)]/10" : "border-white/15 bg-black/30 hover:border-white/45")}>
            <Portrait officer={o} className="h-14 w-12" /><span className="min-w-0 flex-1"><span className="block truncate text-[13px] font-bold">{o.name}</span><span className="block truncate text-xs text-white/75">{rankOf(o.rank).name}</span><span className={cn("line-clamp-2 text-xs", a.state === "free" ? "text-emerald-200" : a.state === "posted" ? "text-[color:var(--dest)]" : "text-amber-200")}>{a.label}</span></span><RankInsignia rank={o.rank} className="h-8 w-8" />
          </button></li>); })}
        <li className="shrink-0"><button type="button" onClick={onRecruit} data-testid="hq-recruit" className={cn("flex h-full min-h-16 items-center gap-2 lg:h-auto lg:min-h-12 lg:w-full rounded-xl border border-dashed border-white/25 px-4 text-[13px] text-white/80 hover:border-white/60", FOCUS)}><UserPlus className="h-5 w-5" aria-hidden />Recruit</button></li>
      </ul>
      </div>
      <div className="min-w-0">
      <div role="tablist" aria-label={officer.name} className="mb-3 flex gap-1 overflow-x-auto border-b border-white/15">
        {TABS.map(([id, label]) => <button key={id} type="button" role="tab" id={`officer-tab-${id}`} aria-selected={tab === id} aria-controls="officer-room" tabIndex={tab === id ? 0 : -1} data-testid={`officer-tab-${id}`} onClick={() => setTab(id)}
          onKeyDown={(e) => { const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0; if (!step) return; const i = TABS.findIndex((t) => t[0] === id), to = TABS[(i + step + TABS.length) % TABS.length][0]; setTab(to); document.getElementById(`officer-tab-${to}`)?.focus(); }}
          className={cn("min-h-11 shrink-0 border-b-2 px-3 text-sm font-semibold", FOCUS, tab === id ? "border-[color:var(--dest)] text-white" : "border-transparent text-white/70 hover:text-white")}>{label}{id === "academy" && Object.keys(officer.earned).length > 0 && <span className="ml-1.5 inline-block h-2 w-2 rounded-full bg-amber-300" aria-label="Something to award" />}</button>)}
      </div>
      <div role="tabpanel" id="officer-room" aria-labelledby={`officer-tab-${tab}`}>
        {tab === "profile" && <Profile {...props} player={player} panel={panel} onLeadAttack={onLeadAttack} onTab={setTab} />}
        {tab === "build" && <OfficerBuilder {...props} />}
        {tab === "posts" && <PostBoard roster={roster} places={roster.places} now={now} act={act} busy={busy} focus={officer.id} onOfficer={(id) => { setPicked(id); setTab("profile"); }} />}
        {tab === "armory" && <OfficerArmory {...props} onArmory={onArmory} />}
        {tab === "academy" && <OfficerAcademy {...props} stores={stores} />}
        {tab === "record" && <Record {...props} playerId={player.id} />}
      </div>
      </div>
      {raised && <Raised {...raised} onClose={() => setRaised(null)} />}
    </div>
  );
}

function Profile({ officer: o, roster, act, busy, now, player, panel, onLeadAttack, onTab }: DeskProps & { player: Player; panel: CommanderPanelProps; onLeadAttack: (id: string) => void; onTab: (t: Tab) => void }) {
  const s = specialisationOf(o.ratings), a = availabilityOf(o, now), p = promotionOf(o), view = officerViews(player.commanders ?? [], player.commander?.id, now).find((v) => v.id === o.id), avatar = player.commanders?.find((c) => c.id === o.id);
  const weapon = o.weapon ? WEAPON_BY_ID[o.weapon.specId] ?? null : null, lead = leadEffect(o.ratings, o.quals, weapon), held = QUALIFICATIONS.filter((q) => o.quals[q.id]), free = o.points.earned - o.points.spent;
  const cannotLead = o.posts.length ? "Relieve them from their post before they can lead an attack." : o.training ? "They can lead attacks again after the course." : null;
  return (
    <div className="grid gap-3 xl:grid-cols-[minmax(0,17rem)_minmax(0,1fr)]" data-testid="officer-profile">
      <div className="relative self-start overflow-hidden rounded-xl border border-white/15 bg-slate-950">
        <div className="h-72 overflow-hidden [mask-image:linear-gradient(180deg,#000_62%,transparent)] max-xl:h-48"><img src={COMMANDER_IMAGES[o.tier]} alt={`Portrait of ${o.name}`} className="h-full w-full origin-[50%_22%] scale-[1.45] object-cover object-top" /></div>
        <div className="-mt-12 px-4 pb-4"><RankInsignia rank={o.rank} className="relative h-16 w-16" /><h3 className="mt-1 break-words font-display text-2xl font-bold leading-tight">{o.name}</h3><p className="text-sm text-white/85">{rankOf(o.rank).name}</p><p className="mt-1 text-[13px] text-white/75">{rankOf(o.rank).duty}.</p>
          {/* Beside the portrait, so it is in view without scrolling: this is the way to where they serve. */}
          {LIVING && o.posts.filter((x) => roster.places.some((p) => p.parcelId === x.parcelId && Object.values(p.buildings).some((n) => (n ?? 0) > 0))).slice(0, 3).map((x) => <button key={x.key} type="button" className={cn(PRIMARY, "mt-3 w-full")} onClick={() => visit(x.parcelId, postBuilding(x.duty))} data-testid="officer-visit">Go to {x.duty === "territory" ? "their command post" : `the ${BUILDING_INFO[postBuilding(x.duty)].name.toLowerCase()}`}{o.posts.length > 1 && `, plot #${x.plotId}`}</button>)}</div>
      </div>
      <div className="space-y-3">
        <Card>
          <div className="flex flex-wrap items-start gap-x-8 gap-y-4">
            <div><p className="font-display text-5xl font-bold leading-none tabular-nums" data-testid="officer-overall">{o.overall}</p><p className="mt-1 text-xs text-white/65">Overall, can reach {o.potential}</p></div>
            <div className="min-w-0 flex-1 basis-56"><p className="font-display text-xl font-bold leading-tight" data-testid="officer-specialisation">{s.primary?.name ?? "No specialisation yet"}</p><p className="text-[13px] text-white/80">{s.primary?.line ?? "Train them in Build and one will appear."}</p>{s.secondary && <p className="mt-0.5 text-[13px] text-white/70">Also: {s.secondary.name}</p>}</div>
            <div className="basis-full sm:basis-56"><p className="mb-1 flex justify-between text-[13px]"><span>Experience</span><span className="tabular-nums text-white/75">{o.xp.toLocaleString()}{p.next && ` of ${p.next.xp.toLocaleString()}`}</span></p><Meter label="Experience towards the next rank" value={p.next ? Math.min(o.xp, p.next.xp) : 1} max={p.next?.xp ?? 1} />{free > 0 && <button type="button" onClick={() => onTab("build")} className={cn("mt-2 text-[13px] font-semibold text-amber-200 underline-offset-4 hover:underline", FOCUS)} data-testid="points-waiting">{free} {free === 1 ? "point" : "points"} to spend</button>}</div>
          </div>
          <ul className="mt-4 grid gap-x-6 gap-y-2 border-t border-white/10 pt-3 sm:grid-cols-2" aria-label="Attributes">{ATTRIBUTES.map((k) => <li key={k}><p className="flex justify-between text-[13px]"><span>{ATTRIBUTE_INFO[k].name}</span><span className="font-semibold tabular-nums">{o.ratings[k]}</span></p><div className="mt-0.5"><Meter label={ATTRIBUTE_INFO[k].name} value={o.ratings[k]} max={100} /></div></li>)}</ul>
        </Card>
        <div className="grid gap-3 md:grid-cols-2">
          <Card title="Duty" testId="officer-duty"><p className={cn("text-sm font-semibold", a.state === "free" ? "text-emerald-200" : a.state === "posted" ? "text-white" : "text-amber-200")}>{a.label}{o.restingUntil ? `, ${formatCountdown(o.restingUntil - now)} left` : o.training ? `, ${formatCountdown(o.training.endsAt - now)} left` : ""}</p>
            {o.posts.map((x) => <p key={x.key} className="mt-1 text-[13px] text-white/80">Plot #{x.plotId}{x.subIndex !== null && `, subplot ${x.subIndex + 1}`}: <Gain effect={x.effect} /></p>)}
            {!roster.effects && o.posts.length > 0 && <p className="mt-1 text-xs text-white/70">Effects are switched off in this game.</p>}
            <button type="button" className={cn(SECONDARY, "mt-3")} onClick={() => onTab("posts")} data-testid="profile-posts">{o.posts.length ? "Change the assignment" : "Give them a post"}</button></Card>
          <Card title="Equipment"><p className="text-sm font-semibold">{weapon?.name ?? "No weapon"}</p><p className="mt-1 text-[13px] text-white/80">Weapon proficiency {o.ratings.weapons}</p><button type="button" className={cn(SECONDARY, "mt-3")} onClick={() => onTab("armory")}>{weapon ? "Change it" : "Issue a weapon"}</button></Card>
          <Promotion officer={o} act={act} busy={busy} />
          <Card title="In command of your attacks" testId="hq-officer-detail">
            <dl className="grid grid-cols-3 gap-3"><Stat label="Attack power" value={`+${o.attackBonus + (roster.effects ? lead.total : 0)}`} note={roster.effects && lead.total ? `${o.attackBonus} own, ${lead.total} from training` : undefined} /><Stat label="Attacks led" value={o.battles.led} /><Stat label="Won" value={o.battles.won} /></dl>
            <div className="mt-3 border-t border-white/10 pt-3">
              {view?.leading ? <p className="text-[13px] text-emerald-200">{o.name} leads your attacks.</p> : <button type="button" className={PRIMARY} disabled={!view || !!view.blocked || !!cannotLead || !panel.onSwitchCommander} onClick={() => view && panel.onSwitchCommander?.(view.index)} data-testid="hq-put-in-command">Put in command</button>}
              {view?.state !== "away" && !cannotLead && <button type="button" className={cn(SECONDARY, "mt-2")} onClick={() => onLeadAttack(o.id)} data-testid="hq-lead-attack">Plan an attack with {o.name.split(" ")[0]}</button>}
              {(cannotLead ?? view?.blocked) && <p className="mt-2 text-[13px] text-amber-200">{cannotLead ?? view?.blocked}</p>}
              <CommanderNftStatus commanderId={o.id} onClaim={panel.onClaimCommanderNft} isClaiming={panel.isClaimingCommanderNft} walletConnected={!!panel.wallet?.isConnected && !!panel.wallet.address} />
            </div>
          </Card>
        </div>
        {held.length > 0 && <Card title="Qualifications"><ul className="flex flex-wrap gap-4">{held.map((q) => <li key={q.id} className="flex items-center gap-2"><QualEmblem level={o.quals[q.id]!} letter={q.name.split(" ").map((w) => w[0]).join("").slice(0, 2)} className="h-10 w-10" /><span className="text-[13px]"><span className="block font-semibold">{q.name}</span><span className="text-white/70">{MASTERY[o.quals[q.id]!]}</span></span></li>)}</ul></Card>}
        {avatar && <details className="rounded-xl border border-white/10 bg-black/25"><summary className={cn("min-h-11 cursor-pointer px-4 py-3 text-[13px] font-semibold", FOCUS)}>Character and doctrine</summary><div className="px-3 pb-3"><CommanderGenesisProfile key={o.id} commander={avatar} playerId={player.id} factionId={player.playerFactionId} /></div></details>}
      </div>
    </div>
  );
}

function Record({ officer: o, playerId }: DeskProps & { playerId: string }) {
  const log = useOfficerLog(playerId, o.id, o.version), served = Object.entries(o.service).filter(([, m]) => (m ?? 0) >= 1) as [Duty, number][];
  const time = (m: number) => (m < 60 ? `${Math.floor(m)} min` : `${(m / 60).toLocaleString(undefined, { maximumFractionDigits: 1 })} h`);
  return (
    <div className="grid gap-3 lg:grid-cols-2" data-testid="officer-record">
      <Card title="Service"><dl className="grid grid-cols-3 gap-3"><Stat label="Experience" value={o.xp.toLocaleString()} /><Stat label="Attacks led" value={o.battles.led} /><Stat label="Attacks won" value={o.battles.won} /></dl>
        <table className="mt-4 w-full text-left text-[13px]"><caption className="mb-1 text-left text-xs text-white/65">Time in each kind of post</caption><tbody>{served.map(([d, m]) => <tr key={d} className="border-t border-white/10"><th scope="row" className="py-1.5 font-normal">{DUTIES[d].title}</th><td className="text-right tabular-nums">{time(m)}</td></tr>)}</tbody></table>{!served.length && <p className="text-[13px] text-white/75">No time in a post yet.</p>}</Card>
      <Card title="What happened"><>{log.isError && <Failed onRetry={() => void log.refetch()}>The service record could not be read.</Failed>}{log.data?.length === 0 && <p className="text-[13px] text-white/75">Nothing yet. Training, posts and promotions are entered here as they happen.</p>}
        <ol className="space-y-2">{log.data?.map((e) => <li key={e.id} className="border-l-2 border-[color:var(--dest)]/50 pl-3 text-[13px]"><p>{e.text}</p><time dateTime={new Date(e.ts).toISOString()} className="text-xs text-white/65">{new Date(e.ts).toLocaleString()}</time></li>)}</ol></></Card>
    </div>
  );
}

function Raised({ name, from, to, onClose }: { name: string; from: number; to: number; onClose: () => void }) {
  useEffect(() => { const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onClose(); } }; window.addEventListener("keydown", key, true); return () => window.removeEventListener("keydown", key, true); }, [onClose]);
  return (
    <div className="fixed inset-0 z-[90] grid place-items-center bg-slate-950/85 p-4" role="dialog" data-state="open" aria-modal="true" aria-label={`${name} is promoted`} data-testid="officer-raised" onClick={onClose}>
      <div className="dest-rise text-center text-white"><div className="flex items-center justify-center gap-5"><RankInsignia rank={from} className="h-16 w-16 opacity-50" /><RankInsignia rank={to} className="officer-raised h-40 w-40" /></div><p className="mt-5 font-display text-3xl font-bold">{rankOf(to).name}</p><p className="mt-1 text-lg">{name}</p><p className="mx-auto mt-2 max-w-sm text-sm text-white/80">{rankOf(to).duty}. Attributes can now be trained to {rankOf(to).cap}.</p><button type="button" autoFocus className={cn(PRIMARY, "mt-5")} onClick={onClose}>Continue</button></div>
    </div>
  );
}
