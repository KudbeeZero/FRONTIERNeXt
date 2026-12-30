/** The builder: try a build, see at once what it makes of the officer, and only then confirm it. Nothing is sent before that. */
import { useEffect, useMemo, useState } from "react";
import { Minus, Plus, RotateCcw, Undo2 } from "lucide-react";
import { ATTRIBUTES, ATTRIBUTE_INFO, DUTIES, HIGH_RATING, MAX_HIGH, MAX_POINTS, SPECIALISATIONS, courseOf, leadEffect, pointsSpent, rankOf, recommend, stepCost, type Allocation, type Attribute, type OfficerCareer } from "@shared/officers";
import { OFFENSIVE_CATEGORIES, WEAPON_BY_ID } from "@shared/weapons";
import { buildProblem, describeBuild, moveTo, nearestSpecialisation, pct, sameBuild } from "@/lib/officerCareer";
import { cn } from "@/lib/utils";
import { Card, PRIMARY, SECONDARY } from "../destination/ui";
import type { DeskProps } from "./OfficerDesk";

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80";
const STEP = cn("grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-white/20 bg-white/5 hover:border-white/50 disabled:opacity-35 max-md:h-11 max-md:w-11", FOCUS);
const GROUPS: [string, Attribute[]][] = [
  ["Leading", ["command", "tactics", "intelligence"]], ["Fighting", ["offense", "defense", "weapons", "resilience"]], ["Building and producing", ["engineering", "logistics", "production", "research"]],
];

