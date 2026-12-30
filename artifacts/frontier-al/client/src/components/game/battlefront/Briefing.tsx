/** What GET /api/battlefront/* says, shown as it is said. No rules are worked out here. */
import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { BattleEvent, DefenderOrders, FortifyOption, Fortification, NextAction, Readiness, StrikeOption } from "@shared/battlefront";

const NAMES: Record<Fortification, string> = { turret: "Turret", shield_gen: "Shield generator", fortress: "Fortress" };
const WHY: Record<string, string> = {
  attack_cooldown: "your attacks are cooling down",
  no_commander: "you have no commander",
  commander_locked: "no commander is free",
  attack_limit: "you have the most attacks allowed running",
  insufficient_resources: "not enough iron or fuel for one troop",
  no_known_origin: "the origin of this raid is not known",
  target_engaged: "a battle is already being fought there",
  no_officer: "needs an Officer",
  officer_tier: "your Officer's tier is too low",
  insufficient_ascend: "not enough ASCEND",
  cooldown: "cooling down",
  own_territory: "this is your own plot",
};
const why = (blockers: readonly string[]) => blockers.map((b) => WHY[b] ?? b).join("; ");
export const span = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return s >= 3600 ? `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m` : `${Math.floor(s / 60)}m ${s % 60}s`;
};
const haul = (s: { iron: number; fuel: number; crystal: number }) => (["iron", "fuel", "crystal"] as const).filter((r) => s[r] > 0).map((r) => `${Math.floor(s[r])} ${r}`).join(", ") || "nothing";

export function ReadinessNotice({ readiness, now }: { readiness: Readiness; now: number }) {
  if (!readiness.blockers.length) return null;
  return (
    <p className="text-amber-300" data-testid="command-readiness">
      No attack can start: {why(readiness.blockers)}.{readiness.readyAt && readiness.readyAt > now ? ` Ready in ${span(readiness.readyAt - now)}.` : ""}
    </p>
  );
}

/** Special strikes cost ASCEND, so each one asks once more before it is sent. */
export function StrikeList({ strikes, defence, now, busy, onStrike }: { strikes: StrikeOption[]; defence: number; now: number; busy: boolean; onStrike: (type: string) => void }) {
  const [asking, setAsking] = useState<string | null>(null);
  return (
    <ul className="space-y-1">
      {strikes.map((s) => (
        <li key={s.type} className="rounded border border-border/60 p-2">
          <div className="flex items-center justify-between gap-2">
            <span>{s.name} <span className="font-mono text-amber-300">{s.costAscend} ASCEND</span></span>
            {asking === s.type ? (
              <span className="flex gap-1">
                <Button size="sm" variant="destructive" disabled={busy} onClick={() => { setAsking(null); onStrike(s.type); }} data-testid="strike-confirm">Spend {s.costAscend} ASCEND</Button>
                <Button size="sm" variant="outline" onClick={() => setAsking(null)}>Cancel</Button>
              </span>
            ) : (
              <Button size="sm" variant="outline" disabled={busy || s.blockers.length > 0} onClick={() => setAsking(s.type)} aria-label={`Use ${s.name}`}>Use {s.name}</Button>
            )}
          </div>
          {/* The words are spelled out only when the strike would not lower this defence; otherwise the figures say it. */}
          {s.defenceAfter === defence
            ? <p className="text-amber-300">{s.effect}</p>
            : <p className="font-mono text-muted-foreground" title={s.effect}>Defence {defence} → {s.defenceAfter}</p>}
          {s.blockers.length > 0 && <p className="text-amber-300">{why(s.blockers)}{s.readyAt && s.readyAt > now ? ` · ready in ${span(s.readyAt - now)}` : ""}</p>}
        </li>
      ))}
    </ul>
  );
}

const BuildButtons = ({ options, busy, onBuild }: { options: FortifyOption[]; busy: boolean; onBuild: (type: Fortification) => void }) => (
  <div className="flex flex-wrap gap-1">
    {options.map((o) => (
      <Button key={o.type} size="sm" variant="outline" className="h-auto py-1" disabled={busy || !o.cost || !o.affordable} onClick={() => onBuild(o.type)}>
        {NAMES[o.type]} L{o.level}{o.cost ? ` → L${o.level + 1} · ${o.cost.iron} iron · ${o.cost.fuel} fuel` : " · top level"}
      </Button>
    ))}
  </div>
);

