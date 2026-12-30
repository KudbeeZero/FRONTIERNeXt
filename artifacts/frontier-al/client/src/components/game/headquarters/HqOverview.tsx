/** The first room of the Headquarters: how things stand, what needs attention and what to do next. */
import { CheckCircle2, Clock, Hammer, ShieldAlert, Users } from "lucide-react";
import { campaign, currentObjective, nextGoals } from "@shared/onboarding";
import { BUILDING_INFO, TERRITORY_RESOURCES } from "@shared/territory";
import { CURRICULUM } from "@shared/university";
import { buildingsLine, commandStatus, officerViews, standing, totalRates } from "@/lib/headquarters";
import { useCommanderMemories } from "@/hooks/useTerritory";
import { cn } from "@/lib/utils";
import { incomingRaids } from "../IncomingRaidBanner";
import { COMMANDER_IMAGES, formatCountdown } from "../commander/shared";
import { Card, Empty, Failed, LINK, Meter, PRIMARY, SECONDARY, Stat } from "../destination/ui";
import type { CommanderHeadquartersProps } from "./CommanderHeadquarters";

const GO_LABEL = { base: "Open base", map: "Show the planet", commander: "Open doctrine", battle: "Open War Room", market: "Open Marketplace", lessons: "Open Academy", faction: "See the factions" } as const;

