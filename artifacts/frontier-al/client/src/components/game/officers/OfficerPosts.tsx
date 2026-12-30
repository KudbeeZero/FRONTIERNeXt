/** Who holds which post. The same board stands in the Headquarters (all land) and in a territory's own window (one place). */
import { useState } from "react";
import { Shield, UserRound } from "lucide-react";
import { DUTIES, dutyEffect, specialisationOf, type Duty, type Effect, type OfficerCareer, type OfficerRoster, type PostPlace } from "@shared/officers";
import { candidatesFor, effectText, postsOf, rankName, type SortKey } from "@/lib/officerCareer";
import { cn } from "@/lib/utils";
import { COMMANDER_IMAGES } from "../commander/shared";
import { Empty, PRIMARY, SECONDARY } from "../destination/ui";
import { RankInsignia } from "./RankInsignia";
import type { Act } from "./OfficerDesk";

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80";
const SELECT = cn("min-h-10 rounded-lg border border-white/25 bg-slate-950 px-2 text-[13px] text-white max-md:min-h-11", FOCUS);
interface Open { place: string; duty: Duty; sub: string | null }

export function Portrait({ officer, className }: { officer: Pick<OfficerCareer, "tier">; className?: string }) {
  return <span aria-hidden className={cn("block shrink-0 overflow-hidden rounded-lg bg-slate-900", className)}><img src={COMMANDER_IMAGES[officer.tier]} alt="" className="h-full w-full origin-[50%_22%] scale-[2.1] object-cover object-top" /></span>;
}

/** What a post adds. "Nothing yet" never wears the colour of a gain. */
export function Gain({ effect }: { effect: Pick<Effect, "duty" | "total" | "defense"> }) {
  return <span className={effect.total || effect.defense ? "text-emerald-200" : "text-amber-200"}>{effectText(effect)}</span>;
}