export function OfficerBuilder({ officer: o, act, busy }: DeskProps) {
  const [history, setHistory] = useState<Allocation[]>([o.allocation]);
  const [plan, setPlan] = useState(false);
  const [kept, setKept] = useState<Allocation | null>(null);
  const [confirming, setConfirming] = useState(false);
  // A confirmed change, or one made in another window, starts the preview again from what is true now.
  useEffect(() => { setHistory([o.allocation]); setConfirming(false); setPlan(false); }, [o.id, o.version]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => setKept(null), [o.id]);

  const draft = history[history.length - 1], rank = rankOf(o.rank);
  const limit = { tier: o.tier, from: o.allocation, points: plan ? MAX_POINTS : o.points.earned, cap: plan ? 95 : rank.cap };
  const now = useMemo(() => describeBuild(o, o.allocation), [o]), next = useMemo(() => describeBuild(o, draft), [o, draft]);
  const changed = !sameBuild(draft, o.allocation), left = limit.points - pointsSpent(o.tier, draft), cost = pointsSpent(o.tier, draft) - o.points.spent;
  const problem = plan ? "This is a plan for a whole career, so it cannot be confirmed" : !changed ? "Move an attribute to try a build" : o.training ? `${o.name} is at the Academy` : buildProblem(o, draft);
  const apply = (to: Allocation) => { setConfirming(false); setHistory((h) => (sameBuild(h[h.length - 1], to) ? h : [...h.slice(-49), to])); };
  /** Sliders fire many times in one drag: that is one step for Undo. */
  const [dragging, setDragging] = useState(false);
  const slide = (to: Allocation) => { setConfirming(false); setHistory((h) => (sameBuild(h[h.length - 1], to) ? h : dragging && h.length > 1 ? [...h.slice(0, -1), to] : [...h, to])); setDragging(true); };
  const high = ATTRIBUTES.filter((a) => next.ratings[a] > HIGH_RATING).length;

  return (
    <div className="grid gap-3 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]" data-testid="officer-builder">
      {/* Where the result stands below the sliders, its heart stays in sight. */}
      <div aria-hidden className="sticky -top-3 z-10 flex items-center gap-3 rounded-xl border border-white/15 bg-slate-950 px-3 py-2 shadow-lg lg:-top-4 xl:hidden" data-testid="builder-strip"><span className="font-display text-2xl font-bold tabular-nums">{next.overall}</span><span className="min-w-0 flex-1 text-[13px] font-semibold leading-tight">{next.primary?.name ?? "No specialisation yet"}{next.primary?.id !== now.primary?.id && <span className="block text-xs font-normal text-amber-200">now {now.primary?.name ?? "none"}</span>}</span><span className="text-right text-xs text-white/75"><strong className={cn("block text-base tabular-nums", left > 0 ? "text-amber-200" : "text-white")}>{left}</strong>points left</span></div>
      <Card title="Attributes" aside={<span className="text-[13px] text-white/80" data-testid="builder-points"><strong className={cn("text-lg tabular-nums", left > 0 ? "text-amber-200" : "text-white")}>{left}</strong> {plan ? "points left in the plan" : "points to spend"}</span>}>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <button type="button" className={SECONDARY} disabled={history.length < 2} onClick={() => { setConfirming(false); setHistory((h) => h.slice(0, -1)); }} data-testid="builder-undo"><Undo2 className="h-4 w-4" aria-hidden />Undo</button>
          <button type="button" className={SECONDARY} disabled={!changed} onClick={() => apply(o.allocation)} data-testid="builder-reset"><RotateCcw className="h-4 w-4" aria-hidden />Reset preview</button>
          <label className="ml-auto flex min-h-10 items-center gap-2 text-[13px] text-white/85"><input type="checkbox" className="h-4 w-4 accent-amber-200" checked={plan} onChange={(e) => { setPlan(e.target.checked); apply(o.allocation); }} data-testid="builder-plan" />Plan the whole career</label>
        </div>
        {GROUPS.map(([title, list]) => (
          <fieldset key={title} className="border-t border-white/10 py-2.5">
            <legend className="float-left mb-1 w-full text-xs text-white/65">{title}</legend>
            {list.map((a) => {
              const v = next.ratings[a], was = now.ratings[a], up = moveTo(draft, a, v + 1, limit), can = !sameBuild(up, draft);
              const why = v >= limit.cap ? `${plan ? "95 is the most anyone can reach" : `A ${rank.name} can train to ${limit.cap}`}` : v === HIGH_RATING && high >= MAX_HIGH ? `Only ${MAX_HIGH} attributes can pass ${HIGH_RATING}` : left < stepCost(v) ? "Not enough points" : "";
              return (
                <div key={a} className="clear-both grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 py-1.5" data-testid={`attribute-${a}`}>
                  <div className="min-w-0">
                    <div className="flex items-baseline justify-between gap-2">
                      <label htmlFor={`attr-${a}`} className="text-sm font-semibold">{ATTRIBUTE_INFO[a].name}</label>
                      <span className="tabular-nums"><span className={cn("text-lg font-bold", v > was && "text-amber-200")}>{v}</span>{v > was && <span className="ml-1.5 text-xs text-amber-200">+{v - was}</span>}</span>
                    </div>
                    <div className="relative mt-0.5 h-6">
                      <div aria-hidden className="absolute inset-x-0 top-1/2 h-2 -translate-y-1/2 overflow-hidden rounded-full bg-white/12">
                        <div className="absolute inset-y-0 left-0 bg-amber-300" style={{ width: `${v}%` }} />
                        <div className="absolute inset-y-0 left-0 bg-[color:var(--dest)]" style={{ width: `${was}%` }} />
                      </div>
                      {limit.cap < 100 && <div aria-hidden className="absolute top-0 h-6 w-px bg-white/45" style={{ left: `${limit.cap}%` }} />}
                      <input id={`attr-${a}`} type="range" min={0} max={100} step={1} value={v} aria-valuetext={`${v}, now ${was}, limit ${limit.cap}`}
                        onChange={(e) => slide(moveTo(draft, a, +e.target.value, limit))} onPointerUp={() => setDragging(false)} onKeyUp={() => setDragging(false)} onBlur={() => setDragging(false)}
                        className="officer-slider absolute inset-0 h-6 w-full" />
                    </div>
                    <p className="text-xs text-white/65">{ATTRIBUTE_INFO[a].use}{why && <span className="text-amber-100/90"> · {why}</span>}</p>
                  </div>
                  <div className="flex gap-1.5 self-center">
                    <button type="button" className={STEP} aria-label={`Lower ${ATTRIBUTE_INFO[a].name}`} disabled={v <= was} onClick={() => apply(moveTo(draft, a, v - 1, limit))} data-testid={`minus-${a}`}><Minus className="h-4 w-4" aria-hidden /></button>
                    <button type="button" className={STEP} aria-label={`Raise ${ATTRIBUTE_INFO[a].name}, ${stepCost(v)} ${stepCost(v) === 1 ? "point" : "points"}`} disabled={!can} onClick={() => apply(up)} data-testid={`plus-${a}`}><Plus className="h-4 w-4" aria-hidden /></button>
                  </div>
                </div>
              );
            })}
          </fieldset>
        ))}
      </Card>

      <div className="xl:col-start-2 xl:row-span-3 xl:row-start-1">
        <Card className="xl:sticky xl:top-0" title={plan ? "What they could become" : changed ? "If you confirm" : "As they are"} testId="builder-result">
          <div aria-live="polite">
            <div className="flex items-start gap-4">
              <div className="text-center"><p className="font-display text-4xl font-bold leading-none tabular-nums" data-testid="builder-overall">{next.overall}</p><p className="mt-1 text-xs text-white/65">{next.overall > now.overall ? `Overall, now ${now.overall}` : "Overall"}</p></div>
              <div className="min-w-0"><p className="font-display text-xl font-bold leading-tight" data-testid="builder-specialisation">{next.primary?.name ?? "No specialisation yet"}</p>
                <p className="mt-0.5 text-[13px] leading-snug text-white/80">{next.primary?.line ?? nearestSpecialisation(next.ratings, now.ratings)}</p>
                {next.secondary && <p className="mt-1 text-[13px] text-white/70">Also: {next.secondary.name}</p>}
                {next.primary?.id !== now.primary?.id && <p className="mt-1 text-[13px] text-amber-200">Now: {now.primary?.name ?? "none"}</p>}</div>
            </div>
          </div>
          <div className="mt-3">
            {!confirming ? (
              <><button type="button" className={cn(PRIMARY, "w-full")} disabled={!!problem || busy} onClick={() => setConfirming(true)} data-testid="builder-confirm">{changed && !plan ? `Confirm for ${cost} ${cost === 1 ? "point" : "points"}` : "Confirm this build"}</button>
                {problem && <p className="mt-2 text-[13px] text-white/75">{problem}.</p>}</>
            ) : (
              <div role="alertdialog" aria-label="Confirm this build" data-testid="builder-sure">
                <p className="text-[13px] leading-relaxed">This spends <strong>{cost} {cost === 1 ? "point" : "points"}</strong> for good. They come back only through the Reassessment course: {courseOf("reassessment")!.minutes} minutes, {courseOf("reassessment")!.food} food and {courseOf("reassessment")!.research} research{o.posts.length ? ". Their post uses the new figures from this moment on" : ""}.</p>
                <div className="mt-3 flex flex-wrap gap-2"><button type="button" className={PRIMARY} disabled={busy} onClick={() => act({ action: "develop", officerId: o.id, version: o.version, allocation: draft }, `${o.name} is trained`)} data-testid="builder-yes">{busy ? "Training…" : "Yes, train them"}</button><button type="button" className={SECONDARY} disabled={busy} onClick={() => setConfirming(false)}>Not yet</button></div>
              </div>
            )}
          </div>
          <div aria-live="polite">
            <table className="mt-3 w-full text-left text-[13px]">
              <caption className="mb-1 text-left text-xs text-white/65">What they would add in each post</caption>
              <tbody>{next.effects.filter((e) => e.duty !== "garrison").map((e) => { const was = now.effects.find((x) => x.duty === e.duty)!, info = DUTIES[e.duty], ok = o.rank >= info.minRank; return (
                <tr key={e.duty} className="border-t border-white/10"><th scope="row" className="py-[3px] pr-2 font-normal text-white/85">{info.title}{!ok && !plan && <span className="block text-xs text-white/60">from {rankOf(info.minRank).name}</span>}</th>
                  <td className="py-1 text-right tabular-nums text-white/70">{pct(was.total)}</td><td className={cn("w-20 py-1 text-right font-semibold tabular-nums", e.total > was.total ? "text-amber-200" : "text-white")}>{pct(e.total)}</td></tr>); })}</tbody>
            </table>
            <Fighting officer={o} from={now} to={next} />
          </div>
        </Card>
      </div>
        <Card title="Suggested builds">
          <p className="mb-2 text-[13px] text-white/75">Fills the preview with one way to spend the points. Change it as you like.</p>
          <div className="flex flex-wrap gap-1.5">{SPECIALISATIONS.map((s) => <button key={s.id} type="button" title={s.line} onClick={() => apply(recommend({ tier: o.tier, from: o.allocation, points: limit.points, cap: limit.cap, focus: s }))} className={cn("min-h-9 rounded-lg border px-2.5 text-[13px] max-md:min-h-11", FOCUS, next.primary?.id === s.id ? "border-[color:var(--dest)] bg-[color:var(--dest)]/15" : "border-white/15 text-white/85 hover:border-white/45")} data-testid={`suggest-${s.id}`}>{s.name}</button>)}</div>
        </Card>
        <Card title="Compare two builds" testId="builder-compare" aside={<button type="button" className="text-[13px] font-semibold text-[color:var(--dest)] hover:underline" onClick={() => setKept(draft)} data-testid="builder-keep">{kept ? "Replace the kept build" : "Keep this build"}</button>}>
          {!kept ? <p className="text-[13px] text-white/75">Keep a build, try another, and see them side by side.</p> : <Comparison kept={describeBuild(o, kept)} next={next} onUse={() => apply(kept)} />}
        </Card>
    </div>
  );
}