export function HqOverview({ player, personal, facts, leaderboard, panel, onGo, onOpenBase, onSection, now }: CommanderHeadquartersProps & { now: number }) {
  const battles = panel.battles ?? [];
  const status = commandStatus({ player, personal, battles, now });
  const officers = officerViews(player.commanders ?? [], player.commander?.id, now);
  const raids = incomingRaids(battles, player.id, now);
  const memories = useCommanderMemories(player.id);
  const place = standing(leaderboard, player.id);
  const territories = facts?.overview.territories ?? [];
  const chapters = facts ? campaign(facts) : [];
  const next = currentObjective(chapters);
  const chapterDone = next ? next.chapter.objectives.filter((o) => !o.optional && o.state.kind === "done").length : 0;
  const chapterAll = next ? next.chapter.objectives.filter((o) => !o.optional).length : 0;
  const goals = facts ? nextGoals(facts, 6).filter((g) => !(g.id === "advice" && facts.overview.advice.building && next?.objective.id.startsWith(facts.overview.advice.building))).slice(0, 3) : [];
  const rates = totalRates(territories);
  const fought = (player.attacksWon ?? 0) + (player.attacksLost ?? 0);
  const plotOf = (id: string) => panel.allParcels?.find((p) => p.id === id)?.plotId;

  return (
    <div className="grid gap-3 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]" data-testid="hq-overview">
      <div className="space-y-3">
        <Card testId="hq-status">
          <div className="flex items-start gap-3">
            {status.tone === "good" ? <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-emerald-300" aria-hidden /> : <Clock className="mt-0.5 h-6 w-6 shrink-0 text-amber-300" aria-hidden />}
            <div className="min-w-0">
              <h3 className="text-lg font-bold leading-tight">{status.title}</h3>
              <p className="mt-0.5 text-[13px] leading-relaxed text-white/80">{status.detail}</p>
            </div>
          </div>
          <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 border-t border-white/10 pt-3 xl:grid-cols-4">
            <Stat label="Territories" value={player.ownedParcels?.length ?? 0} note={place ? `Place ${place.place} of ${place.of}` : undefined} />
            <Stat label="Attacks under way" value={`${status.active} of ${status.limit}`} />
            <Stat label="Attacks won" value={fought ? `${player.attacksWon} of ${fought}` : "None yet"} />
            <Stat label="Lessons passed" value={`${facts?.lessons ?? 0} of ${CURRICULUM.length}`} />
          </dl>
        </Card>

        <Card title="Territory" delay={1} testId="hq-territory" aside={territories.length > 0 && <button type="button" className={LINK} onClick={() => onOpenBase(territories[0].parcelId)}>Open base</button>}>
          {!facts ? <p className="text-[13px] text-white/70">Loading your territory…</p> : territories.length === 0 ? (
            <Empty action={<button type="button" className={PRIMARY} onClick={() => onGo("map")}>Find land</button>}>You hold no land yet. Everything else starts with a first plot.</Empty>
          ) : (
            <ul className="space-y-2">
              {territories.slice(0, 3).map((t) => (
                <li key={t.parcelId}>
                  <button type="button" onClick={() => onOpenBase(t.parcelId)} className="w-full rounded-lg border border-white/10 bg-white/[.03] px-3 py-2.5 text-left hover:border-white/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80">
                    <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                      <span className="text-sm font-semibold">Plot #{t.plotId} <span className="font-normal capitalize text-white/65">{t.terrain.biome}</span></span>
                      <span className={cn("text-xs", t.underAttack ? "font-semibold text-rose-300" : "text-white/70")}>{t.underAttack ? "Under attack" : `Defence ${t.defenseLevel} · Power ${t.power.demand} of ${t.power.supply}`}</span>
                    </span>
                    <span className="mt-1 block text-[13px] leading-snug text-white/80">{buildingsLine(t)}</span>
                    {t.base.construction && <span className="mt-1 flex items-center gap-1.5 text-[13px] text-cyan-200"><Hammer className="h-3.5 w-3.5" aria-hidden />{BUILDING_INFO[t.base.construction.type].name} is going up, {formatCountdown(t.base.construction.completesAt - now)}</span>}
                  </button>
                </li>
              ))}
              {territories.length > 3 && <li><button type="button" className={LINK} onClick={() => onOpenBase(null)}>{territories.length - 3} more</button></li>}
            </ul>
          )}
          {facts && territories.length > 0 && (
            <dl className="mt-4 grid grid-cols-3 gap-x-3 gap-y-3 border-t border-white/10 pt-3 xl:grid-cols-5">
              {TERRITORY_RESOURCES.map((r) => <Stat key={r} label={r[0].toUpperCase() + r.slice(1)} value={Math.floor(facts.overview.inventory[r]).toLocaleString()} note={rates[r] > 0 ? `+${rates[r].toFixed(1)} a minute` : "Not produced"} />)}
            </dl>
          )}
        </Card>

        <Card title="Officers" delay={2} testId="officers-list" aside={<button type="button" className={LINK} onClick={() => onSection("officers")}>{officers.length ? "Manage" : "Learn more"}</button>}>
          {officers.length === 0 ? (
            <p className="flex items-start gap-2.5 text-[13px] leading-relaxed text-white/80"><Users className="mt-0.5 h-4 w-4 shrink-0 text-white/60" aria-hidden />No officers yet. They are optional: each adds strength to your attacks and lets you run more at once.</p>
          ) : (
            <ul className="grid grid-cols-2 gap-2 xl:grid-cols-3">
              {officers.slice(0, 6).map((o) => (
                <li key={o.id} data-testid={`officer-row-${o.id}`}>
                  <button type="button" onClick={() => onSection("officers")} className="flex w-full items-center gap-2.5 rounded-lg border border-white/10 bg-white/[.03] p-2 text-left hover:border-white/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80">
                    <img src={COMMANDER_IMAGES[o.tier]} alt="" className="h-11 w-11 shrink-0 rounded-md object-cover" />
                    <span className="min-w-0"><span className="block truncate text-[13px] font-semibold">{o.name}</span><span className={cn("block text-xs", o.state === "away" ? "text-amber-200" : "text-emerald-200")}>{o.stateLabel}</span></span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <div className="space-y-3">
        {raids.length > 0 && (
          <Card testId="hq-threats" className="border-rose-300/50 bg-rose-950/50">
            <h3 className="flex items-center gap-2 font-semibold text-rose-100"><ShieldAlert className="h-5 w-5" aria-hidden />You are under attack</h3>
            <ul className="mt-2 space-y-1 text-[13px]">{raids.map((b) => <li key={b.id}>Plot #{plotOf(b.targetParcelId) ?? "?"}, decided in {formatCountdown(b.resolveTs - now)}</li>)}</ul>
            <button type="button" className={`${SECONDARY} mt-3`} onClick={() => onGo("battle")}>Open War Room</button>
          </Card>
        )}
        <Card title={next ? `Campaign: ${next.chapter.title}` : "Campaign"} delay={1} testId="hq-objective" aside={next && <span className="text-xs text-white/70">{chapterDone} of {chapterAll}</span>}>
          {!facts ? <p className="text-[13px] text-white/70">Loading your objectives…</p> : next ? (
            <>
              <Meter value={chapterDone} max={chapterAll} label={`${next.chapter.title}: objectives done`} />
              <p className="mt-3 text-base font-semibold leading-snug">{next.objective.title}</p>
              <p className="mt-1 text-[13px] leading-relaxed text-white/80">{next.objective.state.kind === "blocked" || next.objective.state.kind === "waiting" ? next.objective.state.reason : next.objective.detail}</p>
              <button type="button" className={`${PRIMARY} mt-3`} onClick={() => onGo(next.objective.action)} data-testid="hq-objective-go">{GO_LABEL[next.objective.action]}</button>
            </>
          ) : <p className="text-[13px] text-white/80">Every chapter is complete.</p>}
        </Card>
        {goals.length > 0 && (
          <Card title="Recommended" delay={2} testId="hq-recommended">
            <ul className="space-y-1">
              {goals.map((g) => (
                <li key={g.id}><button type="button" onClick={() => onGo(g.action)} className="-mx-2 w-[calc(100%+1rem)] rounded-lg px-2 py-1.5 text-left hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"><span className="block text-[13px] font-semibold">{g.title}</span><span className="block text-xs leading-snug text-white/70">{g.detail}</span></button></li>
              ))}
            </ul>
          </Card>
        )}
        <Card title="Reports" delay={3} testId="hq-reports">
          {memories.isError ? <Failed onRetry={() => void memories.refetch()} busy={memories.isFetching}>The reports could not be loaded.</Failed>
            : memories.isPending ? <p className="text-[13px] text-white/70">Loading reports…</p>
              : memories.data.memories.filter((m) => m.kind !== "objective").length === 0 ? <p className="text-[13px] leading-relaxed text-white/75">Nothing to report yet. What you settle, build and fight is kept here.</p>
                : <ol className="space-y-1.5 text-[13px]">{memories.data.memories.filter((m) => m.kind !== "objective").slice(0, 5).map((m) => <li key={m.id} className="flex gap-3 leading-snug"><time className="w-12 shrink-0 text-xs leading-5 text-white/60" dateTime={new Date(m.occurredAt).toISOString()}>{new Date(m.occurredAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</time><span className="text-white/85">{m.title}</span></li>)}</ol>}
        </Card>
      </div>
    </div>
  );
}
