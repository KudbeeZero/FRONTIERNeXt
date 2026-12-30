/** Courses, qualifications and the way up. The Academy's lessons teach the player; these courses train one officer. */
import { useState } from "react";
import { Check } from "lucide-react";
import { COURSES, MASTERY, QUALIFICATIONS, RANKS, courseOf, courseXp, promotionOf, rankOf, type OfficerCareer } from "@shared/officers";
import { cn } from "@/lib/utils";
import { formatCountdown } from "../commander/shared";
import { Card, Meter, PRIMARY, SECONDARY } from "../destination/ui";
import type { DeskProps } from "./OfficerDesk";
import { QualEmblem, RankInsignia } from "./RankInsignia";

export function OfficerAcademy({ officer: o, act, busy, now, stores }: DeskProps & { /** Food and research in store; null while unknown. */ stores: { food: number; research: number } | null }) {
  const [asked, setAsked] = useState<string | null>(null), t = o.training, first = o.name.split(" ")[0];
  const away = t ? `${first} is already on a course` : o.posts.length ? `${first} holds a post. Relieve them first` : o.restingUntil ? `${first} is resting after an attack` : null;
  return (
    <div className="grid gap-3 lg:grid-cols-2" data-testid="officer-academy">
      <Card title="Courses">
        {t && <div className="mb-3 rounded-lg border border-[color:var(--dest)]/40 p-3" data-testid="course-running"><p className="text-sm font-semibold">{courseOf(t.course)?.name}: {formatCountdown(t.endsAt - now)} left</p><div className="mt-2"><Meter label="Course progress" value={Math.max(0, now - t.startedAt)} max={t.endsAt - t.startedAt} /></div></div>}
        {away && !t && <p className="mb-2 text-[13px] text-amber-200">{away}.</p>}
        <ul className="divide-y divide-white/10">
          {COURSES.map((c) => { const done = o.courses[c.id] ?? 0, xp = courseXp(c, done), poor = stores && (stores.food < c.food || stores.research < c.research), stop = away ?? (c.id === "reassessment" && !o.points.spent ? `${first} has no training to undo` : poor ? `You have ${Math.floor(stores.food)} food and ${Math.floor(stores.research)} research` : null); return (
            <li key={c.id} className="py-3" data-testid={`course-${c.id}`}>
              <div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="text-sm font-semibold">{c.name}{done > 0 && <span className="font-normal text-white/65"> done {done} {done === 1 ? "time" : "times"}</span>}</p><p className="text-[13px] leading-snug text-white/80">{c.line}</p>
                <p className="mt-1 text-[13px] text-white/70">{c.minutes} minutes, {c.food} food, {c.research} research{xp ? <span className="text-emerald-200"> for {xp} experience</span> : null}</p></div>
                <button type="button" className={cn(SECONDARY, "shrink-0")} disabled={!!stop || busy} onClick={() => setAsked(asked === c.id ? null : c.id)} data-testid={`course-start-${c.id}`}>Begin</button></div>
              {!away && stop && <p className="mt-1 text-[13px] text-amber-200">{stop}.</p>}
              {asked === c.id && !stop && <div className="mt-2 rounded-lg border border-white/15 p-3"><p className="text-[13px] leading-relaxed">{first} is away for {c.minutes} minutes: no post and no attacks until then. {c.food} food and {c.research} research are used at once and do not come back.{c.id === "reassessment" ? ` When it ends, all ${o.points.spent} points are free again. Rank, experience and qualifications stay.` : ""}</p><button type="button" className={cn(PRIMARY, "mt-2")} disabled={busy} onClick={() => act({ action: "train", officerId: o.id, course: c.id, version: o.version }, `${o.name} began ${c.name}`, () => setAsked(null))} data-testid="course-yes">Send them</button></div>}
            </li>); })}
        </ul>
      </Card>
      <div className="space-y-3">
        <Promotion officer={o} act={act} busy={busy} />
        <Card title="The way up"><ol className="space-y-1" data-testid="career-path">{RANKS.map((r) => (
          <li key={r.id} aria-current={r.id === o.rank ? "step" : undefined} className={cn("flex items-center gap-3 rounded-lg px-2 py-1.5", r.id === o.rank && "bg-[color:var(--dest)]/12", r.id > o.rank + 1 && "opacity-70")}><RankInsignia rank={r.id} className="h-9 w-9" /><div className="min-w-0 flex-1"><p className="text-[13px] font-semibold">{r.name}</p><p className="text-xs text-white/70">{r.duty}. Attributes to {r.cap}</p></div><span className="shrink-0 text-xs tabular-nums text-white/70">{r.id <= o.rank ? <Check className="h-4 w-4 text-emerald-300" aria-label="Reached" /> : `${r.xp.toLocaleString()} XP`}</span></li>))}</ol></Card>
      </div>
      <Qualifications officer={o} act={act} busy={busy} />
    </div>
  );
}

