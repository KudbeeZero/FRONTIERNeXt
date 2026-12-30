/**
 * The activity panel. "Yours" is what happened to this player and where to go for it; "World" is the public log the game
 * streams. Suggestions are kept apart from events, and say so.
 */
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Flag, Hammer, ScrollText, Shield, Store, Swords, Users, X, type LucideIcon } from "lucide-react";
import type { WorldEvent } from "@shared/worldEvents";
import { onWorldEvent } from "@/hooks/useGameSocket";
import type { StrategicFeed } from "@/hooks/useStrategicFeed";
import type { FeedKind, FeedPlace } from "@/lib/strategicEvents";
import { cn } from "@/lib/utils";
import { ACTIVITY_SLOT } from "./TopBar";

const WORLD: Record<string, { label: string; group: string }> = {
  land_claimed: { label: "Land claimed", group: "Land" }, battle_started: { label: "Battle started", group: "Battles" }, battle_resolved: { label: "Battle decided", group: "Battles" },
  commander_deployed: { label: "Commander deployed", group: "Battles" }, commander_minted: { label: "Officer recruited", group: "Land" }, scan_ping: { label: "Scan", group: "Other" },
  jammer_zone: { label: "Jammer zone", group: "Other" }, faction_movement: { label: "Faction movement", group: "Factions" }, resource_pulse: { label: "Resource pulse", group: "Other" }, mine_action: { label: "Mining", group: "Other" },
};
const GROUPS = ["All", "Battles", "Factions", "Land", "Other"] as const;
const ICON: Record<FeedKind, LucideIcon> = { attack: Shield, battle: Swords, base: Hammer, officer: Users, market: Store, campaign: Flag };
const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80";

export function timeAgo(ts: number, now = Date.now()): string {
  const s = Math.max(0, Math.floor((now - ts) / 1000));
  return s < 60 ? "just now" : s < 3_600 ? `${Math.floor(s / 60)} min ago` : s < 86_400 ? `${Math.floor(s / 3_600)} h ago` : `${Math.floor(s / 86_400)} days ago`;
}

