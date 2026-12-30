/**
 * The only words on screen during a walk round a settlement: where you are, what you look at, and the way out. One slim bar at the
 * bottom, so the settlement keeps the picture. Everything it says is public map data, or the owner's own.
 */
import { useEffect, useState } from "react";
import { ArrowLeft, ArrowUp, Camera, Eye, Footprints, Orbit } from "lucide-react";
import { BUILDING_INFO, type BuildingType, type MapBase } from "@shared/territory";
import type { LandParcel, Player } from "@shared/schema";
import { changeInspect, leaveInspect, SUBPLOTS_EVENT, useInspect } from "@/lib/globe/inspect";
import { useSubplots } from "@/hooks/useSubplots";
import { IMPROVEMENT_INFO } from "@shared/schema";
import { ARCHETYPE_LABELS, FORTRESS_TIERS } from "../land/constants";
import { useOfficers } from "@/hooks/useOfficers";
import { effectText, postBuilding, rankName } from "@/lib/officerCareer";
import { COMMANDER_IMAGES } from "../commander/shared";
import { FactionMark } from "../FactionMark";
import { RankInsignia } from "../officers/RankInsignia";
import { FOOT_EVENT } from "./InspectCamera";
import { planOf } from "@/lib/living/settlement";
import { serverNow } from "@/lib/serverClock";
import { cn } from "@/lib/utils";

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-200";
const BTN = cn("flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg border border-white/15 px-3 text-[13px] text-white/90 hover:border-amber-200/60", FOCUS);
const span = (ms: number) => { const s = Math.max(0, Math.ceil(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60); return h ? `${h} h ${m} min` : m ? `${m} min ${s % 60} s` : `${s} s`; };

const stride = (n: number) => window.dispatchEvent(new CustomEvent(FOOT_EVENT, { detail: n }));

export default function InspectOverlay({ bases, parcels, players, currentPlayerId, onOpenBase }: {
  bases: readonly MapBase[]; parcels: readonly LandParcel[]; players: readonly Player[]; currentPlayerId: string | null; onOpenBase?: () => void;
}) {
  const at = useInspect(), [, tick] = useState(0);
  const base = bases.find((b) => b.parcelId === at?.parcelId);
  const roster = useOfficers(currentPlayerId ?? undefined, !!base && base.ownerId === currentPlayerId).data;
  const lots = useSubplots(base?.plotId, !!base && !!parcels.find((p) => p.id === base.parcelId)?.isSubdivided);
  const timed = !!base?.construction;
  useEffect(() => { if (!timed) return; const t = setInterval(() => tick((n) => n + 1), 1000); return () => clearInterval(t); }, [timed]);
  if (!at || !base) return null;
  if (at.quiet) return (
    <button type="button" onClick={() => changeInspect({ quiet: false })} aria-label="Show the controls again" data-testid="walk-show"
      className={cn("absolute bottom-3 right-3 z-20 grid h-11 w-11 place-items-center rounded-full bg-black/25 text-white/50 hover:text-white", FOCUS)}><Eye className="h-4 w-4" aria-hidden /></button>
  );
  const plan = planOf(base), mine = base.ownerId === currentPlayerId, plot = parcels.find((p) => p.id === base.parcelId);
  const owner = mine ? "Your settlement" : players.find((p) => p.id === base.ownerId)?.name ?? "Another commander";
  const rising = plan.rising, seen: BuildingType[] = [...plan.built.map((b) => b.type), ...(rising && !rising.from ? [rising.type] : [])];
  // Only the owner's own officers: the server tells nobody else who serves where.
  const seat = at.building ?? "headquarters", lot = at.lot === null ? null : lots.find((l) => l.subIndex === at.lot) ?? null;
  const holder = roster?.enabled && (mine || lot) ? roster.officers.flatMap((o) => o.posts.filter((p) => p.parcelId === base.parcelId && (lot ? p.subIndex === lot.subIndex : p.subIndex === null && postBuilding(p.duty) === seat)).map((p) => ({ o, p })))[0] : undefined;
  if (at.foot) return (
    <section aria-label="On foot" data-testid="walk-foot-bar" className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex items-end justify-between gap-3 px-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] text-white sm:px-6">
      <button type="button" onClick={() => changeInspect({ foot: false })} className={cn(BTN, "pointer-events-auto bg-black/60")} data-testid="walk-foot-leave"><ArrowLeft className="h-4 w-4" aria-hidden />Back to the overview</button>
      <p className="hidden rounded-lg bg-black/45 px-3 py-2 text-[13px] text-white/90 md:block">W A S D or the arrow keys walk. Drag to look around.</p>
      <button type="button" aria-label="Walk forward" data-testid="walk-forward" className={cn(BTN, "pointer-events-auto h-16 w-16 touch-none select-none justify-center rounded-full bg-black/60 md:invisible")}
        onPointerDown={() => stride(1)} onPointerUp={() => stride(0)} onPointerLeave={() => stride(0)} onPointerCancel={() => stride(0)} onContextMenu={(e) => e.preventDefault()}><ArrowUp className="h-6 w-6" aria-hidden /></button>
    </section>
  );
  const level = at.building ? plan.built.find((b) => b.type === at.building)?.level ?? 0 : 0;
  const left = rising ? rising.completesAt - serverNow() : 0;
  const progress = rising && `${rising.from ? `Level ${rising.to} under construction` : "Under construction"}, ${left > 0 ? `${span(left)} left` : "finishing"}.`;
  const holds = lot && (lot.ownerId === null ? "for sale" : lot.ownerId === currentPlayerId ? "yours" : players.find((p) => p.id === lot.ownerId)?.name ?? "Another commander");
  const use = lot?.archetype && (lot.archetype === "fortress" ? `Fortress, ${FORTRESS_TIERS[lot.archetypeLevel] ?? FORTRESS_TIERS[1]}` : `${ARCHETYPE_LABELS[lot.archetype]} subplot`);
  const line = lot
    ? [lot.ownerId === null ? `Price ${lot.purchasePriceAscend.toLocaleString()} ASCEND.` : use ? `${use}.` : "No use chosen yet.", lot.improvements.length ? `Built: ${lot.improvements.map((i) => `${IMPROVEMENT_INFO[i.type].name} ${i.level}`).join(", ")}.` : lot.ownerId && use ? "No improvements added yet." : "", lot.activeBattleId ? "Under attack." : ""].filter(Boolean).join(" ")
    : at.building
    ? [level ? `Level ${level}.` : "", BUILDING_INFO[at.building].description, rising?.type === at.building ? progress : ""].filter(Boolean).join(" ")
    : `${plan.built.length} of 6 buildings stand.${rising ? ` ${BUILDING_INFO[rising.type].name}: ${progress!.charAt(0).toLowerCase()}${progress!.slice(1)}` : ""}`;
  return (
    <section aria-label="Settlement walk" data-testid="walk-bar" className="absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/85 via-black/60 to-transparent px-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] pt-10 text-white sm:px-6">
      <div className="mx-auto flex max-w-6xl flex-col gap-2">
        {holder && <div className="mb-1 flex max-w-md items-center gap-3 self-start rounded-xl border border-amber-200/25 bg-black/55 p-2 pr-4 backdrop-blur-sm" data-testid="walk-officer">
          <span className="block h-14 w-12 shrink-0 overflow-hidden rounded-lg"><img src={COMMANDER_IMAGES[holder.o.tier]} alt="" className="h-full w-full origin-[50%_22%] scale-[2.1] object-cover object-top" /></span>
          <RankInsignia rank={holder.o.rank} className="h-10 w-10 shrink-0" />
          <span className="min-w-0"><span className="block truncate text-sm font-bold">{rankName(holder.o)} {holder.o.name}</span><span className="block text-[13px] text-white/80">{lot ? "Serves on this subplot" : holder.p.duty === "territory" ? "Commands this territory" : `In charge of the ${BUILDING_INFO[seat].name.toLowerCase()}`}: {!holder.p.effect.defense && holder.p.effect.total < 5 ? "no bonus yet" : effectText(holder.p.effect)}</span></span>
        </div>}
        <div className="flex items-end justify-between gap-3">
          <div className="min-w-0" aria-live="polite">
            <p className="flex items-center gap-1.5 text-xs text-white/70"><FactionMark faction={plot?.effectiveFaction} className="h-4 w-4" />{owner} · plot #{base.plotId}{plot ? <> · <span className="capitalize">{plot.biome}</span></> : null}</p>
            <h2 className="font-display text-lg font-bold leading-tight sm:text-xl" data-testid="walk-title">{lot ? `Subplot ${lot.subIndex + 1}: ${holds}` : at.building ? BUILDING_INFO[at.building].name : "The whole settlement"}</h2>
            <p className="text-[13px] text-white/80" data-testid="walk-line">{line}</p>
          </div>
          {lot && <button type="button" onClick={() => window.dispatchEvent(new CustomEvent(SUBPLOTS_EVENT, { detail: base.parcelId }))} className={cn(BTN, "border-amber-200/50 text-amber-100")} data-testid="walk-lot-manage">{lot.ownerId === currentPlayerId ? "Build and manage" : lot.ownerId ? "Open subplots" : "Buy or compare"}</button>}
          {!lot && mine && onOpenBase && <button type="button" onClick={() => { leaveInspect(); onOpenBase(); }} className={cn(BTN, "border-amber-200/50 text-amber-100")} data-testid="walk-manage">Manage base</button>}
        </div>
        <div className="flex items-center gap-2 overflow-x-auto pb-1 [scrollbar-width:none]">
          <button type="button" onClick={leaveInspect} className={cn(BTN, "bg-amber-200 font-semibold text-slate-950 hover:bg-amber-100")} data-testid="walk-leave"><ArrowLeft className="h-4 w-4" aria-hidden />Back to the map</button>
          <button type="button" aria-pressed={!at.building && !lot} onClick={() => changeInspect({ building: null })} className={cn(BTN, !at.building && !lot && "border-amber-200 text-amber-100")}>Overview</button>
          {lot ? lots.map((l) => <button key={l.id} type="button" aria-pressed={l === lot} aria-label={`Subplot ${l.subIndex + 1}`} onClick={() => changeInspect({ lot: l.subIndex })} data-testid={`walk-lot-${l.subIndex}`} className={cn(BTN, "min-w-11 justify-center tabular-nums", l.ownerId === null && "border-dashed text-white/65", l === lot && "border-amber-200 text-amber-100")}>{l.subIndex + 1}</button>)
            : lots.length > 0 && <button type="button" onClick={() => changeInspect({ lot: (lots.find((l) => l.ownerId === currentPlayerId) ?? lots[0]).subIndex })} className={BTN} data-testid="walk-lots">Subplots</button>}
          {!lot && seen.map((b) => <button key={b} type="button" aria-pressed={at.building === b} onClick={() => changeInspect({ building: b })} data-testid={`walk-${b}`} className={cn(BTN, at.building === b && "border-amber-200 text-amber-100")}>{BUILDING_INFO[b].name}</button>)}
          <span className="grow" />
          <button type="button" onClick={() => changeInspect({ foot: true })} title="Step down and walk through the gate" className={cn(BTN, "border-amber-200/50 text-amber-100")} data-testid="walk-foot"><Footprints className="h-4 w-4" aria-hidden />On foot</button>
          <button type="button" aria-pressed={at.drift} onClick={() => changeInspect({ drift: !at.drift })} title="Let the camera drift round slowly" className={cn(BTN, at.drift && "text-amber-100")}><Orbit className="h-4 w-4" aria-hidden />Drift</button>
          <button type="button" onClick={() => changeInspect({ quiet: true })} title="Hide the words for a picture. Escape brings them back." className={BTN} data-testid="walk-quiet"><Camera className="h-4 w-4" aria-hidden />Photo</button>
        </div>
      </div>
    </section>
  );
}
