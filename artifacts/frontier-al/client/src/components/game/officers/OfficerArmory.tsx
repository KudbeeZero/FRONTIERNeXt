/** An officer's own equipment. Only weapons the player already owns can be issued, and only the figures a battle uses are shown. */
import { useEffect, useMemo, useState } from "react";
import { WEAPON_BY_ID, OFFENSIVE_CATEGORIES, type WeaponSpec } from "@shared/weapons";
import { aptitude, leadEffect, weaponNeeds, weaponProblem } from "@shared/officers";
import { cn } from "@/lib/utils";
import { CATEGORY_LABEL } from "../armory/ArmoryPanel";
import { WeaponArt } from "../armory/WeaponArt";
import { Card, Empty, PRIMARY, SECONDARY, Stat } from "../destination/ui";
import type { DeskProps } from "./OfficerDesk";
import { Portrait } from "./OfficerPosts";

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80";
const SELECT = cn("min-h-10 rounded-lg border border-white/25 bg-slate-950 px-2 text-[13px] text-white max-md:min-h-11", FOCUS);
const hours = (ms: number) => `${(ms / 3_600_000).toFixed(1)}\u00a0h`;
type Sort = "power" | "tier" | "name";

export function OfficerArmory({ officer: o, roster, act, busy, onArmory }: DeskProps & { onArmory: () => void }) {
  const owned = roster.weapons;
  const [show, setShow] = useState<"mine" | "usable" | "all">("mine"), [kind, setKind] = useState("all"), [sort, setSort] = useState<Sort>("power"), [picked, setPicked] = useState<string | null>(null);
  useEffect(() => setPicked(null), [o.id]);
  const adds = (w: WeaponSpec) => leadEffect(o.ratings, o.quals, w).total;
  const items = useMemo(() => {
    const mine = owned.map((w) => ({ id: w.id as string | null, spec: WEAPON_BY_ID[w.specId] })).filter((x) => x.spec && OFFENSIVE_CATEGORIES.includes(x.spec.category));
    const rest = show === "all" ? Object.values(WEAPON_BY_ID).filter((s) => OFFENSIVE_CATEGORIES.includes(s.category) && !mine.some((m) => m.spec.id === s.id)).map((spec) => ({ id: null as string | null, spec })) : [];
    return [...mine, ...rest];
  }, [owned, show]);
  const list = items.filter((x) => (kind === "all" || x.spec.category === kind) && (show !== "usable" || !weaponProblem(o.ratings, x.spec)))
    .sort((a, b) => (sort === "power" ? adds(b.spec) - adds(a.spec) : sort === "tier" ? b.spec.tier - a.spec.tier : 0) || a.spec.name.localeCompare(b.spec.name));
  const current = o.weapon ? WEAPON_BY_ID[o.weapon.specId] ?? null : null, chosen = items.find((x) => (x.id ?? x.spec.id) === picked) ?? null;
  const holder = chosen?.id ? roster.officers.find((x) => x.weapon?.id === chosen.id) : undefined;
  const was = leadEffect(o.ratings, o.quals, current), will = leadEffect(o.ratings, o.quals, chosen ? chosen.spec : current), carries = chosen?.id && chosen.id === o.weapon?.id;
  const problem = !chosen ? null : !chosen.id ? "You do not own this weapon yet" : weaponProblem(o.ratings, chosen.spec) ?? (o.restingUntil ? `${o.name} is resting after an attack` : holder && holder.id !== o.id ? `${holder.name} carries it. Take it back there first` : null);
  const kinds = Array.from(new Set(items.map((x) => x.spec.category)));
  const rows: [string, string, string][] = [["From the officer's own bonus", `+${o.attackBonus}`, `+${o.attackBonus}`], ["From offense and tactics", `+${was.fromAttributes}`, `+${will.fromAttributes}`], ["From the weapon", `+${was.fromWeapon}`, `+${will.fromWeapon}`], ["From qualifications", `+${was.fromQualifications}`, `+${will.fromQualifications}`], ["Attack power when leading", `+${o.attackBonus + was.total}`, `+${o.attackBonus + will.total}`], ["Rest after an attack", hours(was.restMs), hours(will.restMs)]];

  return (
    <div className="grid gap-3 xl:grid-cols-[12rem_minmax(0,1fr)_minmax(0,18rem)]" data-testid="officer-armory">
      <Card title="Carrying" className="self-start">
        <Portrait officer={o} className="mb-3 aspect-square w-full max-lg:hidden" />
        {current ? <><WeaponArt id={current.id} category={current.category} className="h-24 w-full rounded-lg" /><p className="mt-2 text-sm font-bold" data-testid="officer-weapon">{current.name}</p><p className="text-xs text-white/70">{CATEGORY_LABEL[current.category]}, tier {current.tier}</p>
          <button type="button" className={cn(SECONDARY, "mt-3 w-full")} disabled={busy || !!o.restingUntil} onClick={() => act({ action: "equip", officerId: o.id, weaponId: null }, `${o.name} returned the weapon`)} data-testid="officer-unequip">Take it back</button></> : <p className="text-[13px] text-white/75" data-testid="officer-weapon">No weapon.</p>}
        <dl className="mt-4 border-t border-white/10 pt-3"><Stat label="Weapon proficiency" value={o.ratings.weapons} note={o.ratings.weapons < 45 ? "Not enough for any weapon yet; tier 1 needs 45" : `Enough for weapons up to tier ${Math.min(4, Math.floor((o.ratings.weapons - 35) / 10))}`} /></dl>
      </Card>
      <Card title="Weapons">
        <div className="mb-3 flex flex-wrap gap-2">
          <select aria-label="Which weapons" className={SELECT} value={show} onChange={(e) => setShow(e.target.value as typeof show)} data-testid="officer-weapon-filter"><option value="mine">All you own</option><option value="usable">Only what {o.name.split(" ")[0]} can carry</option><option value="all">Every attack weapon</option></select>
          <select aria-label="Kind" className={SELECT} value={kind} onChange={(e) => setKind(e.target.value)}><option value="all">Every kind</option>{kinds.map((k) => <option key={k} value={k}>{CATEGORY_LABEL[k]}</option>)}</select>
          <select aria-label="Sort by" className={SELECT} value={sort} onChange={(e) => setSort(e.target.value as Sort)}><option value="power">Most attack power first</option><option value="tier">Highest tier first</option><option value="name">By name</option></select>
        </div>
        {!list.length && <Empty action={<button type="button" className={SECONDARY} onClick={onArmory}>Open the Armory</button>}>{owned.length ? "No weapon fits this choice." : "You own no weapons yet. Weapons are unlocked in the Armory; then an officer can carry one."}</Empty>}
        <ul className="grid gap-2 sm:grid-cols-2">
          {list.map((x) => { const key = x.id ?? x.spec.id, bad = weaponProblem(o.ratings, x.spec), by = x.id ? roster.officers.find((r) => r.weapon?.id === x.id) : undefined; return (
            <li key={key}><button type="button" aria-pressed={picked === key} onClick={() => setPicked(key)} data-testid={`officer-weapon-${x.spec.id}`} className={cn("w-full rounded-lg border p-2 text-left", FOCUS, picked === key ? "border-amber-200 bg-amber-100/10" : "border-white/10 hover:border-white/45")}>
              <WeaponArt id={x.spec.id} category={x.spec.category} dim={!!bad || !x.id} className="h-24 w-full rounded-md" />
              <span className="mt-1.5 flex items-baseline justify-between gap-2"><span className="truncate text-[13px] font-semibold">{x.spec.name}</span><span className="shrink-0 text-xs text-white/70">Tier {x.spec.tier}</span></span>
              <span className={cn("block text-xs", bad || !x.id ? "text-amber-200" : by ? "text-[color:var(--dest)]" : "text-white/70")}>{!x.id ? "Not owned" : bad ? `Needs proficiency ${weaponNeeds(x.spec)}` : by ? `With ${by.name}` : "In store"}</span>
            </button></li>); })}
        </ul>
      </Card>
      <Card title={chosen ? chosen.spec.name : "Before and after"} testId="officer-armory-compare" className="self-start lg:sticky lg:top-0">
        <table className="w-full text-left text-[13px]"><thead><tr className="text-xs text-white/65"><td /><th scope="col" className="pb-1 text-right font-normal">Now</th><th scope="col" className="pb-1 text-right font-normal">With it</th></tr></thead><tbody>{rows.map(([l, a, b], i) => <tr key={l} className={cn("border-t border-white/10", i === 4 && "font-bold")}><th scope="row" className={cn("py-1.5 pr-2", i !== 4 && "font-normal text-white/85")}>{l}</th><td className="text-right tabular-nums text-white/80">{a}</td><td className={cn("pl-3 text-right tabular-nums", a !== b && "text-amber-200")}>{b}</td></tr>)}</tbody></table>
        {chosen && <dl className="mt-3 grid grid-cols-2 gap-3 border-t border-white/10 pt-3"><Stat label="Needs proficiency" value={weaponNeeds(chosen.spec)} tone={o.ratings.weapons < weaponNeeds(chosen.spec) ? "warn" : undefined} note={`${o.name.split(" ")[0]} has ${o.ratings.weapons}`} /><Stat label="How well they use it" value={`${Math.round(aptitude(o.ratings, "weapons", "offense") * 100)}%`} /></dl>}
        <p className="mt-3 text-xs leading-relaxed text-white/70">Damage, range and reload matter when you fire the weapon yourself from the planet. In an attack this officer leads, only the lines above count.</p>
        <button type="button" className={cn(PRIMARY, "mt-3 w-full")} disabled={!chosen || !!problem || !!carries || busy} onClick={() => chosen && act({ action: "equip", officerId: o.id, weaponId: chosen.id }, `${o.name} carries the ${chosen.spec.name}`)} data-testid="officer-equip">{busy ? "Issuing…" : carries ? "Already carrying it" : chosen ? `Issue to ${o.name}` : "Choose a weapon"}</button>
        {problem && <p className="mt-2 text-[13px] text-amber-200">{problem}.</p>}
      </Card>
    </div>
  );
}