export function ActivityFeed({ feed, onGo, suggestion }: {
  feed: StrategicFeed;
  onGo: (place: FeedPlace) => void;
  suggestion?: { title: string; detail: string; go: string; onPick: () => void } | null;
}) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<"yours" | "world">("yours");
  const [group, setGroup] = useState<(typeof GROUPS)[number]>("All");
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useEffect(() => { setSlot(document.getElementById(ACTIVITY_SLOT)); }, []);
  const [world, setWorld] = useState<WorldEvent[]>([]);
  useEffect(() => onWorldEvent((e: WorldEvent) => setWorld((prev) => (prev.some((p) => p.id === e.id) ? prev : [e, ...prev].slice(0, 100)))), []);

  const opener = useRef<HTMLElement | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const toggle = (e: { currentTarget: HTMLElement }) => { opener.current = e.currentTarget; if (!open) setTab("yours"); setOpen(!open); };
  const close = () => { setOpen(false); opener.current?.focus({ preventScroll: true }); };
  // What was new when the panel opened stays marked while it is open.
  const [since, setSince] = useState(0);
  useEffect(() => {
    if (!open) return;
    panel.current?.focus({ preventScroll: true });
    setSince(feed.unread);
    feed.markRead();
    const key = (e: KeyboardEvent) => { if (e.key === "Escape" && !e.defaultPrevented) { e.preventDefault(); close(); } };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const label = feed.unread ? `Activity, ${feed.unread} new` : "Activity";
  const badge = feed.unread > 0 && <span className="absolute right-0 top-0 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-amber-200 px-1 text-[11px] font-bold text-slate-950" data-testid="activity-unread">{feed.unread > 9 ? "9+" : feed.unread}</span>;
  const shown = world.filter((e) => group === "All" || (WORLD[e.type]?.group ?? "Other") === group);
  const chip = (on: boolean) => cn("min-h-8 rounded-md px-2.5 text-xs font-semibold", FOCUS, on ? "bg-white/15 text-white" : "text-white/70 hover:text-white");

  return (
    <>
      {slot && createPortal(
        <button type="button" onClick={toggle} aria-expanded={open} aria-label={label} title="Activity" data-testid="button-activity" className={cn("relative flex h-10 w-10 items-center justify-center rounded-md hover:bg-accent", FOCUS)}><ScrollText className="h-5 w-5" aria-hidden />{badge}</button>, slot,
      )}
      {open && (
        <>
          <div className="fixed inset-0 z-[85] bg-black/50 md:bg-black/20" onClick={close} aria-hidden />
          <div ref={panel} tabIndex={-1} role="dialog" aria-label="Activity" data-testid="activity-panel" className="fixed inset-y-0 right-0 z-[86] flex w-full flex-col border-l border-white/15 bg-[#0b1019]/95 text-white shadow-2xl outline-none backdrop-blur-md motion-safe:animate-in motion-safe:slide-in-from-right-8 motion-safe:fade-in motion-safe:duration-200 sm:w-[24rem]">
            <div className="flex items-center gap-1 border-b border-white/10 px-4 py-3">
              <h2 className="mr-auto font-display text-xl font-bold">Activity</h2>
              <button type="button" className={chip(tab === "yours")} aria-pressed={tab === "yours"} onClick={() => setTab("yours")}>Yours</button>
              <button type="button" className={chip(tab === "world")} aria-pressed={tab === "world"} onClick={() => setTab("world")} data-testid="activity-world">World</button>
              <button type="button" onClick={close} aria-label="Close activity" className={cn("grid h-9 w-9 place-items-center rounded-md text-white/75 hover:bg-white/10 hover:text-white", FOCUS)}><X className="h-4 w-4" aria-hidden /></button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
              {tab === "yours" ? (
                feed.items.length === 0 ? <p className="py-6 text-center text-[13px] leading-relaxed text-white/75">Nothing yet. Finished buildings, full stores, battles and accepted offers appear here.</p> : (
                  <>
                    <ol className="divide-y divide-white/10">
                      {feed.items.map((i, n) => {
                        const Icon = ICON[i.kind];
                        return (
                          <li key={i.id} className="flex gap-3 py-3" data-testid="activity-item" data-kind={i.kind}>
                            <Icon className={cn("mt-0.5 h-4 w-4 shrink-0", i.kind === "attack" ? "text-rose-300" : n < since ? "text-amber-200" : "text-white/60")} aria-hidden />
                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-semibold leading-snug">{i.title}</p>
                              <p className="mt-0.5 text-[13px] leading-snug text-white/75">{i.detail}</p>
                              <p className="mt-1 flex items-center gap-3 text-xs text-white/65"><span>{timeAgo(i.at)}</span><button type="button" onClick={() => { setOpen(false); onGo(i.place); }} className={cn("min-h-7 rounded font-semibold text-amber-200 underline-offset-4 hover:underline", FOCUS)}>{i.go}</button></p>
                            </div>
                            <button type="button" onClick={() => feed.remove([i.id])} aria-label={`Dismiss: ${i.title}`} className={cn("grid h-7 w-7 shrink-0 place-items-center rounded text-white/60 hover:bg-white/10 hover:text-white", FOCUS)}><X className="h-3.5 w-3.5" aria-hidden /></button>
                          </li>
                        );
                      })}
                    </ol>
                    <button type="button" onClick={() => feed.remove(feed.items.map((i) => i.id))} className={cn("mt-2 min-h-8 rounded text-[13px] font-semibold text-white/75 hover:text-white", FOCUS)} data-testid="activity-clear">Clear all</button>
                  </>
                )
              ) : (
                <>
                  <div role="group" aria-label="Which events" className="mb-2 flex flex-wrap gap-1">{GROUPS.map((g) => <button key={g} type="button" className={chip(group === g)} aria-pressed={group === g} onClick={() => setGroup(g)}>{g}</button>)}</div>
                  {shown.length === 0 ? <p className="py-6 text-center text-[13px] text-white/75">Nothing seen since you opened the game.</p> : (
                    <ol className="divide-y divide-white/10">
                      {shown.map((e) => {
                        const who = (e.metadata?.playerName ?? e.metadata?.attackerName) as string | undefined, detail = e.metadata?.description as string | undefined;
                        return <li key={e.id} className="py-2.5"><p className="text-[13px] font-semibold">{WORLD[e.type]?.label ?? "Event"}{e.plotId !== undefined && <span className="font-normal text-white/75"> · plot #{e.plotId}</span>}</p>{(who || detail) && <p className="text-[13px] leading-snug text-white/75">{[who, detail].filter(Boolean).join(": ")}</p>}<p className="text-xs text-white/60">{timeAgo(e.timestamp)}</p></li>;
                      })}
                    </ol>
                  )}
                </>
              )}
            </div>
            {tab === "yours" && suggestion && (
              <div className="border-t border-white/10 bg-white/[.03] px-4 py-3" data-testid="activity-suggestion">
                <p className="text-xs text-white/65">Suggested next</p>
                <p className="mt-0.5 text-sm font-semibold">{suggestion.title}</p>
                <p className="text-[13px] leading-snug text-white/75">{suggestion.detail}</p>
                <button type="button" onClick={() => { setOpen(false); suggestion.onPick(); }} className={cn("mt-1 min-h-7 rounded text-[13px] font-semibold text-amber-200 underline-offset-4 hover:underline", FOCUS)}>{suggestion.go}</button>
              </div>
            )}
          </div>
        </>
      )}
    </>
  );
}