export function PostBoard({ roster, places, now, act, busy, focus, onOfficer }: { roster: OfficerRoster; places: readonly PostPlace[]; now: number; act: Act; busy: boolean; /** Mark this officer's posts. */ focus?: string; onOfficer?: (id: string) => void }) {
  const [open, setOpen] = useState<Open | null>(null);
  if (!places.length) return <Empty>You hold no land yet. Officers can be posted as soon as you do.</Empty>;
  return (
    <div className="space-y-3" data-testid="post-board">
      {!roster.effects && <p className="rounded-lg border border-white/15 px-3 py-2 text-[13px] text-white/80">Officer effects are switched off in this game, so posts change nothing for now.</p>}
      {places.map((place) => (
        <section key={place.parcelId} aria-label={`Plot ${place.plotId}`} className="rounded-xl border border-white/10 bg-black/25" data-testid={`posts-${place.plotId}`}>
          <h4 className="flex flex-wrap items-baseline gap-x-2 px-3 pt-3 text-sm font-bold">Plot #{place.plotId}<span className="text-xs font-normal capitalize text-white/65">{place.owned ? place.biome : "you hold subplots here"}</span>{place.underAttack && <span className="text-xs font-semibold text-rose-300">Under attack</span>}</h4>
          <ul className="mt-1.5 divide-y divide-white/10">
            {postsOf(roster, place).map((p) => {
              const isOpen = open?.place === place.parcelId && open.duty === p.duty && open.sub === p.sub, mine = p.holder?.posts.find((x) => x.duty === p.duty && (p.sub ? x.subParcelId === p.sub : x.parcelId === place.parcelId));
              return (
                <li key={p.duty + p.sub} className={cn("px-3 py-2", p.holder && p.holder.id === focus && "bg-[color:var(--dest)]/10")} data-testid={`post-${p.duty}${p.sub ? `-${p.sub}` : ""}`}>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                    {p.holder ? <Portrait officer={p.holder} className="h-10 w-10" /> : <span aria-hidden className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-dashed border-white/25 text-white/45">{p.duty === "garrison" ? <Shield className="h-4 w-4" /> : <UserRound className="h-4 w-4" />}</span>}
                    <div className="min-w-0 flex-1 basis-40">
                      <p className="text-[13px] font-semibold">{p.label}{p.duty !== "territory" && p.duty !== "garrison" && <span className="font-normal text-white/65"> level {(place.buildings as Record<string, number>)[p.duty]}</span>}</p>
                      {p.holder ? <p className="text-[13px] leading-snug text-white/85">{onOfficer ? <button type="button" onClick={() => onOfficer(p.holder!.id)} className={cn("inline !min-h-0 rounded font-semibold hover:underline", FOCUS)}>{p.holder.name}</button> : <strong>{p.holder.name}</strong>} {mine && <Gain effect={mine.effect} />}</p> : <p className="text-[13px] text-white/65">Open. {DUTIES[p.duty].title}: {DUTIES[p.duty].what}</p>}
                    </div>
                    <div className="flex gap-2">
                      {p.holder && <button type="button" className={cn(SECONDARY, "px-3")} disabled={busy} onClick={() => act({ action: "relieve", officerId: p.holder!.id, key: mine!.key }, `${p.holder!.name} is relieved`)} data-testid="post-relieve">Relieve</button>}
                      <button type="button" className={cn(SECONDARY, "px-3")} aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : { place: place.parcelId, duty: p.duty, sub: p.sub })} data-testid="post-choose">{isOpen ? "Close" : p.holder ? "Change" : "Assign"}</button>
                    </div>
                  </div>
                  {isOpen && <Chooser roster={roster} place={place} duty={p.duty} sub={p.sub} holder={p.holder} now={now} busy={busy} focus={focus} act={act} onDone={() => setOpen(null)} />}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}

function Chooser({ roster, place, duty, sub, holder, now, busy, focus, act, onDone }: { roster: OfficerRoster; place: PostPlace; duty: Duty; sub: string | null; holder: OfficerCareer | null; now: number; busy: boolean; focus?: string; act: Act; onDone: () => void }) {
  const [sort, setSort] = useState<SortKey>("suitability"), [free, setFree] = useState(false), [picked, setPicked] = useState<string | null>(null);
  const all = candidatesFor(roster, duty, place, sub, now, sort).filter((c) => !c.here), list = free ? all.filter((c) => !c.problem) : all;
  const chosen = all.find((c) => c.officer.id === picked && !c.problem) ?? null, was = holder ? dutyEffect(holder.ratings, holder.quals, duty) : null, info = DUTIES[duty];
  return (
    <div className="mt-3 rounded-lg border border-white/15 bg-slate-950/70 p-3" data-testid="post-chooser">
      <div className="mb-2 flex flex-wrap items-center gap-3 text-[13px] text-white/85">
        <label className="flex items-center gap-2">Sort by <select className={SELECT} value={sort} onChange={(e) => setSort(e.target.value as SortKey)} data-testid="post-sort"><option value="suitability">What they add here</option><option value="rank">Rank</option><option value="overall">Overall</option><option value="specialisation">Specialisation</option><option value="availability">Availability</option></select></label>
        <label className="flex min-h-10 items-center gap-2"><input type="checkbox" className="h-4 w-4 accent-amber-200" checked={free} onChange={(e) => setFree(e.target.checked)} data-testid="post-free" />Only who can take it now</label>
      </div>
      {!list.length && <p className="py-2 text-[13px] text-white/75">{all.length ? "Nobody can take this post right now. Untick the box to see why." : "You have no other officer."}</p>}
      <ul className="space-y-1.5">
        {list.map((c) => (
          <li key={c.officer.id}>
            <button type="button" disabled={!!c.problem} aria-pressed={picked === c.officer.id} onClick={() => setPicked(c.officer.id)} data-testid={`candidate-${c.officer.id}`} className={cn("flex w-full items-center gap-3 rounded-lg border p-2 text-left disabled:cursor-not-allowed", FOCUS, picked === c.officer.id ? "border-amber-200 bg-amber-100/10" : c.officer.id === focus ? "border-[color:var(--dest)]/60" : "border-white/10 enabled:hover:border-white/45")}>
              <Portrait officer={c.officer} className={cn("h-10 w-10", c.problem && "opacity-50")} /><RankInsignia rank={c.officer.rank} className={cn("h-8 w-8", c.problem && "opacity-50")} />
              <span className="min-w-0 flex-1"><span className="block text-[13px] font-semibold">{c.officer.name} <span className="font-normal text-white/70">{c.officer.overall}</span></span><span className="block text-xs text-white/70">{rankName(c.officer)}, {specialisationOf(c.officer.ratings).primary?.name ?? "no specialisation"}</span>
                {c.problem ? <span className="block text-xs text-amber-200">{c.problem}</span> : <span className="block text-xs text-white/70">{c.label}</span>}</span>
              <span className="max-w-28 text-right text-xs font-semibold"><Gain effect={c.effect} /></span>
            </button>
          </li>
        ))}
      </ul>
      {chosen && (
        <div className="mt-3 border-t border-white/15 pt-3" data-testid="post-confirm">
          <p className="text-[13px] leading-relaxed"><strong>{chosen.officer.name}</strong> as {info.title}: <Gain effect={chosen.effect} />{was && <> instead of {effectText(was)} from {holder!.name}, who becomes free</>}. It starts when you confirm; what was made before stays as it is. They cannot lead attacks or train while they hold a post.</p>
          <button type="button" className={cn(PRIMARY, "mt-2")} disabled={busy} onClick={() => act({ action: "assign", officerId: chosen.officer.id, duty, parcelId: place.parcelId, subParcelId: sub, replace: !!holder }, `${chosen.officer.name} is now ${info.title}`, onDone)} data-testid="post-yes">{busy ? "Posting…" : holder ? `Replace ${holder.name}` : `Post ${chosen.officer.name}`}</button>
        </div>
      )}
    </div>
  );
}