type Build = ReturnType<typeof describeBuild>;
function Fighting({ officer: o, from, to }: { officer: OfficerCareer; from: Build; to: Build }) {
  const weapon = o.weapon ? WEAPON_BY_ID[o.weapon.specId] ?? null : null, was = leadEffect(from.ratings, o.quals, weapon), will = leadEffect(to.ratings, o.quals, weapon), hours = (ms: number) => `${(ms / 3_600_000).toFixed(1)}\u00a0h`;
  const tier = (b: Build) => Math.max(0, ...Object.values(WEAPON_BY_ID).filter((w) => OFFENSIVE_CATEGORIES.includes(w.category) && b.ratings.weapons >= 35 + 10 * w.tier).map((w) => w.tier));
  const rows: [string, string, string][] = [["Attack power when leading", `+${o.attackBonus + was.total}`, `+${o.attackBonus + will.total}`], ["Rest after an attack", hours(was.restMs), hours(will.restMs)], ["Weapons they can carry", tier(from) ? `to tier ${tier(from)}` : "none", tier(to) ? `to tier ${tier(to)}` : "none"], ["Garrison", from.ratings.defense >= 60 ? "+1 level" : "none", to.ratings.defense >= 60 ? "+1 level" : "none"]];
  return <table className="mt-3 w-full text-left text-[13px]"><caption className="mb-1 text-left text-xs text-white/65">In war</caption><tbody>{rows.map(([l, a, b]) => <tr key={l} className="border-t border-white/10"><th scope="row" className="py-[3px] pr-2 font-normal text-white/85">{l}</th><td className="py-1 text-right tabular-nums text-white/70">{a}</td><td className={cn("w-20 py-1 text-right font-semibold tabular-nums", a !== b && "text-amber-200")}>{b}</td></tr>)}</tbody></table>;
}

