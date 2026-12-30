/** The Armory as a room: your equipment on the left, the catalogue in the middle, the weapon in hand on the right. */
import { useMemo, useState, type ReactNode } from "react";
import { Lock } from "lucide-react";
import type { ARCHETYPES, PlayerWeaponProfile } from "@shared/weapons";
import { cn } from "@/lib/utils";
import { Card, Empty } from "../destination/ui";
import { ARCHETYPE_IMAGES } from "./archetypeImages";
import { WeaponArt } from "./WeaponArt";
import { CATEGORY_LABEL, type CatalogEntry } from "./ArmoryPanel";

export type WeaponState = "equipped" | "owned" | "open" | "locked";
const STATE: Record<WeaponState, { label: string; chip: string }> = {
  equipped: { label: "Equipped", chip: "bg-[color:var(--dest)] text-slate-950" },
  owned: { label: "Owned", chip: "bg-white/20 text-white" },
  open: { label: "Can unlock", chip: "bg-emerald-400/20 text-emerald-200" },
  locked: { label: "Locked", chip: "bg-black/40 text-white/70" },
};
const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80";
interface Measure { label: string; of: (e: CatalogEntry) => number; show: (n: number) => string; lowIsGood?: boolean }
const MEASURES: Measure[] = [
  { label: "Damage", of: (e) => e.spec.damage, show: (n) => String(n) },
  { label: "Range", of: (e) => e.spec.rangeKm, show: (n) => `${n.toLocaleString()} km` },
  { label: "Blast radius", of: (e) => e.spec.splashRadius, show: (n) => n.toLocaleString(undefined, { maximumFractionDigits: 2 }) },
  { label: "Reload", of: (e) => e.spec.cooldownMs / 1000, show: (n) => (n >= 120 ? `${(n / 60).toLocaleString(undefined, { maximumFractionDigits: 1 })} min` : `${n.toLocaleString(undefined, { maximumFractionDigits: 1 })} s`), lowIsGood: true },
  { label: "Cost per shot", of: (e) => e.fireCost, show: (n) => `${n} ASCEND`, lowIsGood: true },
];

/** The weapon to measure against: one already in use, of the same kind if there is one. */
export function comparedWith(entry: CatalogEntry, entries: readonly CatalogEntry[], stateOf: (e: CatalogEntry) => WeaponState): CatalogEntry | null {
  const others = entries.filter((e) => e.spec.id !== entry.spec.id);
  for (const state of ["equipped", "owned"] as const) {
    const mine = others.filter((e) => stateOf(e) === state);
    const found = mine.find((e) => e.spec.category === entry.spec.category) ?? mine[0];
    if (found) return found;
  }
  return null;
}