export function DefenderOrdersView({ orders, now, busy, onBuild, onCollect, onCounter }: { orders: DefenderOrders; now: number; busy: boolean; onBuild: (type: Fortification) => void; onCollect: () => void; onCounter: (parcelId: string) => void }) {
  return (
    <div className="grid grid-cols-3 gap-2" data-testid="battle-orders">
      <p className="col-span-3 text-amber-200">The result was fixed at launch. These orders do not change who wins; collecting and building can change what you lose.</p>
      <div className="rounded border border-border/60 p-2">
        <p className="font-display uppercase tracking-wide">Evacuate the stores</p>
        <p className="text-muted-foreground">At stake: {haul(orders.collect.atStake)}. Collecting empties all your plots' stores: {haul(orders.collect.total)} here.</p>
        <Button size="sm" className="mt-1 text-slate-950" disabled={busy || !orders.collect.useful} onClick={onCollect} data-testid="battle-collect">Collect all stores</Button>
      </div>
      <div className="rounded border border-border/60 p-2">
        <p className="font-display uppercase tracking-wide">Reinforce the works</p>
        <p className="mb-1 text-muted-foreground">Influence at stake: {orders.influenceAtStake}. Building lowers it; it does not change who holds the ground.</p>
        <BuildButtons options={orders.fortify} busy={busy} onBuild={onBuild} />
      </div>
      <div className="rounded border border-border/60 p-2">
        <p className="font-display uppercase tracking-wide">Strike back</p>
        {orders.counter
          ? <Button size="sm" variant="outline" onClick={() => onCounter(orders.counter!.parcelId)}>Target their plot #{orders.counter.plotId}</Button>
          : <p className="text-muted-foreground">Not possible now: {why(orders.counterBlockers)}.</p>}
        <p className="mt-1 text-muted-foreground">If this defence is lost: {span(orders.ifLost.cooldownMs)} attack cooldown and {span(orders.ifLost.moraleMs)} of reduced attack.</p>
      </div>
    </div>
  );
}

export function NextMovesView({ next, now, busy, onBuild, onTarget, onPlanet, planetLabel = "Back to the planet" }: { planetLabel?: string; next: NextAction[]; now: number; busy: boolean; onBuild: (parcelId: string, type: Fortification) => void; onTarget: (parcelId: string) => void; onPlanet: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="battle-next">
      <span className="font-display uppercase tracking-wide text-muted-foreground">Next</span>
      {next.map((a) => (a.id === "rebuild" ? (
        <BuildButtons key="rebuild" options={a.options} busy={busy} onBuild={(type) => onBuild(a.parcelId, type)} />
      ) : (
        <span key={a.id} className="flex items-center gap-1">
          <Button size="sm" className={a.blockers.length ? undefined : "text-slate-950"} variant={a.blockers.length ? "outline" : "default"} data-blocked={a.blockers.length ? true : undefined} onClick={() => onTarget(a.parcelId)}>{a.id === "raid_again" ? `Raid plot #${a.plotId} again` : `Strike back at plot #${a.plotId}`}</Button>
          {a.blockers.length > 0 && <span className="text-amber-300">{why(a.blockers)}{a.readyAt && a.readyAt > now ? ` · in ${span(a.readyAt - now)}` : ""}</span>}
        </span>
      )))}
      <Button size="sm" variant="outline" onClick={onPlanet}>{planetLabel}</Button>
    </div>
  );
}

export function Timeline({ events, startTs }: { events: BattleEvent[]; startTs: number }) {
  if (!events.length) return <p className="text-muted-foreground">Nothing recorded yet.</p>;
  return (
    <ol className="space-y-1" data-testid="battle-events">
      {events.map((e, i) => (
        <li key={i} className="flex gap-2"><span className="shrink-0 font-mono text-muted-foreground">{span(e.at - startTs)}</span><span>{e.text}</span></li>
      ))}
    </ol>
  );
}

/** The result in one look: what happened, what it cost the plot, and what to do next. The log opens on request. */
export function DebriefCard({ title, won, facts, record, children }: { title: string; won: boolean | null; facts: [string, React.ReactNode][]; record: React.ReactNode; children?: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="pointer-events-auto flex max-h-full min-h-0 flex-col gap-3 rounded-xl border border-white/15 bg-slate-950/90 p-4 shadow-2xl motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-4 motion-safe:duration-500" data-testid="battle-debrief">
      <div className="flex items-center gap-4">
        <p className={`border-l-4 pl-3 font-display text-2xl font-bold ${won === false ? "border-red-300 text-red-200" : "border-emerald-300 text-emerald-200"}`}>{title}</p>
        <Button size="sm" variant="ghost" className="ml-auto" aria-expanded={open} onClick={() => setOpen((o) => !o)} data-testid="battle-record">{open ? "Close record" : "Full record"}</Button>
      </div>
      <dl className="flex flex-wrap gap-x-8 gap-y-2">
        {facts.map(([label, value]) => (
          <div key={label}><dt className="text-xs text-white/65">{label}</dt><dd className="text-[15px] font-semibold text-white">{value}</dd></div>
        ))}
      </dl>
      {children}
      {open && <div className="min-h-0 overflow-y-auto border-t border-border/40 pt-2">{record}</div>}
    </div>
  );
}