export function Promotion({ officer: o, act, busy }: Pick<DeskProps, "officer" | "act" | "busy">) {
  const p = promotionOf(o), here = rankOf(o.rank);
  if (!p.next) return <Card title="Promotion"><p className="text-[13px]">{o.name} holds the highest rank there is.</p></Card>;
  const news = [p.next.cap > here.cap && `attributes up to ${p.next.cap}`, p.next.territories > here.territories && `${p.next.territories} ${p.next.territories === 1 ? "territory" : "territories"} to command`, o.rank === 0 && "any building"].filter(Boolean).join(", ");
  return (
    <Card title="Promotion" testId="officer-promotion">
      <div className="flex items-center gap-3"><RankInsignia rank={o.rank} className="h-12 w-12" /><span aria-hidden className="text-white/50">to</span><RankInsignia rank={p.next.id} className={cn("h-12 w-12", !p.ready && "opacity-55")} /><div className="min-w-0"><p className="text-base font-bold leading-tight">{p.next.name}</p><p className="text-[13px] text-white/75">Brings {news}</p></div></div>
      <ul className="mt-3 space-y-2">{p.requirements.map((r) => <li key={r.label}><p className="flex justify-between gap-2 text-[13px]"><span>{r.label}</span><span className={cn("tabular-nums", r.met ? "text-emerald-200" : "text-white/75")}>{r.met ? "Done" : `${r.have.toLocaleString()} of ${r.need.toLocaleString()}`}</span></p><div className="mt-1"><Meter label={r.label} value={Math.min(r.have, r.need)} max={r.need} /></div></li>)}</ul>
      <button type="button" className={cn(PRIMARY, "mt-3 w-full")} disabled={!p.ready || busy} onClick={() => act({ action: "promote", officerId: o.id, rank: p.next!.id }, `${o.name} is now ${p.next!.name}`)} data-testid="officer-promote">{busy ? "Promoting…" : `Promote to ${p.next.name}`}</button>
      {!p.ready && <p className="mt-2 text-xs text-white/70">Experience comes from time in a post, attacks led and courses. It cannot be bought.</p>}
    </Card>
  );
}

function Qualifications({ officer: o, act, busy }: { officer: OfficerCareer; act: DeskProps["act"]; busy: boolean }) {
  const waiting = Object.keys(o.earned).length, record = { service: o.service, battles: o.battles, courses: o.courses };
  return (
    <Card title="Qualifications" className="lg:col-span-2" testId="officer-quals" aside={waiting > 0 && <button type="button" className={PRIMARY} disabled={busy} onClick={() => act({ action: "award", officerId: o.id }, `${o.name}'s qualifications are entered`)} data-testid="award-quals">Award {waiting} earned</button>}>
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {QUALIFICATIONS.map((q) => { const level = o.quals[q.id] ?? 0, earned = o.earned[q.id], have = q.of(record), next = q.steps[level]; return (
          <li key={q.id} className={cn("rounded-lg border p-3", earned ? "border-amber-200/60" : "border-white/10")} data-testid={`qual-${q.id}`}>
            <div className="flex items-center gap-3"><QualEmblem level={level} letter={q.name.split(" ").map((w) => w[0]).join("").slice(0, 2)} className="h-12 w-12" /><div className="min-w-0"><p className="text-sm font-semibold leading-tight">{q.name}</p><p className={cn("text-[13px]", earned ? "text-amber-200" : level ? "text-emerald-200" : "text-white/65")}>{earned ? `${MASTERY[earned]} earned, not awarded yet` : level ? MASTERY[level] : "Not held"}</p></div></div>
            <p className="mt-2 text-xs text-white/75">{q.earned}. {q.effect}.</p>
            {next ? <><p className="mb-1 mt-1.5 flex justify-between text-xs text-white/70"><span>{MASTERY[level + 1]}</span><span className="tabular-nums">{Math.min(have, next).toLocaleString()} of {next} {next === 1 ? q.unit.replace(/s\b/, "") : q.unit}</span></p><Meter label={`${q.name} progress`} value={Math.min(have, next)} max={next} /></> : <p className="mt-1.5 text-xs text-emerald-200">Fully mastered</p>}
          </li>); })}
      </ul>
    </Card>
  );
}