function Comparison({ kept, next, onUse }: { kept: Build; next: Build; onUse: () => void }) {
  const rows: [string, number, number][] = [["Overall", kept.overall, next.overall], ...ATTRIBUTES.filter((a) => kept.ratings[a] !== next.ratings[a]).map((a): [string, number, number] => [ATTRIBUTE_INFO[a].name, kept.ratings[a], next.ratings[a]])];
  return (
    <>
      <table className="w-full text-left text-[13px]"><thead><tr className="text-xs text-white/65"><td /><th scope="col" className="pb-1 text-right font-normal">Kept</th><th scope="col" className="pb-1 text-right font-normal">On screen</th></tr></thead>
        <tbody><tr className="border-t border-white/10"><th scope="row" className="py-1 font-normal text-white/80">Specialisation</th><td className="py-1 text-right">{kept.primary?.name ?? "none"}</td><td className="py-1 pl-3 text-right">{next.primary?.name ?? "none"}</td></tr>
          {rows.map(([l, a, b]) => <tr key={l} className="border-t border-white/10"><th scope="row" className="py-1 font-normal text-white/80">{l}</th><td className={cn("py-1 text-right tabular-nums", a > b && "font-bold text-emerald-200")}>{a}</td><td className={cn("py-1 text-right tabular-nums", b > a && "font-bold text-emerald-200")}>{b}</td></tr>)}</tbody></table>
      <button type="button" className={cn(SECONDARY, "mt-3")} onClick={onUse}>Go back to the kept build</button>
    </>
  );
}