export function ArmoryBench({ entries, profile, ascend, archetype, stateOf, buildEditor, badgeWall, actions }: {
  entries: CatalogEntry[]; profile: PlayerWeaponProfile; ascend?: number; archetype: (typeof ARCHETYPES)[string] | null;
  stateOf: (e: CatalogEntry) => WeaponState; buildEditor: ReactNode; badgeWall: ReactNode; actions: (e: CatalogEntry) => ReactNode;
}) {
  const categories = useMemo(() => Object.keys(CATEGORY_LABEL).filter((c) => entries.some((e) => e.spec.category === c)), [entries]);
  const mine = entries.filter((e) => ["equipped", "owned"].includes(stateOf(e)));
  const [picked, setPicked] = useState<string | null>(null);
  const [category, setCategory] = useState<string | "all">("all");
  const [state, setState] = useState<WeaponState | "all">("all");
  const shown = entries.filter((e) => (category === "all" || e.spec.category === category) && (state === "all" || stateOf(e) === state)).sort((a, b) => categories.indexOf(a.spec.category) - categories.indexOf(b.spec.category) || a.spec.tier - b.spec.tier);
  const chosen = entries.find((e) => e.spec.id === picked) ?? mine[0] ?? entries.find((e) => stateOf(e) === "open") ?? entries[0] ?? null;
  const chip = (on: boolean) => cn("min-h-8 rounded-md border px-2.5 text-xs font-semibold", FOCUS, on ? "border-[color:var(--dest)] bg-[color:var(--dest)]/15 text-white" : "border-white/15 text-white/70 hover:border-white/40 hover:text-white");

  return (
    <div className="dest-cols-3 grid min-h-0 flex-1 grid-cols-[15rem_minmax(0,1fr)_17rem] text-white xl:grid-cols-[20rem_minmax(0,1fr)_23rem]" data-testid="armory-bench">
      <div className="space-y-3 overflow-y-auto border-r border-white/10 p-3 xl:p-4">
        <Card title="Your weapons" testId="armory-equipped" aside={ascend !== undefined && <span className="text-xs text-amber-100">{Math.floor(ascend).toLocaleString()} ASCEND</span>}>
          {mine.length === 0 ? (
            <p className="text-[13px] leading-relaxed text-white/80">You own no weapons yet. Save a build below to earn badges, then unlock the weapons those badges open.</p>
          ) : (
            <>
              <ul className="space-y-1.5">
                {mine.map((e) => (
                  <li key={e.spec.id}>
                    <button type="button" onClick={() => setPicked(e.spec.id)} aria-pressed={chosen?.spec.id === e.spec.id} className={cn("flex w-full items-center gap-2.5 rounded-lg border p-1.5 text-left", FOCUS, chosen?.spec.id === e.spec.id ? "border-[color:var(--dest)]" : "border-white/10 hover:border-white/35")}>
                      <WeaponArt id={e.spec.id} category={e.spec.category} className="h-12 w-16 rounded-md" />
                      <span className="min-w-0"><span className="block truncate text-[13px] font-semibold">{e.spec.name}</span><span className={cn("block text-xs", stateOf(e) === "equipped" ? "text-[color:var(--dest)]" : "text-white/65")}>{STATE[stateOf(e)].label}</span></span>
                    </button>
                  </li>
                ))}
              </ul>
              <p className="mt-2.5 text-xs leading-relaxed text-white/70">{profile.loadout.length ? "Only equipped weapons can be fired." : "Nothing equipped, so every weapon you own can be fired."} To fire, select a rival plot on the planet and choose Weapon Strike.</p>
            </>
          )}
        </Card>
        <Card delay={1}>{buildEditor}</Card>
        <Card title="Style and badges" delay={2}>
          <div className="flex gap-3">
            {archetype && <img src={ARCHETYPE_IMAGES[archetype.id]} alt="" className="h-16 w-16 shrink-0 rounded-md object-cover" />}
            <p className="text-[13px] leading-relaxed text-white/80">{archetype ? <><strong className="block text-white">{archetype.name}</strong>{archetype.description}</> : "Your build sets your style. Save one to find yours."}</p>
          </div>
          <div className="mt-3 flex flex-wrap gap-1.5">{badgeWall}</div>
        </Card>
      </div>

      <div className="flex min-w-0 flex-col p-3 xl:p-4">
        <div role="group" aria-label="Kind" className="flex flex-wrap gap-1">
          <button type="button" className={chip(category === "all")} aria-pressed={category === "all"} onClick={() => setCategory("all")}>All kinds</button>
          {categories.map((c) => <button key={c} type="button" className={cn(chip(category === c), "!px-0.5")} aria-pressed={category === c} aria-label={CATEGORY_LABEL[c]} title={CATEGORY_LABEL[c]} onClick={() => setCategory(c)}><WeaponArt id={entries.find((e) => e.spec.category === c)!.spec.id} category={c} className="h-9 w-12 rounded-[5px]" /></button>)}
          <span className="self-center pl-1 text-[13px] text-white/75">{category === "all" ? "" : CATEGORY_LABEL[category]}</span>
        </div>
        <div role="group" aria-label="Show" className="mb-3 mt-1.5 flex flex-wrap gap-1.5">
          {(["all", "equipped", "owned", "open", "locked"] as const).map((s) => <button key={s} type="button" className={chip(state === s)} aria-pressed={state === s} onClick={() => setState(s)} data-testid={`armory-state-${s}`}>{s === "all" ? "Any state" : STATE[s].label} <span className="font-normal text-white/60">{s === "all" ? entries.length : entries.filter((e) => stateOf(e) === s).length}</span></button>)}
        </div>
        <div className="-mr-2 min-h-0 flex-1 overflow-y-auto pr-2">
          {shown.length === 0 ? <Empty>No weapon matches both choices.</Empty> : (
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(10.5rem,1fr))] gap-2">
              {shown.map((e) => {
                const st = stateOf(e);
                const on = chosen?.spec.id === e.spec.id;
                return (
                  <li key={e.spec.id}>
                    <button type="button" onClick={() => setPicked(e.spec.id)} aria-pressed={on} data-testid={`weapon-${e.spec.id}`} data-state={st} className={cn("group flex h-full w-full flex-col overflow-hidden rounded-lg border bg-black/30 text-left", FOCUS, on ? "border-[color:var(--dest)]" : "border-white/12 hover:border-white/40")}>
                      <span className="relative block w-full">
                        <WeaponArt id={e.spec.id} category={e.spec.category} dim={st === "locked"} className="aspect-[3/2] w-full rounded-none [&>img]:motion-safe:transition-transform [&>img]:motion-safe:duration-300 group-hover:[&>img]:scale-105" />
                        <span className={cn("absolute right-1.5 top-1.5 rounded px-1.5 py-0.5 text-[11px] font-semibold", st === "locked" ? "bg-black/75 text-white/80" : st === "open" ? "bg-emerald-950/85 text-emerald-200" : st === "owned" ? "bg-white/90 text-slate-950" : STATE[st].chip)}>{STATE[st].label}</span>
                      </span>
                      <span className={cn("px-2.5 pt-2 text-[13px] font-semibold leading-snug", st === "locked" && "text-white/75")}>{e.spec.name}</span>
                      <span className="mt-auto px-2.5 pb-2.5 pt-1 text-xs text-white/65">Tier {e.spec.tier} · {e.spec.damage} damage</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>

      {chosen ? <Inspect entry={chosen} entries={entries} stateOf={stateOf} actions={actions(chosen)} /> : <div />}
    </div>
  );
}

function Inspect({ entry: e, entries, stateOf, actions }: { entry: CatalogEntry; entries: readonly CatalogEntry[]; stateOf: (e: CatalogEntry) => WeaponState; actions: ReactNode }) {
  const st = stateOf(e);
  const other = comparedWith(e, entries, stateOf);
  return (
    <aside aria-label="Selected weapon" data-testid="armory-inspect" className="overflow-y-auto border-l border-white/10 bg-black/20 p-3 xl:p-5">
      <div className="relative">
        <WeaponArt id={e.spec.id} category={e.spec.category} dim={false} className="aspect-[4/3] w-full" />
        {st === "locked" && <Lock className="absolute right-3 top-3 h-5 w-5 text-white/70" aria-hidden />}
      </div>
      <p className="mt-3 text-xs text-white/70">{CATEGORY_LABEL[e.spec.category] ?? e.spec.category} · Tier {e.spec.tier}</p>
      <h3 className="font-display text-xl font-bold leading-tight" aria-live="polite">{e.spec.name}</h3>
      <dl className="mt-4 space-y-2.5">
        {MEASURES.map((m) => {
          const value = m.of(e);
          const most = Math.max(...entries.map(m.of), 1e-9);
          const diff = other ? value - m.of(other) : 0;
          const better = m.lowIsGood ? diff < 0 : diff > 0;
          return (
            <div key={m.label}>
              <div className="flex items-baseline justify-between gap-2 text-[13px]">
                <dt className="text-white/75">{m.label}</dt>
                <dd className="font-semibold tabular-nums">{m.show(value)}{diff !== 0 && <span className={cn("ml-2 text-xs font-normal", better ? "text-emerald-300" : "text-rose-300")}>{diff > 0 ? "+" : "−"}{m.show(Math.abs(diff))}</span>}</dd>
              </div>
              <div className="mt-1 h-1 overflow-hidden rounded-full bg-white/10" aria-hidden><div className="h-full rounded-full bg-[color:var(--dest)] motion-safe:transition-[width] motion-safe:duration-300" style={{ width: `${Math.max(2, (value / most) * 100)}%` }} /></div>
            </div>
          );
        })}
      </dl>
      <p className="mt-3 text-xs leading-relaxed text-white/65">{other ? `Differences are against your ${other.spec.name}. ` : ""}Base values, before upgrades.</p>
      <div className="mt-3 border-t border-white/10 pt-3 text-[13px]">{actions}</div>
    </aside>
  );
}
